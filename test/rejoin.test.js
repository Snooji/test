// Rejoin after a refresh / killed tab: what the browser keeps and when it offers "Rejoin your crew".
import test from 'node:test';
import assert from 'node:assert/strict';
import { saveRejoin, clearRejoin, pendingRejoin, tokenFor, rejoinError, REJOIN_KEY, REJOIN_MS } from '../client/src/rejoin.js';
import { MoveRoom } from '../server/MoveRoom.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

test('a live round is offered for 2 minutes, then forgotten', () => {
  const ls = mem(), t0 = 1_000_000;
  saveRejoin(ls, { roomId: 'ROOM1', token: 'ROOM1:abc', live: true, tab: 't1' }, t0);
  const p = pendingRejoin(ls, { now: t0 + 30_000, tab: 't1' });
  assert.equal(p.token, 'ROOM1:abc'); assert.equal(p.roomId, 'ROOM1'); assert.equal(p.left, REJOIN_MS - 30_000);
  assert.equal(tokenFor(ls, 'ROOM1', { now: t0 + 1000, tab: 't1' }), 'ROOM1:abc', 'a reload into ?room=ROOM1 reconnects');
  assert.equal(tokenFor(ls, 'OTHER', { now: t0 + 1000, tab: 't1' }), null, 'a different crew code joins normally');
  assert.equal(pendingRejoin(ls, { now: t0 + REJOIN_MS + 1, tab: 't1' }), null, 'past the server hold: nothing to offer');
  assert.equal(ls.getItem(REJOIN_KEY), null, 'and the stale token is removed');
});

test('lobby / results connections are not offered (the server holds nobody outside a round)', () => {
  const ls = mem();
  saveRejoin(ls, { roomId: 'R', token: 'R:x', live: false, tab: 't1' }, 5000);
  assert.equal(pendingRejoin(ls, { now: 6000, tab: 't1' }), null);
});

test('another tab waits until this tab stops refreshing the token (it may still be playing)', () => {
  const ls = mem(), t0 = 50_000;
  saveRejoin(ls, { roomId: 'R', token: 'R:x', live: true, tab: 'playing-tab' }, t0);
  const other = pendingRejoin(ls, { now: t0 + 2000, tab: 'new-tab' });
  assert.ok(!other.token && other.waitMs > 0, 'not yet');
  assert.equal(pendingRejoin(ls, { now: t0 + 2000 + other.waitMs, tab: 'new-tab' }).token, 'R:x', 'the old tab went quiet: offer it');
  assert.equal(pendingRejoin(ls, { now: t0 + 2000, tab: 'playing-tab' }).token, 'R:x', 'the same tab after a reload: right away');
});

test('broken storage, junk records and clearing never throw', () => {
  const ls = mem();
  ls.setItem(REJOIN_KEY, '{not json');
  assert.equal(pendingRejoin(ls), null);
  const boom = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  assert.doesNotThrow(() => saveRejoin(boom, { roomId: 'R', token: 'R:x', live: true }));
  assert.equal(pendingRejoin(boom), null); assert.doesNotThrow(() => clearRejoin(boom));
  assert.equal(pendingRejoin(null), null);
  saveRejoin(ls, { roomId: '', token: 'x', live: true }); assert.equal(ls.getItem(REJOIN_KEY), '{not json', 'nothing saved without a room');
});

test('a failed rejoin is explained in plain words (no raw matchmaking errors)', () => {
  for (const m of ['room "abc" not found', 'bad reconnection token', 'failed to reconnect', 'already consumed', '']) {
    assert.match(rejoinError(m), /round has finished|given up/); assert.doesNotMatch(rejoinError(m), /token|consumed|abc/);
  }
  assert.match(rejoinError('Failed to fetch'), /signal/);
});

test('the client offers rejoining for exactly as long as the server holds a mover', () => {
  assert.equal(MoveRoom.HOLD_S * 1000, REJOIN_MS);
});
