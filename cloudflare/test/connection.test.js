// Runs the page's connection code with a pretend network and clock.
import assert from 'node:assert/strict';
import {afterEach, beforeEach, mock, test} from 'node:test';

import {connect} from '../public/connection.js';

const settle = () => new Promise(resolve => setImmediate(resolve));
let requests, sockets, listeners, online, missing;

class FakeSocket extends EventTarget {
  static OPEN = 1;
  readyState = 0;
  sent = [];

  constructor() {
    super();
    sockets.push(this);
  }

  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }

  send(text) { this.sent.push(text); }
  close() { this.readyState = 3; }
}

/** Answers the latest request. */
async function answer(status = 200) {
  requests.at(-1).resolve({status, ok: status === 200});
  await settle();
}

async function pass(ms) {
  mock.timers.tick(ms);
  await settle();
}

beforeEach(() => {
  [requests, sockets, listeners, online, missing] = [[], [], {}, [], 0];
  mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date']});
  const addEventListener = (type, listener) => { listeners[type] = listener; };
  Object.assign(globalThis, {
    document: {hidden: false, addEventListener},
    window: {addEventListener},
    location: {origin: 'http://buck.test'},
    WebSocket: FakeSocket,
    fetch: (path, {signal}) => new Promise((resolve, reject) => {
      requests.push({resolve, signal});
      signal.addEventListener('abort', () => reject(signal.reason));
    }),
  });
  connect('ABC234', {onMessage() {}, onOnline: up => online.push(up), onMissing: () => { missing++; }});
});

afterEach(() => mock.timers.reset());

test('a request that hangs is given up on', async () => {
  await pass(14000);
  assert.equal(requests.length, 1);
  await pass(1000);
  assert.ok(requests[0].signal.aborted);
  await pass(500);
  assert.equal(requests.length, 2);
  await answer();
  sockets[0].open();
  assert.deepEqual(online, [false, true]);
  // The time limit doesn't apply once it's connected
  await pass(16000);
  assert.deepEqual([requests.length, sockets[0].readyState], [2, 1]);
});

test('a socket that never opens is given up on', async () => {
  await answer();
  await pass(15000);
  assert.equal(sockets[0].readyState, 3);
  await pass(500);
  await answer();
  assert.equal(sockets.length, 2);
  // The first one opening late changes nothing
  sockets[0].open();
  assert.deepEqual(online, [false]);
  sockets[1].open();
  assert.deepEqual(online, [false, true]);
});

test('coming back online restarts an attempt that is stuck, but not one that has just begun', async () => {
  await pass(1000);
  listeners.online();
  assert.equal(requests.length, 1);
  await pass(2000);
  listeners.online();
  listeners.visibilitychange();
  await settle();
  assert.equal(requests.length, 2);
  assert.ok(requests[0].signal.aborted);
  await answer();
  sockets[0].open();
  await pass(500);
  assert.deepEqual([requests.length, sockets.length], [2, 1]);
});

test('a missing game is not tried again', async () => {
  await answer(404);
  await pass(60000);
  listeners.online();
  await settle();
  assert.deepEqual([missing, requests.length], [1, 1]);
});
