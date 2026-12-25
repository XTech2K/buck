// Replays the games printed by trace.py, checking that every step gives the same result.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';

import '../test/setup.js';
import {IllegalAction} from '../src/errors.js';
import {Game} from '../src/game.js';

const seen = {};
const count = name => { seen[name] = (seen[name] ?? 0) + 1; };
let game;

for await (const line of createInterface({input: process.stdin})) {
  const {kind, state, views, move, error} = JSON.parse(line);
  if (kind === 'new') {
    game = Game.load(state);
  } else if (kind === 'round') {
    game.startNextRound();
    game.hands = state.hands; // Dealt at random, so they can't match
  } else {
    let message = null;
    try {
      game.applyAction(...move);
    } catch (e) {
      if (!(e instanceof IllegalAction)) throw e;
      message = e.message;
    }
    assert.equal(message, error, `after ${JSON.stringify(move)}`);
  }
  // Through JSON, since that's how games are saved and sent
  game = Game.load(JSON.parse(JSON.stringify(game.save())));
  assert.deepEqual(game.save(), state, `state after ${JSON.stringify(move ?? kind)}`);
  assert.deepEqual(JSON.parse(JSON.stringify([0, 1, 2, 3].map(p => game.viewFor(p)))), views, `views after ${JSON.stringify(move ?? kind)}`);

  count('steps');
  if (error) count('illegal moves');
  if (move && !error && (state.phase === 'round_over' || state.phase === 'game_over')) {
    count('rounds');
    count(`bid ${views[0].winning_bid}`);
    if (state.folded) count('folded');
    if (state.phase === 'game_over') count('finished games');
  }
}
assert.ok(seen.steps > 0, 'nothing to replay');
console.log('All steps match.', seen);
