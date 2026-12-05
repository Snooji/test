// Keep the live game’s domain migration scoped to its original Render service.
// Share/invite links always use the new domain once we are on either of the two (local/dev hosts keep their own origin).
export const NEW_HOST = 'play.starsidemovers.com';
export const WEBSITE = 'https://www.starsidemovers.com';
export const isOldHost = (host) => String(host || '').toLowerCase() === 'starside-movers-game.onrender.com';
export const isGameHost = (host) => String(host || '').toLowerCase() === NEW_HOST || isOldHost(host);
/** the origin to put in links people share (tests can point it elsewhere with window.__SM_NEW_ORIGIN) */
export function publicOrigin(loc = globalThis.location, win = globalThis) {
  const override = win?.__SM_NEW_ORIGIN;
  if (isGameHost(loc.hostname)) return override || `https://${NEW_HOST}`;
  return loc.origin;
}
/** keys that move with the player: every sm_ preference except the sign-in secrets and per-session state */
const SECRET = new Set(['sm_gate', 'sm_accts', 'sm_rejoin', 'sm_tab']);
export function collectPrefs(storage) {
  const out = {};
  try { for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (/^sm_/.test(k) && !SECRET.has(k)) out[k] = storage.getItem(k); } } catch {}
  return out;
}
const b64 = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
/** the URL fragment that carries preferences and (optionally) a one-time link code to the new domain; fragments never reach a server */
export const moveHash = (prefs, linkCode) => '#mv=' + b64(JSON.stringify({ p: prefs || {}, l: linkCode || '' }));
export function parseMoveHash(hash) {
  const m = /^#mv=([\w-]+)$/.exec(String(hash || ''));
  if (!m) return null;
  try {
    const j = JSON.parse(unb64(m[1])), p = {};
    for (const [k, v] of Object.entries(j.p || {})) if (/^sm_[\w]+$/.test(k) && !SECRET.has(k) && typeof v === 'string' && v.length < 20000) p[k] = v;
    return { prefs: p, link: /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(j.l || '') ? j.l : '' };
  } catch { return null; }
}
