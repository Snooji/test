import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../client/src/input.js';

const make = (stickyHold) => Object.assign(Object.create(Input.prototype), { s: { hold: false, tapN: 0 }, actDown: 0, stickyHold });
const wait = (ms) => new Promise(r => setTimeout(r, ms));

test('tap instead of hold: a brief hold keeps going until the next press', async () => {
  const input = make(true);
  input.actionDown(); await wait(300); input.actionUp();
  assert.equal(input.s.hold, true);
  input.actionDown(); input.actionUp();
  assert.equal(input.s.hold, false);
  assert.equal(input.s.tapN, 0);
});

test('a quick tap is still a tap, and holding is unchanged when the setting is off', async () => {
  const input = make(true);
  input.actionDown(); input.actionUp();
  assert.equal(input.s.tapN, 1);
  const off = make(false);
  off.actionDown(); await wait(300); off.actionUp();
  assert.equal(off.s.hold, false);
});
