import {fileURLToPath} from 'node:url';

import {createTestHarness, experimental_readRawConfig} from 'wrangler';

const path = name => fileURLToPath(new URL(name, import.meta.url));

/** A local server for tests, with the real configuration but the worker in worker.js. vars replaces the times in room.js. */
export function createServer(vars) {
  const {rawConfig} = experimental_readRawConfig({config: path('../wrangler.jsonc')});
  const assets = {...rawConfig.assets, directory: path('../public')};
  return createTestHarness({workers: [{config: {...rawConfig, main: path('worker.js'), assets, vars}}]});
}

/** One game on that server, for calling the methods in worker.js. */
export async function findRoom(server, code) {
  const {GAMES} = await server.getWorker().getEnv();
  return GAMES.get(GAMES.idFromName(code));
}
