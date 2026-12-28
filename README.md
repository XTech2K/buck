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

## Deploying
Run `npx wrangler deploy` in the `cloudflare` folder, after logging in with `npx wrangler login`. Cloudflare can also deploy from GitHub whenever a branch is pushed. In its build settings, set the root directory to `cloudflare` and the build command to `npm test`.

Games in progress are kept, and players reconnect by themselves.

## Where things are
Everything is in the `cloudflare` folder:
- `public/` has the page that players see. `app.js` chooses what to show, `table.js` draws the card table, `hand.js` lets players arrange their hand, and `connection.js` keeps the page connected to the game. `install.js` offers to install the game as an app, which `manifest.webmanifest` describes.
- `src/worker.js` creates and finds games.
- `src/room.js` runs one game: its seats, moves and connections. It describes the messages that browsers send and receive.
- `src/game.js`, `src/bid.js` and `src/deck.js` are the rules.
- `src/bot.js` is how bots choose their moves. They share their logic, and each one can have its own settings. The shared settings came from simulated games.
- `wrangler.jsonc` is the Cloudflare configuration.
- `public/invite.js` is the pop-up for sending the link and code to other players.
