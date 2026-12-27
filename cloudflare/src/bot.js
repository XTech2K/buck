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
const NORMAL_BIDS = {
  tricks: {4: 2.8},
  highLowTricks: {4: 3.5, 5: 4.2, 6: 5.2},
  sweepChance: {12: 0.5, 24: 0.7, 48: 0.7},
  prefersSure: true,
};
// Bids more often than pays off. It goes by the tricks in total even for 12 and up, so it overlooks weaknesses.
// It also passes up a sure high or low bid for a riskier one.
const AGGRESSIVE_BIDS = {
  tricks: {4: 2.3, 12: 3.2, 24: 4.3, 48: 4.5},
  highLowTricks: {4: 3, 5: 4.2, 6: 5.2},
  sweepChance: {},
  prefersSure: false,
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

/** Makes the highest bid that the hand is worth by these thresholds, or passes if that isn't enough to beat the bids so far. */
function chooseBid({hand, moves}, thresholds) {
  const trump = bestTrump(hand);
  // Moves are listed from low to high
  const good = moves.findLast(bid => {
    if (bid === 'pass') return false;
    const modifier = bids.modifier(bid);
    if (bid in thresholds.sweepChance) {
      return expectedTricks(hand, {trump, modifier}) >= SWEEP_TRICKS && sweepChance(hand, trump, bid === '12') >= thresholds.sweepChance[bid];
    }
    return modifier === null
      ? expectedTricks(hand, {trump, modifier}) >= thresholds.tricks[bid]
      : expectedTricks(hand, {trump: null, modifier}) >= thresholds.highLowTricks[bids.value(bid)];
  });
  // A sure bid scores better than a risky trump bid of up to 12, but worse than a likely 24
  const sure = moves.findLast(bid => bids.modifier(bid) !== null && sureHighLowTricks(hand, bids.modifier(bid)) >= bids.value(bid));
  if (thresholds.prefersSure && sure && !(good && bids.value(good) >= 24)) return sure;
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

function chooseGoingAlong(view, {together, alone}) {
  const {hand, trump, winning_bid} = view;
  if (foldingLosesGame(view)) return 'y';
  const needed = bids.value(winning_bid) >= 12 ? alone : together;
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
  bidding: view => chooseBid(view, NORMAL_BIDS),
  trump: view => bestTrump(view.hand),
  going_along: view => chooseGoingAlong(view, NORMAL_ALONG),
  exchange: chooseExchange,
  playing: chooseCard,
};

/** Every bot by name, in the order they're listed. To make one play differently, replace any of its moves. */
const BOTS = {
  'Ole (bot)': {
    ...NORMAL,
    bidding: view => chooseBid(view, CAUTIOUS_BIDS),
    going_along: view => chooseGoingAlong(view, CAUTIOUS_ALONG),
  },
  'Lena (bot)': {
    ...NORMAL,
    bidding: view => chooseBid(view, AGGRESSIVE_BIDS),
    going_along: view => chooseGoingAlong(view, AGGRESSIVE_ALONG),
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
