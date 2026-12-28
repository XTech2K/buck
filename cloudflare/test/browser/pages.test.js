// Checks that every screen and pop-up opens and fits on each device, whatever is on it.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {DEVICES, withBrowsers} from './helpers.js';

/** Opens and closes every pop-up that has a button on this screen. New ones are included if they follow the same pattern. */
async function checkPopups(player, screen) {
  const {page} = player;
  await player.checkFits(screen);
  await player.screenshot(screen);
  const openers = await page.locator('button[id^=open-]:visible, .open-rules:visible').all();
  assert.ok(openers.length > 0, `no pop-ups on ${screen}`);
  for (const opener of openers) {
    const name = await opener.textContent();
    await player.press(opener);
    const popup = page.locator('dialog[open]');
    await popup.waitFor();
    await player.checkFits(`${name} on ${screen}`);
    await player.screenshot(`${screen} ${name}`);
    await player.press(popup.locator('.close'));
    await popup.waitFor({state: 'detached'});
  }
}

withBrowsers('pages', context => {
  for (const device of Object.keys(DEVICES)) {
    test(`every screen and pop-up on ${device}`, async () => {
      const player = await context.open(device);
      await checkPopups(player, 'lobby');
      await player.create('Ann');
      await checkPopups(player, 'seating');
      await player.startWithBots();
      await checkPopups(player, 'game');
    });
  }
});
