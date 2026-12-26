// How bots play. A bot is given the same view of the game as a person in its seat, along with the
// cards that everyone has seen played, so it can't know anything that a person couldn't.

import * as bids from './bid.js';
import {DECK, SUITS, evalCard, trueSuit} from './deck.js';

// How many tricks a bot needs to expect from its own hand for each bid. These come from simulating
// thousands of rounds, and leave room for the partner's tricks. They're the points where the bid
// is made often enough to be worth the risk. Trump bids of 5 and 6 aren't listed, since a hand that
// good does better with 12, where the partner's card can cover a weakness.
const BID_TRICKS = {3: 1.5, 4: 2.3, 12: 3.2, 24: 4.3, 48: 4.5};
const HIGH_LOW_TRICKS = {4: 3, 5: 4.2, 6: 5.2};
// How many tricks a bot needs to expect before it goes along. Against 4, 5 and 6 the simulations did
// better by always going along, since two opponents nearly always take a trick between them
// Against 12 and up this goes along a little more often than pays off, or people could win by bluffing
const ALONG_TRICKS = {4: 0, 5: 0, 6: 0, 12: 1.3, 24: 1.3, 48: 1.3};

const TRUMP_TRICKS = {14: 1, 13: 0.9, 12: 0.75, 11: 0.6, 10: 0.5, 9: 0.4, 8: 0.35, 7: 0.3};

const total = numbers => numbers.reduce((sum, n) => sum + n, 0);

/** The lowest or highest scoring item, or undefined if there are none. */
const lowest = (items, score) => items.reduce((best, item) => (best === undefined || score(item) < score(best) ? item : best), undefined);
const highest = (items, score) => lowest(items, item => -score(item));

/** A card's strength when its own suit is led. */
const strength = (card, {trump, modifier}) => evalCard(card, trump, trueSuit(card, trump), modifier);

/** Roughly how many tricks a hand will take. trump is null for high and low bids. */
export function expectedTricks(hand, {trump, modifier}) {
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

function bestTrump(hand) {
  return highest(SUITS, trump => expectedTricks(hand, {trump, modifier: null}));
}

/** Makes the highest bid that the hand is worth, or passes if that isn't enough to beat the bids so far. */
function chooseBid({hand, moves}) {
  const trump = bestTrump(hand);
  const good = moves.filter(bid => {
    if (bid === 'pass') return false;
    const modifier = bids.modifier(bid);
    return modifier === null
      ? expectedTricks(hand, {trump, modifier}) >= BID_TRICKS[bid]
      : expectedTricks(hand, {trump: null, modifier}) >= HIGH_LOW_TRICKS[bids.value(bid)];
  });
  // Moves are listed from low to high. The first player can't pass, so a poor hand bids as little as possible
  return good.at(-1) ?? (moves.includes('pass') ? 'pass' : moves[0]);
}

function chooseGoingAlong({hand, trump, winning_bid}) {
  return expectedTricks(hand, {trump, modifier: null}) >= ALONG_TRICKS[bids.value(winning_bid)] ? 'y' : 'n';
}

/** On a bid of 12, the bidder gives away their worst card, and their partner gives their most useful one. */
function chooseExchange({moves, player, highest_bidder, trump}) {
  const value = card => strength(card, {trump, modifier: null});
  if (player === highest_bidder) return lowest(moves, value);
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

/** Chooses one of view.moves. view is what Game.viewFor gives this player, and played is Game.playedCards. */
export function chooseMove(view, played) {
  switch (view.phase) {
    case 'bidding': return chooseBid(view);
    case 'trump': return bestTrump(view.hand);
    case 'going_along': return chooseGoingAlong(view);
    case 'exchange': return chooseExchange(view);
    case 'playing': return chooseCard(view, played);
  }
}
