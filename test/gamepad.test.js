import test from 'node:test';
import assert from 'node:assert/strict';
let pads = [];
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
const { hat, sample, activePad, pickNeighbour, isSony, dead, PAD_DEFAULT, PAD_ASSIGNABLE, normalizePadMap, assignPad, mapPad, pressedAssignable, loadPadMap, savePadMap, padName } = await import('../client/src/gamepad.js');

const btns = (n = 17, on = []) => Array.from({ length: n }, (_, i) => ({ pressed: on.includes(i), value: on.includes(i) ? 1 : 0 }));
const raw = (on = [], hatV = 1.2857, axes = {}) => { const a = Array(10).fill(0); a[9] = hatV; Object.assign(a, axes); return { index: 0, connected: true, mapping: '', id: 'DualSense Wireless Controller (Vendor: 054c Product: 0ce6)', buttons: btns(18, on), axes: a }; };

test('hat decodes the raw DualSense d-pad, including diagonals and neutral', () => {
  assert.deepEqual(hat(-1), { up: true, down: false, left: false, right: false });
  assert.equal(hat(-0.4286).right, true);
  assert.equal(hat(0.1429).down, true);
  assert.equal(hat(0.7143).left, true);
  const ur = hat(-0.7143); assert.ok(ur.up && ur.right && !ur.down && !ur.left);
  assert.deepEqual(hat(1.2857), { up: false, down: false, left: false, right: false });
});

test('a raw (non-standard) DualSense is read as a standard pad: Cross is A, Circle is B, Options is Start', () => {
  const s = sample(raw([1]));
  assert.equal(s.btn(0), true, 'cross → A'); assert.equal(s.btn(1), false);
  assert.equal(sample(raw([2])).btn(1), true, 'circle → B');
  assert.equal(sample(raw([0])).btn(2), true, 'square → X');
  assert.equal(sample(raw([9])).btn(9), true, 'options → Start');
  assert.equal(sample(raw([], -1)).btn(12), true, 'hat up → d-pad up');
  assert.equal(sample(raw([], -0.4286)).btn(15), true, 'hat right → d-pad right');
});

test('raw DualSense sticks: left stick axes 0/1, right stick axes 2/5', () => {
  const s = sample(raw([], 1.2857, { 0: 0.8, 1: -0.5, 2: 0.3, 5: -0.9 }));
  assert.deepEqual(s.axes, [0.8, -0.5, 0.3, -0.9]);
});

test('a pad that already reports the standard mapping is passed straight through (Sony or not)', () => {
  const std = { index: 0, connected: true, mapping: 'standard', id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', buttons: btns(17, [0, 12]), axes: [0.2, -0.7, 0, 0] };
  const s = sample(std); assert.ok(s.btn(0) && s.btn(12) && !s.btn(1)); assert.deepEqual(s.axes, [0.2, -0.7, 0, 0]);
  const xbox = { ...std, mapping: '', id: 'Xbox Wireless Controller', buttons: btns(17, [1]) };
  assert.equal(sample(xbox).btn(1), true, 'an Xbox pad is never treated as a Sony one');
  assert.equal(isSony('Xbox Wireless Controller'), false);
});

test('deadzone ignores stick drift and rescales the rest', () => {
  assert.equal(dead(0.2), 0); assert.equal(dead(1), 1); assert.ok(dead(0.5) > 0 && dead(0.5) < 0.5);
});

test('with several pads listed, the one that was touched last is used', () => {
  const ghost = { index: 0, connected: true, mapping: 'standard', id: 'Virtual pad', buttons: btns(17), axes: [0, 0, 0, 0] };
  const real = { index: 1, connected: true, mapping: 'standard', id: 'DualSense', buttons: btns(17), axes: [0, 0, 0, 0] };
  pads = [ghost, real];
  assert.ok(activePad(), 'something is picked');
  real.buttons = btns(17, [0]); pads = [ghost, real];
  assert.equal(activePad().index, 1, 'pressing a button on the real pad selects it');
  real.buttons = btns(17); pads = [ghost, real];
  assert.equal(activePad().index, 1, 'and it stays selected when idle');
  pads = [];
  assert.equal(activePad(), null);
});

test('menu navigation picks the nearest button in the direction pressed', () => {
  const R = (l, t, w = 100, h = 40) => ({ left: l, top: t, width: w, height: h });
  const rects = new Map([['a', R(0, 0)], ['b', R(0, 60)], ['c', R(120, 0)], ['d', R(0, 400)]]);
  assert.equal(pickNeighbour(R(0, 0), rects, 'down'), 'b');
  assert.equal(pickNeighbour(R(0, 0), rects, 'right'), 'c');
  assert.equal(pickNeighbour(R(0, 60), rects, 'up'), 'a');
  assert.equal(pickNeighbour(R(0, 0), rects, 'left'), null);
  assert.equal(pickNeighbour(R(0, 60), rects, 'down'), 'd');
});

const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

test('pad map: defaults, junk input and doubled buttons all normalise to a valid one-button-per-action map', () => {
  assert.deepEqual(normalizePadMap(null), PAD_DEFAULT);
  assert.deepEqual(normalizePadMap('x'), PAD_DEFAULT);
  const m = normalizePadMap({ action: 2, rotate: 2, dash: 99, help: 'Y', bogus: 5 });
  assert.equal(m.action, 2);
  assert.notEqual(m.rotate, 2, 'a doubled button is not given twice');
  assert.equal(m.dash, 1, 'out-of-range falls back to the default');
  assert.equal(new Set(Object.values(m)).size, Object.keys(m).length, 'every action has its own button');
  assert.ok(Object.values(m).every(b => PAD_ASSIGNABLE.includes(b)));
  assert.equal('bogus' in m, false);
});

test('pad map: assigning a button swaps with the action that had it, d-pad buttons are refused', () => {
  const r = assignPad(PAD_DEFAULT, 'action', 2);   // X was rotate
  assert.equal(r.map.action, 2); assert.equal(r.map.rotate, 0); assert.equal(r.swapped, 'rotate');
  assert.equal(assignPad(PAD_DEFAULT, 'action', 12).ok, false, 'd-pad cannot be assigned');
  const free = assignPad(PAD_DEFAULT, 'help', 6);  // LT is free
  assert.equal(free.map.help, 6); assert.equal(free.swapped, null);
  assert.equal(assignPad(PAD_DEFAULT, 'nope', 0).ok, false);
  assert.equal(PAD_DEFAULT.action, 0, 'the defaults are not mutated');
});

test('pad map: mapPad reports down / edge / up per action through the remap', () => {
  const map = { ...PAD_DEFAULT, rotate: 6, action: 3, help: 2 };
  const down = new Set([6]);
  let f = mapPad(map, (i) => down.has(i), () => false);
  assert.ok(f.rotate.edge && f.rotate.down && !f.action.edge);
  const prev = new Set([6]); down.clear(); down.add(3);
  f = mapPad(map, (i) => down.has(i), (i) => prev.has(i));
  assert.ok(f.rotate.up && !f.rotate.down); assert.ok(f.action.edge);
  assert.ok(!mapPad(PAD_DEFAULT, (i) => i === 0, (i) => i === 0).action.edge, 'held is not an edge');
});

test('pad map: stored in localStorage, defaults are not stored, bad JSON gives the defaults', () => {
  const st = memStore();
  assert.deepEqual(loadPadMap(st), PAD_DEFAULT);
  savePadMap(assignPad(PAD_DEFAULT, 'dash', 6).map, st);
  assert.equal(loadPadMap(st).dash, 6);
  savePadMap(PAD_DEFAULT, st); assert.equal(st.m.size, 0);
  st.setItem('sm_padmap', '{not json'); assert.deepEqual(loadPadMap(st), PAD_DEFAULT);
});

test('pad capture: the first newly pressed assignable button is reported, held ones are not', () => {
  const s = (on) => ({ btn: (i) => on.includes(i) });
  assert.equal(pressedAssignable(s([]), []), null);
  assert.equal(pressedAssignable(s([2]), []), 2);
  assert.equal(pressedAssignable(s([2]), [false, false, true]), null, 'still held from before');
  assert.equal(pressedAssignable(s([13]), []), null, 'd-pad is not assignable');
  assert.equal(padName(7), 'RT'); assert.equal(padName(20), 'Button 20');
});
