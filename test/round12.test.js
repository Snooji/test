// Round 12: Rainy Day + Runaway Pup twists, house themes, new cargo (piano, aquarium, bike, houseplant, guitar).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveRoom } from '../server/MoveRoom.js';
import { ITEM_TYPES, GRID, orientations, createGrid, placeItem, canFitAny, TWISTS, RAIN } from '../shared/logic.js';
import { generateLevel, THEMES, themeFor } from '../shared/level.js';

function room(opts) {
  const handlers = {};
  const r = new MoveRoom(); r.onMessage = (k, f) => { handlers[k] = f; }; r.setSimulationInterval = () => {}; r.clients = []; r.broadcast = () => {}; r.onCreate(opts);
  for (const [id, n] of [['A', 'Ada'], ['B', 'Bo']]) r.onJoin({ sessionId: id }, {}, { email: `${id}@x.io`, name: n });
  r.events = []; r.event = (e) => r.events.push(e);
  r.handlers = handlers;
  return r;
}
function playing(opts) { const r = room(opts); r.startRound(); for (let i = 0; i < 90 && r.phase !== 'playing'; i++) r.tick(0.05); return r; }

const NEW = ['piano', 'aquarium', 'bike', 'houseplant', 'guitar'];

test('new cargo: every orientation fits the 4x4x4 truck, shapes are valid, rules match the brief', () => {
  assert.ok(ITEM_TYPES.piano.heavy && ITEM_TYPES.piano.teamCarry);
  assert.ok(ITEM_TYPES.aquarium.fragile && ITEM_TYPES.aquarium.teamCarry);
  for (const t of NEW) {
    const os = orientations(t);
    assert.ok(os.length >= 1, t);
    for (const o of os) assert.ok(o.w <= GRID.W && o.d <= GRID.D && o.h <= GRID.H, `${t} orientation too big`);
    const g = createGrid();
    assert.equal(placeItem(g, { id: 'x', type: t, wrapped: true }, 0, 0, 0).ok, true, `${t} fits an empty truck`);
    assert.ok(canFitAny(createGrid(), [t]));
  }
});

test('new cargo turns up in houses, within the truck cell budget and reachable', async () => {
  const count = Object.fromEntries(NEW.map(t => [t, 0]));
  for (let seed = 1; seed <= 120; seed++) {
    const L = generateLevel(seed * 7919);
    const cells = L.items.reduce((a, [t]) => a + (ITEM_TYPES[t].cells ? ITEM_TYPES[t].cells.length : ITEM_TYPES[t].w * ITEM_TYPES[t].d * (ITEM_TYPES[t].h || 1)), 0);
    assert.ok(cells <= 56, `seed ${seed}: ${cells} cells`);
    for (const [t] of L.items) if (t in count) count[t]++;
  }
  for (const [t, n] of Object.entries(count)) assert.ok(n >= 10, `${t} in only ${n} of 120 houses`);
});

test('house themes: deterministic from the seed, all of them turn up, the name carries it, geometry is the same', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 80; seed++) {
    const a = generateLevel(seed * 31), b = generateLevel(seed * 31);
    assert.equal(a.theme.id, b.theme.id); assert.equal(a.theme.id, themeFor(seed * 31).id);
    assert.ok(a.name.endsWith(a.theme.name), a.name);
    assert.deepEqual(a.houseWalls, b.houseWalls);
    seen.add(a.theme.id);
  }
  assert.equal(seen.size, THEMES.length);
  // a non-default theme repaints walls but a theme never changes the walls/doors that the plan builds
  const L = generateLevel(1000003);
  assert.ok(L.rooms.every(r => r.tiles?.wall !== undefined && r.tiles?.floor));
  const beach = THEMES.find(t => t.id === 'beach');
  assert.ok(beach.walls.length >= 4);
});

test('twists: rain and pup are accepted by options and the setup vote, and show in the snapshot', () => {
  assert.deepEqual(TWISTS.slice(2), ['rain', 'pup']);
  for (const tw of ['rain', 'pup']) {
    assert.equal(room({ twist: tw }).twist, tw);
    const r = room({}); r.handlers.twist({ sessionId: 'A' }, { twist: tw });
    assert.equal(r.twist, tw); assert.equal(r.snapshot().twist, tw);
  }
  const r = room({}); r.handlers.twist({ sessionId: 'A' }, { twist: 'bogus' }); assert.equal(r.twist, 'none');
  assert.ok(room({ twist: 'pup' }).snapshot().cat.dog);
  assert.equal(room({}).snapshot().cat.dog, undefined);
});

test('Rainy Day: carrying is slower and drains stamina faster; walking empty-handed is unchanged', () => {
  const run = (twist, carry) => {
    const r = playing({ twist });
    const a = r.players.get('A'), box = [...r.items.values()].find(i => i.type === 'standard');
    a.x = 7; a.z = 0; a.in.mx = -1; a.in.mz = 0;
    if (carry) { box.state = 'carried'; box.carriers = ['A']; a.carry = box.id; }
    for (let i = 0; i < 10; i++) r.tick(0.05);
    return { dx: 7 - a.x, energy: a.energy };
  };
  const dry = run('none', true), wet = run('rain', true);
  assert.ok(Math.abs(wet.dx / dry.dx - RAIN.carryMult) < 0.03, `${wet.dx} vs ${dry.dx}`);
  assert.ok(1 - wet.energy > (1 - dry.energy) * 1.0, 'rain drains no less');
  const e0 = run('none', false), e1 = run('rain', false);
  assert.ok(Math.abs(e0.dx - e1.dx) < 1e-6);
});

test('Runaway Pup: dashes at the nearest carrier and forces a drop; an empty-handed crew is left alone; bots and humans alike', () => {
  const r = playing({ twist: 'pup' });
  const a = r.players.get('A'), b = r.players.get('B');
  const boxes = [...r.items.values()].filter(i => i.type === 'standard');
  a.x = 4; a.z = 0; b.x = 7; b.z = 3; r.cat.x = 5; r.cat.z = 1; // clear yard, outside all generated walls
  r.pup.cd = 0.1; for (let i = 0; i < 10; i++) r.tick(0.05);
  assert.equal(r.pup.dash, null, 'nobody carries anything: no dash');
  assert.ok(!r.events.some(e => /pup/i.test(e.text || '')));
  b.bot = true; // carried by an AI mover: treated exactly like a human
  for (const [p, box] of [[a, boxes[0]], [b, boxes[1]]]) { box.state = 'carried'; box.carriers = [p.id]; p.carry = box.id; box.x = p.x; box.z = p.z; }
  let target = null;
  for (let i = 0; i < 80 && !r.pup.dash; i++) { r.tick(0.05); }
  assert.ok(r.pup.dash, 'the pup charges');
  target = r.pup.dash.target;
  assert.equal(target, 'A', 'the nearest carrier (A at distance ~1.4 vs B ~2.8)');
  a.in.mx = 0; b.in.mx = 0;
  for (let i = 0; i < 80 && r.pup.dash; i++) { a.x = 4; a.z = 0; r.tick(0.05); }
  assert.equal(a.carry, null, 'A dropped the box');
  assert.equal(boxes[0].state, 'floor');
  assert.ok(r.events.some(e => /pup bumped/i.test(e.text || '')));
  assert.ok(r.pup.cd > 20, 'cooldown ~25 s before the next dash');
});
