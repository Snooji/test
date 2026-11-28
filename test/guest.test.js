// Onboarding version B: a guest pass gets you into one introductory round; nothing about a guest is stored.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveRoom } from '../server/MoveRoom.js';
import { guestToken } from '../server/signups.js';

const auth = (opts) => new MoveRoom().onAuth({}, opts, { ip: '10.1.' + Math.floor(Math.random() * 250) + '.1' });

test('guest passes work only while the server allows guest rounds, and only when signed', () => {
  process.env.ONBOARDING = 'required';
  assert.throws(() => auth({ guest: 'g_abcdefghijkl', token: guestToken('g_abcdefghijkl'), name: 'Gus' }), /Sign in/);
  process.env.ONBOARDING = 'ab';
  const a = auth({ guest: 'g_abcdefghijkl', token: guestToken('g_abcdefghijkl'), name: 'Gus' });
  assert.equal(a.email, ''); assert.equal(a.guest, true); assert.equal(a.name, 'Gus');
  assert.throws(() => auth({ guest: 'g_abcdefghijkl', token: 'forged', name: 'Gus' }), /Sign in/);
  delete process.env.ONBOARDING;
});
