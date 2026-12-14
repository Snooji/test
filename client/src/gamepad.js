// Controllers: one place that turns whatever the browser reports (a DualSense, an Xbox pad, a Switch pad, a generic one, with or
// without the "standard" mapping) into the standard layout the game is written for, plus d-pad / stick / A / B navigation of the
// menus so a controller alone can get from the home screen into a round.
//
// standard layout: 0 A  1 B  2 X  3 Y  4 LB  5 RB  6 LT  7 RT  8 Back  9 Start  10 L3  11 R3  12 up  13 down  14 left  15 right
//                  axes 0 leftX  1 leftY  2 rightX  3 rightY

const DEAD = 0.25;
export const dead = (v) => (Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD));

export const isSony = (id) => /054c|dualsense|dualshock/i.test(String(id || ''));

/** Chrome's raw (non-"standard") Sony layout → standard button index */
const SONY_RAW = { 0: 2, 1: 0, 2: 1, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, 11: 11 };

/** the d-pad of a raw Sony pad is one "hat" axis: -1 up, then clockwise in steps of 2/7; ~1.29 means nothing pressed */
export function hat(v) {
  if (typeof v !== 'number' || v > 1.1 || v < -1.1) return { up: false, down: false, left: false, right: false };
  const i = Math.round((v + 1) * 3.5); // 0 up, 1 up-right, 2 right, 3 down-right, 4 down, 5 down-left, 6 left, 7 up-left
  return { up: [0, 1, 7].includes(i), right: [1, 2, 3].includes(i), down: [3, 4, 5].includes(i), left: [5, 6, 7].includes(i) };
}

/** a snapshot of one pad in the standard layout: { btn(i) → pressed, val(i) → 0..1, axes: [lx, ly, rx, ry] (raw), id, index } */
export function sample(gp) {
  if (!gp) return null;
  const std = gp.mapping === 'standard' || !isSony(gp.id);
  const B = gp.buttons || [], A = gp.axes || [];
  if (std) {
    return { id: gp.id, index: gp.index, btn: (i) => !!B[i]?.pressed, val: (i) => B[i]?.value ?? (B[i]?.pressed ? 1 : 0), axes: [A[0] || 0, A[1] || 0, A[2] || 0, A[3] || 0] };
  }
  const h = hat(A[9]); // raw DualSense / DualShock in Chrome or Firefox
  const raw = (i) => B[i];
  const pad = { 12: h.up, 13: h.down, 14: h.left, 15: h.right };
  const from = {}; for (const [r, s] of Object.entries(SONY_RAW)) from[s] = +r;
  return {
    id: gp.id, index: gp.index,
    btn: (i) => (i in pad ? pad[i] : !!raw(from[i])?.pressed),
    val: (i) => (i in pad ? (pad[i] ? 1 : 0) : (raw(from[i])?.value ?? (raw(from[i])?.pressed ? 1 : 0))),
    axes: [A[0] || 0, A[1] || 0, A[2] || 0, A[5] ?? A[3] ?? 0],
  };
}

const busy = (s) => !!s && (s.axes.some(v => Math.abs(v) > 0.5) || [0, 1, 2, 3, 4, 5, 8, 9, 12, 13, 14, 15].some(i => s.btn(i)));
let lastActive = null;
/** the controller to use: the connected one that was touched most recently (a PC can list several: a virtual pad, a touchpad, the real one) */
export function activePad() {
  const all = [...(navigator.getGamepads?.() || [])].filter(p => p && p.connected);
  if (!all.length) { lastActive = null; return null; }
  const hit = all.find(p => busy(sample(p)));
  if (hit) lastActive = hit.index;
  return all.find(p => p.index === lastActive) || all.find(p => isSony(p.id) && p.mapping === 'standard') || all[0];
}

// ---------- remappable in-round buttons ----------
// Menus always use A (select) and B (back) whatever is remapped here; this map only changes what the buttons do during a round.
/** the in-round actions and the standard-layout button each one uses by default */
export const PAD_DEFAULT = { action: 0, dash: 1, rotate: 2, help: 3, callout: 4, flip: 5, sabotage: 7, menu: 9 };
export const PAD_ACTIONS = [
  { id: 'action', label: 'Grab / drop (hold: wrap, take apart)' },
  { id: 'rotate', label: 'Rotate (truck, dolly)' },
  { id: 'flip', label: 'Flip onto another side' },
  { id: 'help', label: 'Call for help / call your buddy' },
  { id: 'dash', label: 'Dash (in the truck: back out)' },
  { id: 'callout', label: 'Call out a crunch' },
  { id: 'sabotage', label: 'Sabotage / Inspect (role button)' },
  { id: 'menu', label: 'Menu' },
];
/** buttons that can be given to an action: faces, bumpers, triggers, Back, Start, stick clicks (the d-pad and sticks move) */
export const PAD_ASSIGNABLE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
export const PAD_NAMES = { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT', 8: 'Back', 9: 'Start', 10: 'L3', 11: 'R3', 12: 'D-pad up', 13: 'D-pad down', 14: 'D-pad left', 15: 'D-pad right' };
export const padName = (i) => PAD_NAMES[i] ?? `Button ${i}`;
export const PAD_KEY = 'sm_padmap';

/** a saved map (anything JSON gave us) → a complete, valid one: unknown actions and unusable or doubled buttons fall back to the defaults */
export function normalizePadMap(saved) {
  const m = {}, src = saved && typeof saved === 'object' ? saved : {};
  const used = new Set();
  const ids = Object.keys(PAD_DEFAULT);
  for (const id of ids) {
    const v = src[id];
    if (Number.isInteger(v) && PAD_ASSIGNABLE.includes(v) && !used.has(v)) { m[id] = v; used.add(v); } else m[id] = null;
  }
  // an action whose saved button was missing, invalid or doubled gets its default if that is free, else any free button
  for (const id of ids) {
    if (m[id] !== null) continue;
    const pick = [PAD_DEFAULT[id], ...PAD_ASSIGNABLE].find(b => !used.has(b));
    m[id] = pick; used.add(pick);
  }
  return m;
}
/** give `action` the button `btn`; if another action had it, that action takes `action`'s old button (a swap). Returns a new map. */
export function assignPad(map, action, btn) {
  const m = normalizePadMap(map);
  if (!(action in m) || !PAD_ASSIGNABLE.includes(btn)) return { map: m, ok: false, swapped: null };
  const other = Object.keys(m).find(id => id !== action && m[id] === btn) || null;
  if (other) m[other] = m[action];
  m[action] = btn;
  return { map: m, ok: true, swapped: other };
}
export function loadPadMap(storage = globalThis.localStorage) {
  try { return normalizePadMap(JSON.parse(storage.getItem(PAD_KEY) || 'null')); } catch { return { ...PAD_DEFAULT }; }
}
export function savePadMap(map, storage = globalThis.localStorage) {
  try {
    const m = normalizePadMap(map);
    if (JSON.stringify(m) === JSON.stringify(PAD_DEFAULT)) storage.removeItem(PAD_KEY); else storage.setItem(PAD_KEY, JSON.stringify(m));
  } catch {}
}
let cache = null;
/** the player's map, read from storage once (and again after savePadMap / another tab changes it) */
export function currentPadMap() { return cache ||= loadPadMap(); }
export function setPadMap(map) { cache = normalizePadMap(map); savePadMap(cache); return cache; }
try { addEventListener('storage', (e) => { if (e.key === PAD_KEY || e.key === null) cache = null; }); } catch {}
/** one frame of the mapped buttons: b(i) = is standard button i down now, was(i) = was it down last frame.
 *  → { action: { down, edge, up }, … } for every action in the map */
export function mapPad(map, b, was) {
  const out = {};
  for (const [id, i] of Object.entries(map)) { const d = !!b(i), w = !!was(i); out[id] = { down: d, edge: d && !w, up: !d && w }; }
  return out;
}
/** the first of the assignable buttons that went down this frame (for the "press a button…" capture), or null */
export function pressedAssignable(s, prev = []) {
  for (const i of PAD_ASSIGNABLE) if (s.btn(i) && !prev[i]) return i;
  return null;
}

// ---------- menu navigation ----------
const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

const MENU_KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };

// the home menu lives in a shadow root: look inside those too
function deepQuery(selector, root = document) {
  const out = [...root.querySelectorAll(selector)];
  for (const el of root.querySelectorAll('*')) if (el.shadowRoot) out.push(...deepQuery(selector, el.shadowRoot));
  return out;
}
function deepActive() { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a; }
function deepFromPoint(x, y) {
  let top = document.elementFromPoint(x, y);
  while (top?.shadowRoot) { const inner = top.shadowRoot.elementFromPoint(x, y); if (!inner || inner === top) break; top = inner; }
  return top;
}

const centre = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

/** the best neighbour of rect `from` in direction dir ('up'|'down'|'left'|'right'): nearest along the direction, penalising sideways drift */
export function pickNeighbour(from, rects, dir) {
  const c = centre(from); let best = null, bestScore = Infinity;
  for (const [key, r] of rects) {
    const t = centre(r), dx = t.x - c.x, dy = t.y - c.y;
    const along = dir === 'right' ? dx : dir === 'left' ? -dx : dir === 'down' ? dy : -dy;
    const across = dir === 'left' || dir === 'right' ? dy : dx;
    if (along <= 4) continue; // must lie that way
    const score = along + Math.abs(across) * 2.2;
    if (score < bestScore) { bestScore = score; best = key; }
  }
  return best;
}

export class PadNav {
  /** active(): should the controller drive the menus right now?  padFor(): which pad (default: the active one) */
  constructor({ active, back, padFor } = {}) {
    this.active = active || (() => true); this.back = back; this.padFor = padFor || activePad;
    this.prev = {}; this.held = {}; this.raf = null; this.onAny = null;
    const off = () => document.documentElement.classList.remove('padnav');
    addEventListener('keydown', event => { if (event.isTrusted) off(); }, true);
    addEventListener('keydown', event => this.key(event));
    addEventListener('pointerdown', off, true); addEventListener('mousemove', off, true); addEventListener('touchstart', off, true);
  }
  /** arrows and WASD walk the menus the same way the d-pad does; Enter / Space press the focused button natively */
  key(event) {
    const dir = MENU_KEYS[event.code];
    if (!dir || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || !this.active()) return;
    const from = event.composedPath?.()[0] || event.target;
    if (from?.closest?.('input:not([type=range]):not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable]')) return; // typing
    const moved = this.move(dir);
    if (moved || from?.matches?.('button, a, [tabindex], input')) event.preventDefault(); // else let the arrows scroll the page
  }
  start() { if (this.raf) return; const step = (t) => { this.tick(t); this.raf = requestAnimationFrame(step); }; this.raf = requestAnimationFrame(step); }
  stop() { cancelAnimationFrame(this.raf); this.raf = null; }

  visible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return null;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || cs.pointerEvents === 'none') return null;
    const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
    const top = deepFromPoint(x, y);
    if (!top || !(top === el || el.contains(top) || top.contains(el))) return null; // something else is on top of it (a dialog over the menu)
    return r;
  }
  candidates() {
    const out = new Map();
    for (const el of deepQuery(FOCUSABLE)) { if (el.closest('[inert]')) continue; const r = this.visible(el); if (r) out.set(el, r); }
    return out;
  }
  move(dir) {
    const c = this.candidates(); if (!c.size) return false;
    const cur = deepActive();
    let target;
    if (!cur || !c.has(cur)) {
      const pref = [...c.keys()].find(e => e.matches('[autofocus], .gm-primary, #btn-quick, .quick, .primary')) || [...c.keys()].sort((a, b) => c.get(a).top - c.get(b).top || c.get(a).left - c.get(b).left)[0];
      target = pref;
    } else {
      // a "carousel" element (the Locker mover) uses left / right itself; up and down still walk the menu
      if ((dir === 'left' || dir === 'right') && cur.dispatchEvent(new CustomEvent('navstep', { detail: dir === 'right' ? 1 : -1, cancelable: true })) === false) return true;
      if (cur.matches('select') && (dir === 'left' || dir === 'right')) { this.cycle(cur, dir === 'right' ? 1 : -1); return true; }
      if (cur.matches('input[type=range]') && (dir === 'left' || dir === 'right')) { this.step(cur, dir === 'right' ? 1 : -1); return true; }
      target = pickNeighbour(c.get(cur), c, dir);
      if (!target) { this.scroll(cur, dir); return false; }
    }
    document.documentElement.classList.add('padnav');
    target.focus({ preventScroll: true }); target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    return true;
  }
  step(range, d) {
    const min = +range.min || 0, max = +range.max || 100, st = +range.step || (max - min) / 20;
    range.value = String(Math.max(min, Math.min(max, +range.value + d * st)));
    range.dispatchEvent(new Event('input', { bubbles: true })); range.dispatchEvent(new Event('change', { bubbles: true }));
  }
  /** a controller can't open the browser's dropdown, so step through the choices in place */
  cycle(select, d) {
    const n = select.options.length; if (!n) return;
    select.selectedIndex = (select.selectedIndex + d + n) % n;
    select.dispatchEvent(new Event('input', { bubbles: true })); select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  scroll(el, dir) {
    if (dir !== 'up' && dir !== 'down') return;
    const reduced = matchMedia?.('(prefers-reduced-motion: reduce)')?.matches || document.documentElement.classList.contains('calm');
    const behavior = reduced ? 'auto' : 'smooth';
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (p.scrollHeight > p.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(p).overflowY)) { p.scrollBy({ top: dir === 'down' ? 180 : -180, behavior }); return; }
    }
    scrollBy({ top: dir === 'down' ? 180 : -180, behavior });
  }
  press() {
    const el = deepActive();
    document.documentElement.classList.add('padnav');
    if (!el || el === document.body) { this.move('down'); return; }
    if (el.matches('select')) { this.cycle(el, 1); return; }
    if (el.matches('input[type=text], input[type=email], input[type=search], input:not([type]), textarea')) return; // typing: the on-screen / system keyboard
    if (el.matches('input[type=checkbox], input[type=radio]')) { el.click(); return; }
    el.click();
  }
  goBack() {
    if (this.back?.()) return;
    const esc = (type) => dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', bubbles: true }));
    esc('keydown'); esc('keyup');
  }
  tick(now) {
    if (!this.active()) { this.prev = {}; return; }
    const gp = this.padFor(); const s = sample(gp);
    if (!s) { this.prev = {}; return; }
    const lx = s.axes[0], ly = s.axes[1];
    const dirs = { up: s.btn(12) || ly < -0.6, down: s.btn(13) || ly > 0.6, left: s.btn(14) || lx < -0.6, right: s.btn(15) || lx > 0.6 };
    for (const d of ['up', 'down', 'left', 'right']) {
      if (dirs[d]) {
        const h = this.held[d];
        if (!h) { this.held[d] = { next: now + 380 }; this.move(d); }
        else if (now >= h.next) { h.next = now + 130; this.move(d); }
      } else delete this.held[d];
    }
    const edge = (i) => { const down = s.btn(i); const e = down && !this.prev[i]; this.prev[i] = down; return e; };
    if (edge(0)) this.press();
    if (edge(1)) this.goBack();
    // Start is handled by the game (open the menu / start the move); the bumpers page the tabs in the menus
    if (edge(4)) this.tab(-1);
    if (edge(5)) this.tab(1);
  }
  tab(d) { // LB / RB: step through a tab strip (settings tabs) if one is on screen
    const tabs = deepQuery('[role=tab], .gm-tabs button').filter(b => this.visible(b));
    if (tabs.length < 2) return;
    const i = Math.max(0, tabs.findIndex(b => b.getAttribute('aria-selected') === 'true' || b.classList.contains('on')));
    tabs[(i + d + tabs.length) % tabs.length].click();
  }
}
