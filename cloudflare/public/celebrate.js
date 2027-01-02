// Chooses how the final score is celebrated, and draws the pen marks on it. The choices come from the
// game's history, so they look random but are the same for the whole team, and after loading the page again.

import {ESCAPE, LOSING, playEffect, RABBITS, WINNING} from './effects.js';

/** What can be scribbled under the winners' names, for each kind of game. */
const NOTES = {
  usual: {
    won: ['You betcha!', 'Not too bad, then.', 'Holy buckets!', 'Pretty good deal.', "Darn tootin'!", 'Skol!'],
    lost: ['Uff da.', 'Could be worse.', "Well, that's different.", "Shoulda gone fishin'.", 'Aw, geez.', "Oh fer cryin' out loud!"],
  },
  comeback: {won: ['We climbed out of the hole!'], lost: ["But we had 'em in the hole!"]},
  close: {won: ['By a whisker!'], lost: ['So close!']},
  runaway: {won: ['Oh, for fun!'], lost: ["Let's not talk about it."]},
};
export const KINDS = Object.keys(NOTES);

/** A bid of Hasenpfeffer, which is rare enough to be what the game is remembered for, whoever won. */
const HASENPFEFFER = {
  made: {effect: RABBITS, bidders: 'Hasenpfeffer! Holy buckets!', others: 'Hasenpfeffer?! Uff da.'},
  missed: {effect: ESCAPE, bidders: 'No stew for us tonight.', others: 'Their rabbit got away!'},
};

/** What to do for a Hasenpfeffer bid in this game, or null if there wasn't one. One that was made counts over one that was missed. */
function hasenpfeffer({history, player}) {
  const bids = history.filter(round => round.bid === '48');
  if (bids.length === 0) return null;
  const {bidder, made} = bids.find(round => round.made) ?? bids[0];
  const {effect, bidders, others} = HASENPFEFFER[made ? 'made' : 'missed'];
  return {effect, note: bidder % 2 === player % 2 ? bidders : others};
}

function kindOf({history, winning_team: winners}) {
  const final = history.at(-1).scores;
  if (history.some(round => round.scores[winners] < 0)) return 'comeback';
  if (final[winners] - final[1 - winners] <= 2) return 'close';
  if (final[1 - winners] < 0) return 'runaway';
  return 'usual';
}

/** A random number generator that always gives the same numbers for the same text. */
function randomFrom(text) {
  let seed = 0;
  for (const letter of text) seed = Math.imul(seed ^ letter.charCodeAt(0), 0x01000193) + 0x9e3779b9 | 0;
  return () => {
    seed = seed + 0x6d2b79f5 | 0;
    let mixed = Math.imul(seed ^ seed >>> 15, 1 | seed);
    mixed = mixed + Math.imul(mixed ^ mixed >>> 7, 61 | mixed) ^ mixed;
    return ((mixed ^ mixed >>> 14) >>> 0) / 2 ** 32;
  };
}

/**
 * The note, the effect and the pen strokes for a finished game. wanted can name any of them, to choose
 * those instead of random ones, and seed changes the random ones.
 */
export function planCelebration(game, wanted = [], seed = JSON.stringify(game.history)) {
  const random = randomFrom(seed);
  const pick = list => {
    const chosen = list[Math.floor(random() * list.length)];
    return list.find(name => wanted.includes(name)) ?? chosen;
  };
  const won = game.player % 2 === game.winning_team;
  const pen = penWith(random);
  const mark = pick(Object.keys(pen.marks));
  const face = pick(Object.keys(pen.faces));
  const [happy, unhappy] = pen.faces[face];
  return {
    note: pick(NOTES[kindOf(game)][won ? 'won' : 'lost']),
    effect: pick(won ? WINNING : LOSING),
    winner: [...pen.marks[mark](), ...happy(95, mark === 'crown' ? 55 : 66)],
    loser: unhappy(92, 62),
    ...hasenpfeffer(game),
  };
}

/** Lines drawn by a slightly shaky hand. Each is a list of points, in a space 104 wide and 90 high around the score. */
function penWith(random) {
  const between = (low, high) => low + random() * (high - low);
  const line = (...points) => points.map(point => point.map(value => value + between(-0.8, 0.8)));
  const loop = (x, y, width, height, turns, shake) => {
    const start = between(-2.4, -1.6);
    const steps = Math.round(turns * 10);
    return Array.from({length: steps + 1}, (_, i) => {
      const angle = start + i / 10 * 2 * Math.PI;
      const size = 1 + between(-shake, shake) + i / steps * 0.07;
      return [x + width * size * Math.cos(angle), y + height * size * Math.sin(angle)];
    });
  };
  const head = (x, y) => [loop(x, y, 12, 12, 1.08, 0.04), line([x - 4, y - 5], [x - 4, y - 1]), line([x + 4, y - 5], [x + 4, y - 1])];
  const smile = (x, y) => [...head(x, y), line([x - 6, y + 3], [x - 3, y + 7], [x + 3, y + 7], [x + 6, y + 2])];
  const antlers = (x, y) => [
    ...smile(x, y + 3),
    line([x - 5, y - 9], [x - 9, y - 15], [x - 9, y - 22]), line([x - 9, y - 15], [x - 15, y - 20]),
    line([x + 5, y - 9], [x + 9, y - 15], [x + 9, y - 22]), line([x + 9, y - 15], [x + 15, y - 20]),
  ];
  const sad = (x, y) => [...head(x, y), line([x - 5, y + 7], [x, y + 3], [x + 5, y + 7]), line([x + 6, y + 1], [x + 5, y + 4], [x + 7, y + 4], [x + 6, y + 1])];
  const angel = (x, y) => [...smile(x, y + 3), loop(x, y - 15, 9, 3, 1.1, 0.04)];
  const devil = (x, y) => [
    ...head(x, y),
    line([x - 10, y - 7], [x - 13, y - 13], [x - 11, y - 19], [x - 8, y - 14], [x - 4, y - 12]),
    line([x + 10, y - 7], [x + 13, y - 13], [x + 11, y - 19], [x + 8, y - 14], [x + 4, y - 12]),
    line([x - 8, y - 8], [x - 2, y - 5]), line([x + 8, y - 8], [x + 2, y - 5]),
    line([x - 6, y + 4], [x - 1, y + 7], [x + 4, y + 6], [x + 7, y + 2]),
  ];
  return {
    // Around the winning score. A single circle would look like a score in the hole
    marks: {
      circle: () => [loop(60, 45, 27, 20, 2.15, 0.06)],
      starburst: () => Array.from({length: 11}, (_, i) => {
        const angle = i / 11 * 2 * Math.PI + between(-0.1, 0.1);
        const end = between(31, 36);
        return line([60 + 22 * Math.cos(angle), 45 + 18 * Math.sin(angle)], [60 + end * Math.cos(angle), 45 + end * 0.82 * Math.sin(angle)]);
      }),
      crown: () => [
        line([44, 29], [41, 12], [51, 21], [60, 8], [69, 21], [79, 12], [76, 29], [60, 30], [44, 29]),
        line([42, 61], [60, 59], [79, 61]),
        line([46, 66], [62, 64], [75, 66]),
      ],
    },
    // Beside the winning score and the losing one
    faces: {smiley: [smile, sad], antlers: [antlers, sad], angel: [angel, devil]},
  };
}

/** A smooth curve through some points, as an SVG path. */
function curve(points) {
  const at = ([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  const parts = points.slice(1).map((to, i) => {
    const from = points[i];
    const before = points[i - 1] ?? from;
    const after = points[i + 2] ?? to;
    return `C${at(from.map((value, axis) => value + (to[axis] - before[axis]) / 6))} ${at(to.map((value, axis) => value - (after[axis] - from[axis]) / 6))} ${at(to)}`;
  });
  return 'M' + at(points[0]) + parts.join('');
}

const length = points => points.slice(1).reduce((total, [x, y], i) => total + Math.hypot(x - points[i][0], y - points[i][1]), 0);

/** Pen strokes, for laying over the score in a cell of the score history. */
export function penNode(strokes) {
  const create = (tag, attributes) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    return node;
  };
  const svg = create('svg', {class: 'pen', viewBox: '8 0 104 90', 'aria-hidden': 'true'});
  svg.append(...strokes.map(points => {
    const path = create('path', {d: curve(points), pathLength: 1});
    path.dataset.ms = Math.max(90, Math.round(length(points) * 3.2));
    return path;
  }));
  return svg;
}

/** Draws the marks on the open final score one stroke at a time, and plays the effect over it. */
export function celebrate({effect}) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const popup = document.getElementById('history');
  for (const pen of popup.querySelectorAll('.pen')) {
    let delay = 250;
    for (const path of pen.children) {
      const duration = Number(path.dataset.ms);
      path.animate([{strokeDasharray: '1 2', strokeDashoffset: 1.01}, {strokeDasharray: '1 2', strokeDashoffset: 0}], {delay, duration, easing: 'ease-in-out', fill: 'backwards'});
      delay += duration + 50;
    }
  }
  playEffect(effect, popup, document.getElementById('celebration'));
}
