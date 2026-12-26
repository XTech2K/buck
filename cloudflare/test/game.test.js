import assert from 'node:assert/strict';
import {describe, test} from 'node:test';

import * as bids from '../src/bid.js';
import * as deck from '../src/deck.js';
import {IllegalAction} from '../src/errors.js';
import {BIDDING, EXCHANGE, GAME_OVER, GOING_ALONG, Game, PLAYING, ROUND_OVER, TRUMP} from '../src/game.js';

// Dealer is player 0, so bids are listed for players 1, 2, 3, 0
const only = bid => [bid, 'pass', 'pass', 'pass'];

function makeGame(hands, tricks = 6) {
  const game = new Game(['Ann', 'Bob', 'Cy', 'Di']);
  if (hands) game.hands = hands.map(hand => hand.split(' '));
  game.tricks = Array.from({length: tricks}, () => [null, null, null, null]);
  return game;
}

/** Saves and reloads the game, as happens between turns. */
const reload = game => Game.load(JSON.parse(JSON.stringify(game.save())));

function takeBids(game, list) {
  for (const bid of list) game.applyAction(game.waitingOn()[0], BIDDING, bid);
}

/** Takes a game through bidding, trump and going along. */
function start(game, list, {trump = 'h', along = 'y'} = {}) {
  takeBids(game, list);
  if (game.phase === TRUMP) game.applyAction(game.waitingOn()[0], TRUMP, trump);
  while (game.phase === GOING_ALONG) game.applyAction(game.waitingOn()[0], GOING_ALONG, along);
  return reload(game);
}

/** Plays the first legal card each turn. Returns the final game and the order of play. */
function playOut(game, beforeEach = () => {}) {
  const order = [];
  while (game.phase === EXCHANGE || game.phase === PLAYING) {
    beforeEach(game);
    const [player] = game.waitingOn();
    if (game.phase === PLAYING) order.push(player);
    game.applyAction(player, game.phase, game.legalMoves(player)[0]);
    game = reload(game);
  }
  return {game, order};
}

function assertRejected(game, ...action) {
  const before = game.save();
  assert.throws(() => game.applyAction(...action), IllegalAction, JSON.stringify(action));
  assert.deepEqual(game.save(), before);
}

describe('bids', () => {
  function check(bid, previous, allowed, isDealer = false) {
    const validate = () => bids.validateBid(bid, previous, isDealer);
    if (allowed) assert.equal(validate(), bid);
    else assert.throws(validate, IllegalAction, `${bid} over ${previous}`);
  }

  test('the first player must bid', () => {
    check('pass', null, false);
    check('3', null, true);
    for (const junk of ['', 'h', '7', 'three', 'constructor']) check(junk, null, false);
  });

  test('high and low are only 4 to 6', () => {
    for (const modifier of ['h', 'l']) {
      for (const count of ['4', '5', '6']) check(count + modifier, null, true);
      for (const count of ['3', '12', '24', '48', 'pass']) check(count + modifier, null, false);
    }
  });

  test('ranking', () => {
    const order = ['3', '4l', '4h', '4', '5l', '5h', '5', '6l', '6h', '6', '12', '24'];
    order.forEach((bid, i) => order.forEach((previous, j) => check(bid, previous, i > j)));
    check('pass', '4h', true);
  });

  test('hasenpfeffer is only for the dealer, over 24', () => {
    check('48', '24', true, true);
    check('48', '24', false);
    check('48', '12', false, true);
  });

  test('folding', () => {
    for (const bid of ['4', '5', '6', '12', '24', '48']) assert.equal(bids.canFold(bid), true, bid);
    for (const bid of ['3', '4h', '6l']) assert.equal(bids.canFold(bid), false, bid);
  });
});

describe('cards', () => {
  test('deal', () => {
    const hands = deck.deal();
    assert.deepEqual(hands.map(hand => hand.length), [6, 6, 6, 6]);
    assert.deepEqual(hands.flat().sort(), [...deck.DECK].sort());
    assert.notDeepEqual(deck.deal(), hands);
  });

  test('shuffling is fair', () => {
    // Each card should reach each player a quarter of the time
    const counts = Object.fromEntries(deck.DECK.map(card => [card, [0, 0, 0, 0]]));
    const deals = 8000;
    for (let i = 0; i < deals; i++) deck.deal().forEach((hand, p) => hand.forEach(card => { counts[card][p]++; }));
    for (const card of deck.DECK) {
      for (const n of counts[card]) assert.ok(Math.abs(n / deals - 0.25) < 0.035, `${card}: ${counts[card]}`);
    }
  });

  test('sorting', () => {
    assert.deepEqual(deck.sortHand('9h jd ah jh ks tc'.split(' '), 'h'), 'jh jd ah 9h ks tc'.split(' '));
    assert.deepEqual(deck.sortHand(['js', 'as', 'jc'], null), ['as', 'js', 'jc']);
  });
});

describe('tricks', () => {
  /** Plays a round of a single trick with one card per hand and returns its winner. */
  const winner = (cards, bid) => playOut(start(makeGame(cards, 1), only(bid))).game.leader;

  test('trump beats the led suit', () => {
    assert.equal(winner(['kd', 'ad', '9h', 'qd'], '3'), 2);
  });

  test('bowers', () => {
    assert.equal(winner(['jd', 'ah', 'jh', 'kh'], '3'), 2);
    assert.equal(winner(['jd', 'ah', 'qh', 'kh'], '3'), 0);
  });

  test('leading the left bower calls for trump', () => {
    const game = start(makeGame(['9s', 'jd', 'ad 9h', '9c'], 1), only('3'));
    game.applyAction(1, PLAYING, 'jd');
    assert.deepEqual(game.legalMoves(2), ['9h']);
    assertRejected(game, 2, PLAYING, 'ad');
  });

  test('high and low', () => {
    // Player 1 bids, so player 2 leads diamonds
    const cards = ['ah', 'kd', 'td', 'jd'];
    assert.equal(winner(cards, '4h'), 1);
    assert.equal(winner(cards, '4l'), 2);
  });
});

describe('rounds', () => {
  test('scoring', () => {
    for (const [bid, taken, folded, expected] of [
      ['3', [3, 3], false, [3, 3]],
      ['3', [2, 4], false, [-6, 4]],
      ['4', [6, 0], false, [4, -6]],
      ['4', [0, 0], true, [4, 0]],
      ['4h', [6, 0], false, [4, -6]],
      ['12', [6, 0], false, [12, -12]],
      ['12', [5, 1], false, [-12, 1]],
      ['24', [5, 1], false, [-24, 1]],
      ['48', [6, 0], false, [48, -48]],
      ['48', [0, 0], true, [48, 0]],
    ]) {
      // Sets up the last move of a round that player 0 won the bid for
      const game = makeGame();
      Object.assign(game, {highest_bidder: 0, bids: [bid, 'pass', 'pass', 'pass'], trump: /[hl]/.test(bid) ? null : 'h'});
      if (folded) {
        Object.assign(game, {phase: GOING_ALONG, going_along: [null, 'n', null, null]});
        game.applyAction(3, GOING_ALONG, 'n');
      } else {
        const last = taken[1] > 0 ? 1 : 0; // This team takes the final trick
        const before = taken.map((n, team) => n - (team === last ? 1 : 0));
        const cards = last === 0 ? ['ah', '9c', '9d', '9s'] : ['9c', 'ah', '9d', '9s'];
        Object.assign(game, {phase: PLAYING, taken: before, leader: last, hands: cards.map(card => [card])});
        while (game.phase === PLAYING) {
          const [player] = game.waitingOn();
          game.applyAction(player, PLAYING, cards[player]);
        }
        assert.deepEqual(game.taken, taken);
      }
      assert.deepEqual([game.scores, game.round_points], [expected, expected], `${bid} ${taken}`);
      const made = expected[0] > 0;
      const trump = /[hl]/.test(bid) ? null : 'h';
      assert.deepEqual(game.history, [{bidder: 0, bid, trump, folded, made, points: expected, scores: expected}]);
    }
  });

  test('winning', () => {
    const game = makeGame();
    for (const [scores, expected] of [[[51, 40], null], [[52, 40], 0], [[53, 55], 1], [[54, 54], null], [[-6, 52], 1]]) {
      game.scores = scores;
      assert.equal(game.winningTeam(), expected, String(scores));
    }
  });

  test('who leads', () => {
    for (const [list, leader] of [[only('3'), 1], [only('4h'), 2], [['4h', 'pass', 'pass', '5l'], 1]]) {
      const game = start(makeGame(), list);
      assert.deepEqual([game.phase, game.waitingOn()], [PLAYING, [leader]]);
    }
  });

  test('opponents answer in any order, and fold only together', () => {
    for (const order of [[3, 1], [1, 3]]) {
      for (const answers of ['nn', 'ny', 'yn', 'yy']) {
        const game = makeGame();
        takeBids(game, ['3', '4', 'pass', 'pass']);
        game.applyAction(2, TRUMP, 's');
        assert.deepEqual(game.waitingOn(), [3, 1]);
        game.applyAction(order[0], GOING_ALONG, answers[0]);
        assert.deepEqual(game.waitingOn(), [order[1]]);
        game.applyAction(order[1], GOING_ALONG, answers[1]);
        if (answers === 'nn') assert.deepEqual([game.phase, game.scores], [ROUND_OVER, [4, 0]]);
        else assert.deepEqual([game.phase, game.waitingOn()], [PLAYING, [2]]);
      }
    }
  });

  test('no folding on 3, high or low', () => {
    for (const bid of ['3', '4h', '6l']) {
      const game = makeGame();
      takeBids(game, only(bid));
      if (game.phase === TRUMP) game.applyAction(1, TRUMP, 'h');
      assert.equal(game.phase, PLAYING, bid);
    }
  });

  test('the partner sits out on 12, 24 and 48', () => {
    for (const [list, partner] of [[only('12'), 3], [only('24'), 3], [['24', 'pass', 'pass', '48'], 2]]) {
      const {game, order} = playOut(start(makeGame(), list));
      assert.deepEqual([...new Set(order)].sort(), [0, 1, 2, 3].filter(p => p !== partner));
      assert.equal(game.taken[0] + game.taken[1], 6);
    }
  });

  test('exchange on 12 only', () => {
    const cards = {1: '9h', 3: 'kd'};
    for (const [first, second] of [[1, 3], [3, 1]]) {
      const game = start(makeGame(['9s', '9h th', '9c', 'ad kd']), only('12'));
      assert.equal(game.phase, EXCHANGE);
      assertRejected(game, 1, EXCHANGE, 'kd');
      game.applyAction(first, EXCHANGE, cards[first]);
      assert.deepEqual(game.hands, [['9s'], ['9h', 'th'], ['9c'], ['ad', 'kd']]);
      game.applyAction(second, EXCHANGE, cards[second]);
      assert.deepEqual(game.hands, [['9s'], ['th', 'kd'], ['9c'], ['ad', '9h']]);
      assert.deepEqual([game.phase, game.waitingOn()], [PLAYING, [1]]);
    }
    assert.equal(start(makeGame(), only('24')).phase, PLAYING);
  });

  test('a finished trick shows until the next lead', () => {
    const game = start(makeGame(), only('3'));
    assert.equal(game.showingLastTrick(), false);
    for (const expected of [false, false, false, true, false]) {
      const [player] = game.waitingOn();
      game.applyAction(player, PLAYING, game.legalMoves(player)[0]);
      assert.equal(game.showingLastTrick(), expected);
    }
  });

  test('the end of rounds and games', () => {
    const game = start(makeGame(), only('4'), {along: 'n'});
    assert.deepEqual([game.phase, game.waitingOn()], [ROUND_OVER, []]);
    assertRejected(game, 1, BIDDING, '3');
    game.startNextRound();
    assert.deepEqual([game.phase, game.dealer, game.scores], [BIDDING, 1, [0, 4]]);
    assert.throws(() => game.startNextRound(), IllegalAction);
    game.scores = [48, 0];
    const over = start(game, only('4'), {along: 'n'});
    assert.deepEqual([over.phase, over.winningTeam()], [GAME_OVER, 0]);
    assert.throws(() => over.startNextRound(), IllegalAction);
  });
});

describe('history', () => {
  test('keeps every round, and everyone can see it', () => {
    let game = start(makeGame(), only('4'), {along: 'n'});
    game.startNextRound();
    assert.equal(game.history.length, 1);
    game = start(game, only('5'), {along: 'n'});
    assert.deepEqual(game.history.map(({bidder, points, scores}) => [bidder, points, scores]),
      [[1, [0, 4], [0, 4]], [2, [5, 0], [5, 4]]]);
    for (const player of [0, 1, 2, 3]) assert.deepEqual(game.viewFor(player).history, game.history);
  });

  test('games saved before there was a history still work', () => {
    const saved = start(makeGame(), only('4')).save();
    delete saved.history;
    saved.scores = [10, 20];
    const {game} = playOut(Game.load(saved));
    assert.equal(game.history.length, 1);
    assert.deepEqual(game.history[0].scores, game.scores);
  });
});

describe('turns', () => {
  test('rejected actions leave the game unchanged', () => {
    const game = makeGame(['9s', '9h th', '9c', 'ad kd']);
    assertRejected(game, 2, BIDDING, '3');
    assertRejected(game, 1, PLAYING, '9h');
    assertRejected(game, 1, BIDDING, 'pass');
    assertRejected(game, 1, 'nonsense', '3');
    for (const junk of [undefined, null, 3, ['3'], {}, '']) assertRejected(game, 1, BIDDING, junk);
    for (const player of [undefined, null, '1', 7]) assertRejected(game, player, BIDDING, '3');
    takeBids(game, only('12'));
    for (const junk of ['x', 'hearts']) assertRejected(game, 1, TRUMP, junk);
    assertRejected(game, 2, TRUMP, 'h');
    game.applyAction(1, TRUMP, 'h');
    assertRejected(game, 1, GOING_ALONG, 'y');
    assertRejected(game, 2, GOING_ALONG, 'maybe');
    game.applyAction(2, GOING_ALONG, 'y');
    assertRejected(game, 2, GOING_ALONG, 'n');
    game.applyAction(0, GOING_ALONG, 'n');
    assertRejected(game, 0, EXCHANGE, '9s');
    game.applyAction(1, EXCHANGE, '9h');
    assertRejected(game, 1, EXCHANGE, 'th');
    game.applyAction(3, EXCHANGE, 'ad');
    assertRejected(game, 1, PLAYING, '9h');
    assertRejected(game, 3, PLAYING, 'kd');
  });
});

describe('views', () => {
  test("other hands are never in a player's view", () => {
    for (const bid of ['3', '4l', '12', '24']) {
      playOut(start(makeGame(), only(bid)), game => {
        const played = game.tricks.flat();
        for (const player of [0, 1, 2, 3]) {
          const view = JSON.stringify(game.viewFor(player));
          const known = [...played, ...game.hands[player], game.exchange[player]];
          for (const card of deck.DECK) {
            const shown = view.includes(`"${card}"`);
            if (shown) assert.ok(known.includes(card), `player ${player} can see ${card}`);
            if (game.hands[player].includes(card)) assert.ok(shown);
          }
        }
      });
    }
  });

  test('choices are hidden until both are made', () => {
    const game = makeGame();
    takeBids(game, only('12'));
    game.applyAction(1, TRUMP, 'h');
    game.applyAction(2, GOING_ALONG, 'y');
    assert.deepEqual(game.viewFor(0).going_along, [null, null, null, null]);
    assert.deepEqual(game.viewFor(2).going_along, [null, null, 'y', null]);
    game.applyAction(0, GOING_ALONG, 'n');
    assert.deepEqual(game.viewFor(1).going_along, ['n', null, 'y', null]);
    const [card] = game.hands[1];
    game.applyAction(1, EXCHANGE, card);
    assert.deepEqual([0, 1, 2, 3].map(p => game.viewFor(p).exchanged), [null, card, null, null]);
  });
});
