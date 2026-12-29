import {DurableObject} from 'cloudflare:workers';

import {BOT_NAMES, chooseMove} from './bot.js';
import {IllegalAction} from './errors.js';
import {GAME_OVER, Game, ROUND_OVER} from './game.js';
import {playerKey} from './player.js';

const MAX_NAME_LENGTH = 20;
const MAX_MESSAGE_LENGTH = 1000;
const SECOND = 1000;
const TEAMS = ['Team A', 'Team B'];
const DAY = 24 * 60 * 60 * SECOND;

/**
 * One game, from its lobby to its end, and everyone connected to it.
 *
 * Browsers hold a WebSocket open and send
 * {type: 'sit' | 'rename' | 'renameTeam' | 'leave' | 'addBot' | 'removeBot' | 'start' | 'move' | 'ready' | 'next', ...}.
 * After every change, each one is sent {type: 'state', ...} with only what that player may know.
 * They can also be sent {type: 'error', message}, or {type: 'expired'} when the game is deleted.
 *
 * A bot's seat has {bot: true} and no key, and its name decides how it plays. Bots move from the alarm,
 * so that people can follow the play and so that a restart doesn't lose their turn.
 *
 * Names can change until the game starts. room.teamNames has the names that the first seat's player has
 * given the teams, with null for a team that has none. It's missing until one is named.
 *
 * After a round, the next dealer deals once everyone is ready or a countdown ends. room.deal has who has
 * said that they're ready and when the countdown ends, or is null at other times.
 *
 * Messages are handled one at a time. Storage is synchronous, so as long as nothing here awaits
 * between loading the room and saving it, simultaneous moves can't overwrite each other.
 */
export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // Tests make these shorter. A closed connection is noticed at once, but one that is lost only
    // goes quiet, and a browser may slow a background tab's pings to one a minute.
    this.closedMs = env.CLOSED_MS ?? 30 * SECOND;
    this.silentMs = env.SILENT_MS ?? 90 * SECOND;
    this.expireMs = env.EXPIRE_MS ?? 30 * DAY;
    this.botMs = env.BOT_MS ?? 1.2 * SECOND;
    this.readyMs = env.READY_MS ?? 10 * SECOND;
    // Answers pings without waking the game up, and notes when each connection last sent one
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /** Creates the game with its creator in the first seat. Returns {taken} or {error} if it can't. */
  create(key, name) {
    if (this.#load()) return {taken: true};
    const room = {players: [null, null, null, null], game: null};
    try {
      this.#sit(room, key, {name, seat: 0});
    } catch (error) {
      if (error instanceof IllegalAction) return {error: error.message};
      throw error;
    }
    this.#save(room);
    return {};
  }

  /** Creates the game with every seat empty. Returns {taken} if it can't. */
  createEmpty() {
    if (this.#load()) return {taken: true};
    this.#save({players: [null, null, null, null], game: null});
    return {};
  }

  /** The code of the game that follows this one, or null if nobody has asked for it yet. Returns {error} if this player can't ask. */
  finished(key) {
    const room = this.#load();
    if (!room) return {error: 'There is no game with that code!'};
    if (!room.players.some(player => player?.key && player.key === key)) return {error: "You don't have a seat in this game!"};
    if (room.game?.phase !== GAME_OVER) return {error: "The game isn't over!"};
    return {next: room.next ?? null};
  }

  /** Sets the code of the game that follows, unless it has changed from previous. Returns the one to use. */
  setNext(code, previous) {
    const room = this.#load();
    if (!room || (room.next ?? null) !== previous) return room?.next ?? code;
    room.next = code;
    this.#save(room);
    return code;
  }

  exists() {
    return this.#load() !== undefined;
  }

  /** Connects a browser. The Worker has checked that it has a player key. */
  fetch(request) {
    const room = this.#load();
    if (!room) return Response.json({error: 'There is no game with that code!'}, {status: 404});
    const key = playerKey(request);
    const {0: client, 1: server} = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [key]);
    server.serializeAttachment({key, since: Date.now()});

    // Opening the game again is how a player who left or dropped out comes back
    const player = room.players.find(player => player?.key === key);
    if (player) Object.assign(player, {left: false, closedAt: null});
    this.#save(room);
    this.#broadcast(room);
    return new Response(null, {status: 101, webSocket: client});
  }

  webSocketMessage(socket, text) {
    const room = this.#load();
    if (!room) return expire(socket);
    try {
      const {key} = socket.deserializeAttachment();
      const message = parseMessage(text);
      this.#handle(room, key, message);
      // Someone who left in one tab but carries on in another hasn't left
      const player = room.players.find(player => player?.key === key);
      if (player && message.type !== 'leave') player.left = false;
    } catch (error) {
      if (!(error instanceof IllegalAction)) throw error;
      return send(socket, {type: 'error', message: error.message});
    }
    this.#save(room);
    this.#broadcast(room);
  }

  webSocketClose(socket) {
    socket.close();
    this.#disconnected(socket);
  }

  webSocketError(socket) {
    this.#disconnected(socket);
  }

  /** Runs when it's a bot's turn, when the countdown to the next deal ends, when someone may have gone away, or when the game has been unused for long enough. */
  async alarm() {
    const room = this.#load();
    if (!room) return;
    if (Date.now() >= room.usedAt + this.expireMs) {
      for (const socket of this.ctx.getWebSockets()) expire(socket);
      await this.ctx.storage.deleteAll();
      return;
    }
    // Restarts drop connections without telling us, so start those players' countdowns here
    for (const player of room.players) {
      if (player && !player.bot && !player.closedAt && this.#sockets(player.key).length === 0) player.closedAt = Date.now();
    }
    if (room.botAt && Date.now() >= room.botAt) {
      playBot(room);
      room.botAt = null;
    }
    this.#save(room, {used: false});
    this.#broadcast(room);
  }

  #handle(room, key, message) {
    switch (message.type) {
      case 'sit': return this.#sit(room, key, message);
      case 'rename': return this.#rename(room, key, message);
      case 'renameTeam': return this.#renameTeam(room, key, message);
      case 'leave': return this.#leave(room, key);
      case 'addBot': return this.#addBot(room, key, message);
      case 'removeBot': return this.#removeBot(room, key, message);
      case 'start': return this.#start(room, key);
      case 'move': {
        const seat = seatOf(room, key);
        return changeGame(room, game => game.applyAction(seat, message.action, message.value));
      }
      case 'ready': {
        const seat = seatOf(room, key);
        if (!room.deal) throw new IllegalAction("The round isn't over!");
        room.deal.ready[seat] = true;
        return;
      }
      case 'next': {
        const seat = seatOf(room, key);
        return changeGame(room, game => {
          game.startNextRound();
          if (seat !== game.dealer) throw new IllegalAction("It's not your turn to deal!");
          if (!canDeal(room, seat)) throw new IllegalAction('Not everyone is ready yet!');
        });
      }
      default:
        throw new IllegalAction('Invalid message!');
    }
  }

  /** Takes a seat that is empty, a bot's, or whose player is away. In the lobby, this also moves a player. */
  #sit(room, key, {name, seat}) {
    name = cleanPlayerName(name);
    if (!isSeat(seat)) throw new IllegalAction('Please choose a seat!');
    const current = room.players.findIndex(player => player?.key === key);
    const holder = room.players[seat];
    if (room.game && current !== -1) throw new IllegalAction('You already have a seat in this game!');
    if (holder && seat !== current && !holder.bot && !this.#isAway(holder)) throw new IllegalAction('That seat is taken!');
    checkNameIsFree(room, name, [seat, current]);
    // Replacing the player means that the previous one's key stops working
    if (current !== -1) room.players[current] = null;
    fillSeat(room, seat, {key, name, left: false, closedAt: null});
  }

  /** Changes a seated player's name in the lobby. */
  #rename(room, key, {name}) {
    const seat = seatOf(room, key);
    if (room.game) throw new IllegalAction('The game has already started!');
    name = cleanPlayerName(name);
    checkNameIsFree(room, name, [seat]);
    room.players[seat].name = name;
  }

  /** Names a team in the lobby, or goes back to its usual name if the new one is blank. Only the player in the first seat can do this. */
  #renameTeam(room, key, {team, name}) {
    const seat = seatOf(room, key);
    if (room.game) throw new IllegalAction('The game has already started!');
    if (seat !== 0) throw new IllegalAction('Only the player in seat 1 can name the teams!');
    if (team !== 0 && team !== 1) throw new IllegalAction('Please choose a team!');
    const teamNames = room.teamNames ?? [null, null];
    let chosen = typeof name === 'string' && name.trim() === '' ? null : cleanName(name);
    // The pop-up starts with the usual name in it, so saving that isn't choosing a name
    if (chosen === TEAMS[team]) chosen = null;
    const other = teamNames[1 - team] ?? TEAMS[1 - team];
    if ((chosen ?? TEAMS[team]).toLowerCase() === other.toLowerCase()) {
      throw new IllegalAction(`The other team is already called ${other}!`);
    }
    room.teamNames = teamNames.with(team, chosen);
  }

  /** Puts the bot with this name in a seat that is empty or whose player is away. Only someone in the game can do this. */
  #addBot(room, key, {seat, name}) {
    seatOf(room, key);
    if (!isSeat(seat)) throw new IllegalAction('Please choose a seat!');
    const holder = room.players[seat];
    if (holder && (holder.bot || holder.key === key || !this.#isAway(holder))) throw new IllegalAction('That seat is taken!');
    if (!BOT_NAMES.includes(name)) throw new IllegalAction('Please choose a bot!');
    checkNameIsFree(room, name, [seat]);
    fillSeat(room, seat, {bot: true, name});
  }

  /** Empties a bot's seat in the lobby. Once the game has started, someone has to take over instead. */
  #removeBot(room, key, {seat}) {
    seatOf(room, key);
    if (room.game) throw new IllegalAction('The game has already started!');
    if (!isSeat(seat) || !room.players[seat]?.bot) throw new IllegalAction("There isn't a bot in that seat!");
    room.players[seat] = null;
  }

  /** Gives up a seat. Once the game has started, the player can return until someone takes it. */
  #leave(room, key) {
    const seat = seatOf(room, key);
    if (room.game) room.players[seat].left = true;
    else room.players[seat] = null;
  }

  #start(room, key) {
    if (room.game) throw new IllegalAction('The game has already started!');
    seatOf(room, key);
    if (room.players.includes(null)) throw new IllegalAction('All four seats must be taken first!');
    room.game = new Game(room.players.map(player => player.name), room.teamNames).save();
  }

  #disconnected(socket) {
    const room = this.#load();
    const key = socket.deserializeAttachment()?.key;
    const player = room?.players.find(player => player?.key === key);
    if (!player) return;
    // Another tab keeps the seat. One that has been quiet may be a lost connection that nobody has noticed, so
    // it only counts if it leaves them at least as long to come back as closing this one does
    const others = this.#sockets(key).filter(other => other !== socket);
    if (others.some(other => this.#heardAt(other) + this.silentMs >= Date.now() + this.closedMs)) return;
    player.closedAt = Date.now();
    this.#save(room, {used: false});
    this.#broadcast(room);
  }

  #load() {
    return this.ctx.storage.kv.get('room');
  }

  #save(room, {used = true} = {}) {
    // Read only once. If a countdown ended between two readings, neither would act on it, and the game would wait
    const now = Date.now();
    if (used) room.usedAt = now;
    this.#updateDeal(room, now);
    this.#scheduleBot(room, now);
    this.ctx.storage.kv.put('room', room);
    const times = room.players.filter(player => player && !player.bot).map(player => this.#awayAt(player)).filter(time => time > now);
    if (room.botAt) times.push(room.botAt);
    if (room.deal && room.deal.endsAt > now) times.push(room.deal.endsAt);
    // This isn't awaited, but replies are held back until it has been stored
    this.ctx.storage.setAlarm(Math.min(...times, room.usedAt + this.expireMs));
  }

  /** Starts the countdown when a round ends, and deals for a bot as soon as it can. */
  #updateDeal(room, now) {
    const game = room.game && Game.load(room.game);
    if (game?.phase !== ROUND_OVER) {
      room.deal = null;
      return;
    }
    room.deal ??= {ready: [false, false, false, false], endsAt: now + this.readyMs};
    const dealer = game.nextDealer();
    if (!room.players[dealer].bot || !canDeal(room, dealer, now)) return;
    changeGame(room, game => game.startNextRound());
    room.deal = null;
  }

  /** Decides when the next bot moves, keeping the time if a bot is already about to. */
  #scheduleBot(room, now) {
    const game = room.game && Game.load(room.game);
    if (!game || botToMove(room, game) === undefined) {
      room.botAt = null;
      return;
    }
    // A finished trick stays on the table until the next card, so leave longer to look at it
    room.botAt ??= now + this.botMs * (game.showingLastTrick() ? 2 : 1);
  }

  #sockets(key) {
    return this.ctx.getWebSockets(key).filter(socket => socket.readyState === WebSocket.OPEN);
  }

  /** When a connection last showed that it was still there. */
  #heardAt(socket) {
    return this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? socket.deserializeAttachment().since;
  }

  /** When a player will count as away, if nothing more is heard from them. */
  #awayAt(player) {
    if (player.left) return 0;
    const times = this.#sockets(player.key).map(socket => this.#heardAt(socket) + this.silentMs);
    if (player.closedAt || times.length === 0) times.push((player.closedAt ?? Date.now()) + this.closedMs);
    return Math.max(...times);
  }

  /** Whether someone else may take this player's seat. Until they do, the player can come back. */
  #isAway(player) {
    return !player.bot && Date.now() >= this.#awayAt(player);
  }

  #broadcast(room) {
    const seats = room.players.map(player => player && {name: player.name, away: this.#isAway(player), bot: player.bot === true});
    const game = room.game && Game.load(room.game);
    // The time that is left is sent, not when it ends, since the browser's clock can be wrong
    const deal = room.deal && {
      ready: room.players.map((player, seat) => isReady(room, seat)),
      allowed: canDeal(room, game.nextDealer()),
      ms_left: Math.max(0, room.deal.endsAt - Date.now()),
    };
    for (const socket of this.ctx.getWebSockets()) {
      const {key} = socket.deserializeAttachment() ?? {};
      const seat = room.players.findIndex(player => player?.key === key);
      send(socket, {
        type: 'state',
        started: game !== null,
        you: seat === -1 ? null : seat,
        seats,
        bots: BOT_NAMES,
        teams: TEAMS.map((name, team) => room.teamNames?.[team] ?? name),
        game: game && seat !== -1 ? game.viewFor(seat) : null,
        deal: seat !== -1 ? deal : null,
      });
    }
  }
}

function send(socket, message) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function expire(socket) {
  // Browsers can be slow to notice the close, so tell them first
  send(socket, {type: 'expired'});
  socket.close(4004, 'This game has expired');
}

function parseMessage(text) {
  if (typeof text === 'string' && text.length <= MAX_MESSAGE_LENGTH) {
    try {
      const message = JSON.parse(text);
      if (message !== null && typeof message === 'object') return message;
    } catch {
      // Falls through to the error below
    }
  }
  throw new IllegalAction('Invalid message!');
}

function cleanName(name) {
  const clean = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  // \p{C} is control characters and other invisible ones
  if (clean === '' || [...clean].length > MAX_NAME_LENGTH || /\p{C}/u.test(clean)) {
    throw new IllegalAction(`Please enter a name of up to ${MAX_NAME_LENGTH} characters!`);
  }
  return clean;
}

function cleanPlayerName(name) {
  const clean = cleanName(name);
  // Otherwise that bot couldn't be added
  if (BOT_NAMES.some(bot => bot.toLowerCase() === clean.toLowerCase())) throw new IllegalAction('That name is only for bots!');
  return clean;
}

/** Checks that nobody has this name, apart from in the seats to ignore. */
function checkNameIsFree(room, name, ignore) {
  const sameName = player => player.name.toLowerCase() === name.toLowerCase();
  if (room.players.some((player, seat) => player && !ignore.includes(seat) && sameName(player))) {
    throw new IllegalAction(`Someone in this game is already called ${name}!`);
  }
}

const isSeat = seat => [0, 1, 2, 3].includes(seat);

function seatOf(room, key) {
  const seat = room.players.findIndex(player => player?.key === key);
  if (seat === -1) throw new IllegalAction("You don't have a seat in this game!");
  return seat;
}

/** Gives a seat to a new player, who carries on from where the last one left off. */
function fillSeat(room, seat, player) {
  room.players[seat] = player;
  if (room.game) room.game.names[seat] = player.name;
  if (room.deal) room.deal.ready[seat] = false;
}

/** Whether a player is ready for the next deal. Bots always are. */
function isReady(room, seat) {
  return room.players[seat].bot === true || room.deal.ready[seat];
}

/** Whether the next dealer can deal, because everyone else is ready or the countdown has ended. */
function canDeal(room, dealer, now = Date.now()) {
  return now >= room.deal.endsAt || room.players.every((player, seat) => seat === dealer || isReady(room, seat));
}

/** The seat of a bot that can move now, or undefined. */
function botToMove(room, game) {
  return game.waitingOn().find(seat => room.players[seat].bot);
}

/** Makes one move for a bot, if one can move. */
function playBot(room) {
  changeGame(room, game => {
    const seat = botToMove(room, game);
    if (seat === undefined) return;
    game.applyAction(seat, game.phase, chooseMove(room.players[seat].name, game.viewFor(seat), game.playedCards()));
  });
}

function changeGame(room, change) {
  if (!room.game) throw new IllegalAction("The game hasn't started yet!");
  const game = Game.load(room.game);
  change(game);
  room.game = game.save();
}
