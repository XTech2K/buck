// Runs the Worker in Cloudflare's local runtime, and plays through real WebSockets.
import assert from 'node:assert/strict';
import {after, before, describe, test} from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';

import {createServer, findRoom} from './server.js';

const NAMES = ['Ann', 'Bob', 'Cy', 'Di'];
const BOTS = [null, 'Ole (bot)', 'Lena (bot)', 'Sven (bot)']; // One to add to each seat

/** Runs tests against a server of their own. The settings replace the times in room.js. */
function withServer(name, vars, define) {
  describe(name, () => {
    const context = {};
    before(async () => {
      context.server = createServer(vars);
      context.url = (await context.server.listen()).url.origin;
    });
    after(async () => {
      for (const browser of Browser.all.splice(0)) browser.close();
      await context.server.close();
    });
    define(context);
  });
}

class Browser {
  static all = [];

  constructor(context, cookie = null) {
    this.context = context;
    this.cookie = cookie;
    this.states = 0;
    Browser.all.push(this);
  }

  async request(path, {headers, ...options} = {}) {
    const response = await fetch(this.context.url + path, {
      ...options, headers: {...headers, ...(this.cookie && {Cookie: this.cookie})},
    });
    const cookie = response.headers.get('Set-Cookie');
    if (cookie) this.cookie = cookie.split(';')[0];
    return {status: response.status, body: await response.json(), headers: response.headers};
  }

  create(name) {
    return this.request('/api/games', {method: 'POST', body: JSON.stringify({name})});
  }

  async connect(code, {pings = null} = {}) {
    const {status} = await this.request(`/api/games/${code}`);
    assert.equal(status, 200);
    this.socket = new WebSocket(`${this.context.url.replace('http', 'ws')}/api/games/${code}/socket`, {headers: {Cookie: this.cookie}});
    this.error = null;
    this.socket.addEventListener('message', ({data}) => {
      if (data === 'pong') return;
      const message = JSON.parse(data);
      if (message.type === 'error') this.error = message.message;
      else if (message.type === 'expired') this.expired = true;
      else Object.assign(this, {state: message, raw: data, states: this.states + 1});
    });
    this.socket.addEventListener('close', () => { this.closed = true; });
    if (pings) this.pinger = setInterval(() => this.socket.send('ping'), pings);
    const states = this.states;
    await this.until(() => this.states > states);
    return this;
  }

  async until(check, ms = 3000) {
    const end = Date.now() + ms;
    while (!check()) {
      if (Date.now() > end) throw new Error(`Timed out waiting for ${check}`);
      await sleep(3);
    }
  }

  /** Sends a message, and waits for the new state or an error. Returns the error, if any. */
  async send(message) {
    // Replies come in order, so once this has failed there are no older updates still on their way
    this.error = null;
    this.socket.send('flush');
    await this.until(() => this.error !== null);
    this.error = null;
    const {states} = this;
    this.socket.send(typeof message === 'string' ? message : JSON.stringify(message));
    await this.until(() => this.error !== null || this.states > states);
    return this.error;
  }

  close() {
    clearInterval(this.pinger);
    this.socket?.close();
  }
}

async function lobby(context, seated = 4, options = {}) {
  const browsers = NAMES.map(() => new Browser(context));
  const {body: {code}} = await browsers[0].create('Ann');
  for (const [seat, browser] of browsers.entries()) {
    await browser.connect(code, options);
    if (seat > 0 && seat < seated) assert.equal(await browser.send({type: 'sit', name: NAMES[seat], seat}), null);
  }
  return {code, browsers};
}

async function startedGame(context, options) {
  const {code, browsers} = await lobby(context, 4, options);
  assert.equal(await browsers[2].send({type: 'start'}), null);
  await everyone(browsers, state => state.started);
  return {code, browsers};
}

const everyone = (browsers, check) => Promise.all(browsers.map(browser => browser.until(() => check(browser.state))));
const cardsIn = text => new Set(text.match(/(?<=")[9tjqka][dhcs](?=")/g));
const names = state => state.seats.map(seat => seat?.name ?? null);
const away = state => state.seats.map(seat => seat?.away ?? null);

withServer('lobby', {}, context => {
  test('creating and finding a game', async () => {
    const ann = new Browser(context);
    const {status, body, headers} = await ann.create('  Ann   Lee ');
    assert.equal(status, 200);
    assert.match(body.code, /^[CFGHJKQRWXYZ]{4}$/);
    assert.match(headers.get('Set-Cookie'), /^buck_player=[0-9a-f]{64}; .*HttpOnly; SameSite=Lax$/);
    assert.equal(headers.get('Cache-Control'), 'no-store');

    const bob = new Browser(context);
    const found = await bob.request(`/api/games/${body.code.toLowerCase()}`);
    assert.deepEqual([found.status, found.body], [200, {code: body.code}]);
    assert.notEqual(bob.cookie, ann.cookie);
    await bob.connect(body.code);
    assert.deepEqual(names(bob.state), ['Ann Lee', null, null, null]);
    assert.deepEqual([bob.state.you, bob.state.started, bob.state.game], [null, false, null]);

    // The key stays the same afterwards, and its cookie is renewed
    const {cookie} = ann;
    for (const again of [await ann.create('Ann'), await ann.request(`/api/games/${body.code}`)]) {
      assert.ok(again.headers.get('Set-Cookie').startsWith(`${cookie}; `));
      assert.match(again.headers.get('Set-Cookie'), /Max-Age=31536000/);
    }
  });

  test('games with an old, longer code can still be found', async () => {
    const {GAMES} = await context.server.getWorker().getEnv();
    const ann = new Browser(context);
    await ann.create('Ann'); // Gives this browser its player key
    await GAMES.get(GAMES.idFromName('B2M9TV')).create(ann.cookie.split('=')[1], 'Ann');
    const found = await new Browser(context).request('/api/games/b2m9tv');
    assert.deepEqual([found.status, found.body], [200, {code: 'B2M9TV'}]);
    await ann.connect('B2M9TV');
    for (const code of ['B2M9', 'KHRW2', 'KHRWOI']) {
      assert.equal((await ann.request(`/api/games/${code}`)).status, 404);
    }
  });

  test('unknown games and bad requests', async () => {
    const eve = new Browser(context);
    for (const [path, options, status] of [
      ['/api/games/ZZZZZZ', {}, 404],
      ['/api/games/nope', {}, 404],
      ['/api/games/ZZZZZZ/other', {}, 404],
      ['/api/other', {}, 404],
      ['/api/gamesX', {}, 404],
      ['/api/games', {}, 405],
      ['/api/games/ZZZZZZ', {method: 'POST'}, 405],
      ['/api/games/ZZZZZZ/socket', {}, 426],
      ['/api/games', {method: 'POST', body: 'junk'}, 400],
      ['/api/games', {method: 'POST', body: '{"name": 5}'}, 400],
      ['/api/games', {method: 'POST', body: '{"name": "Ann"}', headers: {Origin: 'https://evil.example'}}, 403],
    ]) {
      const response = await eve.request(path, options);
      assert.equal(response.status, status, `${options.method ?? 'GET'} ${path}`);
      assert.ok(response.body.error);
    }
  });

  test('pages', async () => {
    const page = await fetch(`${context.url}/?game=ABC234`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('Content-Security-Policy'), /default-src 'self'/);
    const html = await page.text();
    for (const file of ['app.js', 'buck.css']) {
      assert.ok(html.includes(file));
      assert.equal((await fetch(`${context.url}/${file}`)).status, 200);
    }
  });

  test('names and seats', async () => {
    const {browsers: [ann, bob]} = await lobby(context, 1);
    for (const [name, seat] of [['', 1], ['  ', 1], ['x'.repeat(21), 1], ['a\u202eb', 1], [null, 1], ['ann', 1], ['ole (BOT)', 1], ['Bob', 0], ['Bob', 4], ['Bob', '1'], ['Bob', undefined]]) {
      assert.ok(await bob.send({type: 'sit', name, seat}), `${name} in ${seat}`);
    }
    assert.equal(await bob.send({type: 'sit', name: 'Bob', seat: 1}), null);
    await everyone([ann, bob], state => names(state)[1] === 'Bob');
    // Moving, and then leaving
    assert.equal(await bob.send({type: 'sit', name: 'Bob', seat: 3}), null);
    assert.deepEqual([names(bob.state), bob.state.you], [['Ann', null, null, 'Bob'], 3]);
    assert.equal(await bob.send({type: 'leave'}), null);
    assert.deepEqual([names(bob.state), bob.state.you], [['Ann', null, null, null], null]);
  });

  test('changing names until the game starts', async () => {
    const {browsers} = await lobby(context, 3);
    const [ann, bob, , di] = browsers;
    assert.equal(await bob.send({type: 'rename', name: '  Bobby  Lee '}), null);
    await everyone(browsers, state => names(state)[1] === 'Bobby Lee');
    assert.equal(bob.state.you, 1);
    // Only the capitals change, so it isn't a duplicate
    assert.equal(await bob.send({type: 'rename', name: 'BOBBY LEE'}), null);
    for (const name of ['', ' ', 'x'.repeat(21), 'ann', 'Ole (bot)', null, undefined]) {
      assert.ok(await bob.send({type: 'rename', name}), String(name));
    }
    assert.equal(await di.send({type: 'rename', name: 'Di'}), "You don't have a seat in this game!");
    assert.equal(names(bob.state)[1], 'BOBBY LEE');

    assert.equal(await ann.send({type: 'addBot', seat: 3, name: 'Sven (bot)'}), null);
    assert.equal(await ann.send({type: 'start'}), null);
    assert.equal(ann.state.game.names[1], 'BOBBY LEE');
    assert.equal(await ann.send({type: 'rename', name: 'Anna'}), 'The game has already started!');
  });

  test('the first seat names the teams until the game starts', async () => {
    const {browsers} = await lobby(context, 3);
    const [ann, bob, , di] = browsers;
    assert.deepEqual(ann.state.teams, ['Team A', 'Team B']);
    assert.equal(await ann.send({type: 'renameTeam', team: 1, name: ' The  Loons '}), null);
    await everyone(browsers, state => state.teams[1] === 'The Loons');
    assert.equal(await bob.send({type: 'renameTeam', team: 1, name: 'Bobcats'}), 'Only the player in seat 1 can name the teams!');
    assert.equal(await di.send({type: 'renameTeam', team: 1, name: 'Bobcats'}), "You don't have a seat in this game!");
    for (const [team, name] of [[0, 'the loons'], [0, 'x'.repeat(21)], [0, null], [0, undefined], [2, 'Bobcats'], ['0', 'Bobcats'], [undefined, 'Bobcats']]) {
      assert.ok(await ann.send({type: 'renameTeam', team, name}), `${name} for ${team}`);
    }
    // Saving the usual name isn't choosing one
    assert.equal(await ann.send({type: 'renameTeam', team: 0, name: 'Team A'}), null);
    assert.equal(await ann.send({type: 'renameTeam', team: 1, name: 'Team B'}), null);
    assert.deepEqual(ann.state.teams, ['Team A', 'Team B']);
    // Blank goes back to the usual name, unless the other team has taken it
    assert.equal(await ann.send({type: 'renameTeam', team: 0, name: 'Walleyes'}), null);
    assert.equal(await ann.send({type: 'renameTeam', team: 1, name: 'Team A'}), null);
    assert.equal(await ann.send({type: 'renameTeam', team: 0, name: ''}), 'The other team is already called Team A!');
    assert.equal(await ann.send({type: 'renameTeam', team: 1, name: ' '}), null);
    assert.equal(await ann.send({type: 'renameTeam', team: 1, name: 'Team B'}), null);
    assert.deepEqual(ann.state.teams, ['Walleyes', 'Team B']);

    assert.equal(await ann.send({type: 'addBot', seat: 3, name: 'Sven (bot)'}), null);
    assert.equal(await ann.send({type: 'start'}), null);
    assert.deepEqual(ann.state.game.team_names, ['Walleyes', null]);
    assert.equal(await ann.send({type: 'renameTeam', team: 0, name: 'Bobcats'}), 'The game has already started!');
  });

  test('two players taking one seat at once', async () => {
    const {browsers: [, bob, cy]} = await lobby(context, 1);
    const errors = await Promise.all([bob.send({type: 'sit', name: 'Bob', seat: 1}), cy.send({type: 'sit', name: 'Cy', seat: 1})]);
    await sleep(50);
    assert.equal([bob, cy].filter(browser => browser.error === 'That seat is taken!').length, 1, String(errors));
    assert.equal([bob, cy].filter(browser => browser.state.you === 1).length, 1);
  });

  test('starting needs four seated players', async () => {
    const {code, browsers} = await lobby(context, 3);
    assert.ok(await browsers[0].send({type: 'start'}));
    assert.ok(await browsers[0].send({type: 'move', action: 'bidding', value: '3'}));
    await browsers[3].send({type: 'sit', name: 'Di', seat: 3});
    const eve = await new Browser(context).connect(code);
    assert.ok(await eve.send({type: 'start'}));
    assert.equal(await browsers[3].send({type: 'start'}), null);
    assert.deepEqual(browsers[3].state.game.names, NAMES);
    assert.ok(await browsers[0].send({type: 'start'}));
  });

  test('junk messages', async () => {
    const {browsers: [ann]} = await lobby(context, 1);
    for (const junk of ['', 'x', 'null', '5', '[]', '{}', '{"type": "constructor"}', `{"type": "leave", "x": "${'x'.repeat(2000)}"}`]) {
      assert.equal(await ann.send(junk), 'Invalid message!', junk.slice(0, 40));
    }
    assert.equal(ann.state.you, 0);
  });
});

withServer('playing', {}, context => {
  test("each player only gets their own hand, and strangers get none", async () => {
    const {code, browsers} = await startedGame(context);
    const eve = await new Browser(context).connect(code);
    const all = browsers.flatMap(browser => browser.state.game.hand);
    assert.equal(new Set(all).size, 24);
    for (const browser of browsers) {
      assert.deepEqual(cardsIn(browser.raw), new Set(browser.state.game.hand));
      assert.equal(browser.state.game.hand.length, 6);
    }
    assert.deepEqual([eve.state.game, cardsIn(eve.raw).size, names(eve.state)], [null, 0, NAMES]);
    for (const {raw} of [...browsers, eve]) {
      for (const {cookie} of browsers) assert.ok(!raw.includes(cookie.split('=')[1]));
    }
    for (const message of [{type: 'move', action: 'bidding', value: '3'}, {type: 'next'}, {type: 'leave'}]) {
      assert.equal(await eve.send(message), "You don't have a seat in this game!");
    }
  });

  test('two whole rounds', async () => {
    const {browsers} = await startedGame(context);
    for (let round = 0; round < 2; round++) {
      for (;;) {
        const {game} = browsers[0].state;
        if (game.waiting_on.length === 0) break;
        const [seat] = game.waiting_on;
        const other = [0, 1, 2, 3].find(p => !game.waiting_on.includes(p));
        assert.deepEqual(browsers[other].state.game.moves, []);
        assert.ok(await browsers[other].send({type: 'move', action: game.phase, value: 'pass'}));
        const before = browsers.map(browser => browser.states);
        const {moves} = browsers[seat].state.game;
        assert.equal(await browsers[seat].send({type: 'move', action: game.phase, value: moves[0]}), null);
        await Promise.all(browsers.map((browser, i) => browser.until(() => browser.states > before[i])));
      }
      assert.equal(browsers[0].state.game.phase, 'round_over');
      assert.deepEqual(new Set(browsers.map(browser => String(browser.state.game.scores))).size, 1);
      if (round === 0) {
        assert.equal(browsers[3].state.game.next_dealer, 1);
        assert.equal(await browsers[3].send({type: 'next'}), "It's not your turn to deal!");
        // The dealer has to wait until all the others are ready
        for (const seat of [0, 2, 3]) {
          assert.equal(await browsers[1].send({type: 'next'}), 'Not everyone is ready yet!');
          assert.equal(await browsers[seat].send({type: 'ready'}), null);
        }
        await everyone(browsers, state => state.deal.allowed);
        assert.deepEqual(browsers[1].state.deal.ready, [true, false, true, true]);
        assert.equal(await browsers[1].send({type: 'next'}), null);
        for (const type of ['next', 'ready']) assert.equal(await browsers[1].send({type}), "The round isn't over!");
        assert.equal(browsers[1].state.deal, null);
        await everyone(browsers, state => state.game.phase === 'bidding' && state.game.dealer === 1);
      }
    }
  });

  test('both opponents answering at once', async () => {
    const {browsers} = await startedGame(context);
    for (const [seat, value] of [[1, '4'], [2, 'pass'], [3, 'pass'], [0, 'pass']]) {
      assert.equal(await browsers[seat].send({type: 'move', action: 'bidding', value}), null);
    }
    assert.equal(await browsers[1].send({type: 'move', action: 'trump', value: 'h'}), null);
    const fold = {type: 'move', action: 'going_along', value: 'n'};
    await Promise.all([browsers[0].send(fold), browsers[2].send(fold)]);
    await everyone(browsers, state => state.game.phase === 'round_over');
    assert.deepEqual(browsers[1].state.game.scores, [0, 4]);
  });
});

withServer('after the game', {CLOSED_MS: 250}, context => {
  const next = (browser, code) => browser.request(`/api/games/${code}/next`, {method: 'POST'});

  /** Bob and Di bid 24 every round and the others fold, so they win in three rounds. */
  async function finishedGame() {
    const {code, browsers} = await startedGame(context, {pings: 100});
    const act = async (seat, message) => {
      assert.equal(await browsers[seat].send(message), null);
      const seen = JSON.stringify(browsers[seat].state.game.waiting_on) + browsers[seat].state.game.phase;
      await everyone(browsers, state => JSON.stringify(state.game.waiting_on) + state.game.phase === seen);
    };
    while (browsers[0].state.game.phase !== 'game_over') {
      const {phase, waiting_on: [seat], next_dealer: dealer} = browsers[0].state.game;
      if (phase === 'round_over') {
        for (const other of [0, 1, 2, 3]) if (other !== dealer) await act(other, {type: 'ready'});
        await act(dealer, {type: 'next'});
        continue;
      }
      const {moves} = browsers[seat].state.game;
      const bid = seat % 2 === 1 && moves.includes('24') ? '24' : moves.includes('pass') ? 'pass' : '3';
      await act(seat, {type: 'move', action: phase, value: {bidding: bid, trump: 'h', going_along: 'n'}[phase]});
    }
    return {code, browsers};
  }

  test('players who ask for a new game all get the same one, with empty seats', async () => {
    const {code, browsers} = await finishedGame();
    const [ann, bob, cy, di] = browsers;
    assert.equal(ann.state.game.winning_team, 1);
    await di.send({type: 'leave'});
    await ann.until(() => away(ann.state)[3]);
    await ann.send({type: 'addBot', seat: 3, name: 'Sven (bot)'});
    const [first, second] = await Promise.all([next(ann, code), next(bob, code)]);
    assert.deepEqual([first.status, second.status], [200, 200]);
    assert.notEqual(first.body.code, code);
    assert.deepEqual(second.body, first.body);
    assert.deepEqual((await next(cy, code)).body, first.body);
    // Di's seat was given away
    assert.equal((await next(di, code)).status, 400);

    for (const browser of [ann, bob]) {
      browser.close();
      await browser.connect(first.body.code, {pings: 100});
    }
    assert.deepEqual([names(ann.state), ann.state.you, ann.state.started], [[null, null, null, null], null, false]);
    // Anyone can take any seat, and start once they're full
    assert.equal(await bob.send({type: 'sit', name: 'Bob', seat: 0}), null);
    assert.equal(await ann.send({type: 'sit', name: 'Ann', seat: 1}), null);
    for (const seat of [2, 3]) assert.equal(await ann.send({type: 'addBot', seat, name: BOTS[seat]}), null);
    assert.equal(await ann.send({type: 'start'}), null);
    assert.deepEqual([ann.state.you, ann.state.game.scores], [1, [0, 0]]);
  });

  test('only players in a finished game can', async () => {
    const {code, browsers: [ann]} = await startedGame(context);
    const early = await next(ann, code);
    assert.deepEqual([early.status, early.body.error], [400, "The game isn't over!"]);
    const eve = await next(new Browser(context), code);
    assert.deepEqual([eve.status, eve.body.error], [400, "You don't have a seat in this game!"]);
    assert.equal((await ann.request(`/api/games/${code}/next`)).status, 405);
    assert.equal((await next(ann, 'nope')).status, 404);
  });
});

// Short times, so that the tests don't take minutes
withServer('dropping out', {CLOSED_MS: 250, SILENT_MS: 600}, context => {
  const PINGS = {pings: 100};

  test('a player who disconnects is away after a while, and can come back', async () => {
    const {code, browsers} = await startedGame(context, PINGS);
    const [ann, bob] = browsers;
    const {hand} = bob.state.game;
    bob.close();
    await sleep(100);
    assert.deepEqual(away(ann.state), [false, false, false, false]);
    await ann.until(() => away(ann.state)[1]);
    await bob.connect(code, PINGS);
    assert.deepEqual([bob.state.you, bob.state.game.hand], [1, hand]);
    await everyone(browsers, state => !away(state).includes(true));
    // Everyone who is still here stays, even when nothing happens for a while
    await sleep(900);
    assert.deepEqual(away(ann.state), [false, false, false, false]);
  });

  test('a connection that goes quiet is noticed', async () => {
    const {browsers: [ann, bob]} = await startedGame(context, PINGS);
    clearInterval(bob.pinger);
    await ann.until(() => away(ann.state)[1]);
    assert.deepEqual(away(ann.state), [false, true, false, false]);
  });

  test('a second tab keeps the seat', async () => {
    const {code, browsers: [ann, bob]} = await startedGame(context, PINGS);
    const tab = await new Browser(context, bob.cookie).connect(code, PINGS);
    bob.close();
    await sleep(500);
    assert.deepEqual(away(ann.state), [false, false, false, false]);
    assert.equal(tab.state.you, 1);
  });

  test('a lost connection that is still open does not cut short the time to come back', async () => {
    const {code, browsers: [ann, bob]} = await startedGame(context, PINGS);
    clearInterval(bob.pinger);
    const tab = await new Browser(context, bob.cookie).connect(code, PINGS);
    await sleep(700);
    tab.close();
    await tab.until(() => tab.closed);
    const eve = await new Browser(context).connect(code, PINGS);
    assert.equal(await eve.send({type: 'sit', name: 'Eve', seat: 1}), 'That seat is taken!');
    await ann.until(() => away(ann.state)[1]);
    assert.equal(await eve.send({type: 'sit', name: 'Eve', seat: 1}), null);
  });

  test('leaving in one tab and playing on in another', async () => {
    const {code, browsers: [ann, bob]} = await startedGame(context, PINGS);
    const tab = await new Browser(context, bob.cookie).connect(code, PINGS);
    assert.equal(await bob.send({type: 'leave'}), null);
    await ann.until(() => away(ann.state)[1]);
    assert.equal(await tab.send({type: 'move', action: 'bidding', value: '3'}), null);
    await ann.until(() => !away(ann.state)[1]);
    assert.ok(await ann.send({type: 'addBot', seat: 1, name: 'Ole (bot)'}));
  });

  test('leaving opens the seat at once, until the player returns', async () => {
    const {code, browsers: [ann, bob]} = await startedGame(context, PINGS);
    assert.equal(await bob.send({type: 'leave'}), null);
    await ann.until(() => away(ann.state)[1]);
    bob.close();
    await bob.connect(code, PINGS);
    await ann.until(() => !away(ann.state)[1]);
  });

  test('someone else can take over', async () => {
    const {code, browsers} = await startedGame(context, PINGS);
    const [ann, bob] = browsers;
    const {hand} = bob.state.game;
    const eve = await new Browser(context).connect(code, PINGS);
    const sit = {type: 'sit', name: 'Eve', seat: 1};
    assert.equal(await eve.send(sit), 'That seat is taken!');
    await bob.send({type: 'leave'});
    assert.equal(await ann.send(sit), 'You already have a seat in this game!');
    assert.ok(await eve.send({...sit, name: 'Ann'}));
    assert.equal(await eve.send(sit), null);
    assert.deepEqual([eve.state.you, eve.state.game.hand, eve.state.game.names], [1, hand, ['Ann', 'Eve', 'Cy', 'Di']]);
    // Bob is out, and can't see or play the hand any more
    await bob.until(() => bob.state.you === null);
    assert.deepEqual([bob.state.game, cardsIn(bob.raw).size], [null, 0]);
    const bid = {type: 'move', action: 'bidding', value: '3'};
    assert.ok(await bob.send(bid));
    assert.equal(await eve.send(bid), null);
  });

  test('an abandoned seat in the lobby can be taken', async () => {
    const {code, browsers: [ann, bob]} = await lobby(context, 4, PINGS);
    bob.close();
    await ann.until(() => away(ann.state)[1]);
    const eve = await new Browser(context).connect(code, PINGS);
    assert.equal(await eve.send({type: 'sit', name: 'Eve', seat: 1}), null);
    assert.deepEqual(names(eve.state), ['Ann', 'Eve', 'Cy', 'Di']);
  });
});

withServer('sleeping and restarting', {CLOSED_MS: 250, SILENT_MS: 600}, context => {
  const evict = (code, webSockets) => context.server.getWorker().evictDurableObject('GAMES', {name: code, webSockets});

  test('a sleeping game wakes up where it left off', async () => {
    const {code, browsers} = await startedGame(context, {pings: 100});
    await evict(code, 'hibernate');
    assert.equal(await browsers[1].send({type: 'move', action: 'bidding', value: '4h'}), null);
    await everyone(browsers, state => state.game.bids[1] === '4h');
    assert.deepEqual(browsers.map(browser => browser.closed), [undefined, undefined, undefined, undefined]);
  });

  test('games survive a restart that drops every connection', async () => {
    const {code, browsers} = await startedGame(context, {pings: 100});
    const [ann, bob] = browsers;
    await bob.send({type: 'move', action: 'bidding', value: '4h'});
    const {hand} = bob.state.game;
    for (const browser of browsers) clearInterval(browser.pinger);
    await evict(code, 'close');
    await bob.connect(code, {pings: 100});
    assert.deepEqual([bob.state.game.hand, bob.state.game.bids], [hand, [null, '4h', null, null]]);
    // The others don't come back, so they count as away in the end
    await bob.until(() => String(away(bob.state)) === 'true,false,true,true');
    await ann.connect(code, {pings: 100});
    await bob.until(() => String(away(bob.state)) === 'false,false,true,true');
  });
});

withServer('expiry', {EXPIRE_MS: 400}, context => {
  test('unused games are deleted', async () => {
    const {code, browsers: [ann]} = await lobby(context, 1);
    await ann.until(() => ann.expired);
    await ann.until(() => ann.socket.readyState !== WebSocket.OPEN);
    assert.equal((await ann.request(`/api/games/${code}`)).status, 404);
  });
});

withServer('countdown to the next deal', {READY_MS: 600}, context => {
  /** Plays a round that ends at once, since both opponents fold. Player 1 deals next. */
  async function finishedRound() {
    const {browsers} = await startedGame(context);
    for (const [seat, action, value] of [
      [1, 'bidding', '4'], [2, 'bidding', 'pass'], [3, 'bidding', 'pass'], [0, 'bidding', 'pass'],
      [1, 'trump', 'h'], [0, 'going_along', 'n'], [2, 'going_along', 'n'],
    ]) assert.equal(await browsers[seat].send({type: 'move', action, value}), null);
    await everyone(browsers, state => state.game.phase === 'round_over');
    return browsers;
  }

  test('the dealer can deal when it ends, but still has to', async () => {
    const browsers = await finishedRound();
    const [ann, bob] = browsers;
    assert.ok(ann.state.deal.ms_left > 0 && ann.state.deal.ms_left <= 600);
    assert.equal(await bob.send({type: 'next'}), 'Not everyone is ready yet!');
    await everyone(browsers, state => state.deal.allowed);
    assert.deepEqual([bob.state.deal.ready, bob.state.deal.ms_left], [[false, false, false, false], 0]);
    await sleep(100);
    assert.equal(bob.state.game.phase, 'round_over');
    assert.equal(await bob.send({type: 'next'}), null);
    await everyone(browsers, state => state.game.phase === 'bidding' && state.deal === null);
  });

  test('a bot deals when it ends', async () => {
    const [ann, bob, cy] = await finishedRound();
    await bob.send({type: 'leave'});
    await ann.until(() => away(ann.state)[1]);
    assert.equal(await ann.send({type: 'addBot', seat: 1, name: 'Ole (bot)'}), null);
    assert.deepEqual([ann.state.game.phase, ann.state.deal.ready], ['round_over', [false, true, false, false]]);
    await everyone([ann, cy], state => state.game.phase === 'bidding' && state.game.dealer === 1);
  });
});

withServer('countdown on a slow server', {READY_MS: 15}, context => {
  test('a bot still deals when the countdown ends while the round is being saved', async () => {
    const {code, browsers: [ann, bob, cy, di]} = await startedGame(context);
    for (const [browser, action, value] of [
      [bob, 'bidding', '4'], [cy, 'bidding', 'pass'], [di, 'bidding', 'pass'], [ann, 'bidding', 'pass'], [bob, 'trump', 'h'],
    ]) assert.equal(await browser.send({type: 'move', action, value}), null);
    // The next dealer is a bot by the time that the round ends
    await bob.send({type: 'leave'});
    assert.equal(await ann.send({type: 'addBot', seat: 1, name: 'Ole (bot)'}), null);
    await (await findRoom(context.server, code)).slowDown(10);
    for (const browser of [ann, cy]) assert.equal(await browser.send({type: 'move', action: 'going_along', value: 'n'}), null);
    await everyone([ann, cy], state => state.game.phase !== 'round_over' && state.game.dealer === 1);
  });
});

withServer('bots', {BOT_MS: 5, CLOSED_MS: 150}, context => {
  const bots = state => state.seats.map(seat => seat?.bot ?? null);

  test('adding and removing bots in the lobby', async () => {
    const {browsers: [ann, bob]} = await lobby(context, 1);
    assert.ok(await bob.send({type: 'addBot', seat: 1, name: 'Ole (bot)'}), 'only players can add bots');
    for (const seat of [0, 4, '1', undefined]) assert.ok(await ann.send({type: 'addBot', seat, name: BOTS[seat] ?? 'Ole (bot)'}), String(seat));
    for (const seat of [1, 2, 3]) assert.equal(await ann.send({type: 'addBot', seat, name: BOTS[seat]}), null);
    assert.ok(await ann.send({type: 'addBot', seat: 1, name: 'Inga (bot)'}));
    assert.deepEqual([bots(ann.state), away(ann.state)], [[false, true, true, true], [false, false, false, false]]);
    assert.deepEqual(names(ann.state), ['Ann', ...BOTS.slice(1)]);

    for (const seat of [0, 4, '__proto__', undefined]) assert.ok(await ann.send({type: 'removeBot', seat}), String(seat));
    assert.ok(await bob.send({type: 'removeBot', seat: 1}));
    assert.equal(await ann.send({type: 'removeBot', seat: 1}), null);
    assert.equal(names(ann.state)[1], null);
    for (const name of ['Bob', 'Lena (bot)', '__proto__', null, undefined]) assert.ok(await ann.send({type: 'addBot', seat: 1, name}), String(name));
    assert.equal(await ann.send({type: 'addBot', seat: 1, name: 'Inga (bot)'}), null);
    assert.equal(names(ann.state)[1], 'Inga (bot)');
    assert.equal(await ann.send({type: 'removeBot', seat: 1}), null);
    // People can sit in a bot's place
    assert.equal(await bob.send({type: 'sit', name: 'Bob', seat: 2}), null);
    assert.deepEqual(bots(bob.state), [false, null, false, true]);
    // Moving to a bot's seat leaves the old one empty
    assert.equal(await bob.send({type: 'sit', name: 'Bob', seat: 3}), null);
    assert.deepEqual([bots(bob.state), names(bob.state), bob.state.you], [[false, null, null, false], ['Ann', null, null, 'Bob'], 3]);
  });

  test('a whole round with three bots', async () => {
    const {browsers: [ann]} = await lobby(context, 1);
    for (const seat of [1, 2, 3]) await ann.send({type: 'addBot', seat, name: BOTS[seat]});
    assert.equal(await ann.send({type: 'start'}), null);
    // Bots are already moving, so their updates can arrive before the error does
    await ann.send({type: 'removeBot', seat: 1});
    await ann.until(() => ann.error === 'The game has already started!');
    const over = () => ['round_over', 'game_over'].includes(ann.state.game.phase);
    while (!over()) {
      await ann.until(() => over() || ann.state.game.moves.length > 0);
      if (!over()) await ann.send({type: 'move', action: ann.state.game.phase, value: ann.state.game.moves[0]});
    }
    // A bot deals next, but waits for a person to be ready
    await sleep(50);
    assert.equal(ann.state.game.phase, 'round_over');
    assert.equal(await ann.send({type: 'next'}), "It's not your turn to deal!");
    assert.equal(await ann.send({type: 'ready'}), null);
    await ann.until(() => ann.state.game.waiting_on.includes(0));
  });

  test('a bot fills in for someone who left, until a person takes over', async () => {
    const {code, browsers} = await startedGame(context);
    const [ann, bob, cy] = browsers;
    assert.ok(await ann.send({type: 'addBot', seat: 1, name: 'Ole (bot)'}), 'Bob is still here');
    await bob.send({type: 'leave'});
    await ann.until(() => away(ann.state)[1]);
    // Nothing happens until someone asks for a bot
    await sleep(100);
    assert.deepEqual([bots(ann.state)[1], ann.state.game.bids[1]], [false, null]);
    assert.equal(await ann.send({type: 'addBot', seat: 1, name: 'Ole (bot)'}), null);
    await everyone([ann, cy], state => state.game.bids[1] !== null && state.seats[1].bot);
    await bob.until(() => bob.state.you === null && bob.state.game === null);

    const eve = await new Browser(context).connect(code);
    assert.equal(eve.state.game, null);
    assert.equal(await eve.send({type: 'sit', name: 'Eve', seat: 1}), null);
    assert.deepEqual([eve.state.you, eve.state.game.names[1], bots(eve.state)[1]], [1, 'Eve', false]);
    assert.equal(eve.state.game.hand.length, 6);
  });
});
