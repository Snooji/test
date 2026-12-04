// Rejoin after a page refresh or a killed phone tab: the Colyseus reconnection token is kept in localStorage while a
// round is live, and the home screen offers "Rejoin your crew" for as long as the server holds the mover (2 minutes).
// No DOM here, so it is tested in Node.

export const REJOIN_KEY = 'sm_rejoin';
export const REJOIN_MS = 120_000;    // the server's hold (MoveRoom.HOLD_S)
export const HEARTBEAT_MS = 3_000;   // while connected, the record is refreshed this often
const OTHER_TAB_MS = 2.5 * HEARTBEAT_MS; // another tab offers it only once this tab has stopped refreshing it

const read = (storage) => { try { const v = JSON.parse(storage?.getItem(REJOIN_KEY) || 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; } };

/** remember this connection (`live`: a round is on, so the server will hold the mover if we drop) */
export function saveRejoin(storage, { roomId, token, live, tab }, now = Date.now()) {
  if (!roomId || !token) return;
  try { storage?.setItem(REJOIN_KEY, JSON.stringify({ roomId: String(roomId), token: String(token), live: !!live, tab: tab || null, at: now })); } catch { /* private mode: no rejoin */ }
}
export function clearRejoin(storage) { try { storage?.removeItem(REJOIN_KEY); } catch { /* ignore */ } }

/**
 * A rejoin this page can offer now: { roomId, token, left } (ms left), or null. Stale records are removed.
 * A record another tab is still refreshing isn't offered (that tab is still playing): `waitMs` says when to look again.
 */
export function pendingRejoin(storage, { now = Date.now(), tab = null } = {}) {
  const r = read(storage);
  if (!r) return null;
  const age = now - Number(r.at || 0);
  if (!r.live || !r.roomId || !r.token || !(age >= -5000) || age > REJOIN_MS) { clearRejoin(storage); return null; }
  if (r.tab && tab && r.tab !== tab && age < OTHER_TAB_MS) return { waitMs: OTHER_TAB_MS - age };
  return { roomId: r.roomId, token: r.token, left: REJOIN_MS - age };
}

/** the token for a page reload straight back into `roomId` (?room=… in the address bar), if we have one */
export function tokenFor(storage, roomId, opts) {
  const r = pendingRejoin(storage, opts);
  return r?.token && r.roomId === roomId ? r.token : null;
}

/** why a rejoin failed, in plain words */
export function rejoinError(msg = '') {
  if (/429|too many/i.test(String(msg))) return 'Too many tries in a row. Wait a minute, then try again.';
  if (/fetch|network|failed to connect|timed? ?out/i.test(String(msg)) || /ECONN/.test(String(msg))) return 'Can’t reach the game right now. Check your signal and try again.';
  return 'Couldn’t rejoin: that round has finished or your spot was given up after 2 minutes away. Pick a game to jump back in!';
}
