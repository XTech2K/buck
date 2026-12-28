// How bots play. A bot is given the same view of the game as a person in its seat, along with the
// cards that everyone has seen played, so it can't know anything that a person couldn't.

import * as bids from './bid.js';
import {DECK, SUITS, evalCard, trueSuit} from './deck.js';
import {WINNING_SCORE} from './game.js';

// How every bot plays, except where its own entry in BOTS says otherwise. Rules that aren't about personality belong here or
// in the functions below, so that they apply to every bot.
//
// 'tricks' and 'highLowTricks' are how many tricks a bot needs to expect from its own hand for each bid, leaving room for the
// partner's. These are about where bidding starts to score better than passing, from simulating the same deals both ways.
// A bid of 3 isn't listed, since only the first player can make it, and they do so instead of passing. Trump bids of 5 and 6
// aren't either, since bots that made them didn't win any more often.
// 'finalTricks' replaces 'tricks' once a 4 could win the game for either team. Passing then often hands the other team
// the chance, so a weaker 4 won more games in simulations.
// 'sweepChance' is for bids of 12 and up. They need every trick, so they go by the chance of that instead. A single weakness,
// such as a left jack that an opponent may have protected, matters far more there than the tricks in total.
// 'along' is how many tricks a bot needs to expect before it goes along, unless it has a sure one. Going along and taking
// nothing loses at least 6, so with two weak hands it's better to fold, from simulating the same deals both ways. 'alone' is for
// bids of 12 and up, where the bidder plays alone. From about 2, bidding 24 on a strong hand that isn't worth it starts to
// pay off if both opponents need that many. Weaker hands can't bluff, since sure tricks always go along.
// 'scoreSense' is how closely a bot follows the score, from 0 for not at all to 1 for fully.
// 'lastChance' is the chance that a bid needs when it may be the last chance to win. Passing wins less often than this, since
// it takes the other team missing their bid.
const SHARED = {
  tricks: {4: 2.8},
  finalTricks: {4: 2.2},
  highLowTricks: {4: 3.5, 5: 4.2, 6: 5.2},
  sweepChance: {12: 0.5, 24: 0.7, 48: 0.7},
  along: {together: 1.3, alone: 1.8},
  scoreSense: 0.75,
  lastChance: 0.25,
  prefersRisk: false,
};

/** Every bot by name, in the order they're listed, with only what sets it apart from SHARED. */
const BOTS = {
  // Cautious. Its trump bids were made over 90% of the time in simulations, even with both opponents going along. A trump
  // bid of 6 isn't listed, since good cards can hide a likely loser. It only makes high and low bids that are sure.
  'Ole (bot)': {
    tricks: {4: 3.4, 5: 3.8},
    finalTricks: {4: 3.4, 5: 3.8},
    highLowTricks: {},
    sweepChance: {12: 0.9, 24: 0.9, 48: 0.9},
    along: {together: 2.2, alone: 2.2},
    scoreSense: 0.5,
    lastChance: 0.5,
  },
  // Aggressive. Enough tricks in total are also a reason for it to bid 12 and up, so it overlooks some weaknesses. It passes
  // up a sure high or low bid of 4 or 5 for a riskier one that is worth more.
  'Lena (bot)': {
    tricks: {4: 2.3, 12: 3.2, 24: 4.3, 48: 4.5},
    finalTricks: {4: 2.2, 12: 3.2, 24: 4.3, 48: 4.5},
    highLowTricks: {4: 3, 5: 4.2, 6: 5.2},
    along: {together: 1.3, alone: 1.3},
    scoreSense: 0.5,
    prefersRisk: true,
  },
  'Sven (bot)': {},
  'Inga (bot)': {},
  'Gunnar (bot)': {},
};

export const BOT_NAMES = Object.keys(BOTS);
const settingsFor = name => ({...SHARED, ...BOTS[name]});

const SWEEP_DEALS = 200;
// Hands that expect fewer tricks than this have next to no chance, so working it out would waste time
const SWEEP_TRICKS = 3;
// Nobody makes a bid with a lower chance than this, unless it may be the last chance to win
const LONG_SHOT = 0.5;
// A last chance needs at least this if a likelier bid would keep the other team from winning. That only puts off losing, so
// with more than this, going for the win did better in simulations
const LAST_CHANCE_OVER_STOPPING = 0.3;
const PLAYED_DEALS = 200;
// A trump that expects this many fewer tricks than another is almost never better, so it isn't worth playing out. Smaller gaps
// often are, since the tricks in total can be misleading, such as by counting a jack for two suits
const CLOSE_TRICKS = 1;
// Smaller differences than this between two chances are mostly luck, with that many deals
const CLOSE_CHANCES = 0.03;

// How much lower the numbers above get when the score calls for a bot to be as bold as it can, if it follows the score
// fully. Moving the ones for bids under 12 in the same way didn't win any more games in simulations.
const SCORE_SHIFTS = {sweepChance: 0.4, along: {together: 0.3, alone: 1}};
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

function shuffle(cards, random) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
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
    shuffle(unseen, random);
    const partner = unseen.slice(12);
    const final = exchanging
      ? [...hand.filter(card => card !== given), chooseExchange({moves: partner, player: 2, highest_bidder: 0, trump})]
      : hand;
    if (!canBeStopped(final, [unseen.slice(0, 6), unseen.slice(6, 12)], trump)) swept++;
  }
  return swept / SWEEP_DEALS;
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

/**
 * Whether a bid would win the game when the other team probably wins it otherwise, with the bid they already have or with the
 * tricks that are left over from the partner's bid, or from a 4 if the partner doesn't have the highest bid.
 */
function isLastChance(bid, view) {
  const {highest_bidder, winning_bid, player, scores} = view;
  const theyHaveBid = highest_bidder !== null && highest_bidder % 2 !== player % 2;
  const theyWouldWin = theyHaveBid && winsGame(winning_bid, {scores, player: highest_bidder});
  const otherwise = highest_bidder === (player + 2) % 4 ? winning_bid : '4';
  return winsGame(bid, view) && (theyWouldWin || leftoversLoseGame(otherwise, view));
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

/** Plays out one round between bots, and says whether the bidder makes their bid. The bidder is player 0. */
function playsOut(bid, hands, trump, scores) {
  const value = bids.value(bid);
  const alone = value >= 12;
  const seen = {highest_bidder: 0, winning_bid: bid, trump, scores, sitting_out: alone ? 2 : null, exchanged: null};
  if (bids.canFold(bid) && ![1, 3].some(player => chooseGoingAlong({...seen, player, hand: hands[player]}, SHARED) === 'y')) return true;
  if (value === 12) {
    const [given, received] = [0, 2].map(player => chooseExchange({...seen, player, moves: hands[player]}));
    hands[0] = [...hands[0].filter(card => card !== given), received];
    seen.exchanged = given;
  }
  const needed = Math.min(value, 6);
  const taken = [0, 0];
  const played = [];
  let leader = trump === null ? 1 : 0;
  while (taken[0] < needed && taken[1] <= 6 - needed) {
    const trick = [null, null, null, null];
    let led = null;
    for (let i = 0; i < 4; i++) {
      const player = (leader + i) % 4;
      if (player === seen.sitting_out) continue;
      const hand = hands[player];
      const following = hand.filter(card => trueSuit(card, trump) === led);
      const card = chooseCard({...seen, player, hand, moves: following.length > 0 ? following : hand, trick, leader}, played);
      led ??= trueSuit(card, trump);
      trick[player] = card;
      played.push(card);
      hands[player] = hand.filter(other => other !== card);
    }
    const strengths = trick.map(card => (card === null ? -1 : evalCard(card, trump, led, bids.modifier(bid))));
    leader = strengths.indexOf(Math.max(...strengths));
    taken[leader % 2]++;
  }
  return taken[0] >= needed;
}

/** The chance that a hand makes a bid, counting it as made if both opponents fold, from playing it out many times. */
export function chanceToMake(bid, hand, trump, {scores, player}) {
  const random = repeatableRandom();
  const unseen = DECK.filter(card => !hand.includes(card));
  const ours = [scores[player % 2], scores[1 - player % 2]];
  let made = 0;
  for (let i = 0; i < PLAYED_DEALS; i++) {
    shuffle(unseen, random);
    const hands = [hand, unseen.slice(0, 6), unseen.slice(12), unseen.slice(6, 12)];
    if (playsOut(bid, hands, trump, ours)) made++;
  }
  return made / PLAYED_DEALS;
}

/** Every trump that could be the best one for a hand. */
function closeTrumps(hand) {
  const tricks = trump => expectedTricks(hand, {trump, modifier: null});
  const most = Math.max(...SUITS.map(tricks));
  return SUITS.filter(trump => tricks(trump) >= most - CLOSE_TRICKS);
}

/** The trump that a hand would choose for a bid. chance gives the chance of making a bid with a trump. */
function bestTrump(bid, hand, chance) {
  const sure = SUITS.find(trump => cannotFail(bid, hand, trump));
  if (sure) return sure;
  const close = closeTrumps(hand);
  return close.length === 1 ? close[0] : highest(close, trump => chance(bid, trump));
}

/** The safest of these bids, from high to low. If several are about as safe, it's the one that costs the least to miss. */
function safestBid(options, chance) {
  const best = Math.max(...options.map(chance));
  // If they can't fail, the highest is the hardest to outbid
  if (best === 1) return options.find(bid => chance(bid) === 1);
  return lowest(options.filter(bid => chance(bid) >= best - CLOSE_CHANCES), bid => Math.max(bids.value(bid), 6));
}

/** Makes the highest bid that the hand is worth to this bot, or passes if that isn't enough to beat the bids so far. */
function chooseBid(view, settings) {
  const {hand, moves} = view;
  // Playing out a bid takes a while, so it's only done once for each trump
  const chances = {};
  const chance = (bid, trump) => (chances[bid + ' ' + trump] ??= chanceToMake(bid, hand, trump, view));
  const sweeps = {};
  const sweep = (trump, exchanging) => (sweeps[trump + exchanging] ??= sweepChance(hand, trump, exchanging));
  const trumpFor = bid => (bids.modifier(bid) === null ? bestTrump(bid, hand, chance) : null);
  const bold = boldness(view) * settings.scoreSense;
  // At 48 to 51, making a 4 can lose the game to the two tricks that are left over, so it isn't worth a weaker hand
  const eitherCouldWin = view.scores.every(score => score + 4 >= WINNING_SCORE) && !leftoversLoseGame('4', view);
  const tricks = eitherCouldWin ? settings.finalTricks : settings.tricks;
  const mostTricks = Math.max(...SUITS.map(trump => expectedTricks(hand, {trump, modifier: null})));
  const isWorthIt = bid => {
    const modifier = bids.modifier(bid);
    if (modifier !== null) return expectedTricks(hand, {trump: null, modifier}) >= settings.highLowTricks[bids.value(bid)];
    if (mostTricks >= tricks[bid]) return true;
    if (!(bid in settings.sweepChance) || mostTricks < SWEEP_TRICKS) return false;
    const needed = Math.min(MAX_SWEEP_CHANCE, settings.sweepChance[bid] - SCORE_SHIFTS.sweepChance * bold);
    // If any trump is good enough, so is the one that the bot would choose, since that has an even better chance
    return closeTrumps(hand).some(trump => sweep(trump, bid === '12') >= needed);
  };
  const isSure = bid => bid !== 'pass' && (bids.modifier(bid) === null ? SUITS : [null]).some(trump => cannotFail(bid, hand, trump));
  const chanceFor = bid => (isSure(bid) ? 1 : Math.min(0.99, chance(bid, trumpFor(bid))));
  const isGood = bid => bid !== 'pass' && isWorthIt(bid) && chanceFor(bid) >= LONG_SHOT;
  const isLikely = bid => isSure(bid) || isGood(bid);
  // The usual limits don't matter for a last chance, since there's little to lose
  const isWorthLastChance = bid => {
    if (!isLastChance(bid, view)) return false;
    const canStopThem = moves.some(other => !leftoversLoseGame(other, view) && isLikely(other));
    return chanceFor(bid) >= (canStopThem ? Math.max(settings.lastChance, LAST_CHANCE_OVER_STOPPING) : settings.lastChance);
  };
  // Moves are listed from low to high. If any would win the game, it's the safest that matters
  let winning = moves.filter(bid => winsGame(bid, view) && (isLikely(bid) || isWorthLastChance(bid))).reverse();
  if (partnerWinsGame(view)) {
    // A person would hate to lose the game because their partner took a winning bid from them
    winning = winning.filter(isSure);
    if (winning.length === 0) return 'pass';
  }
  const good = winning.length > 0 ? safestBid(winning, chanceFor) : moves.findLast(bid => isGood(bid));
  // A sure bid scores better than a risky trump bid of up to 12, but worse than a good 24. When far behind, that can be
  // a 24 that often fails, which won about as many games as the sure bid in simulations. A sure bid also isn't worth making
  // instead of one that would win the game, if the tricks left over could win it for the other team
  const sure = moves.findLast(isSure);
  const takesRisk = () => settings.prefersRisk && good && bids.value(sure) < 6 && bids.value(good) > bids.value(sure);
  if (sure && !takesRisk()) {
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

function chooseGoingAlong(view, {along: {together, alone}, scoreSense}) {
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

// How bots make each kind of move, by the phase of the game
const MOVES = {
  bidding: chooseBid,
  trump: view => bestTrump(view.winning_bid, view.hand, (bid, trump) => chanceToMake(bid, view.hand, trump, view)),
  going_along: chooseGoingAlong,
  exchange: chooseExchange,
  playing: (view, settings, played) => chooseCard(view, played),
};

/** Chooses one of view.moves for a bot. view is what Game.viewFor gives this player, and played is Game.playedCards. */
export function chooseMove(name, view, played) {
  return MOVES[view.phase](view, settingsFor(name), played);
}
