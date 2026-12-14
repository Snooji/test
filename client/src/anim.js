// Mover animation maths, kept free of three.js so it can be unit tested. A mover is described by a small "state"
// (speed, what it holds, what it is doing); targetPose() turns that into target numbers for the body and arms, smoothPose()
// eases the current pose towards them (so every transition is damped, never snapped) and the scene applies the result.
// Everything here writes into objects the caller owns: nothing is allocated per frame.

export const SPEED = 5;           // m/s, the server's walking speed (a carried load is slower)
export const STEP = Math.PI;      // one footfall = half a gait cycle

/** every field a pose has (smoothPose walks this list) */
export const POSE_KEYS = ['lean', 'roll', 'twist', 'crouch', 'armL', 'armR', 'armZL', 'armZR', 'armSwing', 'armWork', 'workHz', 'workL', 'workR',
  'bobAmp', 'rollStep', 'limp', 'wob', 'breath', 'legSwing', 'legSpread', 'legPlant'];

export const newPose = () => { const p = {}; for (const k of POSE_KEYS) p[k] = 0; return p; };
/** the input to targetPose; reuse one object per mover and overwrite the fields each frame */
export const newState = () => ({ speed: 0, carry: 0, heavy: 0, side: 0, loadMode: false, dolly: false, task: 0, duel: false, injured: false, dash: false,
  energy: 1, out: false, zeroG: false, throwKind: 0, throwU: 0, calm: false, lite: false });

export const TASK_KINDS = { wrap: 1, disassemble: 2 };   // anything else a mover is busy with counts as 3
export const taskCode = (kind) => (kind ? TASK_KINDS[kind] || 3 : 0);
export const THROW_SECS = 0.5, PLACE_SECS = 0.4;

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/** how far a step reaches (metres per footfall): long when dashing, short and plodding when hurt or loaded */
export function stepLength(s) {
  if (s.dash) return 2.3;
  if (s.injured) return 0.95;
  if (s.dolly) return 1.2;
  if (s.carry) return 1.35 - 0.3 * s.heavy;
  return 1.45;
}

/** gait phase speed in radians/s: cadence follows how fast the mover is really going, so feet never skate */
export function cadence(speed, stepLen = 1.45) {
  if (speed < 0.15) return 0;
  return Math.max(4, Math.PI * speed / stepLen);
}
/** phase advance (wrapped to 0..2π so it stays precise over a long round) */
export function advancePhase(phase, speed, dt, stepLen) {
  const p = phase + cadence(speed, stepLen) * dt;
  return p > 6.283185307179586 ? p % 6.283185307179586 : p;
}

/** how strongly the gait shows (0 standing, 1 a normal walk, more when running) */
export const gaitAmount = (speed) => clamp(speed / 3.5, 0, 1.25);

/** Fill T (a pose) with the target pose for state S. Angles in radians; lean is a forward pitch, crouch 0..0.4 squashes the body. */
export function targetPose(T, S) {
  for (const k of POSE_KEYS) T[k] = 0;
  if (S.out) return T;                                            // knocked out / voted out keep their own look
  const g = gaitAmount(S.speed), k = S.calm ? 0.4 : 1;
  const tired = S.energy < 0.35 ? (0.35 - S.energy) / 0.35 : 0;   // running on empty
  // plain walking / standing: forward lean grows with speed, arms counter-swing, a step-synced bob and waddle
  T.lean = 0.03 + 0.10 * g;
  T.armSwing = 0.8 * g; T.armZL = -0.05; T.armZR = 0.05;
  T.bobAmp = 0.14 * g * k; T.rollStep = 0.05 * g * k; T.twist = 0.12 * g * k;
  T.breath = 1;
  T.legSwing = 0.95 * g; T.legSpread = 0.04; T.legPlant = 0.08 * (1 - Math.min(g, 1)); // stride angle grows with speed; a small staggered stance when idle
  if (S.zeroG) { T.legSwing = 0; T.legPlant = 0; T.legSpread = 0.12; }
  if (S.zeroG) { T.armZL = -0.55; T.armZR = 0.55; T.armSwing = 0; T.lean = 0; T.bobAmp = 0; T.rollStep = 0; T.twist = 0; return T; }
  if (S.dash) { T.legSwing = 1.28 * g; T.lean = 0.5; T.armSwing = 1.15; T.bobAmp = 0.21 * k; T.rollStep = 0.03; T.twist = 0.18 * k; T.armL = T.armR = 0.15; }
  if (S.injured) { // hunched and limping, one hand to the ribs
    T.lean = 0.24; T.crouch = 0.07; T.armSwing *= 0.35; T.limp = 1; T.legSwing *= 0.6; T.rollStep = 0.09 * g * k; T.armL = -0.75; T.armZL = -0.1; T.bobAmp *= 0.7;
  }
  if (S.carry === 1) { // one-person lift: arms out in front under the load, leaned back when it is heavy
    const h = S.heavy;
    T.legSwing *= 1 - 0.45 * h; T.legSpread = 0.04 * (1 - h); T.legPlant *= 1 - h; // heavy: feet kept together, short shuffle
    T.armL = T.armR = -1.3 - 0.12 * h; T.armZL = 0.1; T.armZR = -0.1; T.armSwing = 0.06 * g;
    T.lean = 0.04 - 0.22 * h + 0.04 * g; T.crouch = 0.04 + 0.1 * h;
    T.bobAmp = (0.04 + 0.05 * h) * g * k; T.rollStep = (0.04 + 0.07 * h) * g * k; T.twist = 0.05 * g * k;
  } else if (S.carry === 2) { // two-person lift: the load hangs between the carriers, at their side; arm on that side reaches out to it
    const side = clamp(S.side, -1, 1), a = Math.abs(side);
    T.armL = T.armR = -0.35; T.armSwing = 0.05 * g;
    T.armZL = -0.12 - (side < 0 ? 0.9 * a : 0); T.armZR = 0.12 + (side > 0 ? 0.9 * a : 0);
    if (side < 0) T.armL = -0.6; else if (side > 0) T.armR = -0.6;
    T.lean = 0.0 - 0.1 * S.heavy; T.crouch = 0.06 + 0.1 * S.heavy; T.bobAmp = (0.05 + 0.05 * S.heavy) * g * k; T.rollStep = 0.07 * g * k; T.twist = 0.03 * g * k;
  }
  if (S.dolly) { T.legSwing *= 0.55; T.legSpread = 0.02; T.armL = T.armR = -1.3; T.armZL = -0.14; T.armZR = 0.14; T.armSwing = 0.03 * g; T.lean = 0.2 + 0.06 * g; T.crouch = 0.05; T.bobAmp = 0.05 * g * k; T.rollStep = 0.03 * g * k; T.twist = 0.02; }
  if (S.loadMode && S.carry) { T.legSwing = 0; T.legPlant = 0; T.legSpread = 0.2; T.crouch = 0.22; T.lean = 0.16; T.armL = T.armR = -1.15; T.armZL = 0.08; T.armZR = -0.08; T.armSwing = 0; T.bobAmp = 0; T.rollStep = 0; T.twist = 0; }
  if (S.task) { // kneeling at the work with busy hands
    T.legSwing = 0; T.legPlant = 0; T.legSpread = 0.24;
    T.crouch = 0.34; T.lean = 0.5; T.armL = T.armR = -1.0; T.armSwing = 0; T.bobAmp = 0; T.rollStep = 0; T.twist = 0; T.armZL = -0.12; T.armZR = 0.12;
    if (S.task === 1) { T.armWork = 0.5 * k; T.workHz = 13; T.workL = 1; T.workR = -1; }                    // wrapping: both hands rubbing the pad round
    else if (S.task === 2) { T.armWork = 0.75 * k; T.workHz = 7; T.workR = 1; T.workL = 0.12; T.armL = -0.8; } // disassembling: one hand cranks, the other braces
    else { T.armWork = 0.3 * k; T.workHz = 5; T.workL = 1; T.workR = 0.6; }                                   // looking it over: slow pats
  }
  if (S.duel) { // tap battle: a hard tug, feet planted
    T.legSwing = 0; T.legPlant = 0; T.legSpread = 0.22; T.crouch = 0.14; T.lean = 0.36; T.armL = T.armR = -1.25; T.armWork = 0.45 * k; T.workHz = 11; T.workL = 1; T.workR = 1; T.wob = 0.06 * k;
    T.armSwing = 0; T.bobAmp = 0; T.rollStep = 0; T.twist = 0; T.armZL = 0.05; T.armZR = -0.05;
  }
  if (S.throwKind === 1) { // dropping a load into the truck: wind up (arms back and up, body back), then throw it away from the body
    const u = clamp(S.throwU, 0, 1);
    if (u < 0.3) { T.armL = T.armR = -3.05; T.lean = -0.28; T.crouch = 0.1; }
    else { T.armL = T.armR = -0.7; T.lean = 0.46; T.crouch = -0.03; }
    T.armSwing = 0; T.bobAmp = 0; T.rollStep = 0; T.twist = 0; T.legSwing = 0; T.legSpread = 0.14;
  } else if (S.throwKind === 2) {
    T.legSwing = 0; T.legPlant = 0; T.legSpread = 0.2; // setting a load down: a squat and the arms lowered
    T.crouch = 0.27; T.lean = 0.3; T.armL = T.armR = -0.8; T.armSwing = 0; T.bobAmp = 0; T.rollStep = 0; T.twist = 0;
  }
  if (tired > 0 && (S.carry || S.dolly)) { T.wob = Math.max(T.wob, 0.1 * tired * k); T.crouch += 0.06 * tired; T.lean += 0.04 * tired; } // legs going: wobbling under the load
  return T;
}

/** Ease cur towards tgt (frame-rate independent). Rate is 1/seconds: ~10 is smooth, ~25 is snappy. */
export function smoothPose(cur, tgt, dt, rate) {
  const a = 1 - Math.exp(-rate * dt);
  for (let i = 0; i < POSE_KEYS.length; i++) { const k = POSE_KEYS[i]; cur[k] += (tgt[k] - cur[k]) * a; }
  return cur;
}

/** the footfall bob: lowest as a foot lands (phase 0, π), highest mid-stride; a limp makes one side land harder */
export function stepBob(phase, amp, limp = 0) {
  const s = Math.sin(phase);
  return Math.abs(s) * amp * (s > 0 ? 1 : 1 - 0.55 * limp);
}
/** arm rotation about the shoulder: base angle plus the counter-swing (the left arm swings with the right leg) and any busy hand work */
export function armAngle(pose, side, phase, workPhase) {
  const base = side < 0 ? pose.armL : pose.armR;
  const swing = Math.sin(phase + (side < 0 ? 0 : Math.PI)) * pose.armSwing;
  const w = side < 0 ? pose.workL : pose.workR;
  return base + swing + (pose.armWork ? Math.sin(workPhase + (w < 0 ? Math.PI : 0)) * pose.armWork * Math.abs(w) : 0);
}

/** leg rotation about the hip (x axis, negative = forward like the arms). Legs swing opposite to each other and to the same-side arm;
 *  a limp shortens the left stride and drags that foot back; legPlant is the static staggered stance used when idle. side: -1 left, +1 right. */
export function legAngle(pose, side, phase) {
  const stride = Math.sin(phase) - 0.12 * Math.sin(phase * 3); // lingers subtly near peak extension so strides read clearly
  const sw = (side < 0 ? -1 : 1) * stride * pose.legSwing;
  return side < 0 ? sw * (1 - 0.65 * pose.limp) + 0.12 * pose.limp - pose.legPlant : sw + pose.legPlant;
}
/** subtle vertical stride lift as a foot swings forward (reads clearly from overhead and over-the-shoulder cameras) */
export function legLift(pose, side, phase) {
  const forward = (side < 0 ? 1 : -1) * Math.sin(phase);
  if (forward <= 0 || pose.legSwing <= 0) return 0;
  const dampLimp = side < 0 ? 1 - 0.6 * pose.limp : 1;
  return forward * Math.min(0.14, pose.legSwing * 0.1) * dampLimp;
}
/** leg rotation about the front-back axis: the stance width (feet apart, outwards) */
export const legSplay = (pose, side) => (side < 0 ? -pose.legSpread : pose.legSpread);

/** A freshly loaded piece drops in from 3 m above its cell. Once the truck is closing (shutter down, roof on) it must
 *  already be seated: freezing the drop mid-air left the last box floating on top of the truck. Returns the new y. */
export function dropInY(y, dropTo, dt, driving) {
  return driving ? dropTo : Math.max(dropTo, y - dt * 14);
}
