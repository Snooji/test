// The custom mover on the server: the loadout is cleaned against the player's profile, several players can be custom at once, and it rides the snapshot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveRoom } from '../server/MoveRoom.js';
import { defaultLoadout, encodeLoadout, decodeLoadout } from '../shared/custom.js';

function makeRoom() {
  const room = new MoveRoom(), handlers = {};
  room.onMessage = (type, fn) => { handlers[type] = fn; };
  room.setSimulationInterval = () => {};
  room.broadcast = () => {};
  room.clients = [];
  room.onCreate({ level: 'classic', dolly: false });
  const join = (id, name, options = {}) => {
    room.clients.push({ sessionId: id, send: () => {} });
    room.onJoin({ sessionId: id }, options, { name, email: name + '@x.io' });
    return room.players.get(id);
  };
  const send = (id, type, msg) => handlers[type]({ sessionId: id }, msg);
  return { room, join, send };
}
const fancy = { ...defaultLoadout(), hat: 'captain', face: 'shades', back: 'cape', body: 'coat' }; // all four need unlocks

test('a guest joining as custom gets the free parts and the chosen colours', () => {
  const { join, room } = makeRoom();
  const l = { ...fancy, hat: 'cap', colors: { ...fancy.colors, suit: 0x123456 } };
  const p = join('A', 'Ada', { char: 'custom', custom: encodeLoadout(l) });
  assert.equal(p.char, 'custom');
  const got = decodeLoadout(p.custom, null);
  assert.equal(got.hat, 'cap');
  assert.equal(got.face, 'plain', 'Halley\'s shades are locked');
  assert.equal(got.back, 'pack'); assert.equal(got.body, 'suit');
  assert.equal(got.colors.suit, 0x123456);
  assert.equal(room.snapshot().players[0].custom, p.custom);
});

test('unlocked parts survive; locked ones are replaced (lobby message)', () => {
  const { join, send } = makeRoom();
  const p = join('A', 'Ada');
  p.profile = { games: 20, wins: 5, loaded: 0 }; // Halley, Tycho..Frost, Orion (wins 1), Lumen (wins 3), Mime Moon (wins 5)
  send('A', 'custom', { custom: encodeLoadout(fancy) });
  const got = decodeLoadout(p.custom, null);
  assert.deepEqual([got.hat, got.face, got.back, got.body], ['captain', 'shades', 'cape', 'suit'], 'Gramps Gravity (10 wins) coat stays locked');
  assert.equal(p.char, 'custom');
});

test('garbage in the custom message is ignored or cleaned', () => {
  const { join, send } = makeRoom();
  const p = join('A', 'Ada');
  send('A', 'custom', { custom: 42 }); assert.equal(p.char === 'custom', false);
  send('A', 'custom', { custom: 'x'.repeat(500) }); assert.equal(p.char === 'custom', false);
  send('A', 'custom', { custom: 'zzz.zzz.zzz.zzz/nothex,1,2' });
  assert.equal(p.char, 'custom'); assert.equal(decodeLoadout(p.custom, null).hat, 'cap');
});

test('two custom players coexist, and a custom mover can go back to a classic', () => {
  const { join, send, room } = makeRoom();
  const a = join('A', 'Ada', { char: 'custom', custom: encodeLoadout(defaultLoadout()) });
  const b = join('B', 'Bo', { char: 'custom', custom: encodeLoadout({ ...defaultLoadout(), hat: 'antenna' }) });
  assert.equal(a.char, 'custom'); assert.equal(b.char, 'custom');
  send('A', 'char', { id: 'custom', custom: encodeLoadout({ ...defaultLoadout(), hat: 'cap' }) });
  assert.equal(a.char, 'custom'); assert.equal(b.char, 'custom');
  const snap = room.snapshot().players;
  assert.equal(snap.filter(p => p.char === 'custom' && p.custom).length, 2);
  assert.ok(snap.find(p => p.id === 'B').custom.startsWith('antenna.'), 'Zibble is a classic, so its antenna is free and stays');
  send('B', 'char', { id: 'nova' });
  assert.equal(b.char, 'nova');
  assert.equal(room.snapshot().players.find(p => p.id === 'B').custom, undefined, 'only custom movers carry the loadout');
});

test('the loadout waits for the saved profile when there is one', async () => {
  MoveRoom.store = { getProfile: async () => ({ games: 3, wins: 0, loaded: 0 }) };
  try {
    const { join, room } = makeRoom();
    const p = join('A', 'Ada', { char: 'custom', custom: encodeLoadout({ ...defaultLoadout(), face: 'shades', hat: 'sunhat' }) });
    assert.notEqual(p.char, 'custom', 'a normal mover meanwhile');
    await new Promise(r => setTimeout(r, 20));
    assert.equal(p.char, 'custom');
    const got = decodeLoadout(p.custom, null);
    assert.equal(got.face, 'shades', '1 game unlocks Halley'); assert.equal(got.hat, 'cap', 'Sunny Dunes needs 7 games');
    assert.ok(room);
  } finally { MoveRoom.store = null; }
});
