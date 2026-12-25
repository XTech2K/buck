// Each browser keeps a secret key in a cookie. Whoever holds a player's key is that player, so keys
// are never sent to anyone else.

const COOKIE = 'buck_player';
const YEAR = 365 * 24 * 60 * 60;

/** The key in this request's cookie, or null. */
export function playerKey(request) {
  const cookies = (request.headers.get('Cookie') ?? '').split(';').map(cookie => cookie.trim());
  const value = cookies.find(cookie => cookie.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  return value && /^[0-9a-f]{64}$/.test(value) ? value : null;
}

export function newPlayerKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

/** The Set-Cookie header that keeps a key. Scripts can't read it, and other sites can't send it. */
export function playerCookie(key, url) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${key}; Path=/; Max-Age=${YEAR}; HttpOnly; SameSite=Lax${secure}`;
}
