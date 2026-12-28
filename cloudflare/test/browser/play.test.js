// Plays through the parts of the game that every change has to keep working.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {playRounds, withBrowsers} from './helpers.js';

withBrowsers('playing', context => {
  test('two people and two bots play on different devices', async () => {
    const [ann, bob] = await Promise.all([context.open('computer'), context.open('iphone')]);
    const code = await ann.create('Ann');
    await bob.join(code.toLowerCase(), 'Bob', 1);
    await ann.page.getByText('Bob', {exact: true}).waitFor();
    await ann.startWithBots();
    await bob.page.locator('#game').waitFor();
    await playRounds([ann, bob], 2);
    await bob.until(() => document.querySelectorAll('#history-rounds tbody tr').length >= 2);
    for (const player of [ann, bob]) {
      await player.press('#open-history');
      await player.checkFits('the score history');
    }
  });

  test('reloading the page keeps the seat', async () => {
    const ann = await context.open('android');
    await ann.create('Ann');
    await ann.startWithBots();
    await ann.page.reload();
    await ann.page.locator('#game').waitFor();
    assert.match(await ann.page.locator('#table').textContent(), /Ann \(you\)/);
    await playRounds([ann]);
  });

  test('a code with no game goes back to the lobby', async () => {
    const ann = await context.open('iphone');
    await ann.find('CCCC');
    await ann.page.getByText('There is no game with the code CCCC').waitFor();
    assert.ok(await ann.page.locator('#lobby').isVisible());
    // The browser reports the missing game itself
    ann.errors = ann.errors.filter(error => !(error.includes('404') && error.endsWith('/api/games/CCCC)')));
  });
});
