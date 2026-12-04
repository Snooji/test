// The Locker's custom mover builder: part pickers, colour pickers, 3 saved loadouts and a live 3D preview.
// main.js only calls the small API at the bottom (initBuilder, customCard, openBuilder, customOpts, customBadge).
import * as THREE from 'three';
import { makeCustomMover } from './custom.js';
import { SLOTS, PARTS, REGIONS, SWATCHES, MAX_SLOTS, NAME_MAX, defaultLoadout, sanitizeLoadout, sanitizeSlots, encodeLoadout, partUnlocked, partLockText, partsProgress } from '../../shared/custom.js';

let deps = { getProfile: () => ({}), toast: () => {}, sfx: () => {}, t: (k, f, v) => (v ? String(f).replace(/\{(\w+)\}/g, (m, n) => v[n] ?? m) : f), onChange: () => {}, onClose: () => {} };
const tt = (k, f, v) => deps.t(k, f, v);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const clone = (l) => JSON.parse(JSON.stringify(l));

// ---------- state: the working loadout (what you wear), 3 saved slots, the selected slot ----------
let cur = null, slots = [null, null, null], sel = 0;
const clean = (l) => sanitizeLoadout(l, deps.getProfile());
function load() {
  const raw = json(store.get('sm_custom_slots'));
  const arr = Array.isArray(raw) ? raw.slice(0, MAX_SLOTS) : [];
  const ok = sanitizeSlots(arr.map(x => x || {}), deps.getProfile());
  slots = [0, 1, 2].map(i => (arr[i] ? ok[i] : null));
  sel = Math.min(MAX_SLOTS - 1, Math.max(0, parseInt(store.get('sm_custom_sel'), 10) || 0));
  const c = json(store.get('sm_custom_cur'));
  cur = clean(c || slots[sel] || defaultLoadout());
}
function persist() {
  store.set('sm_custom_slots', JSON.stringify(slots));
  store.set('sm_custom_sel', String(sel));
  store.set('sm_custom_cur', JSON.stringify(cur));
}
const loadout = () => { if (!cur) load(); return cur; };

// ---------- rendering a loadout: the live preview and small thumbnails ----------
function lighting(sc) {
  sc.add(new THREE.HemisphereLight(0xffffff, 0x6655aa, 2.2));
  const d = new THREE.DirectionalLight(0xffffff, 1.6); d.position.set(2, 4, 5); sc.add(d);
}
const camera = (aspect = 1) => { const c = new THREE.PerspectiveCamera(28, aspect, 0.1, 50); c.position.set(0, 1.55, 4.7); c.lookAt(0, 0.88, 0); return c; };
const hideShadow = (m) => m.children.forEach(c => { if (c.userData.blob) c.visible = false; });
const thumbs = new Map();
/** a small picture of a loadout (data URL), or null when WebGL is not available */
export function thumbFor(l) {
  const key = encodeLoadout(l);
  if (thumbs.has(key)) return thumbs.get(key);
  let url = null, r = null;
  try {
    r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setSize(144, 144); r.setClearColor(0x000000, 0); r.outputColorSpace = THREE.SRGBColorSpace;
    const sc = new THREE.Scene(); lighting(sc);
    const m = makeCustomMover(l); hideShadow(m); m.rotation.y = 0.5; sc.add(m);
    r.render(sc, camera());
    url = r.domElement.toDataURL('image/png');
  } catch { url = null; }
  try { r?.dispose(); r?.forceContextLoss?.(); } catch {}
  if (thumbs.size > 30) thumbs.clear();
  thumbs.set(key, url);
  return url;
}

class Preview {
  constructor(canvas) {
    this.ok = false; this.yaw = 0.5; this.t = 0; this.dirty = true; this.drag = null; this.calm = false;
    try {
      this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
      this.r.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); this.r.setSize(260, 260, false); this.r.setClearColor(0x000000, 0); this.r.outputColorSpace = THREE.SRGBColorSpace;
      this.sc = new THREE.Scene(); lighting(this.sc);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1.1, 32), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28 })); disc.rotation.x = -Math.PI / 2; disc.position.y = 0.01; this.sc.add(disc);
      this.cam = camera(); this.ok = true;
    } catch { this.ok = false; }
    try { this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches || store.get('sm_motion') === 'on'; } catch {}
  }
  set(l) { this.l = l; this.dirty = true; }
  turn(d) { this.yaw += d; this.dirty = true; }
  start() {
    if (!this.ok) return;
    let last = performance.now();
    const loop = (now) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (this.dirty && this.l) {
        if (this.mover) this.sc.remove(this.mover);
        this.mover = makeCustomMover(this.l); hideShadow(this.mover); this.sc.add(this.mover);
        this.body = this.mover.userData.body; this.arms = []; this.body.traverse(o => { if (o.userData.arm !== undefined) this.arms.push(o); });
      }
      if (!this.calm && !this.drag) this.yaw += dt * 0.5; // slow idle turn
      if (!this.calm) this.t += dt;
      if (this.mover) {
        const g = this.calm ? 0 : Math.sin(this.t * 2.4), b = this.body;
        this.mover.rotation.y = this.yaw;
        b.userData.legL.rotation.x = g * 0.42; b.userData.legR.rotation.x = -g * 0.42;
        for (const a of this.arms) a.rotation.x = (a.userData.arm < 0 ? -g : g) * 0.38;
        b.position.y = this.calm ? 0 : Math.abs(g) * 0.025;
        if (this.dirty || !this.calm || this.drawn !== this.yaw) { this.r.render(this.sc, this.cam); this.drawn = this.yaw; }
      }
      this.dirty = false;
    };
    this.raf = requestAnimationFrame(loop);
  }
  dispose() {
    cancelAnimationFrame(this.raf);
    if (!this.r) return;
    try { this.r.dispose(); this.r.forceContextLoss?.(); } catch {}
    this.r = null; this.ok = false;
  }
}

// ---------- the editor ----------
let root = null, prev = null, lastFocus = null;
const css = `
#cb { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; padding: max(10px, env(safe-area-inset-top)) 10px max(10px, env(safe-area-inset-bottom)); background: rgba(10,8,6,.78); }
#cb .cb-box { width: min(1060px, 100%); max-height: 100%; display: flex; flex-direction: column; background: var(--surface, #211b16); color: var(--ink, #f4ead8); border: 2px solid rgba(214,196,170,.4); border-radius: 16px; overflow: hidden; touch-action: pan-y; }
#cb header { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 14px; border-bottom: 1px solid var(--line, rgba(244,234,216,.14)); }
#cb h2 { margin: 0; font: 700 20px var(--f-ui, sans-serif); text-transform: uppercase; letter-spacing: .05em; }
#cb button { min-height: 44px; padding: 6px 12px; border-radius: 8px; background: var(--surface2, #2b241e); color: inherit; border: 2px solid var(--line, rgba(244,234,216,.2)); font: 600 15px var(--f-ui, sans-serif); }
#cb button:focus-visible, #cb input:focus-visible, #cb [tabindex]:focus-visible { outline: 3px solid var(--gold, #ffd166); outline-offset: 2px; }
#cb button.primary { background: var(--accent, #ff8a3d); color: var(--on-accent, #1f1a16); border-color: transparent; }
#cb .cb-body { display: grid; grid-template-columns: 300px 1fr; gap: 14px; padding: 12px 14px 14px; overflow-y: auto; min-height: 0; }
#cb .cb-left { display: grid; gap: 8px; align-content: start; }
#cb .cb-stage { position: relative; width: 260px; height: 260px; margin: 0 auto; border-radius: 14px; background: radial-gradient(circle at 50% 35%, #4a4066, #1d1a2b); overflow: hidden; }
#cb .cb-stage canvas { width: 260px; height: 260px; display: block; touch-action: none; cursor: grab; }
#cb .cb-turn { display: flex; gap: 8px; justify-content: center; }
#cb .cb-turn button { min-width: 56px; }
#cb .cb-fallback { padding: 14px; display: grid; gap: 6px; font-size: 14px; }
#cb .cb-fallback i { display: inline-block; width: 22px; height: 22px; border-radius: 50%; border: 2px solid #fff6; margin-right: 4px; vertical-align: middle; }
#cb label.cb-name { display: grid; gap: 2px; font-size: 13px; color: var(--mute, #b9ab95); }
#cb input[type=text] { min-height: 44px; padding: 6px 10px; border-radius: 8px; border: 2px solid var(--line, rgba(244,234,216,.2)); background: #15110d; color: inherit; font-size: 16px; }
#cb .cb-prog { font-size: 14px; color: var(--dim, #c9bba5); text-align: center; }
#cb .cb-slot { display: grid; grid-template-columns: 1fr auto auto; gap: 6px; align-items: center; }
#cb .cb-slot b { font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#cb .cb-slot.on b { color: var(--gold, #ffd166); }
#cb .cb-slot small { display: block; font-weight: 400; color: var(--mute, #b9ab95); }
#cb .cb-slot .acts { display: flex; gap: 4px; }
#cb .cb-slot button { min-width: 44px; padding: 4px 8px; font-size: 13px; }
#cb .cb-tools { display: flex; gap: 8px; }
#cb .cb-tools button { flex: 1; }
#cb .cb-right { display: grid; gap: 12px; align-content: start; }
#cb h3 { margin: 0 0 6px; font: 700 14px var(--f-ui, sans-serif); text-transform: uppercase; letter-spacing: .06em; color: var(--mute, #b9ab95); }
#cb .cb-chips { display: flex; flex-wrap: wrap; gap: 6px; }
#cb .cb-chip { display: inline-flex; align-items: center; gap: 4px; }
#cb .cb-chip[aria-pressed=true] { border-color: var(--accent2, #6fd4a8); box-shadow: inset 0 0 0 2px var(--accent2, #6fd4a8); }
#cb .cb-chip.locked { opacity: .55; border-style: dashed; }
#cb .cb-cols { display: grid; gap: 8px; }
#cb .cb-col { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
#cb .cb-col > span { width: 74px; font-size: 14px; }
#cb .cb-sw { min-width: 30px !important; width: 30px; height: 30px; min-height: 30px !important; padding: 0 !important; border-radius: 50% !important; border: 2px solid rgba(255,255,255,.35) !important; }
#cb .cb-sw[aria-pressed=true] { border-color: #fff !important; box-shadow: 0 0 0 3px var(--accent, #ff8a3d); }
#cb input[type=color] { width: 44px; height: 44px; padding: 0; border: 2px solid var(--line, rgba(244,234,216,.3)); border-radius: 8px; background: none; }
@media (max-width: 760px) { #cb .cb-body { grid-template-columns: 1fr; } #cb .cb-col > span { width: 100%; } #cb { padding: 0; } #cb .cb-box { border-radius: 0; height: 100%; } }
`;
function ensureStyle() { if (document.getElementById('cb-style')) return; const s = document.createElement('style'); s.id = 'cb-style'; s.textContent = css; document.head.append(s); }

const partName = (slot, p) => tt(`cb.part.${slot}.${p.id}`, p.label);
const lockText = (slot, id) => { const who = partLockText(slot, id).replace(/^Unlocks with /, ''); return who ? tt('cb.unlocks', 'Unlocks with {name}', { name: who }) : ''; };

function chipsHtml() {
  const pr = deps.getProfile();
  return SLOTS.map(s => `<section><h3>${esc(tt('cb.slot.' + s, { hat: 'Hat', face: 'Face', back: 'Back', body: 'Body' }[s]))}</h3><div class="cb-chips">${PARTS[s].map(p => {
    const open = partUnlocked(s, p.id, pr), on = cur[s] === p.id;
    return `<button class="cb-chip ${open ? '' : 'locked'}" data-k="${s}.${p.id}" data-slot="${s}" data-part="${p.id}" aria-pressed="${on}">${open ? '' : '<span aria-hidden="true">🔒</span>'}${esc(partName(s, p))}${open ? '' : `<span class="sr" style="position:absolute;left:-9999px"> ${esc(lockText(s, p.id))}</span>`}</button>`;
  }).join('')}</div></section>`).join('');
}
function colorsHtml() {
  return `<section><h3>${esc(tt('cb.colours', 'Colours'))}</h3><div class="cb-cols">${REGIONS.map(r => `<div class="cb-col"><span>${esc(tt('cb.region.' + r, { suit: 'Suit', trim: 'Trim', skin: 'Skin', hat: 'Hat', pack: 'Pack' }[r]))}</span>${SWATCHES.map(c => `<button class="cb-sw" data-k="c.${r}.${c}" data-region="${r}" data-color="${c}" aria-pressed="${cur.colors[r] === c}" aria-label="${hex(c)}" style="background:${hex(c)}"></button>`).join('')}<input type="color" data-region="${r}" value="${hex(cur.colors[r])}" aria-label="${esc(tt('cb.custom_colour', 'Custom colour'))}"></div>`).join('')}</div></section>`;
}
function slotsHtml() {
  return [0, 1, 2].map(i => {
    const l = slots[i];
    return `<div class="cb-slot ${sel === i ? 'on' : ''}"><b>${esc(tt('cb.slot_n', 'Slot {n}', { n: i + 1 }))}<small>${l ? esc(l.name) : esc(tt('cb.empty', 'Empty'))}</small></b><div class="acts"><button data-k="save.${i}" data-act="save" data-i="${i}">${esc(tt('cb.save', 'Save'))}</button><button data-k="load.${i}" data-act="load" data-i="${i}" ${l ? '' : 'disabled'}>${esc(tt('cb.load', 'Load'))}</button><button data-k="del.${i}" data-act="del" data-i="${i}" ${l ? '' : 'disabled'} aria-label="${esc(tt('cb.delete', 'Delete'))}">🗑</button></div></div>`;
  }).join('');
}
function fallbackHtml() {
  return `<div class="cb-fallback"><b>${esc(cur.name)}</b>${SLOTS.map(s => `<span>${esc(tt('cb.slot.' + s, s))}: ${esc(partName(s, PARTS[s].find(p => p.id === cur[s]) || PARTS[s][0]))}</span>`).join('')}<span>${REGIONS.map(r => `<i style="background:${hex(cur.colors[r])}"></i>`).join('')}</span></div>`;
}

function renderRight(focusKey) {
  root.querySelector('.cb-right').innerHTML = chipsHtml() + colorsHtml();
  if (focusKey) root.querySelector(`[data-k="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
}
function renderLeft(focusKey) {
  root.querySelector('.cb-slots').innerHTML = slotsHtml();
  const pg = partsProgress(deps.getProfile());
  root.querySelector('.cb-prog').textContent = tt('cb.progress', '{have} of {all} parts unlocked', pg);
  if (!prev?.ok) root.querySelector('.cb-stage').innerHTML = fallbackHtml();
  if (focusKey) root.querySelector(`[data-k="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
}
function changed(opts = {}) {
  cur = clean(cur); persist(); prev?.set(cur);
  if (!prev?.ok) root.querySelector('.cb-stage').innerHTML = fallbackHtml();
  deps.onChange(encodeLoadout(cur));
  if (opts.right !== false) renderRight(opts.focus);
}
const random = (a) => a[Math.floor(Math.random() * a.length)];

function onClick(e) {
  const b = e.target.closest('button'); if (!b || !root.contains(b)) return;
  const pr = deps.getProfile();
  if (b.dataset.act === 'close') return closeBuilder();
  if (b.dataset.turn) { prev?.turn(Number(b.dataset.turn)); return; }
  if (b.dataset.part) {
    const { slot, part } = b.dataset;
    if (!partUnlocked(slot, part, pr)) { deps.toast(`🔒 ${lockText(slot, part)}`); deps.sfx('blip'); return; }
    cur[slot] = part; deps.sfx('blip'); return changed({ focus: b.dataset.k });
  }
  if (b.dataset.region) { cur.colors[b.dataset.region] = Number(b.dataset.color); deps.sfx('blip'); return changed({ focus: b.dataset.k }); }
  const i = Number(b.dataset.i);
  if (b.dataset.act === 'save') { slots[i] = clone(cur); sel = i; deps.sfx('blip'); deps.toast(tt('cb.saved', 'Saved to slot {n}', { n: i + 1 })); persist(); return renderLeft(b.dataset.k); }
  if (b.dataset.act === 'load' && slots[i]) { cur = clean(clone(slots[i])); sel = i; root.querySelector('.cb-name input').value = cur.name; deps.sfx('blip'); changed({}); return renderLeft(b.dataset.k); }
  if (b.dataset.act === 'del') { slots[i] = null; deps.sfx('blip'); persist(); return renderLeft(`save.${i}`); }
  if (b.dataset.act === 'random') {
    for (const s of SLOTS) cur[s] = random(PARTS[s].filter(p => partUnlocked(s, p.id, pr))).id;
    for (const r of REGIONS) cur.colors[r] = random(SWATCHES);
    deps.sfx('blip'); return changed({ focus: b.dataset.k });
  }
  if (b.dataset.act === 'reset') { const n = cur.name; cur = defaultLoadout(); cur.name = n; deps.sfx('blip'); return changed({ focus: b.dataset.k }); }
}

export function openBuilder() {
  if (root) return;
  loadout(); ensureStyle();
  lastFocus = document.activeElement;
  root = document.createElement('div'); root.id = 'cb';
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', tt('cb.title', 'Custom mover'));
  root.innerHTML = `<div class="cb-box"><header><h2>${esc(tt('cb.title', 'Custom mover'))}</h2><button class="primary" data-act="close" data-k="close">${esc(tt('cb.done', 'Done'))}</button></header>
    <div class="cb-body"><div class="cb-left">
      <div class="cb-stage"><canvas id="cb-canvas" tabindex="0" role="img" aria-label="${esc(tt('cb.preview', 'Live preview. Drag or use the arrow keys to turn.'))}"></canvas></div>
      <div class="cb-turn"><button data-turn="-0.6" data-k="tl" aria-label="${esc(tt('cb.turn_left', 'Turn left'))}">◀</button><button data-turn="0.6" data-k="tr" aria-label="${esc(tt('cb.turn_right', 'Turn right'))}">▶</button></div>
      <label class="cb-name">${esc(tt('cb.name', 'Name'))}<input type="text" maxlength="${NAME_MAX}" value="${esc(cur.name)}" autocomplete="off"></label>
      <div class="cb-prog"></div><div class="cb-slots"></div>
      <div class="cb-tools"><button data-act="random" data-k="rnd">🎲 ${esc(tt('cb.random', 'Randomize'))}</button><button data-act="reset" data-k="rst">${esc(tt('cb.reset', 'Reset'))}</button></div>
    </div><div class="cb-right"></div></div></div>`;
  document.body.append(root);
  document.getElementById('sheet')?.setAttribute('inert', '');
  const canvas = root.querySelector('#cb-canvas');
  prev = new Preview(canvas);
  if (prev.ok) { prev.set(cur); prev.start(); } else canvas.remove();
  renderLeft(); renderRight();
  root.addEventListener('click', onClick);
  root.querySelector('.cb-name input').addEventListener('input', (e) => { cur.name = clean({ ...cur, name: e.target.value }).name; if (!e.target.value.trim()) cur.name = 'My mover'; persist(); });
  root.addEventListener('input', (e) => { const i = e.target; if (i.type === 'color' && i.dataset.region) { cur.colors[i.dataset.region] = parseInt(i.value.slice(1), 16); cur = clean(cur); persist(); prev?.set(cur); deps.onChange(encodeLoadout(cur)); root.querySelectorAll(`.cb-sw[data-region="${i.dataset.region}"]`).forEach(s => s.setAttribute('aria-pressed', String(Number(s.dataset.color) === cur.colors[i.dataset.region]))); if (!prev?.ok) root.querySelector('.cb-stage').innerHTML = fallbackHtml(); } });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeBuilder(); }
    else if (e.target === canvas && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { prev?.turn(e.key === 'ArrowLeft' ? -0.3 : 0.3); e.preventDefault(); }
  }, true);
  canvas.addEventListener('pointerdown', (e) => { prev.drag = { x: e.clientX }; canvas.setPointerCapture?.(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (!prev?.drag) return; prev.turn((e.clientX - prev.drag.x) * 0.012); prev.drag.x = e.clientX; });
  const end = () => { if (prev) prev.drag = null; };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  root.querySelector('[data-k="close"]').focus();
  deps.onChange(encodeLoadout(cur));
}
export function closeBuilder() {
  if (!root) return;
  prev?.dispose(); prev = null;
  root.remove(); root = null;
  document.getElementById('sheet')?.removeAttribute('inert');
  const back = document.querySelector('#locker-chars [data-char="custom"]');
  (back || lastFocus)?.focus?.();
  deps.onClose();
}
export const builderOpen = () => !!root;

// ---------- the small API main.js uses ----------
export function initBuilder(d) { deps = { ...deps, ...d }; }
/** the Locker's first card (a .lk-char button, so the Locker's own click handler selects it) */
export function customCard(on) {
  const l = loadout(), url = thumbFor(l);
  return `<button class="lk-char ${on ? 'on' : ''}" data-char="custom" aria-pressed="${on}">${url ? `<img src="${url}" alt="" width="58" height="58">` : '<svg viewBox="0 0 120 120" aria-hidden="true"><text x="60" y="84" font-size="72" text-anchor="middle">🧑‍🚀</text></svg>'}<b>${esc(tt('cb.title', 'Custom mover'))}</b><small>${esc(on ? tt('cb.tap_edit', 'Tap to edit') : tt('cb.build', 'Build your own'))}</small></button>`;
}
/** the same card for the lobby's mover carousel */
export function lobbyCard(mine, taken) {
  const l = loadout(), url = thumbFor(l);
  return `<button class="char ccard ${mine ? 'mine' : ''}" data-char="custom">${url ? `<img src="${url}" alt="" width="96" height="96">` : '<svg viewBox="0 0 120 120"><text x="60" y="84" font-size="72" text-anchor="middle">🧑‍🚀</text></svg>'}<div class="n">${esc(tt('cb.title', 'Custom mover'))}</div><div class="k">${esc(l.name)}</div><div class="cf ${mine ? 'on' : 'go'}">${mine ? '✓ ' + esc(tt('your_mover', 'Your mover')) : esc(tt('pick', 'Pick'))}</div></button>`;
}
/** join/char options for the server when the custom mover is selected */
export const customOpts = () => ({ custom: encodeLoadout(loadout()) });
/** the home badge picture */
export function customBadge() {
  const url = thumbFor(loadout());
  return url ? `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg"><image href="${url}" x="0" y="0" width="120" height="120"/></svg>` : '<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg"><text x="60" y="84" font-size="72" text-anchor="middle">🧑‍🚀</text></svg>';
}
