// Plays the end of a game, to check the final score and starting another game.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {playUntil, withBrowsers} from './helpers.js';

// The moving effects are in celebrate.test.js. Without them, the card holds still to be checked
const STILL = {reducedMotion: 'reduce'};

withBrowsers('the end of a game', context => {
  test('the final score opens by itself, and leads to a new game', async () => {
    const [ann, bob] = await Promise.all([context.open('computer', STILL), context.open('iphone', STILL)]);
    const code = await ann.create('Ann');
    await bob.join(code, 'Bob', 1);
    await ann.page.getByText('Bob', {exact: true}).waitFor();
    await ann.startWithBots();
    await bob.page.locator('#game').waitFor();
    // Almost any round wins from here
    await context.setScores(code, [51, 51]);
    await playUntil([ann, bob], () => ann.gameOver());
    for (const player of [ann, bob]) {
      await player.page.locator('#history[open] #winners', {hasText: 'win!'}).waitFor();
      assert.equal(await player.page.locator('#history .final .pen').count(), 2);
      assert.ok(await player.page.locator('#scribble').textContent());
      assert.ok(await player.page.locator('#celebration').isHidden());
      await player.checkFits('the final score');
      await player.press('#next-game');
      await player.page.locator('#seating').waitFor();
    }
    const [first, second] = [ann, bob].map(player => new URL(player.page.url()).searchParams.get('game'));
    assert.equal(first, second);
    assert.notEqual(first, code);
  });
});
