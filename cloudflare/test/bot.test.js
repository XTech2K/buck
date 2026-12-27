import assert from 'node:assert/strict';
import {describe, test} from 'node:test';

import {BOT_NAMES, chooseMove, sweepChance} from '../src/bot.js';
import {GAME_OVER, Game, ROUND_OVER} from '../src/game.js';

const HAND = ['9d', 'td', 'qd', '9c', 'tc', 'qc'];

/** What player 1 sees, with player 1 having won the bid unless changed. */
function view(changes) {
  return {
    player: 1, hand: HAND, moves: changes.hand ?? HAND, phase: 'playing', highest_bidder: 1, winning_bid: '4', trump: 'h',
    exchanged: null, sitting_out: null, trick: [null, null, null, null], leader: 1, ...changes,
  };
}

const choose = (changes, played = [], name = 'Ole (bot)') => chooseMove(name, view(changes), played);
const ole = (seen, played) => chooseMove('Ole (bot)', seen, played);

describe('bidding', () => {
  const bid = (hand, moves) => choose({phase: 'bidding', hand: hand.split(' '), moves});
  const ALL = ['3', '4l', '4h', '4', '5l', '5h', '5', '6l', '6h', '6', '12', '24'];

  test('stronger hands bid more', () => {
    assert.equal(bid('9d qd kc tc qs 9h', ALL), '3');
    assert.equal(bid('9d qd kc tc qs 9h', ['pass', ...ALL.slice(1)]), 'pass');
    assert.equal(bid('jh jd ah kh qh as', ALL), '24');
    assert.equal(bid('jh ah kh as 9d tc', ALL), '4');
  });

  test('a hand with one weakness bids 12 instead of 5', () => {
    assert.equal(bid('jh ah kh as ac tc', ALL), '12');
  });

  test('a likely loser does not bid 12 or 24', () => {
    const TRUMP_ONLY = ['3', '4', '5', '6', '12', '24'];
    // An opponent often has the right jack, which always takes a trick
    assert.equal(bid('jd ah kh qh as ac', TRUMP_ONLY), '4');
    assert.equal(bid('jd ah kh qh th 9h', TRUMP_ONLY), '4');
    // The left jack is often protected, and the partner can only replace one of the weak cards
    assert.equal(bid('jh ah 9h as tc td', TRUMP_ONLY), '3');
  });

  test('a hand that is only worth passing bids 3 when it goes first', () => {
    const hand = 'jh ah 9h kc tc td';
    assert.equal(bid(hand, ALL), '3');
    assert.equal(bid(hand, ['pass', ...ALL.slice(1)]), 'pass');
  });

  test('a hand that needs its partner bids 12, and one that does not bids 24', () => {
    assert.equal(bid('jh ah kh 9h as tc', ALL), '12');
    assert.equal(bid('jh jd ah kh as ks', ALL), '24');
  });

  test('the chance of taking every trick', () => {
    const chance = (hand, exchanging) => sweepChance(hand.split(' '), 'h', exchanging);
    assert.equal(chance('jh jd ah kh qh th', false), 1);
    assert.equal(chance('jd ah kh qh th 9h', false) < 0.5, true);
    // The partner may have the left jack to give
    assert.ok(chance('jh ah kh 9h as tc', true) > chance('jh ah kh 9h as tc', false));
    assert.equal(chance('jh ah kh qh as ks', true), chance('jh ah kh qh as ks', true));
  });

  test('hands of all aces or all nines go high or low', () => {
    assert.equal(bid('ad kd ah kh ac as', ALL.slice(0, -2)), '6h');
    assert.equal(bid('9d td 9h th 9c 9s', ALL), '6l');
  });

  test('trump is the longest strong suit', () => {
    assert.equal(choose({phase: 'trump', hand: ['jc', 'kc', '9c', '9d', 'th', 'qs'], moves: ['d', 'h', 'c', 's']}), 'c');
  });
});

test('Lena bids more than the others', () => {
  const bids = hand => BOT_NAMES.map(name => choose({phase: 'bidding', hand: hand.split(' '), moves: ['pass', '4l', '4h', '4', '5', '6', '12', '24']}, [], name));
  assert.deepEqual(BOT_NAMES, ['Ole (bot)', 'Lena (bot)', 'Sven (bot)', 'Inga (bot)']);
  assert.deepEqual(bids('jh ah qh kc tc td'), ['pass', '4', 'pass', 'pass']);
  // She doesn't mind that an opponent may have the right jack
  assert.deepEqual(bids('jd ah kh qh as ac'), ['4', '24', '4', '4']);
});

describe('going along', () => {
  const along = (winning_bid, hand, name) => choose({phase: 'going_along', winning_bid, hand: hand.split(' '), moves: ['y', 'n'], highest_bidder: 0}, [], name);

  test('a hand that is unlikely to take a trick folds', () => {
    for (const bid of ['4', '5', '6', '12', '24']) {
      assert.equal(along(bid, '9d td qd 9c tc qc'), 'n');
      assert.equal(along(bid, 'ad 9d tc 9c qs 9h'), 'n');
      assert.equal(along(bid, 'ad kd ac kc qs ts'), 'y');
    }
  });

  test('Lena goes along with 12 and up on slightly weaker hands than the others', () => {
    const answers = bid => BOT_NAMES.map(name => along(bid, 'ad 9d ac 9c qs ts', name)).join('');
    assert.equal(answers('4'), 'yyyy');
    for (const bid of ['12', '24', '48']) assert.equal(answers(bid), 'nynn');
  });

  test('a hand with a sure trick always goes along', () => {
    for (const bid of ['4', '12', '24']) {
      assert.equal(along(bid, 'jh 9d td 9c tc 9s'), 'y');
      // The right jack is the only card that beats the left one, and the nine can go under it
      assert.equal(along(bid, 'jd 9h td 9c tc 9s'), 'y');
      assert.equal(along(bid, 'jd 9d td 9c tc 9s'), 'n');
    }
  });
});

describe('exchanging on a 12', () => {
  const give = (hand, bidder) => choose({phase: 'exchange', winning_bid: '12', hand: hand.split(' '), highest_bidder: bidder});

  test('the bidder gives a lone king before one that can follow their ace', () => {
    for (const hand of ['as ks ah jh kc jd', 'jd kc jh ah ks as']) {
      assert.equal(give(hand, 1), 'kc');
      assert.ok(sweepChance(hand.split(' '), 'h', true) > 0.9);
    }
    // A weaker card still goes first
    assert.equal(give('as ks ah jh qc jd', 1), 'qc');
    assert.equal(give('as qs ah jh kc jd', 1), 'qs');
  });

  test('the partner gives a trump jack, then another ace, then the best trump', () => {
    assert.equal(give('jd jh ah as 9c tc', 3), 'jh');
    assert.equal(give('jd ah as kh 9c tc', 3), 'jd');
    assert.equal(give('ah kh as 9c tc qc', 3), 'as');
    assert.equal(give('9h ah kh ks 9c tc', 3), 'ah');
    assert.equal(give('kd ks 9c tc qc 9s', 3)[0], 'k');
  });

  test('the bidder gives their worst card', () => {
    assert.equal(give('jh jd ah 9h as tc', 1), 'tc');
  });
});

describe('playing', () => {
  test('wins as cheaply as possible when playing last', () => {
    assert.equal(choose({hand: ['ac', 'kc', '9c'], trick: ['qc', null, 'tc', '9s'], leader: 2}), 'kc');
  });

  test("doesn't beat a partner who is winning", () => {
    assert.equal(choose({hand: ['ac', '9c'], trick: ['tc', null, null, 'kc'], leader: 3}), '9c');
  });

  test('throws away the worst card when it cannot win', () => {
    assert.equal(choose({hand: ['kc', '9c'], trick: ['ac', null, null, null], leader: 0}), '9c');
  });

  test('on a low bid, low cards win', () => {
    assert.equal(choose({hand: ['9c', 'ac'], trick: ['tc', null, null, null], leader: 0, trump: null, winning_bid: '4l'}), '9c');
  });

  test('remembers which cards have been played', () => {
    const hand = ['kc', '9d'];
    assert.equal(choose({hand, trump: 'h', highest_bidder: 0}, []), '9d');
    assert.equal(choose({hand, trump: 'h', highest_bidder: 0}, ['ac']), 'kc');
  });
});

/** Plays a whole game. strategies has one for each team. */
function play(strategies) {
  const game = new Game(['Ann', 'Bob', 'Cy', 'Di']);
  for (let moves = 0; game.phase !== GAME_OVER; moves++) {
    assert.ok(moves < 20000, 'The game never ended');
    if (game.phase === ROUND_OVER) {
      game.startNextRound();
      continue;
    }
    const [player] = game.waitingOn();
    const seen = game.viewFor(player);
    const move = strategies[player % 2](seen, game.playedCards());
    assert.ok(seen.moves.includes(move), `${move} during ${game.phase}`);
    game.applyAction(player, game.phase, move);
  }
  return game.winningTeam();
}

test('always bidding 24 is not a winning strategy', () => {
  const bluff = (seen, played) => (seen.phase === 'bidding' && seen.moves.includes('24') ? '24' : ole(seen, played));
  let won = 0;
  for (let i = 0; i < 20; i++) won += play([ole, bluff]) === 0;
  assert.ok(won >= 15, `Won only ${won} of 20`);
});

test('bots only make legal moves, and beat random play', () => {
  const random = ({moves}) => moves[Math.floor(Math.random() * moves.length)];
  let won = 0;
  for (let i = 0; i < 30; i++) won += play([ole, random]) === 0;
  const lena = (seen, played) => chooseMove('Lena (bot)', seen, played);
  for (let i = 0; i < 100; i++) play([ole, lena]);
  assert.ok(won >= 27, `Won only ${won} of 30`);
});
