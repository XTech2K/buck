# Buck on Cloudflare
This version of Buck runs as a Cloudflare Worker, with one Durable Object for each game. It needs Node 22.19 or newer.

```
npm install
npm run dev
```

Then open http://localhost:8787. This runs entirely on your computer and doesn't need a Cloudflare account. Each player needs a separate browser or browser profile.

- `npm test` runs the tests.
- `npm run compare` checks that the rules match the Python version, by replaying random games.

## Where things are
- `public/` has the page that players see. `app.js` chooses what to show, `table.js` draws the card table, and `connection.js` keeps the page connected to the game.
- `src/worker.js` creates and finds games.
- `src/room.js` runs one game: its seats, moves and connections. It describes the messages that browsers send and receive.
- `src/game.js`, `src/bid.js` and `src/deck.js` are the rules.
- `wrangler.jsonc` is the Cloudflare configuration.
