import {IllegalAction} from './errors.js';

// Cards are written as their value and suit, such as 'th' for the ten of hearts
export const SUITS = ['d', 'h', 'c', 's'];
const SUIT_NAMES = ['diamonds', 'hearts', 'clubs', 'spades'];
const VALUES = ['9', 't', 'j', 'q', 'k', 'a'];

export const DECK = SUITS.flatMap(suit => VALUES.map(value => value + suit));

const isRed = suit => suit === 'd' || suit === 'h';

/** A random whole number below max, without favouring any of them. */
function randomBelow(max) {
  const limit = Math.floor(2 ** 32 / max) * max;
  const buffer = new Uint32Array(1);
  do {
    crypto.getRandomValues(buffer);
  } while (buffer[0] >= limit);
  return buffer[0] % max;
}

/** Deals six cards to each player, three at a time. */
export function deal() {
  const cards = [...DECK];
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  const hands = [[], [], [], []];
  for (let i = 0; i < 8; i++) hands[i % 4].push(...cards.slice(i * 3, i * 3 + 3));
  return hands;
}

/** How strong a card is in a trick. Zero can't win. trump is null for high and low bids. */
export function evalCard(card, trump, led, modifier) {
  const [name, suit] = card;
  const value = VALUES.indexOf(name) + 1;
  if (trump !== null && trueSuit(card, trump) === trump) {
    if (name === 'j') return suit === trump ? 14 : 13;
    return value + 6;
  }
  if (suit !== led) return 0;
  return modifier === 'l' ? 7 - value : value;
}

export function validateTrump(trump) {
  if (SUITS.includes(trump)) return trump;
  if (SUIT_NAMES.includes(trump)) return SUITS[SUIT_NAMES.indexOf(trump)];
  throw new IllegalAction(`${trump} is an invalid trump!`);
}

/** The suit a card counts as, since the left bower belongs to trump. */
export function trueSuit(card, trump) {
  const [name, suit] = card;
  return trump !== null && name === 'j' && isRed(suit) === isRed(trump) ? trump : suit;
}

/** Groups cards by suit with trump first, and the best cards first in each suit. */
export function sortHand(hand, trump) {
  const suits = ['s', 'h', 'c', 'd'];
  if (trump !== null) suits.unshift(...suits.splice(suits.indexOf(trump), 1));
  const strength = card => evalCard(card, trump, trueSuit(card, trump), null);
  return [...hand].sort((a, b) =>
    suits.indexOf(trueSuit(a, trump)) - suits.indexOf(trueSuit(b, trump)) || strength(b) - strength(a));
}

/** Returns the card if it can be played. led is null when leading, or when exchanging cards. */
export function validatePlay(card, hand, trump, led) {
  if (!hand.includes(card)) throw new IllegalAction(`You don't have the card ${card}!`);
  if (led !== null && trueSuit(card, trump) !== led && hand.some(other => trueSuit(other, trump) === led)) {
    throw new IllegalAction('You could have played along with the led suit!');
  }
  return card;
}
