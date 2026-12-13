// Couch co-op client pieces that don't need a browser: joining limits, pane layout, and one controller's input.
import test from 'node:test';
import assert from 'node:assert/strict';
const pads = [];
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
globalThis.addEventListener = () => {};
globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
const { Couch, PadSlot, paneLayout, padLabel, listPads, MAX_LOCAL } = await import('../client/src/couch.js');
const pad = (index, over = {}) => ({ index, id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })), ...over });

test('up to four controllers join, each once, in order', () => {
  const c = new Couch();
  assert.equal(MAX_LOCAL, 4);
  for (const i of [3, 1, 0, 2]) assert.equal(c.join(i), true);
  assert.deepEqual(c.pads, [3, 1, 0, 2]);
  assert.equal(c.join(5), false, 'a fifth is turned away'); assert.equal(c.join(1), false, 'twice is ignored');
  assert.equal(c.leave(1), true); assert.deepEqual(c.pads, [3, 0, 2]);
});
test('screen layout: 1 full, 2 side by side, 3–4 a grid', () => {
  assert.deepEqual([1, 2, 3, 4].map(paneLayout), ['full', 'halves', 'quarters', 'quarters']);
});
test('a controller\'s name is shown without the vendor noise', () => {
  assert.equal(padLabel(pad(0).id), 'Xbox Wireless Controller'); assert.equal(padLabel(''), 'Controller');
  pads.length = 0; pads[0] = pad(0); pads[2] = pad(2, { connected: false }); assert.deepEqual(listPads().map(p => p.index), [0]);
});
test('a controller moves with the stick and grabs on a tap, wraps on a hold', async () => {
  const gp = pad(1); pads.length = 0; pads[1] = gp;
  const ps = new PadSlot(1);
  gp.axes[0] = 1; ps.poll(); assert.equal(ps.read().mx, 1);
  gp.axes[0] = 0.1; ps.poll(); assert.equal(ps.read().mx, 0, 'dead zone');
  gp.buttons[0].pressed = true; ps.poll(); gp.buttons[0].pressed = false; ps.poll();
  assert.equal(ps.s.tapN, 1, 'tap');
  gp.buttons[0].pressed = true; ps.poll(); await new Promise(r => setTimeout(r, 300)); assert.equal(ps.s.hold, true, 'held'); gp.buttons[0].pressed = false; ps.poll();
  assert.equal(ps.s.tapN, 1, 'a hold is not a tap'); assert.equal(ps.s.hold, false);
  gp.buttons[1].pressed = true; ps.poll(); assert.equal(ps.s.dashN, 1);
});
test('Start on a controller fires the menu hook; in a tap battle A mashes instead of grabbing', () => {
  const gp = pad(0); pads.length = 0; pads[0] = gp; let menu = 0, mashed = 0;
  const ps = new PadSlot(0, { onMenu: () => menu++ }); ps.mash = () => mashed++;
  gp.buttons[9].pressed = true; ps.poll(); assert.equal(menu, 1); gp.buttons[9].pressed = false; ps.poll();
  gp.buttons[0].pressed = true; ps.poll(); assert.equal(mashed, 1); assert.equal(ps.s.tapN, 0);
});
test('anyButton joins on any button edge, keeps slot paused on disconnect, and rebinds on reconnect', () => {
  const gp = pad(2, { id: 'DualSense Pad 1' });
  pads.length = 0; pads[2] = gp;
  let disconnected = null, rebound = null;
  const c = new Couch({
    anyButton: true,
    onDisconnect: (idx, pos) => { disconnected = [idx, pos]; },
    onRebind: (oldIdx, newIdx, pos) => { rebound = [oldIdx, newIdx, pos]; },
  });
  c.watchStep();
  assert.deepEqual(c.pads, [], 'no button pressed yet');
  gp.buttons[2].pressed = true; // X button (not Start)
  c.watchStep();
  assert.deepEqual(c.pads, [2], 'joined on X button');

  c.onGamepadDisconnected(gp);
  assert.deepEqual(disconnected, [2, 0]);
  assert.deepEqual(c.pads, [2], 'slot stays reserved while paused');
  assert.equal(c.paused[2], 'DualSense Pad 1');

  const gpNew = pad(4, { id: 'DualSense Pad 1' });
  pads[2] = undefined; pads[4] = gpNew;
  c.onGamepadConnected(gpNew);
  assert.deepEqual(rebound, [2, 4, 0]);
  assert.deepEqual(c.pads, [4], 'rebound to new pad index');
  assert.equal(c.paused[2], undefined);
});
