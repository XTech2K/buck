// Shows a made-up final score, to try out the celebrations without playing a game: open /?celebrate, or
// name what to see, such as /?celebrate=snow or /?celebrate=confetti,crown,antlers,comeback. The names are
// the ones in effects.js and celebrate.js. Anything that isn't named is random, and New game shows another.

import {celebrate, KINDS, planCelebration} from './celebrate.js';
import {ESCAPE, LOSING, RABBITS, WINNING} from './effects.js';
import {drawHistory} from './table.js';

// Each round's bidder, bid, trump, and what each team got for it
const GAMES = {
  usual: [
    [0, '5', 'h', 5, 1], [1, '4', 's', 2, 4], [2, '6', 'c', 6, 0], [3, '4h', null, 1, 4], [0, '12', 's', 12, 0], [1, '5', 'd', 1, 5],
    [2, '4l', null, 4, 2], [3, '6', 'c', 2, -6], [0, '5', 'h', 5, 1], [2, '12', 'd', 12, 0], [2, '3', 'c', 3, 2],
  ],
  comeback: [
    [0, '4', 's', -6, 3], [3, '5', 'h', 1, 5], [2, '12', 'c', 12, 0], [1, '6', 'd', -6, 6], [0, '24', 'h', 24, 0],
    [3, '4', 's', 2, 4], [0, '5l', null, 5, 1], [2, '12', 'd', 12, 0], [1, '3', 'c', 3, 3], [0, '5', 'h', 5, 1],
  ],
  close: [
    [1, '12', 's', 0, 12], [0, '24', 'h', 24, 0], [3, '12', 'd', 0, 12], [2, '5', 'c', 5, 1], [1, '12', 'h', 0, 12],
    [0, '12', 's', 12, 0], [3, '6', 'd', 0, 6], [2, '6', 'c', 6, 0], [1, '4h', null, 2, 4], [0, '3', 'd', 3, 3],
  ],
  runaway: [
    [0, '6', 'h', 6, -6], [1, '4', 's', 3, -6], [2, '5', 'd', 5, 1], [0, '12', 'c', 12, -6], [3, '4', 'h', 2, 4], [2, '24', 's', 24, 0],
  ],
  // For the Hasenpfeffer celebrations, which come with an effect of their own
  [RABBITS]: [[1, '5', 'h', 1, 5], [0, '4', 's', 4, 2], [1, '4', 'd', 2, 4], [2, '48', 'h', 48, -6]],
  [ESCAPE]: [
    [0, '12', 's', 12, 0], [1, '5', 'h', 1, 5], [3, '48', 'c', 2, -48], [2, '24', 'd', 24, 0],
    [0, '5', 'c', 5, 1], [1, '4', 'h', 2, 4], [2, '6', 's', 6, 0],
  ],
};

export function showDemo(text) {
  const wanted = text.toLowerCase().split(/[\s,]+/);
  const pick = list => list.find(name => wanted.includes(name)) ?? list[Math.floor(Math.random() * list.length)];
  const effect = pick([...WINNING, ...LOSING].filter(name => !wanted.includes('win') || WINNING.includes(name))
    .filter(name => !wanted.includes('lose') || LOSING.includes(name)));
  // The usual effects don't go with a Hasenpfeffer
  const kind = pick(wanted.includes(effect) ? KINDS : Object.keys(GAMES));
  const scores = [0, 0];
  const game = {
    names: ['Ann', 'Lena', 'Bob', 'Ole'],
    team_names: [null, null],
    player: WINNING.includes(effect) ? 0 : 1,
    winning_team: 0,
    history: GAMES[kind].map(([bidder, bid, trump, ...points]) => {
      points.forEach((gained, team) => { scores[team] += gained; });
      return {bidder, bid, trump, folded: points[1 - bidder % 2] === 0, made: points[bidder % 2] > 0, points, scores: [...scores]};
    }),
  };
  const plan = planCelebration(game, [...wanted, effect], String(Math.random()));
  drawHistory(game, plan);
  document.getElementById('history').showModal();
  celebrate(plan);
}
