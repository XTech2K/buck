// Tools for testing the game in real browsers, against a local server. Nothing here is about one
// particular change: put that in a test file, and add to this only what other tests could use too.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {after, afterEach, before, describe} from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';

import * as playwright from 'playwright';

import {createServer, findRoom} from '../server.js';

const FAST = {BOT_MS: 50, READY_MS: 300}; // Shorter waits than the ones in room.js
const TIME_LIMIT = 90_000; // For a whole group of tests, so that a page that freezes can't hang them
const SCREENSHOTS = process.env.SCREENSHOTS; // A folder to save them in, if they're wanted

// The buttons and cards that a player can use now
const MOVES = '#actions button:enabled, #pass button, #hand:not(.idle) button:not([aria-disabled=true])';

const {devices} = playwright;
/** WebKit is the engine behind Safari. These are still simulations, without a real phone's own menus. */
export const DEVICES = {
  computer: {engine: 'chromium', options: devices['Desktop Chrome']},
  mac: {engine: 'webkit', options: devices['Desktop Safari']},
  android: {engine: 'chromium', options: devices['Pixel 7']},
  iphone: {engine: 'webkit', options: devices['iPhone 15']},
  // iPads say that they're Macs. Playwright's doesn't report its touch screen, which is how to tell them apart
  ipad: {
    engine: 'webkit',
    options: {...devices['iPad Pro 11'], userAgent: devices['Desktop Safari'].userAgent},
    init: () => Object.defineProperty(Navigator.prototype, 'maxTouchPoints', {get: () => 5}),
  },
};

/**
 * Runs tests against a server of their own. Tests get a context, whose open() makes a new player.
 * A test also fails if any of its pages had an error. vars replaces the times in room.js.
 */
export function withBrowsers(name, define, vars = {}) {
  describe(name, {timeout: TIME_LIMIT}, () => {
    const engines = {};
    let players = [];
    const context = {
      /** Opens the landing page on one of the DEVICES. init runs in the page first, such as to replace a browser feature. */
      async open(device = 'computer', {init, ...options} = {}) {
        const {engine, options: usual, init: deviceInit} = DEVICES[device];
        engines[engine] ??= playwright[engine].launch();
        const settings = {...usual, ...options};
        const browser = await (await engines[engine]).newContext(settings);
        for (const script of [deviceInit, init]) if (script) await browser.addInitScript(script);
        const player = new Player(device, await browser.newPage(), Boolean(settings.hasTouch));
        players.push(player);
        await player.page.goto(context.url);
        return player;
      },
      /** Changes the score of a game that has started, such as to have it end soon. Players see it after the next move. */
      async setScores(code, scores) {
        await (await findRoom(context.server, code)).setScores(scores);
      },
    };
    before(async () => {
      context.server = createServer({...FAST, ...vars});
      context.url = (await context.server.listen()).url.origin;
    });
    afterEach(async t => {
      const finished = players;
      players = [];
      const pictures = await Promise.allSettled(finished.map((player, i) => player.screenshot(`${t.name} ${i + 1}`)));
      await Promise.all(finished.map(player => player.page.context().close()));
      assert.deepEqual(finished.flatMap(player => player.errors), [], 'errors in the page');
      // Last, since an error in the page says more about what went wrong
      for (const {reason} of pictures) if (reason) throw reason;
    });
    after(async () => {
      // A browser that isn't installed never launched. The server still has to close, or the tests never exit
      const launched = await Promise.allSettled(Object.values(engines));
      try {
        await Promise.all(launched.map(({value}) => value?.close()));
      } finally {
        await context.server.close();
      }
    });
    define(context);
  });
}

/** Someone with a browser of their own. page is the Playwright page, for anything without a method here. */
class Player {
  constructor(device, page, touch) {
    Object.assign(this, {device, page, touch, errors: []});
    page.setDefaultTimeout(5000);
    page.on('pageerror', error => this.errors.push(`${device}: ${error.message}`));
    page.on('console', message => {
      // Playwright adds a style for screenshots, which the page's security policy blocks in WebKit
      if (this.capturing && message.text().startsWith('Refused to apply a stylesheet')) return;
      if (message.type() === 'error') this.errors.push(`${device}: ${message.text()} (${message.location().url})`);
    });
  }

  /** Clicks or taps, whichever suits the device. target is a selector or a locator. */
  async press(target, options) {
    const locator = typeof target === 'string' ? this.page.locator(target) : target;
    await (this.touch ? locator.tap(options) : locator.click(options));
  }

  /** Creates a game, and returns its code. */
  async create(name) {
    await this.page.locator('#create [name=name]').fill(name);
    await this.press('#create button');
    await this.page.locator('#seating').waitFor();
    return new URL(this.page.url()).searchParams.get('game');
  }

  /** Types a code on the landing page. */
  async find(code) {
    await this.page.locator('#find [name=game]').fill(code);
    await this.press('#find button');
  }

  /** Joins a game by its code, or takes over from a bot if it has started. Seats count from 0. */
  async join(code, name, seat) {
    await this.find(code);
    await this.page.locator('#sit [name=name]').fill(name);
    await this.press(`[data-value=seat-${seat}]`);
    await this.page.locator('.seats .you:visible, #game:visible').first().waitFor();
  }

  /** Puts bots in the empty seats, and starts the game. */
  async startWithBots() {
    // Someone else's seat has no button for bots, and a bot's has one to remove it
    const empty = this.page.locator('#teams button', {hasText: 'Add bot'});
    for (let left = await empty.count(); left > 0; left--) {
      await this.press(empty.first());
      await this.press(this.page.locator('#bot-list button:enabled').first());
      await this.until(count => [...document.querySelectorAll('#teams button')].filter(button => button.textContent === 'Add bot').length < count, left);
    }
    await this.press('#start');
    await this.page.locator('#game').waitFor();
  }

  /** Waits until a function that runs in the page returns something true. */
  until(check, argument) {
    return this.page.waitForFunction(check, argument);
  }

  /** What this player can do now, as the values of the buttons and cards: a bid, a suit, a card, 'y', 'n', 'ready' or 'next'. */
  moves() {
    return this.page.locator(MOVES).evaluateAll(buttons => buttons.map(button => button.dataset.value));
  }

  /** Waits until the table has finished squeezing up or opening again, since the cards can move with it. */
  settled() {
    return this.until(() => document.getAnimations().every(animation => animation.id !== 'squeeze'));
  }

  rounds() {
    return this.page.locator('#history-rounds tbody tr').count();
  }

  /** Whether this player's page says that the game is over. */
  gameOver() {
    return this.page.locator('#game-end').evaluate(node => !node.hidden);
  }

  /** Checks that nothing on the page, or in an open pop-up, runs off the side of the screen. */
  async checkFits(what) {
    const wide = await this.page.evaluate(() => [document.documentElement, ...document.querySelectorAll('dialog[open], dialog[open] .popup-body')]
      .filter(node => node.scrollWidth > node.clientWidth || node.getBoundingClientRect().right > innerWidth + 1)
      .map(node => node.id || node.className || node.tagName));
    assert.deepEqual(wide, [], `${what} is too wide on ${this.device}`);
  }

  /** Saves a picture, but only if the SCREENSHOTS folder is set. */
  async screenshot(name) {
    if (!SCREENSHOTS) return;
    await mkdir(SCREENSHOTS, {recursive: true});
    const file = `${name} ${this.device}.png`.replaceAll(' ', '-');
    this.capturing = true;
    try {
      await this.page.screenshot({path: `${SCREENSHOTS}/${file}`});
      await sleep(50);
    } finally {
      this.capturing = false;
    }
  }
}

/** Passes when possible, and otherwise makes the first move there is. */
export const passing = moves => ['pass', 'y'].find(move => moves.includes(move)) ?? moves[0];

/**
 * Plays for these players until done() returns true, and fails if the game ends first. choose picks one of a player's moves, and can be
 * replaced to steer the game, such as (moves, player) => moves.includes('24') ? '24' : passing(moves).
 */
export async function playUntil(players, done, choose = passing, ms = 30_000) {
  const end = Date.now() + ms;
  for (;;) {
    // Checked before done(), so that the end of the game can still be what done() is looking for
    const over = (await Promise.all(players.map(player => player.gameOver()))).every(Boolean);
    if (await done()) return;
    if (over) throw new Error(`The game ended first, after ${await players[0].rounds()} rounds`);
    if (Date.now() > end) throw new Error('Timed out playing');
    for (const player of players) {
      if (!(await player.moves()).length) continue;
      await player.settled();
      const moves = await player.moves();
      if (!moves.length) continue;
      const move = choose(moves, player);
      assert.ok(moves.includes(move), `choose picked ${move}, but the moves are ${moves.join(', ')}`);
      const target = player.page.locator(`#actions [data-value="${move}"], #pass [data-value="${move}"], #hand [data-value="${move}"]`);
      try {
        await player.press(target, {timeout: 1000});
      } catch (error) {
        // The countdown to a deal can end first, which takes the button away. One that's still there should work
        if ((await player.moves()).includes(move)) throw error;
        continue;
      }
      // Someone else's move can change the table first, so wait for this player's own moves to change
      await player.until(([selector, old]) => [...document.querySelectorAll(selector)].map(button => button.dataset.value).join() !== old, [MOVES, moves.join()]);
    }
    await sleep(10);
  }
}

/** Plays until this many more rounds are finished. A game can end in only a few, so keep the count low. */
export async function playRounds(players, count = 1, choose = passing) {
  const goal = await players[0].rounds() + count;
  await playUntil(players, async () => await players[0].rounds() >= goal, choose);
}
