import test from 'node:test';
import assert from 'node:assert/strict';
let pads = [];
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
const { hat, sample, activePad, pickNeighbour, isSony, dead } = await import('../client/src/gamepad.js');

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
