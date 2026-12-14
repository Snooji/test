// Layout editor. layout-editor.html frames the real game (same origin) at web / phone-portrait / phone-landscape sizes. Play it
// normally; press Edit, click anything (a button picks the button, text included; double-click picks the exact piece inside),
// then drag, resize or restyle it. Edits are stored per size as CSS (see layout-css.js) and exported as JSON + CSS.
import { MODES, MODE_LABEL, buildCss, countEdits, setProp, loadEdits, newEdits, parseTranslate, formatTranslate, selectorFor } from './layout-css.js';

const SIZES = { web: [1280, 800], portrait: [390, 844], landscape: [844, 390] };
const STORE = 'jmi-layout-edits-v1';
const $ = (id) => document.getElementById(id);
const frame = $('frame');

let mode = 'web';
let editing = false;
let edits = loadEdits(localStorage.getItem(STORE));
let undo = [], redo = [];
let sel = null;          // primary selected element inside the game frame
let sels = [];           // everything selected (Shift-click adds / removes); edits apply to all of them
let extraBoxes = [];     // outlines of the non-primary selected elements
let doc = null;          // the game's document
let box = null;          // selection overlay (lives inside the game document)
let scale = 1;

const hex = (c) => {
  const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(c || '');
  if (!m || (m[4] !== undefined && +m[4] === 0)) return '';
  return '#' + [m[1], m[2], m[3]].map(v => Math.round(+v).toString(16).padStart(2, '0')).join('');
};
const toast = (t) => { const e = $('toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('show'), 1800); };

// ---------- sizing the framed game ----------
function fit() {
  const [w, h] = SIZES[mode];
  const st = $('stage');
  scale = Math.min(1, (st.clientWidth - 28) / w, (st.clientHeight - 28) / h);
  frame.style.width = w + 'px'; frame.style.height = h + 'px';
  frame.style.transform = `scale(${scale})`;
  $('frameWrap').style.width = Math.round(w * scale) + 'px';
  $('frameWrap').style.height = Math.round(h * scale) + 'px';
  for (const b of document.querySelectorAll('#modes button')) b.classList.toggle('on', b.dataset.mode === mode);
  $('count').textContent = (() => { const c = countEdits(edits, mode); return `${w}×${h} · ${c.elements} edited`; })();
}
function setMode(m) { mode = m; clearSel(); fit(); }

// ---------- applying edits ----------
function applyCss() {
  if (!doc) return;
  let st = doc.getElementById('__layout-overrides');
  if (!st) { st = doc.createElement('style'); st.id = '__layout-overrides'; doc.head.appendChild(st); }
  st.textContent = buildCss(edits);
  $('count').textContent = `${SIZES[mode].join('×')} · ${countEdits(edits, mode).elements} edited`;
  localStorage.setItem(STORE, JSON.stringify({ version: 1, modes: edits }));
}
function commit(next) {
  undo.push(JSON.stringify(edits)); if (undo.length > 100) undo.shift();
  redo = [];
  edits = next; applyCss(); syncButtons();
}
function step(from, to) {
  if (!from.length) return;
  to.push(JSON.stringify(edits));
  edits = loadEdits(from.pop()); applyCss(); syncButtons(); renderPanel(); place();
}
function syncButtons() { $('undo').disabled = !undo.length; $('redo').disabled = !redo.length; }

const selectorOf = (el) => selectorFor(el, (s) => { try { return doc.querySelectorAll(s).length === 1; } catch { return false; } }, (s) => doc.defaultView.CSS.escape(s));
const cur = (prop) => edits[mode][selectorOf(sel)]?.[prop];
function set(prop, value, { quiet = false } = {}) {
  if (!sel) return;
  let next = edits;
  for (const el of sels) next = setProp(next, mode, selectorOf(el), prop, value);
  if (quiet) { edits = next; applyCss(); } else commit(next);
}
function setMany(obj) {
  let next = edits;
  for (const el of sels) { const s = selectorOf(el); for (const [p, v] of Object.entries(obj)) next = setProp(next, mode, s, p, v); }
  commit(next);
}

// ---------- picking ----------
const GROUP = 'button,a,[role=button],label,select,input,textarea,summary,li,[class*=tile],[class*=card],[class*=btn],[class*=chip]';
const isEd = (n) => n && n.closest && n.closest('.jmi-ed');
function pick(target, exact) {
  if (!target || target === doc.documentElement || target === doc.body || target.id === 'app') return null;
  if (exact) return target;
  return target.closest(GROUP) || target;
}
function hideBoxes() { if (box) box.style.display = 'none'; for (const d of extraBoxes) d.style.display = 'none'; }
function clearSel() { sel = null; sels = []; hideBoxes(); renderPanel(); }
/** select(el) replaces the selection; select(el, true) toggles el in or out of it (Shift-click) */
function select(el, add = false) {
  if (add && sel) {
    const i = sels.indexOf(el);
    if (i >= 0) { sels.splice(i, 1); sel = sels[sels.length - 1] || null; } else { sels.push(el); sel = el; }
  } else { sels = [el]; sel = el; }
  if (!sel) return clearSel();
  place(); renderPanel();
}

// ---------- overlay: selection box and resize handles (inside the game document) ----------
const HANDLES = { nw: [0, 0], n: [.5, 0], ne: [1, 0], e: [1, .5], se: [1, 1], s: [.5, 1], sw: [0, 1], w: [0, .5] };
function buildBox() {
  extraBoxes = [];
  box = doc.createElement('div');
  box.className = 'jmi-ed';
  box.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;outline:2px solid #5b6cff;outline-offset:0;display:none;box-shadow:0 0 0 1px #fff8';
  const tag = doc.createElement('div');
  tag.className = 'jmi-ed'; tag.dataset.role = 'tag';
  tag.style.cssText = 'position:absolute;left:0;top:-20px;background:#5b6cff;color:#fff;font:11px system-ui;padding:2px 6px;border-radius:4px 4px 0 0;white-space:nowrap;pointer-events:none';
  box.appendChild(tag);
  for (const [k, [fx, fy]] of Object.entries(HANDLES)) {
    const h = doc.createElement('div');
    h.className = 'jmi-ed'; h.dataset.handle = k;
    const s = 14 / Math.max(scale, .5); // stay comfortably grabbable when the preview is scaled down
    h.style.cssText = `position:absolute;left:${fx * 100}%;top:${fy * 100}%;width:${s}px;height:${s}px;margin:${-s / 2}px 0 0 ${-s / 2}px;background:#fff;border:2px solid #5b6cff;border-radius:50%;pointer-events:auto;touch-action:none;cursor:${k.length === 2 ? (k === 'nw' || k === 'se' ? 'nwse' : 'nesw') : (k === 'n' || k === 's' ? 'ns' : 'ew')}-resize`;
    box.appendChild(h);
  }
  doc.body.appendChild(box);
  guideLayer = doc.createElement('div'); guideLayer.className = 'jmi-ed';
  guideLayer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646';
  doc.body.appendChild(guideLayer);
}
function place() {
  if (!box || !sel || !sel.isConnected) { hideBoxes(); return; }
  const r = sel.getBoundingClientRect();
  Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  box.querySelector('[data-role=tag]').textContent = `${sel.localName}${sel.id ? '#' + sel.id : ''} · ${Math.round(r.width)}×${Math.round(r.height)}${sels.length > 1 ? ` · ${sels.length} selected` : ''}`;
  const others = sels.filter(e => e !== sel && e.isConnected);
  while (extraBoxes.length < others.length) {
    const d = doc.createElement('div'); d.className = 'jmi-ed';
    d.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;outline:2px dashed #5b6cff;display:none;box-shadow:0 0 0 1px #fff8';
    doc.body.appendChild(d); extraBoxes.push(d);
  }
  extraBoxes.forEach((d, i) => {
    const e = others[i]; if (!e) { d.style.display = 'none'; return; }
    const q = e.getBoundingClientRect();
    Object.assign(d.style, { display: 'block', left: q.left + 'px', top: q.top + 'px', width: q.width + 'px', height: q.height + 'px' });
  });
}

// ---------- alignment guides: snap and show lines against other elements' edges/centres, the container and the screen ----------
const SNAP = 6;
let guideLayer = null, cands = [];
function collectCandidates() {
  const out = [], vw = doc.documentElement.clientWidth, vh = doc.documentElement.clientHeight;
  out.push({ l: 0, t: 0, r: vw, b: vh, screen: true });
  let n = 0;
  for (const el of doc.body.querySelectorAll('*')) {
    if (n > 600) break;
    if (sels.some(x => x === el || x.contains(el)) || isEd(el) || /^(script|style|link|meta|br|path|g|circle|rect|use)$/i.test(el.localName)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.right < 0 || r.bottom < 0 || r.left > vw || r.top > vh) continue;
    if (doc.defaultView.getComputedStyle(el).visibility === 'hidden') continue;
    out.push({ l: r.left, t: r.top, r: r.right, b: r.bottom, parent: el.contains(sel) }); n++;
  }
  return out;
}
/** r = proposed rect of the selection. Returns the snap offset and the guide lines that line up (after snapping). */
function alignment(r, snap) {
  const axis = (mine, theirs) => { // mine: [a,mid,b]; theirs: list of [a,mid,b,meta]
    let best = null;
    for (const t of theirs) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const d = t[j] - mine[i];
      if (Math.abs(d) <= SNAP && (!best || Math.abs(d) < Math.abs(best))) best = d;
    }
    const off = snap && best != null ? best : 0, lines = [];
    for (const t of theirs) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++)
      if (Math.abs(t[j] - (mine[i] + off)) < .6) lines.push({ at: t[j], mid: i === 1 && j === 1, screen: t[3].screen, parent: t[3].parent, src: t[3] });
    return { off, lines };
  };
  const X = axis([r.left, (r.left + r.right) / 2, r.right], cands.map(c => [c.l, (c.l + c.r) / 2, c.r, c]));
  const Y = axis([r.top, (r.top + r.bottom) / 2, r.bottom], cands.map(c => [c.t, (c.t + c.b) / 2, c.b, c]));
  return { dx: X.off, dy: Y.off, vx: X.lines, hy: Y.lines };
}
function drawGuides(a, r) {
  if (!guideLayer) return;
  guideLayer.replaceChildren();
  const vw = doc.documentElement.clientWidth, vh = doc.documentElement.clientHeight;
  const line = (css, text, color) => {
    const d = doc.createElement('div'); d.className = 'jmi-ed';
    d.style.cssText = `position:fixed;pointer-events:none;${css};background:${color}`;
    if (text) { const t = doc.createElement('div'); t.className = 'jmi-ed'; t.textContent = text; t.style.cssText = `position:absolute;left:4px;top:4px;background:${color};color:#fff;font:10px system-ui;padding:1px 5px;border-radius:3px;white-space:nowrap`; d.appendChild(t); }
    guideLayer.appendChild(d);
  };
  const seen = new Set();
  for (const g of a.vx) { const k = 'x' + Math.round(g.at); if (seen.has(k)) continue; seen.add(k); const c = g.mid; line(`left:${g.at}px;top:0;width:1px;height:${vh}px`, c ? (g.screen ? 'centred on screen' : g.parent ? 'centred in parent' : 'centres aligned') : '', c ? '#ff2d9a' : '#00d0ff'); }
  for (const g of a.hy) { const k = 'y' + Math.round(g.at); if (seen.has(k)) continue; seen.add(k); const c = g.mid; line(`top:${g.at}px;left:0;height:1px;width:${vw}px`, c ? (g.screen ? 'centred on screen' : g.parent ? 'centred in parent' : 'centres aligned') : '', c ? '#ff2d9a' : '#00d0ff'); }
  // gap readout to the nearest neighbour on each side keeps spacing consistent
  void r;
}
const clearGuides = () => guideLayer && guideLayer.replaceChildren();

// ---------- dragging and resizing ----------
let drag = null;
/** Everything else on the screen is remembered at drag start (size and place) so a resize can't push, stretch or rescale any of it: neighbours, the
 *  contents of the selection, the containers around it. Containers that clip stay free to grow (otherwise the resize would look like it does nothing),
 *  and a button's own face/artwork (a child that fills its width) follows the button. */
function collectPins() {
  const out = new Map(), skip = /^(script|style|link|meta|br|path|g|circle|rect|use)$/i, win = doc.defaultView;
  const roots = new Set(sels.map(x => x.closest('.screen,dialog,[role=dialog]') || doc.body));
  for (const root of roots) for (const el of root.querySelectorAll('*')) { // document order: parents before children
    if (out.size > 1500) break;
    if (isEd(el) || skip.test(el.localName) || sels.includes(el)) continue;
    const c = win.getComputedStyle(el);
    if (c.display === 'none' || c.display === 'contents' || c.position === 'fixed') continue;
    if (sels.some(x => el.contains(x)) && (c.overflowX !== 'visible' || c.overflowY !== 'visible')) continue;
    const q = el.getBoundingClientRect(); if (!q.width && !q.height) continue;
    let fill = false;
    const x = sels.find(y => y.contains(el));
    if (x && x.matches(GROUP)) { const xr = x.getBoundingClientRect(), xs = win.getComputedStyle(x); fill = q.width >= (xr.width - (parseFloat(xs.paddingLeft) || 0) - (parseFloat(xs.paddingRight) || 0)) * .9; }
    out.set(el, { el, l: q.left, t: q.top, w: q.width, h: q.height, fw: fill, fh: fill });
  }
  return [...out.values()];
}
/** After a resize: whatever else changed size gets its old size back, then whatever moved is slid back to where it was. Only things that really changed get an edit. */
function pinNeighbours(next) {
  if (!drag?.pins.length) return next;
  const win = doc.defaultView;
  for (let round = 0; round < 3; round++) { // parents first, so a restored parent gives its children their old room back
    let sized = false;
    for (const p of drag.pins) {
      if (!p.el.isConnected) continue;
      const q = p.el.getBoundingClientRect(), dw = !p.fw && Math.abs(q.width - p.w) > .2, dh = !p.fh && Math.abs(q.height - p.h) > .2;
      if (!dw && !dh) continue;
      const s = selectorOf(p.el);
      if (dw) next = setProp(next, mode, s, 'width', Math.round(p.w * 100) / 100 + 'px');
      if (dh) next = setProp(next, mode, s, 'height', Math.round(p.h * 100) / 100 + 'px');
      next = setProp(next, mode, s, 'box-sizing', 'border-box'); next = setProp(next, mode, s, 'flex-shrink', '0'); sized = true;
    }
    if (!sized) break;
    edits = next; applyCss();
  }
  // Positions. A pinned element moves with every pinned ancestor, so it only gets the part of the correction its ancestors did not already apply
  // (pins are in document order, parents first). `done` = the total shift already applied to an element, own plus inherited.
  const byEl = new Map(drag.pins.map(p => [p.el, p])), done = new Map();
  const inherited = (el) => { for (let a = el.parentElement; a; a = a.parentElement) { const q = byEl.get(a); if (q) return done.get(q) || [0, 0]; } return [0, 0]; };
  const measured = drag.pins.map(p => (p.el.isConnected ? p.el.getBoundingClientRect() : null)); // all measured before anything moves
  drag.pins.forEach((p, i) => {
    const q = measured[i]; if (!q) return;
    const [ix, iy] = inherited(p.el);
    // total correction this element needs (viewport), minus what its ancestors already supply
    const wantX = p.fw ? ix : p.l - q.left, wantY = p.fh ? iy : p.t - q.top;
    const ax = wantX - ix, ay = wantY - iy;
    done.set(p, [ix + (Math.abs(ax) < .2 ? 0 : ax), iy + (Math.abs(ay) < .2 ? 0 : ay)]);
    if (Math.abs(ax) < .2 && Math.abs(ay) < .2) return;
    const [tx, ty] = parseTranslate(win.getComputedStyle(p.el).translate);
    next = setProp(next, mode, selectorOf(p.el), 'translate', formatTranslate(tx + ax, ty + ay));
  });
  return next;
}
function startDrag(e, handle) {
  if (!sel) return;
  const r = sel.getBoundingClientRect();
  cands = collectCandidates();
  const items = sels.map(el => { const c = doc.defaultView.getComputedStyle(el), q = el.getBoundingClientRect(), [x, y] = parseTranslate(c.translate); const bg = c.backgroundImage !== 'none' ? /^([\d.]+)px (auto|[\d.]+px)$/.exec(c.backgroundSize) : null;
    return { el, tx: x, ty: y, w: q.width, h: q.height, bgW: bg ? parseFloat(bg[1]) : 0, bgH: bg && bg[2] !== 'auto' ? parseFloat(bg[2]) : 0, pt: parseFloat(c.paddingTop) || 0 }; });
  drag = { handle, rect: r, x: e.clientX, y: e.clientY, w: r.width, h: r.height, before: JSON.stringify(edits), base: edits, items, pins: handle ? collectPins() : [], moved: false };
  e.preventDefault(); e.stopPropagation();
  doc.defaultView.addEventListener('pointermove', onDrag, true);
  doc.defaultView.addEventListener('pointerup', endDrag, true);
}
function onDrag(e) {
  if (!drag) return;
  let dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 3) return;
  drag.moved = true;
  const h = drag.handle;
  let next = drag.base;
  if (!h) {
    if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    const q = drag.rect, mv = { left: q.left + dx, right: q.right + dx, top: q.top + dy, bottom: q.bottom + dy };
    const a = alignment(mv, !e.altKey); dx += a.dx; dy += a.dy;
    drawGuides(a, mv);
    for (const it of drag.items) next = setProp(next, mode, selectorOf(it.el), 'translate', formatTranslate(it.tx + dx, it.ty + dy));
  } else {
    let w = drag.w, hh = drag.h, mx = 0, my = 0;
    if (h.includes('e')) w += dx;
    if (h.includes('w')) { w -= dx; mx = dx; }
    if (h.includes('s')) hh += dy;
    if (h.includes('n')) { hh -= dy; my = dy; }
    if (e.shiftKey && h.length === 2) { const k = Math.max(w / drag.w, hh / drag.h); w = drag.w * k; hh = drag.h * k; if (h.includes('w')) mx = drag.w - w; if (h.includes('n')) my = drag.h - hh; }
    w = Math.max(2, w); hh = Math.max(2, hh);
    const dW = w - drag.w, dH = hh - drag.h; // every selected element grows or shrinks by the same amount
    for (const it of drag.items) {
      const s = selectorOf(it.el), cs = doc.defaultView.getComputedStyle(it.el);
      const sumOf = (a, b) => (parseFloat(cs[a]) || 0) + (parseFloat(cs[b]) || 0);
      const iw = Math.max(2, it.w + dW), ih = Math.max(2, it.h + dH);
      if (h.includes('e') || h.includes('w')) {
        next = setProp(next, mode, s, 'width', Math.round(iw) + 'px');
        next = setProp(next, mode, s, 'min-width', '0px'); // the game's own minimum sizes must not stop the resize
        if (iw < sumOf('paddingLeft', 'paddingRight') + sumOf('borderLeftWidth', 'borderRightWidth')) { next = setProp(next, mode, s, 'padding-left', '0px'); next = setProp(next, mode, s, 'padding-right', '0px'); }
      }
      if (h.includes('s') || h.includes('n')) {
        next = setProp(next, mode, s, 'height', Math.round(ih) + 'px');
        next = setProp(next, mode, s, 'min-height', '0px');
        if (ih < sumOf('paddingTop', 'paddingBottom') + sumOf('borderTopWidth', 'borderBottomWidth')) { next = setProp(next, mode, s, 'padding-top', '0px'); next = setProp(next, mode, s, 'padding-bottom', '0px'); }
      }
      if (it.bgW) { // artwork drawn at a fixed pixel size scales with the element, so a bigger button gets bigger art
        const sx = iw / it.w, sy = ih / it.h;
        next = setProp(next, mode, s, 'background-size', `${Math.round(it.bgW * sx)}px ${it.bgH ? Math.round(it.bgH * sy) + 'px' : 'auto'}`);
        if (it.pt > 0 && it.bgH) next = setProp(next, mode, s, 'padding-top', Math.round(it.pt * sy) + 'px');
      }
      if (mx || my) next = setProp(next, mode, s, 'translate', formatTranslate(it.tx + mx, it.ty + my));
      next = setProp(next, mode, s, 'box-sizing', 'border-box');
      if (cs.display === 'inline') next = setProp(next, mode, s, 'display', 'inline-block');
    }
    edits = next; applyCss();
    next = pinNeighbours(next); // nothing else may change while one thing is resized
  }
  edits = next; applyCss(); place();
  if (h) { const rr = sel.getBoundingClientRect(); drawGuides(alignment(rr, false), rr); }
}
function endDrag() {
  clearGuides();
  doc.defaultView.removeEventListener('pointermove', onDrag, true);
  doc.defaultView.removeEventListener('pointerup', endDrag, true);
  if (drag?.moved) { undo.push(drag.before); if (undo.length > 100) undo.shift(); redo = []; syncButtons(); renderPanel(); }
  drag = null;
}

// ---------- the frame's events ----------
function onDown(e) {
  if (!editing) return;
  if (e.target.dataset?.handle) return startDrag(e, e.target.dataset.handle);
  if (isEd(e.target)) return;
  e.preventDefault(); e.stopPropagation();
  const el = pick(e.target, e.altKey);
  if (!el) { if (!e.shiftKey) clearSel(); return; }
  if (e.shiftKey) { select(el, true); return; } // Shift-click: add to / remove from the selection
  if (!sels.includes(el)) select(el); else { sel = el; place(); renderPanel(); } // clicking inside the group keeps it so the whole group can be dragged
  startDrag(e, null);
}
const swallow = (e) => { if (editing && !isEd(e.target)) { e.preventDefault(); e.stopPropagation(); } };
function onDbl(e) { if (!editing || isEd(e.target)) return; e.preventDefault(); e.stopPropagation(); const el = pick(e.target, true); if (el) select(el); }
function onKey(e) {
  const typing = /input|textarea|select/i.test(document.activeElement?.localName || '') && document.activeElement !== frame;
  const k = e.key;
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? step(redo, undo) : step(undo, redo); return; }
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'y') { e.preventDefault(); step(redo, undo); return; }
  if (!editing || typing || !sel) return;
  if (k === 'Escape') return clearSel();
  const d = e.shiftKey ? 10 : 1;
  const m = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[k];
  if (m) {
    e.preventDefault();
    let next = edits;
    for (const el of sels) { const [tx, ty] = parseTranslate(doc.defaultView.getComputedStyle(el).translate); next = setProp(next, mode, selectorOf(el), 'translate', formatTranslate(tx + m[0], ty + m[1])); }
    commit(next); place(); renderPanel();
  }
}

function hook() {
  doc = frame.contentDocument;
  if (!doc?.body) return;
  const w = doc.defaultView;
  for (const t of ['pointerdown']) w.addEventListener(t, onDown, true);
  for (const t of ['click', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'contextmenu']) w.addEventListener(t, swallow, true);
  w.addEventListener('dblclick', onDbl, true);
  w.addEventListener('keydown', onKey, true);
  w.addEventListener('scroll', place, true); w.addEventListener('resize', place);
  buildBox(); applyCss(); setEditing(editing);
  (function tick() { if (frame.contentDocument !== doc) return; if (sel && !drag) place(); w.requestAnimationFrame(tick); })();
}
frame.addEventListener('load', hook);

function setEditing(on) {
  editing = on; $('edit').classList.toggle('on', on); $('edit').textContent = on ? '✏️ Editing — click to finish' : '✏️ Edit';
  if (doc?.body) doc.body.style.cursor = on ? 'crosshair' : '';
  if (!on) clearSel(); else renderPanel();
}

// ---------- side panel ----------
function row(label, ctrl) { const d = document.createElement('div'); d.className = 'row'; const l = document.createElement('label'); l.textContent = label; d.append(l, ctrl); return d; }
function num(value, onChange, attrs = {}) { const i = document.createElement('input'); i.type = 'number'; Object.assign(i, attrs); i.value = value; i.onchange = () => onChange(i.value); return i; }
function btn(text, fn, title = '') { const b = document.createElement('button'); b.textContent = text; b.title = title; b.onclick = fn; return b; }
function h3(t) { const e = document.createElement('h3'); e.textContent = t; return e; }
const bare = (v) => parseFloat(v) || 0;

function renderPanel() {
  const p = $('panel'); p.replaceChildren();
  if (!editing) { const d = document.createElement('div'); d.id = 'hint'; d.textContent = `Play the game normally in the frame. Switch size above, open any screen, then press Edit and click anything. You're editing the ${MODE_LABEL[mode]} layout.`; p.append(d); return; }
  if (!sel || !sel.isConnected) {
    const d = document.createElement('div'); d.id = 'hint';
    const lines = [
      'Click an element to select it. A button picks the whole button (its text moves with it).',
      '',
      '• Drag to move, handles to resize (Shift keeps proportions). Resizing never moves or resizes anything else',
      '• Shift-click adds or removes elements: move, resize and restyle them all together',
      '• Double-click or Alt-click picks the exact piece inside',
      '• Arrow keys nudge (Shift = 10px)',
      '• Pink line = centred, blue = edges line up; it snaps (hold Alt to turn snapping off)',
      '• Ctrl+Z undoes',
    ];
    lines.forEach((line, i) => {
      if (i) d.append(document.createElement('br'));
      if (line) d.append(document.createTextNode(line));
    });
    p.append(d); return;
  }
  const cs = doc.defaultView.getComputedStyle(sel);
  const s = document.createElement('div'); s.id = 'sel'; s.textContent = sels.length > 1 ? `${sels.length} elements (edits apply to all) · primary: ${selectorOf(sel)}` : selectorOf(sel); p.append(h3('Selected'), s);

  // layers: path up to the screen, then the element's own children
  p.append(h3('Layers'));
  const tree = document.createElement('div'); tree.id = 'tree';
  const chain = []; for (let n = sel; n && n !== doc.body; n = n.parentElement) chain.unshift(n);
  const label = (n) => `${n.localName}${n.id ? '#' + n.id : ''}${n.classList[0] ? '.' + n.classList[0] : ''}${n.children.length === 0 && n.textContent.trim() ? ' “' + n.textContent.trim().slice(0, 14) + '”' : ''}`;
  chain.slice(-6).forEach((n, i, a) => { const d = document.createElement('div'); d.textContent = '  '.repeat(i) + label(n); if (n === sel) d.className = 'cur'; d.onclick = () => select(n); tree.append(d); });
  [...sel.children].filter(c => !isEd(c)).slice(0, 12).forEach(c => { const d = document.createElement('div'); d.textContent = '  '.repeat(Math.min(chain.length, 6)) + label(c); d.onclick = () => select(c); tree.append(d); });
  p.append(tree);
  const nav = document.createElement('div'); nav.className = 'row';
  nav.append(btn('⬆ Parent', () => sel.parentElement && sel.parentElement !== doc.body && select(sel.parentElement)),
    btn('⬇ Child', () => sel.firstElementChild && select(sel.firstElementChild)),
    btn('◀', () => sel.previousElementSibling && select(sel.previousElementSibling), 'Previous sibling'),
    btn('▶', () => sel.nextElementSibling && select(sel.nextElementSibling), 'Next sibling'));
  p.append(nav);

  // position and size
  const [tx, ty] = parseTranslate(cs.translate); const r = sel.getBoundingClientRect();
  p.append(h3('Position & size'));
  const xy = document.createElement('div'); xy.className = 'row';
  xy.append(num(Math.round(tx), v => { set('translate', formatTranslate(+v, ty)); place(); }), num(Math.round(ty), v => { set('translate', formatTranslate(tx, +v)); place(); }));
  const wh = document.createElement('div'); wh.className = 'row';
  wh.append(num(Math.round(r.width), v => { setMany({ width: v + 'px', 'box-sizing': 'border-box' }); place(); }, { min: 8 }), num(Math.round(r.height), v => { setMany({ height: v + 'px', 'box-sizing': 'border-box' }); place(); }, { min: 8 }));
  p.append(row('Move X / Y', xy), row('Width / H', wh));

  // text
  p.append(h3('Text'));
  p.append(row('Font size', num(Math.round(bare(cs.fontSize) * 10) / 10, v => set('font-size', v + 'px'), { min: 6, max: 200, step: 1 })));
  const wsel = document.createElement('select');
  for (const w of ['300', '400', '500', '600', '700', '800', '900']) wsel.append(new Option(w, w, false, String(cs.fontWeight) === w));
  wsel.onchange = () => set('font-weight', wsel.value); p.append(row('Weight', wsel));
  const col = document.createElement('input'); col.type = 'color'; col.value = hex(cs.color) || '#ffffff'; col.onchange = () => set('color', col.value); p.append(row('Colour', col));
  const al = document.createElement('div'); al.className = 'row'; for (const a of ['left', 'center', 'right']) al.append(btn(a[0].toUpperCase() + a.slice(1), () => set('text-align', a)));
  p.append(row('Align', al));
  p.append(row('Line height', num(Math.round(bare(cs.lineHeight) || bare(cs.fontSize) * 1.2), v => set('line-height', v + 'px'), { min: 6, max: 300 })));

  // look
  p.append(h3('Look'));
  const bg = document.createElement('div'); bg.className = 'row';
  const bgc = document.createElement('input'); bgc.type = 'color'; bgc.value = hex(cs.backgroundColor) || '#000000'; bgc.onchange = () => set('background-color', bgc.value);
  bg.append(bgc, btn('none', () => set('background-color', 'transparent'))); p.append(row('Background', bg));
  p.append(row('Radius', num(Math.round(bare(cs.borderTopLeftRadius)), v => set('border-radius', v + 'px'), { min: 0 })));
  p.append(row('Padding', num(Math.round(bare(cs.paddingTop)), v => set('padding', v + 'px'), { min: 0 })));
  const op = document.createElement('input'); op.type = 'range'; op.min = 0; op.max = 1; op.step = .05; op.value = cs.opacity; op.onchange = () => set('opacity', op.value); p.append(row('Opacity', op));
  const vis = document.createElement('div'); vis.className = 'row';
  vis.append(btn(cur('visibility') === 'hidden' || cur('display') === 'none' ? 'Show' : 'Hide', () => { const off = cur('visibility') === 'hidden' || cur('display') === 'none'; setMany({ visibility: off ? '' : 'hidden', display: off && cur('display') === 'none' ? '' : (cur('display') ?? '') }); place(); renderPanel(); })); // Hide only hides this element: the space it takes and everything inside it stay as they are
  p.append(row('Visibility', vis));

  // layering
  p.append(h3('Layer'));
  const z = document.createElement('div'); z.className = 'row';
  const bump = (d) => { const c = doc.defaultView.getComputedStyle(sel); const base = parseInt(cur('z-index') ?? (c.zIndex === 'auto' ? 0 : c.zIndex), 10) || 0; const o = { 'z-index': String(base + d) }; if (c.position === 'static' && !/flex|grid/.test(doc.defaultView.getComputedStyle(sel.parentElement).display)) o.position = 'relative'; setMany(o); renderPanel(); };
  z.append(btn('Forward', () => bump(1)), btn('Back', () => bump(-1)), btn('Front', () => bump(100)), btn('Bottom', () => bump(-100)));
  p.append(row('Order', z), row('z-index', num(cs.zIndex === 'auto' ? 0 : cs.zIndex, v => { const o = { 'z-index': v }; if (cs.position === 'static') o.position = 'relative'; setMany(o); })));

  const clr = document.createElement('div'); clr.className = 'row';
  clr.append(btn(sels.length > 1 ? 'Reset selected' : 'Reset this element', () => { let n = edits; for (const el of sels) { const sl = selectorOf(el); for (const pr of Object.keys(edits[mode][sl] || {})) n = setProp(n, mode, sl, pr, ''); } commit(n); place(); renderPanel(); }));
  p.append(h3('Edits'), clr);
}

// ---------- export ----------
function screenName() {
  const app = doc?.getElementById('app'); const v = [...(app?.children || [])].find(c => c.offsetParent !== null) || app?.firstElementChild;
  return (v && (v.id || [...v.classList].slice(0, 2).join('.'))) || 'screen';
}
function snapshot() {
  const c = doc.documentElement.cloneNode(true);
  c.querySelectorAll('.jmi-ed,script,#__layout-overrides,canvas').forEach(n => n.remove());
  c.querySelectorAll('canvas').forEach(n => n.remove());
  return '<!doctype html>\n' + c.outerHTML;
}
function bundle() {
  return {
    format: 'starside-layout-edit', version: 1, exportedAt: new Date().toISOString(),
    screen: screenName(), url: doc.location.pathname + doc.location.hash,
    editedMode: mode, viewport: { width: SIZES[mode][0], height: SIZES[mode][1] },
    css: buildCss(edits), edits, html: snapshot(),
  };
}
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }

// ---------- wiring ----------
for (const b of document.querySelectorAll('#modes button')) b.onclick = () => setMode(b.dataset.mode);
$('edit').onclick = () => setEditing(!editing);
$('undo').onclick = () => step(undo, redo);
$('redo').onclick = () => step(redo, undo);
$('reset').onclick = () => { if (!countEdits(edits, mode).elements) return toast('Nothing to reset'); if (!confirm(`Remove every edit made at the ${MODE_LABEL[mode]} size?`)) return; const n = loadEdits(edits); n[mode] = {}; commit(n); clearSel(); };
$('export').onclick = () => { if (!doc) return; const b = bundle(); $('out').value = JSON.stringify(b, null, 2); $('dlg').classList.add('show'); };
$('close').onclick = () => $('dlg').classList.remove('show');
$('copy').onclick = async () => { $('out').select(); try { await navigator.clipboard.writeText($('out').value); toast('Copied'); } catch { document.execCommand('copy'); toast('Copied'); } };
$('dlJson').onclick = () => { const b = JSON.parse($('out').value); download(`layout-${b.screen}-${b.editedMode}.json`, $('out').value, 'application/json'); };
$('dlCss').onclick = () => download('layout-overrides.css', buildCss(edits) + '\n', 'text/css');
document.addEventListener('keydown', onKey);
window.addEventListener('resize', fit);
window.__layoutEditor = { get edits() { return edits; }, get mode() { return mode; }, setMode, setEditing, select, bundle, frame };

frame.src = '/';
fit(); syncButtons(); renderPanel();
void MODES; void newEdits;
