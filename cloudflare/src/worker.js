import {newPlayerKey, playerCookie, playerKey} from './player.js';

export {GameRoom} from './room.js';

// Letters that are easy to say, hear and type. This leaves out:
// - B, D, M, N, P, S, T and V, which were misheard at least 5% of the time in a study of spoken letters:
//   https://aclanthology.org/H90-1075.pdf (Table 1)
// - I, L and O, which look like other characters
// - the other vowels, so that codes don't spell words
// - digits, so that phones don't have to switch keyboards
const CODE_CHARACTERS = 'CFGHJKQRWXYZ';
const CODE_LENGTH = 4;

// Codes used to be longer, and games that have one can still be played
const OLD_CODE = /^[2-9A-HJKMNP-Z]{6}$/;

/**
 * POST /api/games              Creates a game from {name}, and returns {code}
 * GET  /api/games/CODE         Checks that a game exists, and gives the browser its player key
 * GET  /api/games/CODE/socket  Connects to a game. room.js describes the messages
 * POST /api/games/CODE/next    Returns the {code} of the game that follows a finished one, creating it if needed
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const [, code, action] = url.pathname.match(/^\/api\/games(?:\/([^/]+)(?:\/(socket|next))?)?$/) ?? [];
    if (url.pathname !== '/api/games' && !code) return fail('Not found', 404);

    // Other sites must not be able to act as a player who visits them
    const origin = request.headers.get('Origin');
    if (origin !== null && origin !== url.origin) return fail('Not allowed from another site', 403);

    if (!code) return request.method === 'POST' ? createGame(request, env, url) : fail('Method not allowed', 405);
    if (request.method !== (action === 'next' ? 'POST' : 'GET')) return fail('Method not allowed', 405);

    const room = findRoom(env, code);
    if (action === 'next') return room ? nextGame(request, env, room) : noSuchGame();
    if (action === 'socket') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return fail('Expected a WebSocket', 426);
      if (!playerKey(request)) return fail('No player key', 400);
      return room ? room.fetch(request) : noSuchGame();
    }
    if (!room || !(await room.exists())) return noSuchGame();
    return withKey(request, url, Response.json({code: normalize(code)}));
  },
};

async function createGame(request, env, url) {
  const body = await request.json().catch(() => null);
  const key = playerKey(request) ?? newPlayerKey();
  for (;;) {
    const code = newCode();
    const {taken, error} = await findRoom(env, code).create(key, body?.name);
    if (error) return fail(error, 400);
    if (!taken) return withKey(request, url, Response.json({code}), key);
  }
}

/** Everyone who asks after a finished game is sent to the same new one. */
async function nextGame(request, env, room) {
  const {error, next} = await room.finished(playerKey(request));
  if (error) return fail(error, 400);
  // The new game may have been deleted since
  if (next && await findRoom(env, next).exists()) return Response.json({code: next});
  for (;;) {
    const code = newCode();
    const {taken} = await findRoom(env, code).createEmpty();
    // If someone else asked at the same moment, theirs may have been first
    if (!taken) return Response.json({code: await room.setNext(code, next)});
  }
}

/** Gives the browser a player key, or sends the one it has again so that its cookie doesn't run out. */
function withKey(request, url, response, key = playerKey(request) ?? newPlayerKey()) {
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Set-Cookie', playerCookie(key, url));
  return response;
}

const normalize = code => code.trim().toUpperCase();

/** The game with this code, or null if it isn't a possible code. */
function findRoom(env, code) {
  const name = normalize(code);
  const isNew = name.length === CODE_LENGTH && [...name].every(character => CODE_CHARACTERS.includes(character));
  if (!isNew && !OLD_CODE.test(name)) return null;
  return env.GAMES.get(env.GAMES.idFromName(name));
}

function newCode() {
  let code = '';
  while (code.length < CODE_LENGTH) {
    // Skipping the numbers past the end keeps every character equally likely
    const [n] = crypto.getRandomValues(new Uint8Array(1));
    if (n < 256 - (256 % CODE_CHARACTERS.length)) code += CODE_CHARACTERS[n % CODE_CHARACTERS.length];
  }
  return code;
}

const fail = (error, status) => Response.json({error}, {status, headers: {'Cache-Control': 'no-store'}});
const noSuchGame = () => fail('There is no game with that code!', 404);
