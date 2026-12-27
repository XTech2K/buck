// How bots play. A bot is given the same view of the game as a person in its seat, along with the
// cards that everyone has seen played, so it can't know anything that a person couldn't.

import * as bids from './bid.js';
import {DECK, SUITS, evalCard, trueSuit} from './deck.js';
import {WINNING_SCORE} from './game.js';

// How many tricks most bots need to expect from their own hand for each bid, leaving room for the partner's.
// These are about where bidding starts to score better than passing, from simulating the same deals both
// ways. A bid of 3 isn't listed, since only the first player can make it, and they do so instead of passing.
// Trump bids of 5 and 6 aren't either, since bots that made them didn't win any more often.
// Bids of 12 and up need every trick, so they go by the chance of that instead. A single weakness, such
// as a left jack that an opponent may have protected, matters far more there than the tricks in total.
// 'finalTricks' replaces 'tricks' once a 4 could win the game for either team. Passing then often hands the other team
// the chance, so a weaker 4 won more games in simulations.
// 'skipsLongShots' rules out bids that would fail more often than not, even when the score calls for being bold. Bots won
// just as many games without them, and they're no fun for a partner.
const NORMAL_BIDS = {
  tricks: {4: 2.8},
  finalTricks: {4: 2.2},
  highLowTricks: {4: 3.5, 5: 4.2, 6: 5.2},
  sweepChance: {12: 0.5, 24: 0.7, 48: 0.7},
  prefersSure: true,
  skipsLongShots: true,
};
// Bids more often than the others. It goes by the tricks in total even for 12 and up, so it overlooks some weaknesses.
// It also passes up a sure high or low bid of 4 or 5 for a riskier one, but never a hand that's sure to take every trick.
const AGGRESSIVE_BIDS = {
  tricks: {4: 2.3, 12: 3.2, 24: 4.3, 48: 4.5},
  highLowTricks: {4: 3, 5: 4.2, 6: 5.2},
  sweepChance: {},
  prefersSure: false,
  skipsLongShots: true,
};
// Only bids that were made over 90% of the time in simulations, even with both opponents going along. A trump bid of
// 6 isn't listed, since good cards can hide a likely loser. High and low bids aren't either, so it only makes sure ones.
const CAUTIOUS_BIDS = {
  tricks: {4: 3.4, 5: 3.8},
  highLowTricks: {},
  sweepChance: {12: 0.9, 24: 0.9, 48: 0.9},
  prefersSure: true,
};
const SWEEP_DEALS = 200;
// Hands that expect fewer tricks than this have next to no chance, so working it out would waste time
const SWEEP_TRICKS = 3;
// How many tricks a bot needs to expect before it goes along, unless it has a sure one. Going along and taking
// nothing loses at least 6, so with two weak hands it's better to fold, from simulating the same deals both ways.
// 'alone' is for bids of 12 and up, where the bidder plays alone. From about 2, bidding 24 on a strong hand that isn't
// worth it starts to pay off if both opponents need that many. Weaker hands can't bluff, since sure tricks always go along.
const NORMAL_ALONG = {together: 1.3, alone: 1.8};
const AGGRESSIVE_ALONG = {together: 1.3, alone: 1.3};
const CAUTIOUS_ALONG = {together: 2.2, alone: 2.2};

// How much lower the numbers above get when the score calls for a bot to be as bold as it can, if it follows the score
// fully. Moving the ones for bids under 12 in the same way didn't win any more games in simulations.
const SCORE_SHIFTS = {sweepChance: 0.4, along: {together: 0.3, alone: 1}};
// How closely each kind of bot follows the score, from 0 for not at all to 1 for fully
const NORMAL_SCORE_SENSE = 0.75;
const SLIGHT_SCORE_SENSE = 0.5;
// However far ahead a bot is, a hand with this chance of taking every trick is good enough for 12 and up
const MAX_SWEEP_CHANCE = 0.95;
// How many tricks to expect before going along against 4, 5 and 6 when a single trick would win the game
const LAST_TRICK_ALONG = 1.2;

const TRUMP_TRICKS = {14: 1, 13: 0.9, 12: 0.75, 11: 0.6, 10: 0.5, 9: 0.4, 8: 0.35, 7: 0.3};

const total = numbers => numbers.reduce((sum, n) => sum + n, 0);

/** The lowest or highest scoring item, or undefined if there are none. */
const lowest = (items, score) => items.reduce((best, item) => (best === undefined || score(item) < score(best) ? item : best), undefined);
const highest = (items, score) => lowest(items, item => -score(item));

/** A card's strength when its own suit is led. */
const strength = (card, {trump, modifier}) => evalCard(card, trump, trueSuit(card, trump), modifier);

/** Roughly how many tricks a hand will take. trump is null for high and low bids. */
function expectedTricks(hand, {trump, modifier}) {
  const contract = {trump, modifier};
  return total(SUITS.map(suit => {
    const strengths = hand.filter(card => trueSuit(card, trump) === suit).map(card => strength(card, contract)).sort((a, b) => b - a);
    if (suit === trump) return total(strengths.map(value => TRUMP_TRICKS[value])) + 0.25 * Math.max(0, strengths.length - 3);
    // An ace is 6, a king is 5 and so on, or the other way around for low bids
    const run = strengths.findIndex((value, i) => value !== 6 - i);
    const winners = run === -1 ? strengths.length : run;
    if (trump !== null) return [0, 0.65, 0.95][Math.min(winners, 2)] + (strengths[0] === 5 && strengths.length > 1 ? 0.2 : 0);
    return winners * 0.9 + (winners > 0 ? 0.25 : 0.1) * (strengths.length - winners);
  }));
}

/** Random numbers from 0 to 1 that are the same every time, so that a bot always bids the same on a hand. */
function repeatableRandom() {
  let state = 1;
  return () => {
    state = Math.imul(state, 48271) >>> 0;
    state = (state ^ (state >>> 15)) >>> 0 || 1;
    return state / 2 ** 32;
  };
}

/** Whether an opponent can take a trick from a bidder who plays alone, and leads their best cards first. */
function canBeStopped(hand, opponents, trump) {
  const contract = {trump, modifier: null};
  return SUITS.some(suit => {
    const strengths = cards => cards.filter(card => trueSuit(card, trump) === suit).map(card => strength(card, contract));
    const mine = strengths(hand).sort((a, b) => b - a);
    return opponents.some(opponent => {
      const theirs = strengths(opponent);
      // Trump that is left over once the bidder runs out can take a card of another suit
      if (suit === trump && theirs.length > mine.length && mine.length < hand.length) return true;
      // They follow with their lowest cards, so their best one is protected by each of the others
      const rounds = Math.min(mine.length, theirs.length);
      return rounds > 0 && Math.max(...theirs) > mine[rounds - 1];
    });
  });
}

/** The chance that a hand takes every trick without the partner, from dealing out the unseen cards many times. */
export function sweepChance(hand, trump, exchanging) {
  const random = repeatableRandom();
  const unseen = DECK.filter(card => !hand.includes(card));
  const given = exchanging ? chooseExchange({moves: hand, player: 0, highest_bidder: 0, trump}) : null;
  let swept = 0;
  for (let i = 0; i < SWEEP_DEALS; i++) {
    for (let j = unseen.length - 1; j > 0; j--) {
      const k = Math.floor(random() * (j + 1));
      [unseen[j], unseen[k]] = [unseen[k], unseen[j]];
    }
    const partner = unseen.slice(12);
    const final = exchanging
      ? [...hand.filter(card => card !== given), chooseExchange({moves: partner, player: 2, highest_bidder: 0, trump})]
      : hand;
    if (!canBeStopped(final, [unseen.slice(0, 6), unseen.slice(6, 12)], trump)) swept++;
  }
  return swept / SWEEP_DEALS;
}

function bestTrump(hand) {
  return highest(SUITS, trump => expectedTricks(hand, {trump, modifier: null}));
}

/**
 * How many tricks a hand is sure to take on a high or low bid. Without all four aces, or nines for low, an opponent
 * could run a suit before this hand gets the lead, so none are sure.
 */
function sureHighLowTricks(hand, modifier) {
  const best = modifier === 'l' ? '9' : 'a';
  if (!SUITS.every(suit => hand.includes(best + suit))) return 0;
  return total(SUITS.map(suit => {
    const strengths = hand.filter(card => card[1] === suit).map(card => strength(card, {trump: null, modifier})).sort((a, b) => b - a);
    const run = strengths.findIndex((value, i) => value !== 6 - i);
    return run === -1 ? strengths.length : run;
  }));
}

/** How close a score is to winning, from 0 at 20 points or fewer to 1 when a bid of 4 would do it. */
const closeness = score => Math.min(1, Math.max(0, (score - 20) / (WINNING_SCORE - 24)));

/**
 * How bold the score calls for a bot to be. It's 1 when the other team is about to win, since there may not be
 * another chance, and -1 when only the bot's own team is, since a big loss is the main way to let the others back in.
 */
function boldness({scores, player}) {
  const [ours, theirs] = [scores[player % 2], scores[1 - player % 2]].map(closeness);
  return theirs - ours * (1 - theirs);
}

/** Whether making a bid is sure to win the game, even if the other team takes every trick that's left over. */
function winsGame(bid, {scores, player}) {
  const value = bids.value(bid);
  const ours = scores[player % 2] + value;
  return ours >= WINNING_SCORE && ours > scores[1 - player % 2] + Math.max(0, 6 - value);
}

/** Whether the partner has the highest bid, and making it would win the game. A 3 doesn't count, since they may have had to bid it. */
function partnerWinsGame(view) {
  const {highest_bidder, winning_bid, player} = view;
  return highest_bidder === (player + 2) % 4 && bids.value(winning_bid) > 3 && winsGame(winning_bid, view);
}

/** Whether the other team could win the game with the tricks that are left over when this bid is made. */
function leftoversLoseGame(bid, {scores, player}) {
  const theirs = scores[1 - player % 2] + Math.max(0, 6 - bids.value(bid));
  return theirs >= WINNING_SCORE && theirs > scores[player % 2] + bids.value(bid);
}

/** Whether a hand makes a bid however the other cards are dealt. */
function cannotFail(bid, hand, trump) {
  const modifier = bids.modifier(bid);
  if (modifier !== null) return sureHighLowTricks(hand, modifier) >= bids.value(bid);
  // The bidder doesn't know which card they'll be given
  if (bid === '12') return false;
  // Opponents stop a bidder one suit at a time, and are at their best with every unseen card of it. So if one who had
  // all the unseen cards couldn't, nobody can
  return !canBeStopped(hand, [DECK.filter(card => !hand.includes(card))], trump);
}

/** Roughly how likely a hand is to make a bid, for comparing bids that would all win the game. It's 1 only if the bid can't fail. */
function chanceToMake(bid, hand, trump) {
  if (cannotFail(bid, hand, trump)) return 1;
  const value = bids.value(bid);
  const modifier = bids.modifier(bid);
  // How often good hands made these in simulations
  if (modifier !== null) return {4: 0.7, 5: 0.6, 6: 0.4}[value];
  if (value >= 12) return Math.min(0.99, sweepChance(hand, trump, value === 12));
  // A trump 4 was made 77% of the time with 2.8 expected tricks, and nearly always with 4. A 5 takes about half a trick more
  const missing = Math.max(0, 4.1 + (value - 4) / 2 - expectedTricks(hand, {trump, modifier}));
  return Math.min(0.99, Math.max(1 - 0.18 * missing ** 1.5, sweepChance(hand, trump, false)));
}

/**
 * Whether a bid is likelier to fail than not, whatever the numbers above say about the hand. These are the kinds of hands
 * that made their bid less than half the time in simulations against the other bots, counting it as made if they fold.
 */
function isLongShot(bid, hand, trump, view) {
  const value = bids.value(bid);
  const modifier = bids.modifier(bid);
  if (modifier !== null) {
    const best = modifier === 'l' ? '9' : 'a';
    return hand.filter(card => card[0] === best).length < (value === 4 ? 2 : 3);
  }
  const trumps = hand.filter(card => trueSuit(card, trump) === trump);
  const has = wanted => trumps.some(card => strength(card, {trump, modifier}) === wanted);
  const [right, left, ace] = [has(14), has(13), has(12)];
  if (value >= 12) {
    if (!right) return true;
    // Nobody folds when that would lose the game, so the hand has to take every trick
    if (winsGame(bid, view)) return sweepChance(hand, trump, value === 12) < 0.5;
    return !left && trumps.length < (ace ? 3 : 4);
  }
  if (trumps.length >= 3) return false;
  return trumps.length < 2 || !(right || (left && expectedTricks(hand, {trump, modifier}) >= NORMAL_BIDS.tricks[4]));
}

/** Makes the highest bid that the hand is worth by these thresholds, or passes if that isn't enough to beat the bids so far. */
function chooseBid(view, thresholds, scoreSense) {
  const {hand, moves} = view;
  const trump = bestTrump(hand);
  const bold = boldness(view) * scoreSense;
  // At 48 to 51, making a 4 can lose the game to the two tricks that are left over, so it isn't worth a weaker hand
  const eitherCouldWin = view.scores.every(score => score + 4 >= WINNING_SCORE) && !leftoversLoseGame('4', view);
  const tricks = (eitherCouldWin && thresholds.finalTricks) || thresholds.tricks;
  const isGood = bid => {
    if (bid === 'pass') return false;
    if (thresholds.skipsLongShots && isLongShot(bid, hand, trump, view)) return false;
    const modifier = bids.modifier(bid);
    if (bid in thresholds.sweepChance) {
      return expectedTricks(hand, {trump, modifier}) >= SWEEP_TRICKS
        && sweepChance(hand, trump, bid === '12') >= Math.min(MAX_SWEEP_CHANCE, thresholds.sweepChance[bid] - SCORE_SHIFTS.sweepChance * bold);
    }
    return modifier === null
      ? expectedTricks(hand, {trump, modifier}) >= tricks[bid]
      : expectedTricks(hand, {trump: null, modifier}) >= thresholds.highLowTricks[bids.value(bid)];
  };
  const isSure = bid => bid !== 'pass' && cannotFail(bid, hand, trump);
  // Moves are listed from low to high. If any would win the game, it's the safest that matters, and then the highest,
  // since that's the hardest to outbid
  let winning = moves.filter(bid => (isGood(bid) || isSure(bid)) && winsGame(bid, view)).reverse();
  if (partnerWinsGame(view)) {
    // A person would hate to lose the game because their partner took a winning bid from them
    winning = winning.filter(bid => cannotFail(bid, hand, trump));
    if (winning.length === 0) return 'pass';
  }
  const good = winning.length > 0 ? highest(winning, bid => chanceToMake(bid, hand, trump)) : moves.findLast(isGood);
  // A sure bid scores better than a risky trump bid of up to 12, but worse than a good 24. When far behind, that can be
  // a 24 that often fails, which won about as many games as the sure bid in simulations. A sure bid also isn't worth making
  // instead of one that would win the game, if the tricks left over could win it for the other team
  const sure = moves.findLast(isSure);
  if (sure && (thresholds.prefersSure || bids.value(sure) >= 6)) {
    const betterWin = winning.length > 0 && (winsGame(sure, view) || leftoversLoseGame(sure, view));
    if (!betterWin && !(good && bids.value(good) >= 24)) return sure;
  }
  // The first player can't pass, so a poor hand bids as little as possible
  return good ?? (moves.includes('pass') ? 'pass' : moves[0]);
}

/** Whether a hand has a trump that is sure to win a trick, with a lower trump to play under each one that could beat it. */
function hasSureTrick(hand, trump) {
  const trumps = cards => cards.filter(card => trueSuit(card, trump) === trump).map(card => strength(card, {trump, modifier: null}));
  const mine = trumps(hand);
  const others = trumps(DECK.filter(card => !hand.includes(card)));
  return mine.some(value => others.filter(other => other > value).length <= mine.filter(other => other < value).length);
}

/** Whether the bidders win the game if both opponents fold, since that gives them their bid. */
function foldingLosesGame({scores, highest_bidder, winning_bid}) {
  const theirs = scores[highest_bidder % 2] + bids.value(winning_bid);
  return theirs >= WINNING_SCORE && theirs > scores[1 - highest_bidder % 2];
}

function chooseGoingAlong(view, {together, alone}, scoreSense) {
  const {hand, trump, winning_bid, scores, player, highest_bidder} = view;
  if (foldingLosesGame(view)) return 'y';
  const oneTrickWins = scores[player % 2] + 1 >= WINNING_SCORE && scores[player % 2] + 1 > scores[highest_bidder % 2];
  if (oneTrickWins && bids.value(winning_bid) < 12 && expectedTricks(hand, {trump, modifier: null}) >= LAST_TRICK_ALONG) return 'y';
  const [tricks, shift] = bids.value(winning_bid) >= 12 ? [alone, SCORE_SHIFTS.along.alone] : [together, SCORE_SHIFTS.along.together];
  const needed = tricks - shift * boldness(view) * scoreSense;
  return hasSureTrick(hand, trump) || expectedTricks(hand, {trump, modifier: null}) >= needed ? 'y' : 'n';
}

/** On a bid of 12, the bidder gives away their worst card, and their partner gives their most useful one. */
function chooseExchange({moves, player, highest_bidder, trump}) {
  const value = card => strength(card, {trump, modifier: null});
  // Between equally weak cards, keep one that can follow the ace of its suit
  const followsAce = card => trueSuit(card, trump) !== trump && moves.includes('a' + card[1]);
  if (player === highest_bidder) return lowest(moves, card => value(card) + (followsAce(card) ? 0.5 : 0));
  // The trump jacks come first, then an ace of another suit, and then the best trump
  return highest(moves, card => {
    if (value(card) >= 13) return 100 + value(card);
    if (card[0] === 'a' && card[1] !== trump) return 50;
    return value(card);
  });
}

function chooseCard(view, played) {
  const {moves, hand, trump, trick, leader, player, highest_bidder, exchanged} = view;
  if (moves.length === 1) return moves[0];
  const contract = {trump, modifier: bids.modifier(view.winning_bid)};
  const suitOf = card => trueSuit(card, trump);
  const value = card => strength(card, contract);

  // The bidder's exchanged card is out of play, since their partner is sitting out
  const gone = [...played, ...hand, ...(exchanged && player === highest_bidder ? [exchanged] : [])];
  const unseen = DECK.filter(card => !gone.includes(card));
  const isBest = card => !unseen.some(other => suitOf(other) === suitOf(card) && value(other) > value(card));
  // Throws away weak cards, keeping trump and any card that is the best left in its suit
  const worst = () => lowest(moves, card => value(card) + (isBest(card) && suitOf(card) !== trump ? 6 : 0));

  if (trick[leader] === null) {
    // A bidder who plays alone needs every trick, so any better card has to be out of play in their partner's hand
    if (player === highest_bidder && bids.value(view.winning_bid) >= 12) {
      const mine = moves.filter(card => suitOf(card) === trump);
      if (mine.length > 0 && unseen.some(card => suitOf(card) === trump)) return highest(mine, value);
      return moves.find(isBest) ?? highest(moves, value);
    }
    const best = moves.filter(isBest);
    const trumps = best.filter(card => suitOf(card) === trump);
    const others = best.filter(card => suitOf(card) !== trump);
    // The bidding team draws out trump first, so that its other good cards aren't trumped
    const bidding = highest_bidder % 2 === player % 2;
    const drawTrump = bidding && unseen.some(card => suitOf(card) === trump);
    return (drawTrump ? trumps[0] ?? others[0] : others[0] ?? trumps[0]) ?? worst();
  }

  const led = suitOf(trick[leader]);
  const inTrick = card => evalCard(card, trump, led, contract.modifier);
  const cards = trick.map((card, seat) => ({card, seat})).filter(({card}) => card !== null);
  const winning = highest(cards, ({card}) => inTrick(card));
  if (winning.seat % 2 === player % 2) return worst();

  const winners = moves.filter(card => inTrick(card) > inTrick(winning.card));
  if (winners.length === 0) return worst();
  const cheapest = lowest(winners, inTrick);
  // The opponent on the left plays next, unless they led or are sitting out
  const next = (player + 1) % 4;
  const opponentsLeft = trick[next] === null && next !== view.sitting_out;
  // With nobody left to beat it, or when trumping in, the cheapest winner will do
  if (!opponentsLeft || (led !== trump && suitOf(cheapest) === trump)) return cheapest;
  return lowest(winners.filter(isBest), inTrick) ?? highest(winners, inTrick);
}

// How a bot makes each kind of move, by the phase of the game
const NORMAL = {
  bidding: view => chooseBid(view, NORMAL_BIDS, NORMAL_SCORE_SENSE),
  trump: view => bestTrump(view.hand),
  going_along: view => chooseGoingAlong(view, NORMAL_ALONG, NORMAL_SCORE_SENSE),
  exchange: chooseExchange,
  playing: chooseCard,
};

/** Every bot by name, in the order they're listed. To make one play differently, replace any of its moves. */
const BOTS = {
  'Ole (bot)': {
    ...NORMAL,
    bidding: view => chooseBid(view, CAUTIOUS_BIDS, SLIGHT_SCORE_SENSE),
    going_along: view => chooseGoingAlong(view, CAUTIOUS_ALONG, SLIGHT_SCORE_SENSE),
  },
  'Lena (bot)': {
    ...NORMAL,
    bidding: view => chooseBid(view, AGGRESSIVE_BIDS, SLIGHT_SCORE_SENSE),
    going_along: view => chooseGoingAlong(view, AGGRESSIVE_ALONG, SLIGHT_SCORE_SENSE),
  },
  'Sven (bot)': NORMAL,
  'Inga (bot)': NORMAL,
  'Gunnar (bot)': NORMAL,
};

export const BOT_NAMES = Object.keys(BOTS);

/** Chooses one of view.moves for a bot. view is what Game.viewFor gives this player, and played is Game.playedCards. */
export function chooseMove(name, view, played) {
  return BOTS[name][view.phase](view, played);
}
