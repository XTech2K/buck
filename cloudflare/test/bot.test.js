import assert from 'node:assert/strict';
import {describe, test} from 'node:test';

import {BOT_NAMES, chanceToMake, chooseMove, sweepChance} from '../src/bot.js';
import {GAME_OVER, Game, ROUND_OVER} from '../src/game.js';

const HAND = ['9d', 'td', 'qd', '9c', 'tc', 'qc'];

/** What player 1 sees, with player 1 having won the bid unless changed. */
function view(changes) {
  return {
    player: 1, hand: HAND, moves: changes.hand ?? HAND, phase: 'playing', highest_bidder: 1, winning_bid: '4', trump: 'h',
    scores: [0, 0], exchanged: null, sitting_out: null, trick: [null, null, null, null], leader: 1, ...changes,
  };
}

const choose = (changes, played = [], name = 'Sven (bot)') => chooseMove(name, view(changes), played);
const sven = (seen, played) => chooseMove('Sven (bot)', seen, played);

describe('bidding', () => {
  const bid = (hand, moves) => choose({phase: 'bidding', hand: hand.split(' '), moves});
  const ALL = ['3', '4l', '4h', '4', '5l', '5h', '5', '6l', '6h', '6', '12', '24'];

  test('stronger hands bid more', () => {
    assert.equal(bid('9d qd kc tc qs 9h', ALL), '3');
    assert.equal(bid('9d qd kc tc qs 9h', ['pass', ...ALL.slice(1)]), 'pass');
    assert.equal(bid('jh jd ah kh qh as', ALL), '24');
    assert.equal(bid('jh ah kh as 9d tc', ALL), '4');
  });

  test('a likely loser does not bid 12 or 24', () => {
    const TRUMP_ONLY = ['3', '4', '5', '6', '12', '24'];
    // An opponent often has the right jack, which always takes a trick
    assert.equal(bid('jd ah kh qh as ac', TRUMP_ONLY), '4');
    assert.equal(bid('jd ah kh qh th 9h', TRUMP_ONLY), '4');
    // The left jack is often protected, and the partner can only replace one of the weak cards
    assert.equal(bid('jh ah 9h as tc td', TRUMP_ONLY), '3');
  });

  test('the chance of taking every trick', () => {
    const chance = (hand, exchanging) => sweepChance(hand.split(' '), 'h', exchanging);
    assert.equal(chance('jh jd ah kh qh th', false), 1);
    assert.equal(chance('jd ah kh qh th 9h', false) < 0.5, true);
    // The partner may have the left jack to give
    assert.ok(chance('jh ah kh 9h as tc', true) > chance('jh ah kh 9h as tc', false));
    assert.equal(chance('jh ah kh qh as ks', true), chance('jh ah kh qh as ks', true));
  });

  test('trump is the longest strong suit', () => {
    assert.equal(choose({phase: 'trump', hand: ['jc', 'kc', '9c', '9d', 'th', 'qs'], moves: ['d', 'h', 'c', 's']}), 'c');
  });
});

test('Lena bids more than the others, and Ole bids less', () => {
  const bids = hand => BOT_NAMES.map(name => choose({phase: 'bidding', hand: hand.split(' '), moves: ['pass', '4l', '4h', '4', '5', '6', '12', '24']}, [], name));
  assert.deepEqual(BOT_NAMES, ['Ole (bot)', 'Lena (bot)', 'Sven (bot)', 'Inga (bot)', 'Gunnar (bot)']);
  assert.deepEqual(bids('jh ah qh kc tc td'), ['pass', '4', 'pass', 'pass', 'pass']);
  // Nobody bids 12 or more when an opponent may have the right jack
  assert.deepEqual(bids('jd ah kh qh as ac'), ['5', '4', '4', '4', '4']);
  // About a 50% chance of making 12, which isn't enough for Ole
  assert.deepEqual(bids('jh ah kh as ac tc'), ['4', '12', '12', '12', '12']);
  assert.deepEqual(bids('jh ah kh as 9d tc'), ['pass', '4', '4', '4', '4']);
  assert.deepEqual(bids('jh jd ah kh qh as'), ['24', '24', '24', '24', '24']);
});

test('a sure high or low bid beats a risky trump bid, but Lena prefers one that is worth more', () => {
  const ALL = ['3', '4l', '4h', '4', '5l', '5h', '5', '6l', '6h', '6', '12', '24'];
  const bids = (hand, moves = ALL) => BOT_NAMES.map(name => choose({phase: 'bidding', hand: hand.split(' '), moves}, [], name));
  assert.deepEqual(bids('ad ah ac as jh 9h'), ['4h', '12', '4h', '4h', '4h']);
  // Not one that is only worth as much
  assert.deepEqual(bids('ad ah ac as jd tc', ['pass', '4h', '4']), ['4h', '4h', '4h', '4h', '4h']);
  assert.deepEqual(bids('ad kd ah ac as jh'), ['5h', '5h', '5h', '5h', '5h']);
  assert.deepEqual(bids('ad kd ah kh ac as'), ['6h', '6h', '6h', '6h', '6h']);
  assert.deepEqual(bids('9d td 9h th 9c 9s'), ['6l', '6l', '6l', '6l', '6l']);
  // A 24 that almost never fails is worth more
  assert.deepEqual(bids('ad ah ac as jh jd'), ['24', '24', '24', '24', '24']);
  // Once the sure bid is too low, the usual rules apply
  assert.deepEqual(bids('ad ah ac as jh 9d', ['pass', '4', '5l', '5h', '5']).slice(1), ['4', '4', '4', '4']);
});

test('the chance of making a bid', () => {
  const chance = (bid, hand, scores = [0, 0]) => chanceToMake(bid, hand.split(' '), 'h', {player: 1, scores});
  assert.equal(chance('4', 'jh jd ah kh as ks'), 1);
  assert.equal(chance('12', 'jh ah 9h as ac 9c'), chance('12', 'jh ah 9h as ac 9c'));
  // Opponents don't fold when that would lose the game. Player 1's team has the second score
  assert.ok(chance('12', 'jh kh qh as ks ac') > chance('12', 'jh kh qh as ks ac', [20, 40]));
  // Both jacks make up for a weak card or two
  assert.ok(chance('12', 'jh jd qh ac tc 9d', [51, 40]) > 0.6);
});

test('trump is worked out from how the hand would play when it is close', () => {
  // By tricks in total, diamonds are slightly better, but they'd rarely be enough
  assert.equal(choose({phase: 'trump', hand: 'ah kd as tc jh 9h'.split(' '), moves: ['d', 'h', 'c', 's']}), 'h');
});

test('a 12 goes by every trump that it could be made in', () => {
  const sven = (hand, changes) => choose({hand: hand.split(' '), scores: [48, 45], highest_bidder: 0, winning_bid: '4', ...changes});
  const bidding = {phase: 'bidding', moves: ['pass', '12']};
  // Clubs look better by tricks in total, but only spades have their right jack
  assert.equal(sven('as ks js ac qc 9c', bidding), '12');
  assert.equal(sven('as ks js ac qc 9c', {phase: 'trump', moves: ['d', 'h', 'c', 's'], highest_bidder: 1, winning_bid: '12'}), 's');
  // Clubs are likelier to take every trick, but spades make the others fold more
  assert.equal(sven('as ks js jc tc jd', {...bidding, scores: [0, 0], winning_bid: '6'}), '12');
});

test('a jack does not hide a better trump', () => {
  const trump = (hand, winning_bid, scores = [0, 0]) => choose({phase: 'trump', hand: hand.split(' '), moves: ['d', 'h', 'c', 's'], winning_bid, scores});
  assert.equal(trump('jc js as 9d td jd', '4'), 'd');
  assert.equal(trump('js qc as ad kd jc', '12'), 's');
  // The right jack of hearts is no help without any other hearts
  assert.equal(trump('td ts qd ac ad jh', '12', [49, 45]), 'd');
});

test('nobody makes bids that are likelier to fail than not', () => {
  const bids = (hand, moves, scores = [0, 0]) => BOT_NAMES.map(name => choose({phase: 'bidding', hand: hand.split(' '), moves: moves.split(' '), scores}, [], name));
  const TRUMP_ONLY = 'pass 4 5 6 12 24';
  // Without the right jack, a 12 isn't likely enough, even far behind or to win the game
  for (const scores of [[0, 0], [48, 20], [20, 40]]) {
    for (const hand of ['jd ah kh qh as ks', 'ah kh qh as ks ac']) assert.ok(!bids(hand, TRUMP_ONLY, scores).includes('12'));
  }
  // With it, the rest of the hand still has to be good enough, even for Lena
  assert.equal(bids('jh kh qh as ks ac', TRUMP_ONLY)[1], '4');
  assert.equal(bids('jh kh qh th as ks', TRUMP_ONLY)[1], '12');
  // Only one nine
  assert.deepEqual(bids('9d td jd qd kh ks', 'pass 4l'), ['pass', 'pass', 'pass', 'pass', 'pass']);
});

test('everyone bids 24 when it cannot fail', () => {
  // By tricks in total, Lena would only bid 12
  const hand = 'jh jd ah 9h as ks'.split(' ');
  for (const name of BOT_NAMES) {
    assert.equal(choose({phase: 'bidding', hand, moves: ['pass', '4', '5', '6', '12', '24']}, [], name), '24');
    assert.equal(choose({phase: 'bidding', hand, moves: ['pass', '24'], highest_bidder: 0, winning_bid: '12'}, [], name), '24');
  }
});

test('Ole bids high or low only with all four aces or nines', () => {
  const bid = (hand, moves) => choose({phase: 'bidding', hand: hand.split(' '), moves}, [], 'Ole (bot)');
  const ALL = ['pass', '4l', '4h', '4', '5l', '5h', '5', '6l', '6h', '6', '12', '24'];
  // One for each ace, and for each card that follows on from one
  assert.equal(bid('ad ah ac as 9d tc', ALL), '4h');
  assert.equal(bid('ad kd ah ac as tc', ALL), '5h');
  assert.equal(bid('ad kd qd ah ac as', ALL), '6h');
  assert.equal(bid('9d 9h 9c 9s kd qc', ALL), '4l');
  assert.equal(bid('9d td 9h 9c 9s kc', ALL), '5l');
  assert.equal(bid('9d td 9h th 9c 9s', ALL), '6l');
  // Not when that isn't enough to beat the bids so far, or with only three
  assert.equal(bid('9d 9h 9c 9s kd qc', ['pass', '4h', '4', '5l', '5h', '5']), 'pass');
  assert.equal(bid('ad kd ah kh ac kc', ALL), 'pass');
  assert.equal(bid('9d td 9h th 9c tc', ALL), 'pass');
});

describe('following the score', () => {
  const MOVES = ['pass', '4l', '4h', '4', '5l', '5h', '5', '6l', '6h', '6', '12', '24'];
  // The bots are player 1, so the second score is theirs
  const bids = (hand, scores) => BOT_NAMES.map(name => choose({phase: 'bidding', hand: hand.split(' '), moves: MOVES, scores}, [], name));
  const along = (hand, scores, winning_bid = '12') => BOT_NAMES.map(name => choose({
    phase: 'going_along', winning_bid, hand: hand.split(' '), moves: ['y', 'n'], highest_bidder: 0, scores,
  }, [], name)).join('');

  test('the safest bid that would win the game is best', () => {
    // A 12 is riskier than a 4
    assert.deepEqual(bids('jh ah kh 9h as tc', [0, 0]), ['4', '12', '12', '12', '12']);
    assert.deepEqual(bids('jh ah kh 9h as tc', [20, 48]), ['4', '4', '4', '4', '4']);
    assert.deepEqual(bids('jh ah kh 9h as tc', [48, 48]), ['4', '4', '4', '4', '4']);
    // The other team could tie with the two tricks that are left over
    assert.notEqual(bids('jh ah kh 9h as tc', [50, 48])[2], '4');
  });

  test('between bids that cannot fail, the highest is best', () => {
    // Exchanging a card makes 12 riskier than 24, and an opponent leads first against 5h
    for (const hand of ['jh jd ah kh as ks', 'jh jd ah kh qh th']) {
      for (const scores of [[0, 47], [20, 48], [0, 40]]) assert.deepEqual(bids(hand, scores), ['24', '24', '24', '24', '24']);
    }
    assert.deepEqual(bids('ad kd ah ac as tc', [0, 48]), ['5h', '5h', '5h', '5h', '5h']);
  });

  test('nobody outbids a partner who would win the game, unless they cannot fail', () => {
    // The partner is player 3
    const over = (hand, winning_bid, scores) => BOT_NAMES.map(name => choose({
      phase: 'bidding', hand: hand.split(' '), moves: ['pass', '5l', '5h', '5', '6l', '6h', '6', '12', '24'], highest_bidder: 3, winning_bid, scores,
    }, [], name));
    assert.deepEqual(over('jh ah kh 9h as tc', '4', [48, 48]), ['pass', 'pass', 'pass', 'pass', 'pass']);
    assert.deepEqual(over('jh jd ah kh as ks', '4', [48, 48]), ['24', '24', '24', '24', '24']);
    assert.deepEqual(over('ad kd ah ac as tc', '4', [48, 48]), ['5h', '5h', '5h', '5h', '5h']);
    // This would nearly always make 24, but an opponent could have the other four trumps
    assert.deepEqual(over('ad ah ac as jh jd', '4', [48, 48]), ['pass', 'pass', 'pass', 'pass', 'pass']);
    // When the partner's bid wouldn't win, or they may have had to make it, the usual rules apply
    assert.equal(over('jh ah kh 9h as tc', '4', [0, 0])[2], '12');
    assert.equal(over('jh ah kh 9h as tc', '3', [49, 49])[2], '12');
  });

  test('a sure bid is not worth losing the game over', () => {
    // At 51, the other team only needs one of the two tricks that a 4h leaves
    assert.deepEqual(bids('ad ah ac as jh 9d', [51, 40]).slice(1), ['12', '12', '12', '12']);
    assert.deepEqual(bids('ad ah ac as jh 9d', [40, 40]).slice(2), ['4h', '4h', '4h']);
    // The same goes for a risky 4
    assert.deepEqual(bids('qd ac jh jd tc 9h', [51, 40]).slice(1), ['12', '12', '12', '12']);
    // Or for letting the other team make a bid that wins them the game
    const over = (hand, scores) => choose({phase: 'bidding', hand: hand.split(' '), moves: ['pass', '5', '6', '12', '24'], scores, highest_bidder: 0, winning_bid: '4'});
    assert.equal(over('ks ts jh ad qd jd', [48, 45]), '12');
    assert.equal(over('9s td 9h ad qc jd', [48, 45]), 'pass');
    // Even without the right jack, which is never worth it otherwise
    assert.equal(over('9h qd ah 9d ad kd', [51, 42]), '12');
    assert.equal(over('9h qd ah 9d ad kd', [0, 0]), 'pass');
  });

  test('a long shot has to be the only way to stop the other team', () => {
    const over = (hand, highest_bidder, winning_bid, moves, scores) => choose({
      phase: 'bidding', hand: hand.split(' '), moves: moves.split(' '), highest_bidder, winning_bid, scores,
    });
    // The partner's 6 wouldn't leave any tricks, but their 4 would leave two
    assert.equal(over('qs ad jh kd ac js', 3, '6h', 'pass 6 12 24', [50, 45]), 'pass');
    assert.equal(over('qs ad jh kd ac js', 3, '4', 'pass 12 24', [50, 45]), '12');
    // A 5h would probably be made, and wouldn't leave enough tricks either
    assert.equal(over('as ah 9c ac qc kc', 0, '4', 'pass 5l 5h 5 6l 6h 6 12 24', [48, 40]), '5h');
    assert.equal(over('as ah 9c ac qc kc', 0, '4', 'pass 12 24', [48, 40]), '12');
    // That only puts off losing though, so a 12 with a better chance is worth more
    assert.equal(over('ah as ad ks jd kh', 0, '4', 'pass 5l 5h 5 6l 6h 6 12 24', [48, 43]), '12');
    // Holding a jack doesn't rule out the other suits
    assert.equal(over('9d ad qd ts ac jh', 0, '4', 'pass 5 6 12 24', [50, 43]), '12');
  });

  test('a last chance is worth taking on a hand that would usually be too weak, except to Ole', () => {
    const over = scores => BOT_NAMES.map(name => choose({
      phase: 'bidding', hand: 'as js jc 9c th qd'.split(' '), moves: ['pass', '5', '6', '12', '24'], highest_bidder: 0, winning_bid: '4', scores,
    }, [], name));
    assert.deepEqual(over([50, 46]), ['pass', '12', '12', '12', '12']);
    assert.ok(!over([0, 0]).includes('12'));
  });

  test('between bids that are about as safe, the one that costs less to miss is best', () => {
    const over = hand => choose({phase: 'bidding', hand: hand.split(' '), moves: ['pass', '12', '24'], highest_bidder: 0, winning_bid: '4', scores: [48, 45]});
    assert.equal(over('as kh jh ks ad ah'), '12');
    assert.equal(over('jh jd ah kh as ks'), '24');
  });

  test('a 12 takes a better hand when ahead, and a worse one when behind', () => {
    assert.equal(bids('jh ah kh 9h as tc', [0, 0])[2], '12');
    assert.equal(bids('jh ah kh 9h as tc', [20, 44])[2], '4');
    assert.equal(bids('jh ah qh as ks 9c', [0, 0])[2], '4');
    assert.equal(bids('jh ah qh as ks 9c', [48, 20])[2], '12');
  });

  test('most bots bid 4 on a worse hand when it could win the game for either team', () => {
    const hand = 'jd ah 9h as 9s tc';
    assert.deepEqual(bids(hand, [48, 48]), ['pass', '4', '4', '4', '4']);
    assert.deepEqual(bids(hand, [50, 48]), ['pass', '4', '4', '4', '4']);
    // At 51, the two tricks left over could win it for the other team, but a 5 would win it first
    assert.deepEqual(bids(hand, [51, 48]), ['pass', '5', '5', '5', '5']);
    for (const scores of [[0, 0], [48, 40], [40, 48]]) assert.deepEqual(bids(hand, scores), ['pass', '4', 'pass', 'pass', 'pass']);
  });

  test('going along takes a better hand when ahead, and a worse one when behind', () => {
    assert.equal(along('ad kd ac kc qs ts', [0, 0]), 'nyyyy');
    assert.equal(along('ad kd ac kc qs ts', [10, 40]), 'nynnn');
    assert.equal(along('ad kd ac 9c qs ts', [0, 0]), 'nynnn');
    assert.equal(along('ad kd ac 9c qs ts', [30, 10]), 'nyyyy');
    assert.equal(along('ad 9d ac 9c qs ts', [0, 0], '4'), 'nyyyy');
    assert.equal(along('ad 9d ac 9c qs ts', [20, 48], '4'), 'nnnnn');
    // Unless a single trick would win
    assert.equal(along('ad 9d ac 9c qs ts', [20, 51], '4'), 'yyyyy');
    assert.equal(along('9d td qd 9c tc qc', [20, 51], '4'), 'nnnnn');
    assert.equal(along('ad 9d ac 9c qs ts', [20, 51], '12'), 'nnnnn');
  });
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

  test('Lena goes along with 12 and up on weaker hands than the others, and Ole needs better ones', () => {
    const answers = bid => BOT_NAMES.map(name => along(bid, 'ad 9d ac 9c qs ts', name)).join('');
    assert.equal(answers('4'), 'nyyyy');
    for (const bid of ['12', '24', '48']) assert.equal(answers(bid), 'nynnn');
    for (const bid of ['4', '12']) {
      assert.equal(BOT_NAMES.map(name => along(bid, 'ad kd ac kc qs ts', name)).join(''), 'nyyyy');
      assert.equal(along(bid, 'jh 9d td 9c tc 9s', 'Ole (bot)'), 'y');
    }
  });

  test('nobody folds when that would lose the game', () => {
    // The bidder is player 0, so the first score is theirs
    const answers = (winning_bid, scores) => BOT_NAMES.map(name => choose({
      phase: 'going_along', winning_bid, hand: ['9d', 'td', 'qd', '9c', 'tc', 'qc'], moves: ['y', 'n'], highest_bidder: 0, scores,
    }, [], name)).join('');
    assert.equal(answers('4', [48, 45]), 'yyyyy');
    assert.equal(answers('4', [47, 45]), 'nnnnn');
    assert.equal(answers('4', [45, 48]), 'nnnnn');
    assert.equal(answers('12', [40, 0]), 'yyyyy');
    assert.equal(answers('24', [27, 0]), 'nnnnn');
    // A tie keeps the game going, even past the winning score
    assert.equal(answers('4', [53, 53]), 'yyyyy');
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
    // Even a low trump is worth more than that
    assert.equal(give('jh jd ah 9h as tc', 1), 'tc');
  });

  test('the partner gives a trump jack, then another ace, then the best trump', () => {
    assert.equal(give('jd jh ah as 9c tc', 3), 'jh');
    assert.equal(give('jd ah as kh 9c tc', 3), 'jd');
    assert.equal(give('ah kh as 9c tc qc', 3), 'as');
    assert.equal(give('9h ah kh ks 9c tc', 3), 'ah');
    assert.equal(give('kd ks 9c tc qc 9s', 3)[0], 'k');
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

  test('a bidder playing alone leads their highest trump, even if a better one is unseen', () => {
    const lead = winning_bid => choose({hand: ['jd', 'ah', 'as', '9c'], winning_bid});
    // Only the partner having the right jack can save the bid
    assert.equal(lead('12'), 'jd');
    assert.equal(lead('24'), 'jd');
    assert.equal(lead('4'), 'as');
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
  const bluff = (seen, played) => (seen.phase === 'bidding' && seen.moves.includes('24') ? '24' : sven(seen, played));
  let won = 0;
  for (let i = 0; i < 20; i++) won += play([sven, bluff]) === 0;
  assert.ok(won >= 15, `Won only ${won} of 20`);
});

test('bots only make legal moves', () => {
  const pick = items => items[Math.floor(Math.random() * items.length)];
  for (let i = 0; i < 500; i++) {
    const game = new Game(['Ann', 'Bob', 'Cy', 'Di']);
    game.scores = [0, 1].map(() => Math.floor(Math.random() * 52));
    // Players who move at random get the bots into rounds that they wouldn't on their own, such as a 48
    const players = [0, 1, 2, 3].map(() => (Math.random() < 0.5 ? pick(BOT_NAMES) : null));
    while (game.phase !== ROUND_OVER && game.phase !== GAME_OVER) {
      const [player] = game.waitingOn();
      const seen = game.viewFor(player);
      const name = players[player];
      const move = name ? chooseMove(name, seen, game.playedCards()) : pick(seen.moves);
      assert.ok(seen.moves.includes(move), `${name}: ${move} during ${game.phase}`);
      game.applyAction(player, game.phase, move);
    }
  }
});
