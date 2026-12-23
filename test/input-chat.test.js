// The Chat key (Enter): opens quick chat without also pressing the preset that gets the focus, and leaves focused buttons alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../client/src/input.js';

test('Enter opens the chat once and is swallowed; on a focused button it just presses that button', () => {
  const on = {}, had = globalThis.addEventListener;
  globalThis.addEventListener = (type, fn) => { on[type] ??= fn; };
  let opened = 0;
  try {
    const setup = Input.prototype.setupTouch; Input.prototype.setupTouch = () => {};
    try { new Input({ onChatKey: () => { opened++; } }); } finally { Input.prototype.setupTouch = setup; }
  } finally { globalThis.addEventListener = had; }
  const press = (button, repeat = false) => { let stopped = false; on.keydown({ code: 'Enter', repeat, target: { tagName: button ? 'BUTTON' : 'BODY', closest: () => (button ? {} : null) }, preventDefault: () => { stopped = true; } }); return stopped; };
  assert.equal(press(false), true); assert.equal(opened, 1);
  assert.equal(press(true, true), true, 'still holding Enter does not press the focused preset');
  assert.equal(press(true), false); assert.equal(opened, 1);
});
