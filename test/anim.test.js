import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newPose, newState, targetPose, smoothPose, cadence, advancePhase, stepLength, stepBob, armAngle, legAngle, legSplay, gaitAmount, taskCode, POSE_KEYS } from '../client/src/anim.js';

const pose = (patch) => targetPose(newPose(), Object.assign(newState(), patch));

test('cadence follows speed, stops when standing, never skates when slow', () => {
  assert.equal(cadence(0), 0);
  assert.ok(cadence(5) > cadence(2));
  assert.ok(cadence(0.5) >= 4);            // creeping still shows steps
  assert.ok(cadence(5, 2.3) < cadence(5, 1.45)); // a stretched stride is a slower cadence for the same speed
});
test('phase wraps and stays bounded', () => {
  let p = 0; for (let i = 0; i < 1000; i++) p = advancePhase(p, 5, 0.016, 1.45);
  assert.ok(p >= 0 && p <= 6.2832);
  assert.equal(advancePhase(1, 0, 0.1, 1.4), 1);
});
test('walking leans forward more with speed; standing is upright and breathes', () => {
  assert.ok(pose({ speed: 4 }).lean > pose({ speed: 1 }).lean);
  assert.ok(pose({ speed: 0 }).lean < 0.05);
  assert.equal(pose({ speed: 0 }).breath, 1);
  assert.ok(pose({ speed: 4 }).armSwing > pose({ speed: 0 }).armSwing);
});
test('dash leans harder and stretches the stride', () => {
  assert.ok(pose({ speed: 7, dash: true }).lean > pose({ speed: 5 }).lean + 0.2);
  assert.ok(stepLength({ dash: true }) > stepLength({ carry: 1, heavy: 0 }));
});
test('carrying: arms come up in front; heavy leans back with shorter steps', () => {
  const light = pose({ speed: 3, carry: 1, heavy: 0 }), heavy = pose({ speed: 3, carry: 1, heavy: 1 });
  assert.ok(light.armL < -1 && light.armR < -1);
  assert.ok(heavy.lean < light.lean && heavy.lean < 0);
  assert.ok(heavy.crouch > light.crouch);
  assert.ok(stepLength({ carry: 1, heavy: 1 }) < stepLength({ carry: 1, heavy: 0 }));
});
test('two-person lift: the arm on the load side reaches out to it', () => {
  const r = pose({ carry: 2, side: 1 }), l = pose({ carry: 2, side: -1 });
  assert.ok(r.armZR > 0.5 && r.armZL > -0.2);
  assert.ok(l.armZL < -0.5 && l.armZR < 0.2);
});
test('low stamina wobbles under a load but not walking light', () => {
  assert.ok(pose({ carry: 1, energy: 0.05 }).wob > 0);
  assert.equal(pose({ energy: 0.05 }).wob, 0);
  assert.equal(pose({ carry: 1, energy: 1 }).wob, 0);
});
test('dolly: both arms forward on the handles, leaning in', () => {
  const d = pose({ dolly: true, speed: 3 });
  assert.ok(d.armL < -1 && d.armR < -1 && d.lean > 0.2);
});
test('truck aiming crouches; tasks kneel with working hands; duels tug', () => {
  assert.ok(pose({ loadMode: true, carry: 1 }).crouch > 0.15);
  const w = pose({ task: taskCode('wrap') }), d = pose({ task: taskCode('disassemble') });
  assert.ok(w.crouch > 0.25 && w.armWork > 0 && d.armWork > 0);
  assert.equal(taskCode('wrap'), 1); assert.equal(taskCode('whatever'), 3); assert.equal(taskCode(null), 0);
  const duel = pose({ duel: true });
  assert.ok(duel.lean > 0.3 && duel.armWork > 0 && duel.wob > 0);
});
test('throw: wind up back, then release forward; setting down squats', () => {
  const wind = pose({ carry: 0, throwKind: 1, throwU: 0.1 }), rel = pose({ throwKind: 1, throwU: 0.6 });
  assert.ok(wind.lean < 0 && wind.armL < -2.5);
  assert.ok(rel.lean > 0.3 && rel.armL > wind.armL);
  assert.ok(pose({ throwKind: 2 }).crouch > 0.2);
});
test('injured: hunched, limping, a slower swing', () => {
  const i = pose({ speed: 3, injured: true }), n = pose({ speed: 3 });
  assert.ok(i.lean > n.lean + 0.08 && i.limp === 1 && i.armSwing < n.armSwing);
  assert.ok(stepBob(1, 0.1, 1) > 0 && stepBob(-1, 0.1, 1) < stepBob(1, 0.1, 1)); // the bad side lands softer
});
test('knocked out keeps its own look (all zero); zero-G floats with arms out', () => {
  const o = pose({ out: true, speed: 4, carry: 1 });
  for (const k of POSE_KEYS) assert.equal(o[k], 0);
  const z = pose({ zeroG: true, speed: 2 });
  assert.ok(z.armZR > 0.4 && z.bobAmp === 0);
});
test('reduced motion tones the bob and waddle down', () => {
  assert.ok(pose({ speed: 4, calm: true }).bobAmp < pose({ speed: 4 }).bobAmp);
});
test('smoothPose eases (never snaps) and converges', () => {
  const cur = newPose(), tgt = pose({ dash: true, speed: 6 });
  smoothPose(cur, tgt, 0.016, 9);
  assert.ok(cur.lean > 0 && cur.lean < tgt.lean * 0.2);
  for (let i = 0; i < 200; i++) smoothPose(cur, tgt, 0.016, 9);
  assert.ok(Math.abs(cur.lean - tgt.lean) < 0.01);
  const big = newPose(); smoothPose(big, tgt, 5, 9); assert.ok(big.lean <= tgt.lean + 1e-9); // a long frame never overshoots
});
test('arms counter-swing opposite each other and work hands alternate', () => {
  const p = pose({ speed: 4 });
  assert.ok(Math.abs(armAngle(p, -1, 1, 0) + armAngle(p, 1, 1, 0) - 2 * p.armL) < 1e-9);
  const w = pose({ task: 1 });
  assert.notEqual(armAngle(w, -1, 0, 1), armAngle(w, 1, 0, 1));
  assert.ok(gaitAmount(10) <= 1.25);
});

test('legs swing opposite each other, opposite the same-side arm, and stride grows with speed', () => {
  const w = pose({ speed: 3 }), f = pose({ speed: 5 });
  for (const ph of [0.7, 1.9, 4.1]) {
    assert.ok(Math.abs(legAngle(w, -1, ph) + legAngle(w, 1, ph)) < 1e-9);          // mirror images
    assert.ok(Math.sign(legAngle(w, -1, ph)) === -Math.sign(armAngle(w, -1, ph, 0)));
  }
  assert.ok(f.legSwing > pose({ speed: 1 }).legSwing);
  assert.ok(pose({ speed: 7, dash: true }).legSwing > f.legSwing);
});
test('idle: no swing, small staggered plant; zero-G and knocked out: no swing', () => {
  const i = pose({ speed: 0 });
  assert.equal(i.legSwing, 0); assert.ok(i.legPlant > 0 && legAngle(i, -1, 1) !== legAngle(i, 1, 1));
  assert.equal(pose({ speed: 4, zeroG: true }).legSwing, 0);
  const o = pose({ speed: 4, out: true }); assert.equal(o.legSwing, 0); assert.equal(o.legSpread, 0);
});
test('heavy carry keeps the legs together; crouching, tasks and duels widen the stance', () => {
  const lt = pose({ speed: 3, carry: 1, heavy: 0 }), hv = pose({ speed: 3, carry: 1, heavy: 1 });
  assert.ok(hv.legSpread < lt.legSpread && hv.legSwing < lt.legSwing);
  const walk = pose({ speed: 3 });
  for (const st of [{ task: 1 }, { duel: true }, { loadMode: true, carry: 1 }, { throwKind: 2 }]) assert.ok(pose(st).legSpread > walk.legSpread + 0.1, JSON.stringify(st));
  assert.ok(legSplay(walk, -1) < 0 && legSplay(walk, 1) > 0);
});
test('limp: one leg dragged (shorter, trailing), the other swings normally', () => {
  const l = pose({ speed: 3, injured: true });
  assert.ok(l.limp === 1);
  let maxL = 0, maxR = 0; for (let ph = 0; ph < 6.3; ph += 0.05) { maxL = Math.max(maxL, Math.abs(legAngle(l, -1, ph))); maxR = Math.max(maxR, Math.abs(legAngle(l, 1, ph))); }
  assert.ok(maxL < maxR);
  assert.ok(legAngle(l, -1, 0) > 0);   // trails behind
});

test('last piece loaded as the truck closes is seated, not frozen in its drop-in above the roof', async () => {
  const { dropInY } = await import('../client/src/anim.js');
  assert.ok(dropInY(4.1 + 3, 4.1, 0.016, false) < 7.1);            // normal play: falls gradually
  assert.equal(dropInY(4.1 + 3, 4.1, 0.016, true), 4.1);           // closing: lands at once
  assert.equal(dropInY(4.1, 4.1, 0.016, false), 4.1);
});
