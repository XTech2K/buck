// Checks that players can see their cards along with everything they need for bidding, and that the table opens again afterwards.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {passing, playUntil, withBrowsers} from './helpers.js';

const SCREENS = [
  ['computer', {viewport: {width: 1280, height: 720}}],
  ['android', {}],
  ['android', {viewport: {width: 360, height: 640}}],
];

/** Which of these are partly off the screen, or covered by another. */
const hidden = () => {
  const boxes = ['.player.at-0', '#status', '#pass > *', '.bids', '#hand'].flatMap(selector => {
    const node = document.querySelector(selector);
    return node ? [[selector, node.getBoundingClientRect()]] : [];
  });
  return boxes.filter(([, box], i) => box.bottom > innerHeight || box.right > innerWidth || box.top < 0 || boxes.some(([, other], j) =>
    j > i && box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom)).map(([selector]) => selector);
};

const squeezed = () => document.querySelector('#game').classList.contains('squeezed');

withBrowsers('bidding', context => {
  for (const [device, options] of SCREENS) {
    test(`the cards and buttons fit on ${device} ${options.viewport?.width ?? ''}`, async () => {
      const ann = await context.open(device, options);
      await ann.create('Annabelle Christine');
      await ann.startWithBots();
      await playUntil([ann], () => ann.page.locator('.bids').isVisible());
      await ann.settled();
      await ann.page.evaluate(() => {
        scrollTo(0, 0); // Pressing the buttons can scroll the page
        document.querySelector('.bar .code').textContent = 'WWWW'; // The widest code there is
      });
      assert.ok(await ann.page.evaluate(squeezed));
      assert.deepEqual(await ann.page.evaluate(hidden), []);
      await ann.checkFits('bidding');
      await ann.screenshot(`bidding ${options.viewport?.width ?? ''}`);
      const moves = await ann.moves();
      await ann.press(`#pass button, .bids [data-value="${passing(moves)}"] >> nth=0`);
      await ann.until(() => !document.querySelector('#game').classList.contains('squeezed'));
      await ann.settled();
      // The table's background is back to its full size
      assert.ok(await ann.page.evaluate(() => {
        const table = document.querySelector('#table');
        return Math.abs(parseFloat(getComputedStyle(table, '::before').height) - table.offsetHeight) < 1;
      }));
    });
  }

  test('the first player to bid is under the gun', async () => {
    const ann = await context.open('android', {viewport: {width: 360, height: 640}});
    await ann.create('Ann');
    await ann.startWithBots();
    await playUntil([ann], () => ann.page.locator('#pass', {hasText: 'Under the gun'}).isVisible(), passing, 60_000); // It can take four rounds
    await ann.settled();
    await ann.page.evaluate(() => scrollTo(0, 0));
    assert.ok(!(await ann.moves()).includes('pass'));
    assert.deepEqual(await ann.page.evaluate(hidden), []);
    await ann.checkFits('under the gun');
    await ann.screenshot('under the gun');
  });

  test('nothing moves for people who want less motion', async () => {
    const ann = await context.open('android', {reducedMotion: 'reduce'});
    await ann.create('Ann');
    await ann.startWithBots();
    await playUntil([ann], () => ann.page.locator('.bids').isVisible());
    assert.ok(await ann.page.evaluate(() => document.querySelector('.squeezed') && document.getAnimations().length === 0));
  });
});
