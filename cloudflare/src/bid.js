import {IllegalAction} from './errors.js';

export const BIDS = ['pass', '3', '4', '5', '6', '12', '24', '48'];
export const MODIFIERS = ['l', 'h']; // low and high, which have no trump suit

/** Splits a bid such as '4h' into its count and its modifier, which is null for trump bids. */
function parse(bid) {
  const last = bid.slice(-1);
  return MODIFIERS.includes(last) ? {count: bid.slice(0, -1), modifier: last} : {count: bid, modifier: null};
}

export function value(bid) {
  return Number(parse(bid).count);
}

export function modifier(bid) {
  return parse(bid).modifier;
}

function rank({count, modifier}) {
  // At the same count, a high bid beats a low bid, and a trump bid beats both
  const order = [...MODIFIERS, null];
  return BIDS.indexOf(count) * order.length + order.indexOf(modifier);
}

/** The other team must go along with a 3 bid, and with any high or low bid. */
export function canFold(bid) {
  return modifier(bid) === null && value(bid) >= 4;
}

export function validateGoingAlong(answer) {
  if (['y', 'yes'].includes(answer)) return 'y';
  if (['n', 'no'].includes(answer)) return 'n';
  throw new IllegalAction('Please answer y or n!');
}

/** Returns the bid if it's allowed. previous is the highest bid so far, or null for the first. */
export function validateBid(text, previous, isDealer) {
  if (text === '') throw new IllegalAction('Must enter a bid!');
  const bid = parse(text);
  const highest = parse(previous ?? 'pass');

  if (!BIDS.includes(bid.count) || (bid.count === 'pass' && bid.modifier !== null)) {
    throw new IllegalAction(`Invalid bid of ${text}!`);
  }
  if (bid.count === 'pass') {
    if (highest.count === 'pass') throw new IllegalAction('Cannot pass the first bid!');
    return text;
  }
  if (bid.modifier !== null && !['4', '5', '6'].includes(bid.count)) {
    throw new IllegalAction(`Bid of ${bid.count} cannot have a modifier!`);
  }
  if (rank(bid) <= rank(highest)) {
    throw new IllegalAction(`Bid of ${text} is too low to beat existing bid of ${previous}!`);
  }
  if (bid.count === '48' && !(highest.count === '24' && isDealer)) {
    throw new IllegalAction('Cannot Hossenfeffer unless last bid was 24 and you are dealer!');
  }
  return text;
}
