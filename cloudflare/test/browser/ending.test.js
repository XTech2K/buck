// Plays a whole game, to check the final score and starting another game.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {passing, playUntil, withBrowsers} from './helpers.js';

withBrowsers('the end of a game', context => {
  test('the final score opens by itself, and leads to a new game', async () => {
    const [ann, bob] = await Promise.all([context.open('computer'), context.open('iphone')]);
    const code = await ann.create('Ann');
    await bob.join(code, 'Bob', 1);
    await ann.page.getByText('Bob', {exact: true}).waitFor();
    await ann.startWithBots();
    await bob.page.locator('#game').waitFor();
    // Bidding too high loses quickly
    const reckless = (moves, player) => (player === ann && moves.includes('24') ? '24' : passing(moves));
    await playUntil([ann, bob], () => ann.gameOver(), reckless, 60_000);
    for (const player of [ann, bob]) {
      await player.page.locator('#history[open] #winners', {hasText: 'win!'}).waitFor();
      await player.checkFits('the final score');
      await player.press('#next-game');
      await player.page.locator('#seating').waitFor();
    }
    const [first, second] = [ann, bob].map(player => new URL(player.page.url()).searchParams.get('game'));
    assert.equal(first, second);
    assert.notEqual(first, code);
  });
}, {BOT_MS: 1, READY_MS: 1});
