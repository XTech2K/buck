// Plays each celebration of the final score, on the page that shows them without a game.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {withBrowsers} from './helpers.js';

const CANVAS = ['confetti', 'fireworks', 'cards', 'bucks', 'rain', 'snow', 'mosquitoes', 'rabbits', 'escape'];

/** Whether anything is drawn on the canvas now. */
const drawing = () => {
  const canvas = document.getElementById('celebration');
  if (canvas.hidden) return false;
  return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some(value => value > 0);
};

withBrowsers('celebrations', context => {
  const open = async (device, wanted, options) => {
    const player = await context.open(device, options);
    await player.page.goto(`${context.url}/?celebrate=${wanted}`);
    await player.page.locator('#history[open] .final .pen').first().waitFor();
    return player;
  };

  // All at once, since each effect takes a while
  test('every effect on every kind of device', async () => {
    await Promise.all(['computer', 'mac', 'android', 'iphone'].map(async device => {
      const player = await open(device, 'win');
      for (const effect of CANVAS) {
        await player.page.goto(`${context.url}/?celebrate=${effect}`);
        await player.until(drawing);
        await player.checkFits(effect);
        // Long enough for an error partway through to show up
        await player.page.waitForTimeout(1000);
        await player.screenshot(effect);
      }
      await player.page.goto(`${context.url}/?celebrate=loose`);
      await player.until(() => document.querySelector('#history.loose')?.getAnimations().length === 1);
      await player.page.locator('#history:not(.loose)').waitFor({timeout: 9000});
    }));
  });

  test('closing the final score stops the effect', async () => {
    const player = await open('computer', 'snow');
    await player.until(drawing);
    await player.press('#history .close');
    await player.until(() => document.getElementById('celebration').hidden);
  });

  test('the buttons work during an effect', async () => {
    const player = await open('android', 'cards');
    await player.until(drawing);
    await player.press('#history .close');
    await player.page.locator('#history').waitFor({state: 'hidden'});
  });

  test('the keyboard works after swatting a mosquito', async () => {
    const player = await open('computer', 'mosquitoes');
    // They wander, so press all over the screen until a click is held back, which means that one was hit
    await player.until(() => {
      const target = document.getElementById('winners');
      for (let clientX = 0; clientX < innerWidth; clientX += 40) {
        for (let clientY = 0; clientY < innerHeight; clientY += 40) {
          let arrived = false;
          target.addEventListener('click', () => { arrived = true; }, {once: true});
          target.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, clientX, clientY}));
          target.dispatchEvent(new MouseEvent('click', {bubbles: true, detail: 1, clientX, clientY}));
          if (!arrived) return true;
        }
      }
      return false;
    });
    await player.page.locator('#history .close').press('Enter');
    await player.page.locator('#history').waitFor({state: 'hidden'});
  });

  test('nothing moves for people who ask for less motion', async () => {
    const player = await open('computer', 'fireworks', {reducedMotion: 'reduce'});
    assert.equal(await player.page.evaluate(() => document.getAnimations().length), 0);
    assert.ok(await player.page.locator('#celebration').isHidden());
  });
});
