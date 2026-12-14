import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

const assets = new Map();
const sharedJoints = ['WingArm_L', 'WingArm_R', 'Leg_L', 'Leg_R'];
const limbJoints = ['ArmL', 'ArmR', 'LegL', 'LegR'];
export const IMPORTED_MOVERS = Object.freeze({
  rivet: ['Arm_L', 'Arm_R', 'Leg_L', 'Leg_R'], // 2026 Rigid-Belt rig (Torso + four limb joints, baked clips)
  sprig: sharedJoints,
  nyx: sharedJoints,
  nova: ['Arm_L', 'Arm_R', 'Leg_L', 'Leg_R'], // 2026 Nova rig (Torso + four limb joints, baked clips)
  glorp: limbJoints,
  zibble: limbJoints,
  cosmo: ['Arm_L', 'Arm_R', 'Leg_L', 'Leg_R'], // the polished 2026 Cosmo rig (Torso + four limb joints)
});
/** Nothing on a mover (ears, hat, antenna, sprout) stands taller than Nova's antenna; shorter movers keep their size. */
export const MOVER_CAP = 1.7;
export function capHeight(object) {
  object.updateMatrixWorld(true);
  const top = new THREE.Box3().setFromObject(object).max.y;
  if (Number.isFinite(top) && top > MOVER_CAP + 0.01) { object.userData.cap = MOVER_CAP / top; object.scale.multiplyScalar(object.userData.cap); }
}

// Extra bones on the three 2026 rigs (Nova, Glorp, Zibble): head, antennae, fins and backpack get secondary motion on top of the
// limb pose the game already drives (see applySecondary). Missing bones are skipped, so a rig may carry any subset.
export const EXTRA_BONES = Object.freeze({
  glorp: { head: 'Head', ants: ['AntL', 'AntR'], pack: 'Pack' },
  zibble: { head: 'Head', ants: ['AntL', 'AntR'], fins: ['FinL', 'FinR'], pack: 'Pack' },
});

// A rig skinned in one piece bends at the shoulder, so its sideways reach is eased in to keep the skin from stretching
const SIDE_REACH = Object.freeze({ cosmo: 0.6, rivet: 0.6, nova: 0.6 }); // the one-piece skinned clip rigs; Glorp and Zibble have separate rigid arms: full reach
// The separate arms sit slightly off the torso: pull each shoulder gently towards the middle so arms stay clearly visible from the front
const ARM_TUCK = 0.04;
const ARM_TUCK_BY_ID = Object.freeze({ glorp: 0.04, zibble: 0.04, sprig: 0.03, nyx: 0.03 });
function tuckArms(rig, arms, id) {
  const tuck = ARM_TUCK_BY_ID[id] ?? ARM_TUCK;
  if (!tuck) return;
  rig.updateMatrixWorld(true);
  const middle = rig.getWorldPosition(new THREE.Vector3());
  for (const arm of arms) {
    const at = arm.getWorldPosition(new THREE.Vector3());
    at.x += (middle.x - at.x) * tuck;
    arm.position.copy(arm.parent.worldToLocal(at));
  }
}
// Every mover gets smooth shading and a cohesive matte polish (textured maps soften normals; flat-colour rigs like Sprig/Nyx get smooth shading & balanced roughness)
const SMOOTH = Object.freeze({ nova: 1, cosmo: 1, glorp: 1, zibble: 1, rivet: 1, sprig: 1, nyx: 1 });
const smoothOff = typeof location !== 'undefined' && /[?&]smooth=0/.test(location.search);
function smoothMaterial(m) {
  if (!m?.isMeshStandardMaterial) return;
  m.flatShading = false;
  if (!m.map) { // flat-colour materials (the *_cut caps, Sprig, Nyx): smooth shading & matte finish
    m.roughness = Math.max(m.roughness ?? 0.85, 0.85);
    m.metalness = Math.min(m.metalness ?? 0.04, 0.04);
    m.envMapIntensity = 0.6;
    m.needsUpdate = true;
    return;
  }
  if (m.normalScale) m.normalScale.setScalar(0.18);
  m.roughness = 1; m.metalness = 0.04; m.roughnessMap = null; m.metalnessMap = null; m.aoMap = m.aoMap ? m.aoMap : null; if (m.aoMapIntensity != null) m.aoMapIntensity = 0.5;
  if (m.map) { m.map.anisotropy = 1; m.map.minFilter = THREE.LinearMipmapLinearFilter; m.map.generateMipmaps = true; }
  m.envMapIntensity = 0.6; m.needsUpdate = true;
}
// per-mover size trim (1 = as modelled)
const CLIP_MOVERS = new Set(['cosmo', 'rivet', 'nova']); // rigs that ship their own animation clips and are played through an AnimationMixer
const MODEL_SCALE = Object.freeze({ nyx: 0.828, sprig: 0.9 }); // nyx: 0.92 (earlier -8%) then a further -10%; sprig -10%
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** critically-ish damped spring: eases s.v / s.x towards target (rate in 1/s, stiffness k, damping d), stable for any dt */
function spring(s, target, dt, k = 120, d = 11) {
  const h = Math.min(dt, 1 / 30);
  s.v += ((target - s.x) * k - s.v * d) * h;
  s.x += s.v * h;
  return s.x;
}
const newSpring = () => ({ x: 0, v: 0 });
/** Idle fidgets. A calm standing mover now and then waves, stretches or looks around. kind: 0 none, 1 wave, 2 shrug, 3 look, 4 dance, 5 salute. Never both arms overhead. */
export const FIDGET = { wave: 1, stretch: 2, look: 3, dance: 4, salute: 5 };
export const FIDGET_SECS = { 1: 2.4, 2: 1.8, 3: 3.2, 4: 3.6, 5: 1.6 };
export function nextFidgetKind(rand) { const r = rand(); return r < 0.25 ? FIDGET.wave : r < 0.4 ? FIDGET.stretch : r < 0.6 ? FIDGET.look : r < 0.8 ? FIDGET.dance : FIDGET.salute; }
/** 0..1..0 envelope for an emote that has run u (0..1) of its length: eases in over the first 20%, out over the last 25% */
export const fidgetEnvelope = (u) => { const a = clamp01(u / 0.2), b = clamp01((1 - u) / 0.25), e = Math.min(a, b); return e * e * (3 - 2 * e); };

function loadAsset(id) {
  let asset = assets.get(id);
  if (!asset) {
    asset = {};
    assets.set(id, asset);
    asset.loading = new GLTFLoader().loadAsync(`/models/movers/${id}.glb`).then(({ scene, animations }) => { scene.userData.clips = animations; return (asset.model = scene); })
      .catch(error => { assets.delete(id); throw error; });
  }
  return asset;
}

/** Load every imported mover up front and compile its shaders against the live scene's lights, so a model never
 *  swaps in (and compiles) mid-round. Shader compiles are slow on Windows (ANGLE/Direct3D): that was a random freeze. */
export async function warmImportedMovers(renderer, scene, camera) {
  if (typeof window === 'undefined' || !renderer?.compileAsync) return;
  const models = await Promise.all(Object.keys(IMPORTED_MOVERS).map(id => loadAsset(id).loading.catch(() => null)));
  const group = new THREE.Group();
  for (const model of models) if (model) group.add(clone(model));
  scene.add(group);
  try { await renderer.compileAsync(scene, camera); } catch { /* warming is best effort */ }
  scene.remove(group);
}

export function buildImportedMover(id, fallback) {
  const limbs = IMPORTED_MOVERS[id];
  const body = new THREE.Group();
  body.add(fallback);
  const controls = limbs.map(() => new THREE.Object3D());
  controls[0].userData.arm = -1;
  controls[1].userData.arm = 1;
  body.add(...controls);
  [body.userData.legL, body.userData.legR] = controls.slice(2);

  function install(source) {
    const rig = clone(source);
    rig.updateMatrixWorld(true);
    const joints = limbs.map(name => rig.getObjectByName(name));
    if (joints.some(joint => !joint?.isBone)) throw new Error(`${id} rig is missing a limb joint`);
    const bases = joints.map(joint => joint.parent.getWorldQuaternion(new THREE.Quaternion()));
    const inverse = bases.map(q => q.clone().invert());
    const rest = joints.map(joint => joint.quaternion.clone());
    rig.traverse(node => {
      if (!node.isMesh) return;
      node.castShadow = node.receiveShadow = true; // same sun shadow as the map and the built-in movers
      node.userData.sharedImportedGeometry = true;
      node.material = Array.isArray(node.material) ? node.material.map(material => material.clone()) : node.material.clone();
      if (SMOOTH[id] && !smoothOff) (Array.isArray(node.material) ? node.material : [node.material]).forEach(smoothMaterial);
    });
    capHeight(rig);
    if (!CLIP_MOVERS.has(id)) tuckArms(rig, joints.slice(0, 2), id); // the clip rigs (Cosmo, Rivet, Nova) are skinned in one piece
    if (MODEL_SCALE[id]) rig.scale.multiplyScalar(MODEL_SCALE[id]);
    body.remove(fallback);
    body.add(rig);
    const delta = new THREE.Quaternion();
    const extra = EXTRA_BONES[id];
    const find = (name) => { const bone = name && rig.getObjectByName(name); return bone?.isBone ? { bone, rest: bone.quaternion.clone(), a: newSpring(), b: newSpring() } : null; };
    const sec = extra && {
      head: find(extra.head), pack: find(extra.pack),
      ants: (extra.ants || []).map(find).filter(Boolean), fins: (extra.fins || []).map(find).filter(Boolean),
    };
    const eul = new THREE.Euler(), fq = new THREE.Quaternion();
    const turn = (j, x, y, z) => { eul.set(x, y, z); j.bone.quaternion.copy(j.rest).multiply(fq.setFromEuler(eul)); };
    const reach = SIDE_REACH[id] ?? 1;
    const fid = { kind: 0, t: 0, wait: 3 + Math.random() * 5, prevSpeed: 0, side: 1 };
    /** ctx: { pose, t (seconds + per-mover offset), dt, speed, phase, won, out, lite } */
    // Cosmo and Rivet play the clips baked into their GLBs (README: never mix the mixer with a pose driver), picked from what the mover is doing
    const clips = CLIP_MOVERS.has(id) ? source.userData.clips : null;
    let mixer = null, acts = null, curClip = '';
    if (clips?.length) {
      mixer = new THREE.AnimationMixer(rig);
      acts = {}; for (const c of clips) acts[c.name] = mixer.clipAction(c);
    }
    // What the mover is doing -> which baked clip. one: play once at a fixed length (throw / place), loop: cycle through the walk-style speed scaling
    const MOVING = new Set(['Walk', 'Dash', 'Carry', 'Heavy lift', 'Team lift', 'Dolly push']);
    const duel = { t: 0, flourish: '', fl: 0 };
    const pick = (ctx) => {
      const S = ctx.S;
      if (body.userData.floating) return { name: 'Zero G' };
      if (ctx.out || S?.out) return { name: 'Injured' };
      if (ctx.won) return { name: 'Celebrate' };
      if (S?.throwKind) return S.throwKind === 1 ? { name: 'Throw', once: 0.5 } : { name: 'Place', once: 0.4 };
      if (S?.duel) { // tap battle, with the odd spin kick or aerial flip thrown in
        duel.t += ctx.dt;
        if (duel.fl > 0) { duel.fl -= ctx.dt; return { name: duel.flourish, once: duel.flourish === 'Battle spin kick' ? 0.76 : 0.86 }; }
        if (duel.t > 2.4) { duel.t = 0; duel.flourish = Math.random() < 0.5 ? 'Battle spin kick' : 'Battle aerial flip'; duel.fl = duel.flourish === 'Battle spin kick' ? 0.76 : 0.86; return { name: duel.flourish, once: duel.fl }; }
        return { name: 'Tap battle' };
      }
      if (S?.task) return { name: S.task === 1 ? 'Wrap' : 'Disassemble' };
      if (S?.zeroG) return { name: 'Zero G' };
      if (S?.injured) return { name: 'Injured' };
      if (S?.dolly) return { name: 'Dolly push' };
      if (S?.carry === 2) return { name: 'Team lift' };
      if (S?.carry) return { name: S.heavy > 0.5 ? 'Heavy lift' : 'Carry' };
      const c = ctx.pose;
      if (!S && c && (c.armL < -1 || c.armR < -1 || c.armWork)) return { name: ctx.speed > 0.4 ? 'Carry' : 'Heavy lift' };
      if (ctx.speed > 5.5 || S?.dash) return { name: 'Dash' };
      return { name: ctx.speed > 0.4 ? 'Walk' : 'Idle' };
    };
    body.userData.applyImportedPose = (ctx) => {
      if (mixer) {
        const want = ctx ? pick(ctx) : { name: 'Idle' };
        const act = acts[want.name] || acts.Idle;
        if (want.name !== curClip && act) {
          const prev = acts[curClip];
          act.reset(); act.setLoop(want.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); act.clampWhenFinished = !!want.once; act.play();
          if (prev && prev !== act) act.crossFadeFrom(prev, 0.2, false);
          curClip = want.name;
        }
        const speed = ctx?.speed || 0;
        mixer.timeScale = want.once ? act.getClip().duration / want.once
          : MOVING.has(want.name) ? (speed > 0.3 ? Math.max(0.6, Math.min(1.7, speed / (want.name === 'Dash' ? 6 : 2.5))) : (want.name === 'Walk' || want.name === 'Dash' ? 1 : 0.12))
          : 1;
        mixer.update(ctx?.dt || 0);
        return;
      }
      if (ctx && sec) applySecondary(ctx);
      for (let index = 0; index < joints.length; index++) {
        const rot = controls[index].rotation;
        if (reach !== 1 && index < 2) { eul.set(rot.x, rot.y, rot.z * reach, rot.order); delta.setFromEuler(eul); } else delta.setFromEuler(rot);
        joints[index].quaternion.copy(inverse[index]).multiply(delta).multiply(bases[index]).multiply(rest[index]);
      }
    };
    /** start an idle emote on demand (FIDGET.wave / stretch / look): used by the preview and ready for emote buttons */
    body.userData.playFidget = (kind) => { fid.kind = kind; fid.t = 0; fid.side = Math.random() < 0.5 ? 1 : -1; };
    function applySecondary({ pose: c, t, dt, speed, phase, won, out, lite }) {
      const g = Math.min(speed / 3.5, 1.25), calm = Math.max(0, 1 - speed / 0.6);
      const busy = Math.min(1, Math.abs(c.armL) + Math.abs(c.armR) + c.crouch * 3 + (c.armWork ? 1 : 0) + (out ? 1 : 0));
      const idle = calm * (1 - busy);
      const accel = dt > 0 ? (speed - fid.prevSpeed) / Math.max(dt, 1 / 60) : 0; fid.prevSpeed = speed;
      // idle fidgets: wave / stretch / look around, only when standing about with free hands
      let env = 0;
      if (!lite && !won) {
        if (fid.kind) {
          if (idle < 0.6) fid.kind = 0; // something happened: drop the fidget
          else { fid.t += dt; const u = fid.t / FIDGET_SECS[fid.kind]; if (u >= 1) { fid.kind = 0; fid.wait = 5 + Math.random() * 8; } else env = fidgetEnvelope(u); }
        } else if (idle > 0.95) { fid.wait -= dt; if (fid.wait <= 0) { fid.kind = nextFidgetKind(Math.random); fid.t = 0; fid.side = Math.random() < 0.5 ? 1 : -1; } }
      } else fid.kind = 0;
      if (env > 0 && fid.kind !== FIDGET.look) {
        const ai = fid.side > 0 ? 1 : 0, ctl = controls[ai];
        if (fid.kind === FIDGET.wave) { ctl.rotation.x += (-2.5 - ctl.rotation.x) * env; ctl.rotation.z += ((ai ? 0.45 : -0.45) + Math.sin(t * 11) * 0.38 * (ai ? 1 : -1) - ctl.rotation.z) * env; }
        else if (fid.kind === FIDGET.salute) { ctl.rotation.x += (-2.0 - ctl.rotation.x) * env; ctl.rotation.z += ((ai ? -0.5 : 0.5) - ctl.rotation.z) * env; }
        else for (const k of [0, 1]) { // shrug: both arms a little out and low. dance: the arms take turns pumping.
          const dance = fid.kind === FIDGET.dance, x = dance ? -0.7 + Math.sin(t * 8 + k * Math.PI) * 0.8 : -0.35, z = (k ? 1 : -1) * (dance ? 0.35 : 0.75);
          controls[k].rotation.x += (x - controls[k].rotation.x) * env; controls[k].rotation.z += (z - controls[k].rotation.z) * env;
        }
      }
      const stretch = fid.kind === FIDGET.stretch ? env : 0, look = fid.kind === FIDGET.look ? env : 0, wave = fid.kind === FIDGET.wave ? env : 0, dance = fid.kind === FIDGET.dance ? env : 0;
      const bounce = Math.abs(Math.sin(phase)) * g;
      if (sec.head) {
        const lolling = out ? 1 : 0;
        const yaw = (Math.sin(t * 0.43) * 0.12 + Math.sin(t * 1.1 + 1) * 0.05) * idle + look * Math.sin(t * 1.9) * 0.55 + wave * fid.side * -0.25 + dance * Math.sin(t * 4) * 0.35;
        const pitch = -c.lean * 0.45 + Math.sin(phase * 2) * 0.035 * g + stretch * -0.3 + lolling * 0.4 + (won ? Math.sin(t * 8) * 0.12 : 0) + Math.sin(t * 1.3) * 0.02 * idle;
        const roll = -Math.sin(phase) * 0.05 * g + look * Math.sin(t * 1.9 + 1) * 0.1 + lolling * Math.sin(t * 1.7) * 0.18;
        turn(sec.head, pitch, yaw, roll);
      }
      for (let i = 0; i < sec.ants.length; i++) {
        const j = sec.ants[i], side = sec.ants.length > 1 ? (i ? 1 : -1) : 0, off = i * 1.7;
        const px = spring(j.a, -accel * 0.045 - c.lean * 0.7 + bounce * -0.22 + Math.sin(t * 1.6 + off) * 0.07 * (0.3 + idle) + (won ? Math.sin(t * 9 + off) * 0.3 : 0), dt, 90, 7);
        const pz = spring(j.b, side * (0.1 + 0.18 * g) + Math.sin(phase) * 0.14 * g + Math.cos(t * 1.3 + off) * 0.06 * idle, dt, 90, 7);
        turn(j, px, 0, pz);
      }
      for (let i = 0; i < sec.fins.length; i++) { // fins: slow breathing flutter when still, a quick flap when moving
        const j = sec.fins[i], side = i ? -1 : 1, hz = 3 + g * 7;
        turn(j, 0, side * (0.1 + Math.sin(t * hz + i) * (0.1 + 0.2 * g) + (won ? Math.sin(t * 12) * 0.2 : 0)), 0);
      }
      if (sec.pack) { // the backpack sloshes behind the body: swings back when you accelerate, bounces on each footfall
        const px = spring(sec.pack.a, accel * 0.05 + c.lean * 0.9 + c.crouch * 0.5 + bounce * 0.1, dt, 70, 6);
        const pz = spring(sec.pack.b, Math.sin(phase) * 0.06 * g, dt, 70, 6);
        turn(sec.pack, px, 0, pz);
      }
    }
  }

  if (typeof window !== 'undefined') {
    const asset = loadAsset(id);
    if (asset.model) install(asset.model);
    else body.userData.whenReady = asset.loading.then(install).catch(error => console.warn(`Could not load ${id}`, error));
  }
  return body;
}
