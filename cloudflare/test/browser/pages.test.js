// Checks that every screen and pop-up opens and fits on each device, whatever is on it.
// ending.test.js does the same for the final score.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {DEVICES, withBrowsers} from './helpers.js';

// Every kind of button that opens a pop-up
const OPENERS = ['[id^=open-]', '.open-rules', '[data-value^=rename-]', '[data-value^=bot-]']
  .map(kind => `button${kind}:visible`).join();

/** Opens and closes every pop-up that has a button on this screen, and adds their ids to opened. */
async function checkPopups(player, screen, opened) {
  const {page} = player;
  await player.checkFits(screen);
  await player.screenshot(screen);
  const openers = await page.locator(OPENERS).all();
  assert.ok(openers.length > 0, `no pop-ups on ${screen}`);
  for (const [i, opener] of openers.entries()) {
    const name = await opener.textContent();
    await player.press(opener);
    const popup = page.locator('dialog[open]');
    await popup.waitFor();
    opened.add(await popup.getAttribute('id'));
    await player.checkFits(`${name} on ${screen}`);
    await player.screenshot(`${screen} ${i + 1} ${name}`);
    await player.press(popup.locator('.close'));
    await popup.waitFor({state: 'detached'});
  }
}

withBrowsers('pages', context => {
  for (const device of Object.keys(DEVICES)) {
    test(`every screen and pop-up on ${device}`, async () => {
      const player = await context.open(device);
      const opened = new Set();
      await checkPopups(player, 'lobby', opened);
      await player.create('Ann');
      await checkPopups(player, 'seating', opened);
      await player.startWithBots();
      await checkPopups(player, 'game', opened);
      const all = await player.page.locator('dialog').evaluateAll(popups => popups.map(popup => popup.id));
      assert.deepEqual(all.filter(id => !opened.has(id)), [], 'pop-ups that were never opened. Add their buttons to OPENERS');
    });
  }
});
