// UI kit: small factories that return DOM nodes. Styles: tokens.css + components.css. Text only ever goes in through textContent.
// Navigation is the game's own PadNav (gamepad.js): arrows / WASD / d-pad move, Enter / A press. This module adds Esc / B (back),
// Q / E for tabs (LB / RB is already PadNav's), sounds, and tracking of the last used input for PromptBar.
import { PadNav, activePad, sample, isSony } from '../gamepad.js';

const BASE = '/ui/';

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}
function btn(cls, text) { const b = el('button', cls, text); b.type = 'button'; return b; }
const add = (parent, ...kids) => { for (const k of kids.flat(Infinity)) if (k) parent.append(k); return parent; };
let ids = 0;
const nextId = () => `ui-${++ids}`;

export function Icon(name) {
  const i = el('span', 'ui-icon'); i.setAttribute('aria-hidden', 'true');
  i.style.setProperty('--ui-icon', `url("${BASE}icons/${encodeURIComponent(name)}.svg")`);
  return i;
}

// ---------- sound ----------
const clips = {};
let soundOn = true, quietUntil = 0;
export function setUiSound(on) { soundOn = !!on; }
export function playUi(name) {
  if (!soundOn) return;
  const a = (clips[name] ||= new Audio(`${BASE}sfx/${name}.ogg`));
  a.currentTime = 0;
  a.play()?.catch(() => {}); // blocked until the first user gesture
}

// ---------- last used input ----------
let input = null;
function setInput(kind) {
  if (kind === input) return;
  input = kind;
  document.documentElement.dataset.uiInput = kind;
  for (const bar of document.querySelectorAll('.ui-prompts')) bar.uiRender();
}
export const lastInput = () => input || 'keyboard';

// ---------- back ----------
const backs = new WeakMap();
function setBack(node, fn) { backs.set(node, fn); node.dataset.uiBack = ''; }
/** run the back action of the top-most screen or dialog; false if there is none */
export function goBack() {
  const node = [...document.querySelectorAll('[data-ui-back]')].filter((n) => !n.closest('[inert]')).pop();
  if (!node) return false;
  playUi('back'); backs.get(node)();
  return true;
}

let started = null;
/** call once per page. Pass { nav: false } where the page already runs its own PadNav (the game does, in main.js). */
export function initUi({ nav = true } = {}) {
  if (started) return started;
  setInput(matchMedia('(pointer: coarse)').matches ? 'touch' : 'keyboard');
  let pointer = false;
  addEventListener('keydown', (e) => {
    if (!e.isTrusted) return; // PadNav sends a made-up Escape for B
    pointer = false; setInput('keyboard');
  }, true);
  addEventListener('pointerdown', (e) => { pointer = true; setInput(e.pointerType === 'touch' ? 'touch' : 'keyboard'); }, true);
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Escape' || e.key === 'Escape') { if (!e.repeat && goBack()) e.preventDefault(); return; }
    if ((e.code === 'KeyQ' || e.code === 'KeyE') && !e.target?.closest?.('input:not([type=range]), textarea, select, [contenteditable]')) pageTabs(e.code === 'KeyE' ? 1 : -1);
  });
  addEventListener('focusin', (e) => {
    if (pointer || performance.now() < quietUntil) return;
    if (e.target.closest?.('.ui-frame, .ui-dialog-back, .ui-stack')) playUi('select');
  });
  // only a new press counts, so a stuck button or a drifting stick can't take the prompts away from the keyboard.
  // Left stick only: on a raw (non-standard) pad the other axes can rest at -1.
  let held = null; // null: the first reading is only the resting state
  const poll = () => {
    const s = sample(activePad());
    const now = s ? [...Array.from({ length: 16 }, (_, i) => +s.btn(i)), ...s.axes.slice(0, 2).map((v) => Math.sign(Math.abs(v) > 0.6 ? v : 0))].join() : '';
    if (held !== null && now !== held && /[1-9]/.test(now)) { pointer = false; setInput(isSony(s.id) ? 'ps' : 'xbox'); }
    if (s) held = now;
    requestAnimationFrame(poll);
  };
  requestAnimationFrame(poll);
  started = { nav: nav ? new PadNav() : null };
  started.nav?.start();
  return started;
}

/** put focus on the screen's primary action (or its first control), so one thing is always focused */
export function focusFirst(root) {
  const target = root.querySelector('[data-ui-autofocus]')
    || root.querySelector('.ui-frame-content :is(button, input):not(:disabled)')
    || root.querySelector('button:not(:disabled), input');
  quietUntil = performance.now() + 100;
  target?.focus({ preventScroll: true });
}

// ---------- components ----------
export function ScreenFrame({ title, kicker, tabs, content = [], primary, prompts, onBack } = {}) {
  const frame = el('section', 'ui-frame');
  const h = el('h1', 'ui-title');
  if (kicker) h.append(el('span', 'ui-kicker', kicker));
  h.append(String(title ?? ''));
  const head = add(el('header', 'ui-frame-head'), h, tabs);
  const main = add(el('div', 'ui-frame-content'), content);
  const foot = add(el('footer', 'ui-frame-foot'), add(el('div'), prompts));
  if (primary) { primary.dataset.uiAutofocus = ''; foot.append(add(el('div', 'ui-frame-primary'), primary)); }
  if (onBack) setBack(frame, onBack);
  return add(frame, head, main, foot);
}

/** variant: primary | secondary | quiet | danger. icon: a Lucide file name in /ui/icons. sound: false to stay silent */
export function Button({ label, variant = 'secondary', icon, onClick, disabled = false, small = false, sound = 'confirm' } = {}) {
  const b = btn(`ui-btn ui-btn-${variant}${small ? ' ui-btn-small' : ''}`);
  add(b, icon && Icon(icon), el('span', null, label));
  b.disabled = disabled;
  b.addEventListener('click', (e) => { if (sound) playUi(sound); onClick?.(e); });
  return b;
}

function pageTabs(d) {
  const list = [...document.querySelectorAll('.ui-tabs')].filter((n) => !n.closest('[inert]')).pop();
  if (!list) return;
  const tabs = [...list.children], i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
  const next = tabs[(i + d + tabs.length) % tabs.length];
  next.click();
  if (next.isConnected) next.focus();
}

/** one level of tabs. items: [{ id, label }] */
export function Tabs({ items, selected = items[0]?.id, onChange, label = 'Sections' } = {}) {
  const list = el('nav', 'ui-tabs'); list.setAttribute('role', 'tablist'); list.setAttribute('aria-label', label);
  for (const item of items) {
    const t = btn('ui-tab', item.label); t.setAttribute('role', 'tab'); t.dataset.id = item.id;
    t.setAttribute('aria-selected', String(item.id === selected));
    t.addEventListener('click', () => {
      if (t.getAttribute('aria-selected') === 'true') return;
      for (const other of list.children) other.setAttribute('aria-selected', String(other === t));
      playUi('toggle'); onChange?.(item.id);
    });
    list.append(t);
  }
  return list;
}

const choice = (o) => (typeof o === 'object' ? o : { value: o, label: String(o) });

/** type: stepper (< value >) | segmented | slider | toggle. The node has .uiValue() */
export function OptionRow({ label, type = 'stepper', options = [], value, min = 0, max = 100, step = 5, format = String, onChange } = {}) {
  const list = options.map(choice);
  const changed = (v, sound) => { value = v; playUi(sound); onChange?.(v); };
  const box = el('span', 'ui-value'), name = el('span', 'ui-row-label', label);
  let row;
  if (type === 'toggle') {
    row = btn('ui-row'); row.setAttribute('role', 'switch'); value = !!value;
    const state = el('span', 'ui-switch');
    const paint = () => { row.setAttribute('aria-checked', String(value)); state.textContent = value ? 'On' : 'Off'; };
    const set = (v) => { changed(v, 'toggle'); paint(); };
    box.append(state);
    row.addEventListener('click', () => set(!value));
    row.addEventListener('navstep', (e) => { e.preventDefault(); if ((e.detail > 0) !== value) set(e.detail > 0); }); // PadNav: left / right
    paint();
  } else if (type === 'stepper') {
    row = btn('ui-row');
    let i = Math.max(0, list.findIndex((o) => o.value === value));
    value = list[i]?.value;
    const text = el('span', 'ui-value-text', list[i]?.label);
    const prev = add(el('span', 'ui-step'), Icon('chevron-left')), next = add(el('span', 'ui-step'), Icon('chevron-right'));
    add(box, prev, text, next);
    const go = (d) => { i = (i + d + list.length) % list.length; text.textContent = list[i].label; changed(list[i].value, 'tick'); };
    row.addEventListener('click', (e) => go(prev.contains(e.target) ? -1 : 1));
    row.addEventListener('navstep', (e) => { e.preventDefault(); go(e.detail); });
  } else if (type === 'segmented') {
    row = btn('ui-row');
    let i = Math.max(0, list.findIndex((o) => o.value === value));
    value = list[i]?.value;
    box.className = 'ui-segs';
    const segs = list.map((o) => el('span', 'ui-seg', o.label));
    const paint = () => segs.forEach((s, n) => s.setAttribute('aria-checked', String(n === i)));
    const pick = (n) => { if (n === i || !list[n]) return; i = n; paint(); changed(list[i].value, 'toggle'); };
    add(box, segs);
    // a click on a choice picks it; Enter / A anywhere else on the row moves to the next one
    row.addEventListener('click', (e) => { const n = segs.indexOf(e.target.closest('.ui-seg')); pick(n < 0 ? (i + 1) % list.length : n); });
    row.addEventListener('navstep', (e) => { e.preventDefault(); pick(i + e.detail); });
    paint();
  } else if (type === 'slider') {
    // not an <input type=range>: the whole row is the focus target, so up / down reaches it like every other row
    row = el('div', 'ui-row'); row.tabIndex = 0; row.setAttribute('role', 'slider'); row.setAttribute('aria-label', label);
    row.setAttribute('aria-valuemin', String(min)); row.setAttribute('aria-valuemax', String(max));
    const track = el('span', 'ui-track'), fill = el('span', 'ui-fill'), text = el('span', 'ui-value-text');
    const clamp = (v) => Math.min(max, Math.max(min, Math.round((v - min) / step) * step + min));
    const paint = () => {
      fill.style.width = `${((value - min) / (max - min || 1)) * 100}%`;
      text.textContent = format(value);
      row.setAttribute('aria-valuenow', String(value)); row.setAttribute('aria-valuetext', text.textContent);
    };
    const set = (v) => { const next = clamp(v); if (next === value) return; changed(next, 'tick'); paint(); };
    const drag = (e) => { const r = track.getBoundingClientRect(); set(min + ((e.clientX - r.left) / r.width) * (max - min)); };
    track.addEventListener('pointerdown', (e) => { track.setPointerCapture(e.pointerId); drag(e); });
    track.addEventListener('pointermove', (e) => { if (track.hasPointerCapture(e.pointerId)) drag(e); });
    row.addEventListener('navstep', (e) => { e.preventDefault(); set(value + e.detail * step); });
    value = clamp(value ?? min);
    track.append(fill);
    add(box, track, text);
    paint();
  } else throw new Error(`OptionRow: unknown type ${type}`);
  add(row, name, box);
  row.uiValue = () => value;
  return row;
}

/** picture + name + state. selected: true or false makes it a choice */
export function Card({ title, state, image, icon, selected, disabled = false, onClick } = {}) {
  const c = btn('ui-card'), art = el('span', 'ui-card-art');
  if (image) { const img = el('img'); img.src = image; img.alt = ''; art.append(img); } else if (icon) art.append(Icon(icon));
  add(c, art, el('span', 'ui-card-name', title), state && el('span', 'ui-card-state', state));
  if (selected !== undefined) c.setAttribute('aria-pressed', String(selected));
  c.disabled = disabled;
  c.addEventListener('click', (e) => { playUi('confirm'); onClick?.(e); });
  return c;
}

/** title, body, two buttons at most (cancelLabel: null for one); Esc / B cancels. The node has .open(host) and .close() */
export function Dialog({ title, body, confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false, onConfirm, onCancel } = {}) {
  const back = el('div', 'ui-dialog-back'), box = el('div', 'ui-dialog');
  const h = el('h2', 'ui-heading', title); h.id = nextId();
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', h.id);
  let before = null, frozen = [];
  back.close = () => {
    if (!back.isConnected) return;
    back.remove();
    for (const n of frozen) n.inert = false;
    frozen = []; quietUntil = performance.now() + 100;
    if (before?.isConnected) before.focus({ preventScroll: true });
  };
  const done = (fn) => { back.close(); fn?.(); };
  const cancel = cancelLabel && Button({ label: cancelLabel, sound: 'back', onClick: () => done(onCancel) });
  const ok = Button({ label: confirmLabel, variant: danger ? 'danger' : 'primary', onClick: () => done(onConfirm) });
  add(box, h, body && el('p', null, body), add(el('div', 'ui-actions'), cancel, ok));
  back.append(box);
  setBack(back, () => done(onCancel));
  back.open = (host = document.body) => {
    before = document.activeElement;
    frozen = [...host.children].filter((n) => !n.inert && !n.classList.contains('ui-stack'));
    for (const n of frozen) n.inert = true;
    host.append(back);
    playUi('open'); quietUntil = performance.now() + 100;
    (danger && cancel ? cancel : ok).focus({ preventScroll: true }); // the safe choice first
    return back;
  };
  return back;
}

function stack() {
  let s = document.querySelector('.ui-stack');
  if (!s) { s = el('div', 'ui-stack'); s.setAttribute('role', 'status'); s.setAttribute('aria-live', 'polite'); document.body.append(s); }
  return s;
}
/** short message on the one top-centre stack; goes away by itself. tone: info | danger */
export function Toast({ text, tone = 'info', timeout = 3000 } = {}) {
  const t = el('div', `ui-toast ui-toast-${tone}`, text);
  stack().append(t);
  if (tone === 'danger') playUi('error');
  if (timeout) setTimeout(() => t.remove(), timeout);
  return t;
}
/** a message that stays until acted on or dismissed; same stack */
export function Banner({ text, actionLabel, onAction, dismissLabel = 'Dismiss' } = {}) {
  const b = el('div', 'ui-banner');
  add(b, el('span', null, text),
    actionLabel && Button({ label: actionLabel, small: true, onClick: () => { b.remove(); onAction?.(); } }),
    Button({ label: dismissLabel, small: true, sound: 'back', onClick: () => b.remove() }));
  stack().append(b);
  return b;
}

/** avatar (image url, else the initial), name, state, actions (Button nodes) on the right */
export function ListRow({ name, state, avatar, actions = [] } = {}) {
  const row = el('div', 'ui-listrow'), face = el('span', 'ui-avatar');
  face.setAttribute('aria-hidden', 'true');
  if (avatar) { const img = el('img'); img.src = avatar; img.alt = ''; face.append(img); }
  else face.textContent = [...String(name || '?')][0].toUpperCase();
  return add(row, face,
    add(el('span', 'ui-listrow-text'), el('span', 'ui-listrow-name', name), state && el('span', 'ui-listrow-state', state)),
    add(el('span', 'ui-actions'), actions));
}

const GLYPHS = {
  confirm: { keyboard: ['key-enter'], xbox: ['xbox-a'], ps: ['ps-cross'] },
  back: { keyboard: ['key-esc'], xbox: ['xbox-b'], ps: ['ps-circle'] },
  tabs: { keyboard: ['key-q', 'key-e'], xbox: ['xbox-lb', 'xbox-rb'], ps: ['ps-l1', 'ps-r1'] },
  move: { keyboard: ['key-arrow_up', 'key-arrow_down'], xbox: ['xbox-dpad'], ps: ['ps-dpad'] },
  menu: { keyboard: ['key-esc'], xbox: ['xbox-menu'], ps: ['ps-options'] },
};
/** prompts: [{ action: confirm | back | tabs | move | menu, label }]. Follows the last used input; hidden on touch (CSS) */
export function PromptBar(prompts = [{ action: 'confirm', label: 'Select' }, { action: 'back', label: 'Back' }]) {
  const bar = el('div', 'ui-prompts');
  bar.uiRender = () => {
    const kind = lastInput();
    bar.replaceChildren(...prompts.map(({ action, label }) => {
      const p = el('span', 'ui-prompt');
      for (const g of GLYPHS[action]?.[kind] || []) {
        const img = el('img', 'ui-glyph'); img.src = `${BASE}glyphs/${g}.png`; img.alt = g.replace(/^[a-z0-9]+-/, '').replace('_', ' ');
        p.append(img);
      }
      return add(p, el('span', null, label));
    }));
  };
  bar.uiRender();
  return bar;
}

/** label above, error below. The node has .input and .setError(message) */
export function Field({ label, type = 'text', value = '', name, error = '', autocomplete = 'off', maxLength, onInput } = {}) {
  const f = el('div', 'ui-field'), lab = el('label', null, label), inp = el('input', 'ui-input'), err = el('span', 'ui-error');
  inp.id = nextId(); lab.htmlFor = inp.id; err.id = `${inp.id}-err`;
  inp.type = type; inp.value = value; inp.autocomplete = autocomplete;
  if (name) inp.name = name;
  if (maxLength) inp.maxLength = maxLength;
  inp.setAttribute('aria-describedby', err.id);
  f.setError = (msg) => { err.textContent = msg || ''; err.hidden = !msg; inp.setAttribute('aria-invalid', String(!!msg)); };
  f.setError(error);
  f.input = inp;
  inp.addEventListener('input', () => onInput?.(inp.value));
  return add(f, lab, inp, err);
}

export function Panel({ title, children = [] } = {}) {
  return add(el('div', 'ui-panel'), title && el('h2', 'ui-heading', title), children);
}
/** a plain layout wrapper: Group('ui-rows' | 'ui-cards' | 'ui-actions', ...nodes) */
export const Group = (cls, ...children) => add(el('div', cls), children);
