// Shows the lobby, the seats or the card table, depending on the page address and what the server
// says about the game.

import {celebrate, planCelebration} from './celebrate.js';
import {connect} from './connection.js';
import {setUpInvite} from './invite.js';
import {botButton, drawGame, el} from './table.js';

const byId = id => document.getElementById(id);
const errorLine = byId('error');
const address = new URLSearchParams(location.search);
const code = address.get('game')?.trim().toUpperCase();
const demo = code ? null : address.get('celebrate'); // See demo.js

let sendMessage = null;
let state = null;
let drawn = '';
let lastSent = null;
let waiting = false;
let leaving = false;
let endShown = false;
let renaming = null; // What the pop-up renames: 'player', or a team's number
let botSeat = null; // The seat that the pop-up adds a bot to

function show(section) {
  for (const id of ['lobby', 'seating', 'game']) byId(id).hidden = id !== section;
  // The history belongs to a game that this player is no longer in
  if (section !== 'game') byId('history').close();
  if (section !== 'seating') {
    byId('rename').close();
    byId('invite').close();
  }
  if (section === 'lobby') byId('bots').close();
}

function showError(text) {
  errorLine.textContent = text;
  delete errorLine.dataset.offline;
}

function openGame(newCode) {
  location.assign('/?game=' + encodeURIComponent(newCode));
}

/** Remembers a player's name for the next game, until this tab is closed. */
function rememberName(name) {
  try {
    sessionStorage.setItem('buck-name', name);
  } catch {
    // Storage is turned off, so they'll have to type it again
  }
}

function rememberedName() {
  try {
    return sessionStorage.getItem('buck-name') ?? '';
  } catch {
    return '';
  }
}

/** Sends one message at a time, so that a double click doesn't count twice. */
function send(message) {
  if (waiting) return;
  showError('');
  if (sendMessage(message)) {
    lastSent = message.type;
    waiting = true;
  } else {
    showError("You're not connected. Please try again in a moment.");
    errorLine.dataset.offline = 'true';
  }
}

function receive(message) {
  waiting = false;
  if (message.type === 'error') {
    // The next round starting first isn't a mistake
    if (!['ready', 'next'].includes(lastSent)) showError(message.message);
    leaving = false;
    return;
  }
  if (leaving) return location.assign('/');
  if (state?.started && state.you !== null && message.you === null) showError('Your seat has been taken over. You can take over from a bot, or from a player who is away.');
  state = message;
  draw();
}

function draw() {
  const json = JSON.stringify(state);
  if (json === drawn) return;
  drawn = json;
  const focused = document.activeElement?.dataset?.value;
  const playing = state.game !== null;
  if (playing) drawGame(state, send, chooseBot);
  else drawSeating();
  updateBots();
  show(playing ? 'game' : 'seating');
  // Only once, so that it stays closed after someone closes it
  if (playing && state.game.winning_team !== null && !endShown) {
    endShown = true;
    if (!byId('history').open) byId('history').showModal();
    celebrate(planCelebration(state.game));
  }
  document.title = (state.game?.moves.length ? 'Your turn: ' : '') + 'Buck game ' + code;
  // Drawing replaces the buttons, so put keyboard users back where they were
  if (focused) document.querySelector(`section:not([hidden]) [data-value="${focused}"]:not(:disabled)`)?.focus();
}

function drawSeating() {
  const {started, you, seats, teams} = state;
  const full = !seats.includes(null);
  const open = seats.some(seat => seat?.away || seat?.bot);
  if (!started) {
    byId('seating-help').textContent = 'Choose a seat on the same team as your partner. Partners sit across from each other, and turns go in seat order.';
    byId('seating-note').textContent = full ? '' : 'The game can start once all four seats are taken. You can fill empty seats with bots.';
  } else {
    byId('seating-help').textContent = open
      ? "This game has started, but you can take over from a bot, or from a player who is away. You'll get their hand, and carry on where they left off."
      : "This game has started and all four players are here. If someone drops out, you'll be able to take their seat.";
    byId('seating-note').textContent = 'Were you playing? Open this page in the browser you joined with to go straight back to your seat.';
  }
  byId('open-invite').hidden = started;
  if (started) byId('invite').close();
  byId('name-field').hidden = you !== null || (started && !open);
  // Browsers won't submit a form with an empty required field, even a hidden one, unless it's disabled
  byId('sit').elements.name.disabled = byId('name-field').hidden;
  // Someone who leaves their seat keeps the name they had in it
  if (you !== null) byId('sit').elements.name.value = seats[you].name;
  if (you === null || (renaming !== 'player' && you !== 0)) byId('rename').close();
  byId('seated-actions').hidden = you === null;
  byId('start').disabled = !full;
  byId('to-lobby').hidden = you !== null;

  byId('teams').replaceChildren(...teams.map((name, team) => {
    const node = el('section', 'team');
    const heading = el('h2', '', name);
    heading.id = `team-${team}`;
    if (you !== null && you % 2 === team) heading.append(' ', el('small', '', 'Your team'));
    const header = el('header');
    header.append(heading);
    if (you === 0 && !started) header.append(renameButton(team, 'Rename', `Rename ${name}`));
    const list = el('ul', 'seats');
    list.setAttribute('aria-labelledby', heading.id);
    list.append(...[team, team + 2].map(seat => seatRow(seat, name)));
    node.append(header, list);
    return node;
  }));
}

function seatRow(seat, team) {
  const {started, you, seats} = state;
  const player = seats[seat];
  const open = !player || player.away || player.bot;
  const row = el('li', seat === you ? 'you' : '');
  const label = el('div', 'who');
  label.append(el('small', '', `Seat ${seat + 1}`));
  label.append(el('span', player ? 'name' : 'name empty', player ? player.name + (seat === you ? ' (you)' : '') : 'Empty'));
  if (player?.away) label.append(el('small', '', 'Away'));
  row.append(label);
  const buttons = el('div', 'row');
  if (open && seat !== you) {
    const button = el('button', 'quiet', started ? 'Take over' : 'Sit here');
    button.dataset.value = `seat-${seat}`;
    button.value = seat;
    button.setAttribute('aria-label', (started ? `Take over from ${player.name}, seat ${seat + 1}` : `Sit here, seat ${seat + 1}`) + `, ${team}`);
    buttons.append(button);
  }
  if (seat === you && !started) buttons.append(renameButton('player', 'Change name', 'Change your name'));
  // People who aren't in the game can't change its bots
  if (you !== null && !started && open && seat !== you) {
    buttons.append(player?.bot
      ? botButton(seat, 'Remove', `Remove ${player.name}, seat ${seat + 1}, ${team}`, () => send({type: 'removeBot', seat}))
      : botButton(seat, 'Add bot', `Add a bot, seat ${seat + 1}, ${team}`, () => chooseBot(seat)));
  }
  row.append(buttons);
  return row;
}

/** Opens the pop-up for choosing which bot to add to a seat. */
function chooseBot(seat) {
  botSeat = seat;
  byId('bot-list').replaceChildren(...state.bots.map(name => {
    const button = el('button', '', name);
    button.type = 'button';
    button.value = name;
    button.addEventListener('click', () => {
      if (waiting) return;
      // Closed first, since errors are shown on the page behind it
      byId('bots').close();
      send({type: 'addBot', seat, name});
    });
    return button;
  }));
  updateBots();
  byId('bots').showModal();
}

/** Turns off the bots that are already playing, and closes the pop-up if the seat no longer needs one. */
function updateBots() {
  const {you, seats, game} = state;
  const player = seats[botSeat];
  if (you === null || (player && !player.away) || game?.phase === 'game_over') byId('bots').close();
  for (const button of byId('bot-list').children) button.disabled = seats.some(seat => seat?.name === button.value);
}

/** A button that opens the pop-up for changing the player's own name or a team's. */
function renameButton(what, text, label) {
  const button = el('button', 'quiet', text);
  button.type = 'button';
  button.dataset.value = `rename-${what}`;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', () => {
    const own = what === 'player';
    const input = byId('rename-form').elements.name;
    renaming = what;
    byId('rename-title').textContent = label;
    byId('rename-help').textContent = own ? '' : 'Leave this blank to go back to the usual name.';
    input.required = own;
    input.value = own ? state.seats[state.you].name : state.teams[what];
    byId('rename').showModal();
    input.focus();
    input.select();
  });
  return button;
}

byId('rename-form').addEventListener('submit', event => {
  event.preventDefault();
  if (waiting) return;
  const name = new FormData(event.target).get('name');
  // Closed first, since errors are shown on the page behind it
  byId('rename').close();
  send(renaming === 'player' ? {type: 'rename', name} : {type: 'renameTeam', team: renaming, name});
});

byId('create').addEventListener('submit', async event => {
  event.preventDefault();
  if (waiting) return;
  waiting = true;
  showError('');
  try {
    const name = new FormData(event.target).get('name');
    const response = await fetch('/api/games', {method: 'POST', body: JSON.stringify({name})});
    const result = await response.json();
    if (response.ok) return openGame(result.code);
    showError(result.error);
  } catch {
    showError("That didn't reach the server. Please try again.");
  } finally {
    waiting = false;
  }
});

byId('find').addEventListener('submit', event => {
  event.preventDefault();
  openGame(new FormData(event.target).get('game').trim());
});

byId('sit').addEventListener('submit', event => {
  event.preventDefault();
  // Pressing Enter in the name field chooses the first open seat
  if (!event.submitter) return;
  const name = state.you === null ? new FormData(event.target).get('name') : state.seats[state.you].name;
  send({type: 'sit', name, seat: Number(event.submitter.value)});
});

byId('start').addEventListener('click', () => send({type: 'start'}));
byId('stand').addEventListener('click', () => send({type: 'leave'}));
byId('leave').addEventListener('click', () => {
  if (waiting) return;
  send({type: 'leave'});
  leaving = waiting;
});

// Going back after leaving can bring up the page as it was, still trying to leave. Loading it again rejoins the game
window.addEventListener('pageshow', event => { if (event.persisted && leaving) location.reload(); });

byId('next-game').addEventListener('click', async event => {
  if (demo !== null) return location.reload();
  const button = event.currentTarget;
  // The usual place for errors is behind the pop-up
  const error = byId('next-game-error');
  button.disabled = true;
  error.textContent = '';
  try {
    const response = await fetch(`/api/games/${encodeURIComponent(code)}/next`, {method: 'POST'});
    const result = await response.json();
    if (response.ok) {
      rememberName(state.seats[state.you].name);
      return openGame(result.code);
    }
    error.textContent = result.error;
  } catch {
    error.textContent = "That didn't reach the server. Please try again.";
  } finally {
    button.disabled = false;
  }
});

const rules = byId('rules');
for (const button of document.querySelectorAll('.open-rules')) button.addEventListener('click', () => rules.showModal());
byId('open-history').addEventListener('click', () => byId('history').showModal());
for (const popup of document.querySelectorAll('.popup')) {
  popup.querySelector('.close').addEventListener('click', () => popup.close());
  // The contents fill the dialog, so a click on the dialog itself is on the backdrop around it. Selecting
  // text and letting go out there also counts as a click, so check that the press started there too
  let pressedOutside = false;
  popup.addEventListener('pointerdown', event => { pressedOutside = event.target === popup; });
  popup.addEventListener('click', event => { if (event.target === popup && pressedOutside) popup.close(); });
}

if (code) {
  byId('sit').elements.name.value = rememberedName();
  for (const element of document.querySelectorAll('.code')) element.textContent = code;
  setUpInvite(code);
  sendMessage = connect(code, {
    onMessage: receive,
    onOnline(online) {
      waiting = false;
      if (!online) {
        showError('Connection lost. Trying again...');
        errorLine.dataset.offline = 'true';
      } else if (errorLine.dataset.offline) {
        showError('');
      }
      // Reconnecting takes the seat back, so ask to leave again
      if (online && leaving) send({type: 'leave'});
    },
    onMissing() {
      // Otherwise reloading would bring back the same error
      history.replaceState(null, '', '/');
      document.title = 'Buck';
      showError(`There is no game with the code ${code}. It may have been deleted after not being used for a while.`);
      show('lobby');
    },
  });
} else {
  show('lobby');
  if (demo !== null) import('./demo.js').then(({showDemo}) => showDemo(demo));
}
