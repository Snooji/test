// The crew models (client/src/crew.js): every mover id builds a body that follows the rig contract (arms + hip-pivoted leg groups, so
// all of them get the walk gait), draw calls stay small, the suit colour still tints each character, and every human has the same head.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../client/src/custom.js';
import { makeMover } from '../client/src/voxel.js';
import { CREW, U, SKEL, HEAD_RATIO } from '../client/src/crew.js';
import { CREW_ORDER } from '../client/src/portraits.js';
import { ROSTER, CLASSIC_IDS } from '../shared/roster.js';

const meshes = (o) => { const out = []; o.traverse(x => { if (x.isMesh) out.push(x); }); return out; };
const palette = (o) => { const s = new Set(); for (const m of meshes(o)) { const a = m.geometry.attributes.color; if (!a) continue; for (let i = 0; i < a.count; i++) s.add([a.getX(i), a.getY(i), a.getZ(i)].map(x => Math.round(x * 1000)).join(',')); } return s; };
const HUMAN_KINDS = new Set(['Alien', 'Robot']);

test('every roster and classic id has its own procedural model (no fallback, no GLB)', () => {
  for (const id of [...CLASSIC_IDS, ...ROSTER.map(r => r.id)]) assert.ok(CREW[id], `${id} has a crew model`);
  assert.deepEqual([...CREW_ORDER].sort(), [...CLASSIC_IDS, ...ROSTER.map(r => r.id)].sort());
});

test('every mover follows the rig contract with limb groups', () => {
  for (const id of ['custom', ...CREW_ORDER]) {
    const root = makeMover(id), body = root.userData.body;
    assert.ok(body && body.parent === root, `${id} body`);
    const arms = body.children.filter(c => c.userData.arm !== undefined);
    assert.deepEqual(arms.map(a => a.userData.arm).sort(), [-1, 1], `${id} has two arm pivots`);
    for (const a of arms) assert.ok(a.isMesh && a.position.y > 0.6 && Math.abs(a.position.x) > 0.25, `${id} arm hangs from the shoulder`);
    const { legL, legR } = body.userData;
    assert.ok(legL?.isGroup && legR?.isGroup, `${id} has leg groups`);
    assert.equal(legL.userData.leg, -1); assert.equal(legR.userData.leg, 1);
    assert.ok(legL.position.x < 0 && legR.position.x > 0 && Math.abs(legL.position.y - SKEL.hip * U) < 1e-9, `${id} legs pivot at the hips`);
    for (const leg of [legL, legR]) { // the leg mesh reaches the floor and stays below the hip
      leg.updateMatrixWorld(true); const pos = leg.children[0].geometry.attributes.position, oy = leg.children[0].position.y;
      let lo = Infinity, hi = -Infinity; for (let i = 0; i < pos.count; i++) { lo = Math.min(lo, pos.getY(i) + oy); hi = Math.max(hi, pos.getY(i) + oy); }
      assert.ok(Math.abs(lo + SKEL.hip * U) < 1e-6 && hi <= 1e-6, `${id} leg spans hip to foot (${lo}..${hi})`);
    }
    assert.ok(root.children.some(c => c.userData.blob), `${id} blob shadow`);
    assert.ok(meshes(body).length <= 6, `${id} draw calls: ${meshes(body).length}`);
    assert.ok(meshes(body).reduce((n, m) => n + m.geometry.attributes.position.count, 0) < 8000, `${id} vertex budget`);
    // the walk gait moves the legs without breaking anything
    legL.rotation.x = -0.6; legR.rotation.x = 0.6; root.updateMatrixWorld(true);
  }
});

test('all humans share one head size: head height / body height is the same for every one', () => {
  const ratios = [];
  for (const id of ['custom', ...CREW_ORDER]) {
    const body = makeMover(id).userData.body, rig = body.userData.rig;
    assert.ok(rig, `${id} describes its rig`);
    const human = id === 'custom' || (!!CREW[id]?.human);
    if (ROSTER.find(r => r.id === id) && !HUMAN_KINDS.has(ROSTER.find(r => r.id === id).kind)) assert.ok(human, `${id} is built as a human`);
    if (!human) continue;
    const ratio = (rig.head1 - rig.head0) / rig.height;
    ratios.push([id, ratio]);
    // the skull really is there: the bevelled jaw row starts at head0 (front face at z = 4 voxels) and the face plane (z = 5 voxels) spans the head
    const pos = meshes(body)[0].geometry.attributes.position;
    let jaw = false, mid = false;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i), z = pos.getZ(i);
      if (Math.abs(z - 4 * U) < 1e-6 && Math.abs(y - rig.head0) < 1e-6) jaw = true;
      if (Math.abs(z - 5 * U) < 1e-6 && y > rig.head0 + 3 * U && y < rig.head1 - 2 * U) mid = true;
    }
    assert.ok(jaw && mid, `${id} has the standard skull`);
  }
  assert.ok(ratios.length >= 15, 'most of the crew are humans');
  for (const [id, r] of ratios) assert.ok(Math.abs(r - HEAD_RATIO) < 0.01, `${id} head ratio ${r.toFixed(3)} vs ${HEAD_RATIO.toFixed(3)}`);
});

test('helmets and aliens stay on the same scale as the humans', () => {
  for (const id of CREW_ORDER) {
    const root = makeMover(id); root.updateMatrixWorld(true);
    let top = 0; for (const m of meshes(root.userData.body)) { m.geometry.computeBoundingBox(); const p = m.getWorldPosition(m.position.clone()); top = Math.max(top, m.geometry.boundingBox.max.y + p.y); }
    assert.ok(top > 1.4 && top < 2.1, `${id} height ${top.toFixed(2)} m`);
  }
});

test('the Locker suit colour tints every character', () => {
  for (const id of CREW_ORDER) {
    const plain = palette(makeMover(id)), tinted = palette(makeMover(id, 0x00ff00));
    assert.notDeepEqual([...tinted].sort(), [...plain].sort(), `${id} changes with the suit`);
    assert.ok(tinted.has('0,1000,0'), `${id} shows the suit colour`);
  }
});
