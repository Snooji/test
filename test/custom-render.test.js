// The custom mover model: every part id builds, the rig contract holds, mesh count stays small, colours are applied.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCustomMover, buildCustomBody } from '../client/src/custom.js';
import { makeMover } from '../client/src/voxel.js';
import { PARTS, SLOTS, REGIONS, defaultLoadout, encodeLoadout } from '../shared/custom.js';

const meshes = (o) => { const out = []; o.traverse(x => { if (x.isMesh) out.push(x); }); return out; };
const verts = (o) => meshes(o).reduce((n, m) => n + m.geometry.attributes.position.count, 0);
/** the set of vertex colours used (three stores them linear, so tests compare palettes, not exact sRGB values) */
const palette = (o) => { const s = new Set(); for (const m of meshes(o)) { const a = m.geometry.attributes.color; if (!a) continue; for (let i = 0; i < a.count; i++) s.add([a.getX(i), a.getY(i), a.getZ(i)].map(x => Math.round(x * 1000)).join(',')); } return s; };

test('every part id builds a mover that follows the rig contract', () => {
  for (const s of SLOTS) for (const p of PARTS[s]) {
    const root = makeCustomMover({ ...defaultLoadout(), [s]: p.id });
    const body = root.userData.body;
    assert.ok(body, `${s}/${p.id} has a body`);
    assert.equal(body.parent, root);
    const arms = body.children.filter(c => c.userData.arm !== undefined);
    assert.deepEqual(arms.map(a => a.userData.arm).sort(), [-1, 1], `${s}/${p.id} arms`);
    for (const a of arms) assert.ok(a.isMesh && a.position.y > 0.5 && Math.abs(a.position.x) > 0.2, 'arm pivots at the shoulder');
    const { legL, legR } = body.userData;
    assert.ok(legL?.isGroup && legR?.isGroup, `${s}/${p.id} legs`);
    assert.equal(legL.userData.leg, -1); assert.equal(legR.userData.leg, 1);
    assert.ok(legL.position.x < 0 && legR.position.x > 0 && legL.position.y > 0.2, 'legs hang from the hips');
    assert.ok(root.children.some(c => c.userData.blob), 'blob shadow');
    assert.ok(verts(body) > 200, `${s}/${p.id} has geometry`);
  }
});

test('draw calls stay small whatever is worn', () => {
  const heavy = { ...defaultLoadout(), hat: 'phones', face: 'goggles', back: 'jet', body: 'robot' };
  for (const l of [defaultLoadout(), heavy, ...SLOTS.flatMap(s => PARTS[s].map(p => ({ ...defaultLoadout(), [s]: p.id })))]) {
    const root = makeCustomMover(l);
    assert.ok(meshes(root.userData.body).length <= 5, `body meshes: ${meshes(root.userData.body).length}`); // torso/head/hat/back merged + 2 arms + 2 legs
    assert.ok(meshes(root).length <= 6, 'plus the blob shadow');
    assert.ok(verts(root.userData.body) < 14000, `vertex budget: ${verts(root.userData.body)} for ${encodeLoadout(l)}`);
  }
});

test('colour regions change the model', () => {
  const base = { ...defaultLoadout(), hat: 'cap', back: 'pack' };
  const mk = (colors) => [...palette(makeCustomMover({ ...base, colors: { ...base.colors, ...colors } }))].sort();
  const plain = mk({});
  for (const r of REGIONS) {
    const changed = mk({ [r]: 0x00ff00 });
    assert.notDeepEqual(changed, plain, `${r} shows up in the model`);
    assert.ok(changed.includes('0,1000,0'), `${r} is painted with the new colour`);
  }
});

test('unknown parts fall back, strings decode, geometry is shared per loadout', () => {
  const a = makeCustomMover({ ...defaultLoadout(), hat: 'nonsense' });
  assert.ok(meshes(a).length >= 5);
  const s = encodeLoadout({ ...defaultLoadout(), hat: 'mohawk' });
  const m1 = makeCustomMover(s), m2 = makeMover('custom', null, s);
  assert.equal(meshes(m1.userData.body)[0].geometry, meshes(m2.userData.body)[0].geometry, 'cached geometry');
  assert.notEqual(meshes(m1)[0].material, meshes(m2)[0].material, 'but each mover keeps its own material (fading)');
  assert.ok(buildCustomBody(null, meshes(m1)[0].material).userData.legL);
  assert.ok(makeMover('custom', null, null).userData.body, 'no loadout = the default');
});

test('hats sit centred on the head (mohawk and antenna were half a voxel off)', () => {
  const pts = (hat) => { const out = []; makeCustomMover({ ...defaultLoadout(), hat }).userData.body.traverse(o => { if (!o.isMesh) return; const a = o.geometry.attributes.position; for (let i = 0; i < a.count; i++) out.push([a.getX(i), a.getY(i)]); }); return out; };
  const headTop = Math.max(...pts('none').map(p => p[1]));
  for (const id of ['mohawk', 'antenna']) {
    const above = pts(id).filter(p => p[1] > headTop + 0.01).map(p => p[0]);
    assert.ok(above.length > 8, id + ' rises above the head');
    assert.ok(Math.abs((Math.min(...above) + Math.max(...above)) / 2) < 0.02, id + ' is centred in x (' + Math.min(...above) + '..' + Math.max(...above) + ')');
  }
});
