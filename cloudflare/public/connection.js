// Keeps a connection to a game open, and reconnects when it drops.

const PING_MS = 20000;
const PONG_MS = 8000;
const RETRY_MS = [500, 1000, 2000, 5000, 10000];

/**
 * Connects to a game. Calls onMessage with each message, onOnline with whether the connection is
 * up, and onMissing if there is no such game. Returns a function that sends a message, and says
 * whether it could.
 */
export function connect(code, {onMessage, onOnline, onMissing}) {
  let socket = null;
  let failures = 0;
  let retryTimer = null;
  let pongTimer = null;
  let stopped = false;

  async function open() {
    clearTimeout(retryTimer);
    retryTimer = null;
    const path = `/api/games/${encodeURIComponent(code)}`;
    let response;
    try {
      // Checks that the game is still there, and gives this browser its player key
      response = await fetch(path);
    } catch {
      return retry();
    }
    if (response.status === 404) {
      stopped = true;
      return onMissing();
    }
    if (!response.ok) return retry();

    const opened = new WebSocket(`${location.origin.replace(/^http/, 'ws')}${path}/socket`);
    socket = opened;
    // An old connection can still have events on their way after it has been replaced
    const current = handler => event => { if (socket === opened) handler(event); };
    opened.addEventListener('open', current(() => { failures = 0; onOnline(true); }));
    opened.addEventListener('close', current(drop));
    opened.addEventListener('message', current(({data}) => {
      clearTimeout(pongTimer);
      pongTimer = null;
      if (data === 'pong') return;
      const message = JSON.parse(data);
      if (message.type === 'expired') {
        stopped = true;
        socket = null;
        onMissing();
      } else {
        onMessage(message);
      }
    }));
  }

  function drop() {
    clearTimeout(pongTimer);
    pongTimer = null;
    const old = socket;
    socket = null;
    old?.close();
    retry();
  }

  function retry() {
    if (stopped) return;
    onOnline(false);
    clearTimeout(retryTimer);
    retryTimer = setTimeout(open, RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]);
  }

  const isOpen = () => socket?.readyState === WebSocket.OPEN;

  // Shows the game that this player is still here, and finds out if the connection is dead
  function ping() {
    if (!isOpen()) return;
    socket.send('ping');
    pongTimer ??= setTimeout(drop, PONG_MS);
  }

  // Phones often drop connections while the screen is off, so check as soon as it's back
  function wake() {
    if (document.hidden) return;
    if (retryTimer !== null) open();
    else ping();
  }

  setInterval(ping, PING_MS);
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  open();

  return message => {
    if (!isOpen()) return false;
    socket.send(JSON.stringify(message));
    return true;
  };
}
