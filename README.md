# Buck Online Card Game
Minnesota Buck for four players, each in their own browser. The rules are in `Minnesota Buck (Wegdahl Rules).rtf`.

The game runs as a Cloudflare Worker, with one Durable Object for each game. An earlier version in Python and Django is on the `legacy` branch.

## Running locally
This needs Node 22.19 or newer. It runs entirely on your computer, and doesn't need a Cloudflare account.

```
cd cloudflare
npm install
npm run dev
```

Then open http://localhost:8787. Each player needs a separate browser or browser profile, since a browser can only hold one seat in a game.

To play with fewer people, use Add bot in any empty seat, and choose which bot sits there. Lena plays aggressively, Ole plays it safe, and the others are in between.

To run the tests, run `npm test` in the `cloudflare` folder.

### Testing in browsers
`npm run test:browser` plays the game in simulated computers, phones and tablets. It's separate from `npm test` because it needs browsers. To install them, run this in the `cloudflare` folder:

```
npm install
npx playwright install --with-deps chromium webkit
```

- `pages.test.js` opens every screen and pop-up on each device. It fails if there is a pop-up that it doesn't know how to open.
- `play.test.js` joins and plays games.
- `ending.test.js` plays the end of a game, to check the final score.
- `celebrate.test.js` plays every celebration of the final score.
- `helpers.js` has the tools for all of them, such as joining, adding bots and playing rounds.

To test a specific change, add a file to `cloudflare/test/browser/` that uses the helpers:

```js
import {test} from 'node:test';
import {playRounds, withBrowsers} from './helpers.js';

withBrowsers('my change', context => {
  test('what it should do', async () => {
    const ann = await context.open('iphone'); // Any of the DEVICES in helpers.js
    await ann.create('Ann');
    await ann.startWithBots();
    await playRounds([ann]);
    // Pop-ups that are closed, such as the rules, are still in the page
    await ann.page.getByText('Something new').filter({visible: true}).waitFor();
  });
});
```

Run it alone with `node --test test/browser/my-change.test.js` in the `cloudflare` folder. Afterwards, keep it if it checks something that should stay true, and otherwise delete it. To save pictures too, set a folder for them, such as `SCREENSHOTS=/tmp/buck npm run test:browser`.

## Trying out the final score
See [CELEBRATIONS.md](CELEBRATIONS.md) for how to see the end of a game without playing one. It has spoilers.

## Deploying
Run `npx wrangler deploy` in the `cloudflare` folder, after logging in with `npx wrangler login`. Cloudflare can also deploy from GitHub whenever a branch is pushed. In its build settings, set the root directory to `cloudflare` and the build command to `npm test`.

Games in progress are kept, and players reconnect by themselves.

## Where things are
Everything is in the `cloudflare` folder:
- `public/` has the page that players see. `app.js` chooses what to show, `table.js` draws the card table, `squeeze.js` makes room under it for bidding, `hand.js` lets players arrange their hand, and `connection.js` keeps the page connected to the game. `install.js` offers to install the game as an app, which `manifest.webmanifest` describes.
- `src/worker.js` creates and finds games.
- `src/room.js` runs one game: its seats, moves and connections. It describes the messages that browsers send and receive.
- `src/game.js`, `src/bid.js` and `src/deck.js` are the rules.
- `src/bot.js` is how bots choose their moves. They share their logic, and each one can have its own settings. The shared settings came from simulated games.
- `wrangler.jsonc` is the Cloudflare configuration.
- `public/celebrate.js` and `public/effects.js` celebrate the final score. `demo.js` shows it without a game.
- `public/invite.js` is the pop-up for sending the link and code to other players.
