import assert from 'node:assert/strict';
import {describe, test} from 'node:test';

import {planCelebration} from '../public/celebrate.js';
import {LOSING, WINNING} from '../public/effects.js';

/** A finished game that the first team won, as a player sees it. */
const finished = (player, ...scores) => ({player, winning_team: 0, history: scores.map(both => ({scores: both}))});

describe('celebrations', () => {
  test('partners see the same one, and it stays the same', () => {
    assert.deepEqual(planCelebration(finished(0, [20, 30], [52, 31])), planCelebration(finished(2, [20, 30], [52, 31])));
  });

  test('the winners and the losers get different ones', () => {
    for (let i = 0; i < 50; i++) {
      const [won, lost] = [0, 1].map(player => planCelebration(finished(player, [i, 30], [52, 31])));
      assert.ok(WINNING.includes(won.effect));
      assert.ok(LOSING.includes(lost.effect));
      assert.notEqual(won.note, lost.note);
      // Both teams see the same marks on the score
      assert.deepEqual(won.winner, lost.winner);
    }
  });

  test('every effect and note comes up', () => {
    for (const [player, effects] of [[0, WINNING], [1, LOSING]]) {
      const plans = Array.from({length: 300}, (_, i) => planCelebration(finished(player, [i, 30], [52, 31])));
      assert.deepEqual(new Set(plans.map(plan => plan.effect)), new Set(effects));
      assert.equal(new Set(plans.map(plan => plan.note)).size, 6);
    }
  });

  test('a Hasenpfeffer comes first, and its note depends on who bid it', () => {
    const plan = (player, bidder, made) => {
      const game = finished(player, [1, 5], [52, -6]);
      game.history[0] = {...game.history[0], bidder, bid: '48', made};
      return planCelebration(game);
    };
    // The first team won, with or without the bid
    for (const bidder of [0, 1, 2, 3]) {
      for (const [made, effect] of [[true, 'rabbits'], [false, 'escape']]) {
        const [ours, partners, theirs] = [bidder, bidder + 2, bidder + 1].map(player => plan(player % 4, bidder, made));
        assert.deepEqual([ours.effect, theirs.effect], [effect, effect]);
        assert.equal(ours.note, partners.note);
        assert.notEqual(ours.note, theirs.note);
      }
    }
  });

  test('the note suits the game', () => {
    const note = (...scores) => planCelebration(finished(0, ...scores)).note;
    assert.equal(note([-6, 3], [52, 31]), 'We climbed out of the hole!');
    assert.equal(note([20, 30], [52, 50]), 'By a whisker!');
    assert.equal(note([20, 30], [52, -6]), 'Oh, for fun!');
  });
});
