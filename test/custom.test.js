import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, SLOTS, REGIONS, partUnlocked, partLockText, sanitizeLoadout, defaultLoadout, encodeLoadout, decodeLoadout, sanitizeSlots, partsProgress, MAX_SLOTS } from '../shared/custom.js';
import { ROSTER, CLASSIC_IDS } from '../shared/roster.js';

test('every borrowed part comes from a real mover', () => {
  const ids = new Set([...CLASSIC_IDS, ...ROSTER.map(r => r.id)]);
  for (const s of SLOTS) for (const p of PARTS[s]) assert.ok(!p.from || ids.has(p.from), `${s}/${p.id} from ${p.from}`);
});
test('every slot has a free default and unique part ids', () => {
  const d = defaultLoadout();
  for (const s of SLOTS) { assert.ok(partUnlocked(s, d[s], {})); assert.equal(new Set(PARTS[s].map(p => p.id)).size, PARTS[s].length); }
});
test('parts unlock with the mover they came from', () => {
  assert.equal(partUnlocked('face', 'shades', { games: 0 }), false);  // Halley needs 1 move
  assert.equal(partUnlocked('face', 'shades', { games: 1 }), true);
  assert.equal(partUnlocked('hat', 'bubble', {}), true);              // Nova is a classic: free
  assert.match(partLockText('face', 'shades'), /Halley/);
  assert.equal(partLockText('hat', 'cap'), '');
  assert.equal(partUnlocked('hat', 'not-a-part', { games: 99 }), false);
});
test('sanitizeLoadout swaps locked/unknown parts for the free default, clamps colours and the name', () => {
  const l = sanitizeLoadout({ name: '  <b>Bob</b> the Mover of Moons  ', hat: 'captain', face: 'shades', back: 'wat', body: 'robot',
    colors: { suit: 0x123456, trim: -5, skin: 'red', hat: 0x1000000 } }, { games: 0, wins: 0, loaded: 0 });
  const d = defaultLoadout();
  assert.equal(l.hat, d.hat); assert.equal(l.face, d.face); assert.equal(l.back, d.back); assert.equal(l.body, d.body);
  assert.equal(l.colors.suit, 0x123456); assert.equal(l.colors.trim, d.colors.trim); assert.equal(l.colors.hat, d.colors.hat);
  assert.ok(l.name.length <= 14 && !/[<>]/.test(l.name));
  const rich = sanitizeLoadout({ hat: 'captain', face: 'shades', body: 'robot' }, { games: 99, wins: 99, loaded: 999 });
  assert.deepEqual([rich.hat, rich.face, rich.body], ['captain', 'shades', 'robot']);
});
test('encode/decode round-trips and tolerates garbage', () => {
  const l = sanitizeLoadout({ hat: 'bubble', colors: { suit: 0x39ff88 } }, {});
  const back = decodeLoadout(encodeLoadout(l), {});
  assert.deepEqual({ ...back, name: l.name }, l);
  assert.deepEqual(decodeLoadout('???', {}).colors, defaultLoadout().colors);
  assert.equal(REGIONS.length, 5);
});
test('at most three saved loadouts; progress counts', () => {
  assert.equal(sanitizeSlots(Array(9).fill({}), {}).length, MAX_SLOTS);
  assert.deepEqual(sanitizeSlots('nope', {}), []);
  const a = partsProgress({}), b = partsProgress({ games: 99, wins: 99, loaded: 999 });
  assert.ok(a.have < b.have && b.have === b.all);
});
