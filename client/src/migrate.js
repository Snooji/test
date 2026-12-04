// Runs before the game reads its saved state. If we were opened from the old address with a move fragment (#mv=...),
// bring over the player's preferences (never overwriting anything already here) and sign them in with the one-time link code.
import { parseMoveHash } from './domain.js';
try {
  const mv = parseMoveHash(location.hash);
  if (mv) {
    for (const [k, v] of Object.entries(mv.prefs)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
    if (mv.link && !localStorage.getItem('sm_gate')) {
      const x = new XMLHttpRequest(); // synchronous on purpose: the game reads its sign-in right after this module runs
      x.open('POST', '/api/link/redeem', false); x.setRequestHeader('content-type', 'application/json');
      x.send(JSON.stringify({ code: mv.link }));
      if (x.status === 200) {
        const j = JSON.parse(x.responseText);
        localStorage.setItem('sm_gate', JSON.stringify(j));
        const a = JSON.parse(localStorage.getItem('sm_accts') || '{}'); a[String(j.email).toLowerCase()] = j.account; localStorage.setItem('sm_accts', JSON.stringify(a));
      }
    }
    history.replaceState(null, '', location.pathname + location.search); // the secrets-adjacent fragment must not stay in the address bar or history
  }
} catch {}
