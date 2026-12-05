// The custom mover: an astronaut-sized voxel body assembled from the loadout in shared/custom.js (parts per slot + 5 colour regions).
// It follows the same RIG CONTRACT as the classic movers (see voxel.js): root.userData.body, arms (userData.arm = ±1, origin at the shoulder),
// hip-pivoted legs (body.userData.legL / legR). Everything static (head, hat, face, back item, torso) is merged into ONE mesh; each arm and
// each leg is one more, so a custom mover is 5 meshes + the blob shadow, whatever parts are on it (headphones included).
import * as THREE from 'three';
import { Vox, Batch, MOVER_HOOKS, makeMover as makeVoxMover } from './voxel.js';
import { U as CREW_U, SKEL } from './crew.js';
import { SLOTS, PARTS, REGIONS, defaultLoadout, sanitizeLoadout, decodeLoadout, encodeLoadout } from '../../shared/custom.js';

const U = CREW_U; // the crew's shared skeleton (crew.js): same voxel size, hips, shoulders, neck and head rows as every other mover
const shade = (hex, k) => { const c = new THREE.Color(hex); c.multiplyScalar(k); return c.getHex(); };
const CREAM = 0xf5f0e3, DARK = 0x252826, METAL = 0x9aa0a6, GOLD = 0xf4b400, EYE = 0x1b1b3a, SOLE = 0x3a3f4c, GLASS = 0xbfe3ff;

/** recolour only voxels that already exist (so overlays hug the head's rounded shape) */
const paint = (v, i0, i1, j0, j1, k0, k1, c) => { for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) for (let k = k0; k < k1; k++) if (v.m.has(i + ',' + j + ',' + k)) v.set(i, j, k, c); };
const F = (v, i0, i1, j0, j1, k0, k1, c, test = null) => v.fill(i0, i1, j0, j1, k0, k1, c, test);

// ---------- body kits: torso, arms and legs per body part ----------
// An arm is 6 voxels from the shoulder down: rows[0] is the top. A leg is 5 voxels from the foot up: boots, then the trousers.
function kitOf(id, c) {
  const { suit, trim, skin } = c;
  const k = { torso: null, arm: [suit, suit, suit, suit, trim, trim], leg: [SOLE, trim, suit, suit, suit], foot: 1, plateLegs: false };
  switch (id) {
    case 'overalls':
      k.arm = [CREAM, CREAM, CREAM, CREAM, skin, skin]; k.leg = [SOLE, trim, suit, suit, suit];
      k.torso = (v) => {
        F(v, -4, 4, 5, 11, -2, 2, CREAM); F(v, -4, 4, 5, 8, -2, 2, suit);                      // shirt, trousers up to the waist
        F(v, -3, 3, 8, 10, 2, 3, suit); F(v, -3, -1, 10, 11, -2, 3, suit); F(v, 1, 3, 10, 11, -2, 3, suit); // bib + straps over the shoulders
        F(v, -3, 3, 8, 10, -3, -2, suit);
        v.set(-3, 9, 3, GOLD); v.set(2, 9, 3, GOLD); F(v, -1, 1, 8, 9, 3, 4, shade(suit, 0.8)); // buttons, pocket
      }; break;
    case 'vest': {
      const tee = shade(trim, 0.85);
      k.arm = [tee, tee, skin, skin, skin, skin]; k.leg = [SOLE, trim, shade(trim, 0.8), shade(trim, 0.8), shade(trim, 0.8)];
      k.torso = (v) => {
        F(v, -4, 4, 5, 11, -2, 2, tee); F(v, -4, 4, 6, 11, -2, 2, suit);                      // hi-vis vest over a tee
        F(v, -4, -3, 6, 10, -2, 2, tee); F(v, 3, 4, 6, 10, -2, 2, tee);                         // open sides
        for (const j of [7, 9]) { F(v, -3, 3, j, j + 1, 2, 3, CREAM); F(v, -3, 3, j, j + 1, -3, -2, CREAM); }  // reflective bands front + back
        F(v, -4, 4, 5, 6, -2, 2, shade(trim, 0.9));
      }; break;
    }
    case 'robot': {
      const joint = 0x4a4f5e;
      k.arm = [suit, suit, joint, suit, suit, trim]; k.leg = [trim, trim, suit, joint, suit]; k.foot = 2;
      k.torso = (v) => {
        F(v, -4, 4, 5, 11, -2, 2, suit); F(v, -4, 4, 5, 6, -2, 2, joint); F(v, -4, 4, 10, 11, -2, 2, shade(suit, 0.8));
        F(v, -3, 3, 7, 10, 2, 3, METAL); v.set(-2, 8, 3, 0xe63946); v.set(-1, 8, 3, 0x39ff88); v.set(0, 8, 3, 0x3a86ff); v.set(1, 9, 3, GOLD); // chest plate + lights
        for (const [i, j] of [[-4, 6], [3, 6], [-4, 10], [3, 10]]) { v.set(i, j, 2, METAL); v.set(i, j, -3, METAL); }       // rivets
        F(v, -3, 3, 5, 11, -3, -2, shade(suit, 0.9));
        F(v, -2, 2, 11, 12, -1, 1, joint);                                                      // neck bolt
      }; break;
    }
    case 'coat':
      k.arm = [suit, suit, suit, suit, trim, skin]; k.leg = [SOLE, shade(trim, 0.7), shade(trim, 0.7), shade(trim, 0.7), shade(trim, 0.7)];
      k.torso = (v) => {
        F(v, -4, 4, 2, 11, -2, 2, suit);                                                         // long coat: body and skirt in one
        F(v, -5, 5, 2, 5, -3, 3, suit); F(v, -5, 5, 2, 3, -3, 3, trim);       // flared hem
        F(v, -4, -2, 7, 11, 2, 3, trim); F(v, 2, 4, 7, 11, 2, 3, trim);                          // lapels
        F(v, -1, 1, 3, 11, 2, 3, shade(suit, 0.75));                                             // front seam
        v.set(-2, 7, 3, GOLD); v.set(1, 7, 3, GOLD); v.set(-2, 5, 3, GOLD); v.set(1, 5, 3, GOLD);
        F(v, -4, 4, 10, 11, -3, 3, trim);                                                        // standing collar
      }; break;
    case 'hoodie':
      k.arm = [suit, suit, suit, suit, trim, skin]; k.leg = [CREAM, CREAM, shade(trim, 0.9), shade(trim, 0.9), shade(trim, 0.9)];
      k.torso = (v) => {
        F(v, -4, 4, 5, 11, -2, 2, suit); F(v, -4, 4, 5, 6, -2, 2, trim);
        F(v, -3, 3, 6, 8, 2, 3, shade(suit, 0.8));                                               // kangaroo pocket
        F(v, -3, 3, 10, 13, -4, -2, shade(suit, 0.9));                                           // hood bundled behind the neck
        F(v, -4, 4, 10, 11, -3, 3, shade(suit, 0.9));                                            // hood collar
        F(v, -1, 0, 7, 11, 3, 4, trim); F(v, 1, 2, 7, 11, 3, 4, trim); v.set(-1, 7, 3, CREAM); v.set(1, 7, 3, CREAM); // drawstrings
      }; break;
    default: // 'suit': the space suit
      k.arm = [suit, suit, suit, suit, suit, trim]; k.leg = [SOLE, trim, suit, suit, shade(suit, 0.85)];
      k.torso = (v) => {
        F(v, -4, 4, 5, 11, -2, 2, suit); F(v, -4, 4, 5, 6, -2, 2, trim);
        F(v, -2, 2, 7, 10, 2, 3, shade(suit, 0.8)); v.set(-2, 8, 2, 0xe63946); v.set(-1, 8, 2, 0x3a86ff); v.set(0, 8, 2, GOLD); v.set(1, 9, 2, 0x2ec4b6);
        F(v, -4, 4, 10, 11, -2, 2, trim);                                                        // neck ring
      };
  }
  return k;
}

// ---------- head (skin) and face slot ----------
function head(v, c) {
  for (let i = -5; i < 5; i++) for (let j = 11; j < 20; j++) for (let k = -5; k < 5; k++) {
    const ei = i === -5 || i === 4, ek = k === -5 || k === 4, top = j === 19, bot = j === 11;
    if ((ei && ek) || ((top || bot) && (ei || ek))) continue;
    v.set(i, j, k, bot ? shade(c.skin, 0.82) : c.skin);
  }
}
const eyes = (v, c, col = EYE) => { for (const i of [-3, 1]) { F(v, i, i + 2, 14, 16, 4, 5, col); v.set(i, 15, 4, 0xffffff); } F(v, -2, 2, 12, 13, 4, 5, shade(c.skin, 0.55)); v.set(-3, 13, 4, shade(c.skin, 0.55)); v.set(2, 13, 4, shade(c.skin, 0.55)); F(v, -1, 1, 13, 14, 5, 6, shade(c.skin, 0.9)); sym2(v, 5, 6, 13, 16, -1, 1, shade(c.skin, 0.9)); };
const sym2 = (v, i0, i1, j0, j1, k0, k1, c) => { F(v, i0, i1, j0, j1, k0, k1, c); F(v, -i1, -i0, j0, j1, k0, k1, c); };

const FACES = {
  scanner: (v, c) => {
    eyes(v, c);
    F(v, 1, 5, 14, 17, 5, 6, DARK);
    F(v, 2, 4, 15, 17, 6, 7, 0x67e3d5);
    F(v, 4, 6, 16, 17, -1, 5, METAL);
    v.set(5, 17, 0, 0xf4b400);
  },
  plain: (v, c) => eyes(v, c),
  visor: (v, c) => { eyes(v, c); F(v, -4, 4, 13, 19, 5, 6, 0xe0a526); F(v, -5, 5, 12, 13, 5, 6, 0x9aa3b5); F(v, -5, 5, 19, 20, 5, 6, 0x9aa3b5); v.set(-3, 17, 5, 0xfff3b0); v.set(-2, 17, 5, 0xfff3b0); v.set(-3, 16, 5, 0xfff3b0); },
  shades: (v, c) => { eyes(v, c); F(v, -5, 5, 14, 17, 5, 6, 0x15151c); F(v, -1, 1, 16, 17, 5, 6, 0x15151c); F(v, -5, 5, 16, 17, -5, 5, 0x15151c); v.set(-4, 16, 5, 0x6a6a8a); v.set(2, 16, 5, 0x6a6a8a); },
  goggles: (v, c) => { eyes(v, c); F(v, -5, 5, 15, 17, -5, 5, 0x6b4a2b); for (const i of [-4, 0]) { F(v, i - 0, i + 4, 14, 18, 5, 6, 0xb0b8c8); F(v, i + 1, i + 3, 15, 17, 5, 6, 0x2ec4b6); } v.set(-3, 16, 5, 0xffffff); v.set(1, 16, 5, 0xffffff); },
  pilot: (v, c) => { eyes(v, c); F(v, -5, 5, 13, 18, 5, 6, 0x3a86ff); F(v, -5, 5, 18, 19, 5, 6, 0xb0b8c8); F(v, -5, 5, 12, 13, 5, 6, 0xb0b8c8); F(v, -5, 5, 13, 18, -5, 5, 0xb0b8c8, (x, y, z) => Math.abs(x) > 4.4 * U); v.set(-3, 17, 5, 0xbfe3ff); v.set(-2, 17, 5, 0xbfe3ff); v.set(-4, 16, 5, 0xbfe3ff); },
  beard: (v, c) => { eyes(v, c); F(v, -5, 5, 10, 15, 4, 6, 0xe8e4dc); F(v, -4, 4, 8, 10, 4, 6, 0xe8e4dc); F(v, -3, 3, 7, 8, 4, 6, 0xdcd6cc); F(v, -3, 3, 15, 16, 5, 6, 0xe8e4dc); F(v, -5, 5, 11, 15, -5, 5, 0xe8e4dc, (x, y, z) => Math.abs(x) > 4.4 * U); F(v, -1, 1, 13, 14, 6, 7, shade(c.skin, 0.55)); },
  mask: (v, c) => { eyes(v, c); paint(v, -5, 5, 14, 18, -5, 5, 0x252826); F(v, -5, 5, 14, 18, 5, 6, 0x252826); F(v, -3, -1, 15, 17, 5, 6, 0xffffff); F(v, 1, 3, 15, 17, 5, 6, 0xffffff); v.set(-2, 16, 5, EYE); v.set(1, 16, 5, EYE); },
  eyes: (v, c) => { for (const s of [-1, 1]) { const i = s < 0 ? -4 : 1; F(v, i, i + 3, 19, 22, 0, 3, 0xffffff); F(v, i + 1, i + 2, 20, 21, 3, 4, EYE); F(v, i + 1, i + 2, 19, 21, 1, 2, c.skin); } F(v, -2, 2, 12, 13, 4, 5, shade(c.skin, 0.55)); },
};

// ---------- hats ----------
const HATS = {
  hardhat: (v, c) => {
    v.ell(0, 20 * U, 0, 6.5 * U, 3.5 * U, 6 * U, c.hat);
    F(v, -6, 6, 19, 20, -6, 7, shade(c.hat, 0.8));
    F(v, -1, 1, 22, 24, -4, 4, c.trim);
  },
  halo: (v, c) => {
    v.ring(0, 24 * U, 0, 6.6 * U, 1 * U, c.hat);
    F(v, -1, 1, 20, 24, -6, -4, METAL);
    v.set(0, 25, 6, 0xffdb94);
  },
  none: () => {},
  cap: (v, c) => { F(v, -5, 5, 20, 22, -5, 5, c.hat); F(v, -5, 5, 19, 20, -5, 5, c.hat); F(v, -4, 4, 22, 23, -4, 4, c.hat); F(v, -4, 4, 20, 21, 5, 8, shade(c.hat, 0.8)); F(v, -1, 1, 23, 24, -1, 1, c.trim); },
  bubble: (v, c) => { // a hollow glass dome drawn as a lattice of ribs on a collar ring
    const t = new Vox(U); t.ell(0, 15.5 * U, 0, 7 * U, 8.5 * U, 7 * U, GLASS);
    for (const [key, col] of t.m) { const [i, j, k] = key.split(',').map(Number), x = (i + 0.5) * U, y = (j + 0.5) * U - 15.5 * U, z = (k + 0.5) * U, d = (x / (7 * U)) ** 2 + (y / (8.5 * U)) ** 2 + (z / (7 * U)) ** 2; if (d >= 0.7 && ((i % 4 === 0) + (j % 4 === 0) + (k % 4 === 0) >= 2)) v.set(i, j, k, col); }
    F(v, -7, 7, 10, 11, -7, 7, 0xdde3ee, (x, y, z) => Math.hypot(x, z) > 5.4 * U && Math.hypot(x, z) < 6.9 * U); F(v, -1, 1, 24, 26, -1, 1, c.hat); },
  antenna: (v, c) => { F(v, -1, 1, 20, 25, -1, 1, METAL); F(v, -2, 2, 25, 28, -2, 2, c.hat); F(v, -1, 1, 28, 29, -1, 1, 0xffffff); F(v, -3, 3, 19, 20, -3, 3, METAL); },
  mohawk: (v, c) => { for (let k = -5; k < 5; k++) { const h = 2 + Math.round(2.5 * Math.sin(((k + 5) / 9) * Math.PI)) ; F(v, -1, 1, 20, 20 + h, k, k + 1, (k & 1) ? c.hat : shade(c.hat, 0.85)); } },
  sunhat: (v, c) => { v.ell(0, 20.5 * U, 0, 10 * U, 0.7 * U, 10 * U, c.hat); F(v, -5, 5, 20, 24, -5, 5, c.hat, (x, y, z) => Math.hypot(x, z) < 5.6 * U); F(v, -5, 5, 20, 22, -6, 6, c.trim, (x, y, z) => Math.hypot(x, z) > 4.6 * U && Math.hypot(x, z) < 5.6 * U && y < 22 * U); F(v, -5, 5, 22, 23, -5, 5, shade(c.hat, 0.85), (x, y, z) => Math.hypot(x, z) < 4.6 * U); },
  hood: (v, c) => { F(v, -7, 6, 11, 23, -7, -5, c.hat); F(v, -7, -6, 11, 22, -5, 4, c.hat); F(v, 5, 6, 11, 22, -5, 4, c.hat); F(v, -7, 6, 20, 23, -7, 5, c.hat); F(v, -6, 5, 20, 21, 4, 6, shade(c.hat, 0.8)); paint(v, -7, 6, 22, 23, -7, 5, shade(c.hat, 1.05)); F(v, -6, -5, 11, 21, 4, 5, shade(c.hat, 0.85)); F(v, 4, 5, 11, 21, 4, 5, shade(c.hat, 0.85)); },
  captain: (v, c) => { F(v, -6, 6, 20, 22, -6, 6, c.hat); F(v, -5, 5, 22, 24, -5, 5, c.hat); F(v, -6, 6, 20, 21, -6, 6, c.trim); F(v, -5, 5, 20, 21, 5, 9, 0x1b1b24); F(v, -1, 1, 21, 23, 6, 7, GOLD); F(v, -6, 6, 24, 25, -6, 6, shade(c.hat, 1.1), (x, y, z) => Math.abs(x) < 6 * U); },
  beret: (v, c) => { v.ell(-1 * U, 21 * U, -0.5 * U, 7 * U, 1.6 * U, 6.5 * U, c.hat); F(v, -5, 4, 19, 20, -5, 5, shade(c.hat, 0.85)); F(v, -1, 1, 22, 24, -1, 1, shade(c.hat, 0.7)); },
  headband: (v, c) => { paint(v, -5, 5, 17, 19, -5, 5, c.hat); F(v, -1, 2, 17, 19, -7, -5, c.hat); F(v, 0, 1, 14, 17, -7, -6, c.hat); F(v, 2, 3, 15, 18, -7, -6, c.hat); F(v, -1, 1, 17, 18, 5, 6, c.trim); v.set(0, 18, 5, GOLD); },
  phones: (v, c) => { F(v, -7, -5, 14, 19, -3, 3, c.hat); F(v, 5, 7, 14, 19, -3, 3, c.hat); F(v, -7, -6, 15, 18, -2, 2, shade(c.hat, 0.7)); F(v, 6, 7, 15, 18, -2, 2, shade(c.hat, 0.7)); F(v, -6, -5, 19, 22, -1, 1, c.hat); F(v, 5, 6, 19, 22, -1, 1, c.hat); F(v, -6, 6, 22, 23, -1, 1, c.hat); v.set(-7, 18, 0, c.trim); v.set(6, 18, 0, c.trim); },
  ponytail: (v, c) => { F(v, -5, 5, 19, 21, -5, 5, c.hat, (x, y, z) => Math.hypot(x / 1.05, z) < 5.3 * U); F(v, -5, 5, 17, 19, -6, -3, c.hat); F(v, -4, 4, 18, 20, 4, 6, c.hat); F(v, -1, 2, 16, 20, -8, -6, c.trim); F(v, -2, 2, 11, 16, -8, -5, c.hat); F(v, -1, 1, 9, 11, -8, -6, shade(c.hat, 0.9)); },
};

// ---------- back slot ----------
const BACKS = {
  toolcase: (v, c) => {
    F(v, -4, 4, 5, 10, -6, -2, c.pack);
    F(v, -4, 4, 8, 9, -7, -6, c.trim);
    F(v, -2, 2, 10, 11, -5, -3, METAL);
    for (const x of [-3, 2]) v.set(x, 8, -7, GOLD);
  },
  beacon: (v, c) => {
    F(v, -3, 3, 5, 10, -5, -2, c.pack);
    F(v, -2, 2, 7, 9, -6, -5, 0x75c4dc);
    F(v, 1, 2, 10, 15, -5, -4, METAL);
    F(v, 0, 3, 15, 16, -6, -3, 0xffa960);
  },
  none: () => {},
  pack: (v, c) => { F(v, -3, 3, 5, 11, -5, -2, c.pack); F(v, -3, 3, 8, 9, -5, -2, c.trim); F(v, -2, 2, 5, 8, -6, -5, shade(c.pack, 0.85)); F(v, -3, -2, 6, 11, 2, 3, c.trim); F(v, 2, 3, 6, 11, 2, 3, c.trim); },
  jet: (v, c) => { for (const s of [-1, 1]) { v.cyl(s * 2.4 * U, 8.5 * U, -4 * U, 1.9 * U, 9 * U, c.pack); v.cyl(s * 2.4 * U, 13.4 * U, -4 * U, 1.5 * U, 1.2 * U, c.trim); F(v, s < 0 ? -4 : 1, s < 0 ? -1 : 4, 3, 4, -6, -3, 0xe63946); F(v, s < 0 ? -3 : 2, s < 0 ? -2 : 3, 1, 3, -5, -4, 0xffd166); } F(v, -2, 2, 6, 10, -6, -5, c.trim); },
  tank: (v, c) => { v.cyl(0, 8.5 * U, -4.2 * U, 2.6 * U, 10 * U, c.pack); v.cyl(0, 13.8 * U, -4.2 * U, 1.4 * U, 1.4 * U, METAL); F(v, -3, 3, 6, 7, -7, -2, c.trim, (x, y, z) => Math.hypot(x, z + 4.2 * U) < 2.9 * U); F(v, -1, 1, 14, 15, -6, -4, 0xe63946); F(v, -3, -2, 8, 11, 2, 3, METAL); F(v, 2, 3, 8, 11, 2, 3, METAL); },
  strap: (v, c) => { for (let t = 0; t < 7; t++) { const j = 10 - t; for (const [i, kk] of [[-3 + t, 2], [2 - t, 2], [-3 + t, -3], [2 - t, -3]]) F(v, i, i + 2, j, j + 1, kk, kk + 1, c.pack); } F(v, -4, 4, 5, 7, -3, 3, c.pack); F(v, -1, 1, 5, 7, 3, 4, GOLD); F(v, -1, 1, 8, 9, 3, 4, GOLD); },
  cape: (v, c) => { F(v, -5, 5, 1, 11, -3, -2, c.pack); F(v, -5, 5, 1, 4, -4, -3, c.pack); F(v, -6, 6, 0, 2, -4, -3, shade(c.pack, 0.8)); F(v, -5, 5, 10, 11, -3, 3, c.trim); F(v, -5, -4, 9, 11, 2, 3, GOLD); F(v, 4, 5, 9, 11, 2, 3, GOLD); },
  bolts: (v, c) => { F(v, -3, 3, 6, 11, -5, -2, c.pack); F(v, -3, 3, 6, 7, -5, -2, shade(c.pack, 0.75)); for (const [i, j] of [[-2, 7], [1, 7], [-2, 10], [1, 10]]) F(v, i, i + 1, j, j + 1, -6, -5, GOLD); F(v, -5, 5, 8, 9, -4, -3, METAL); F(v, -6, -5, 7, 10, -5, -2, GOLD); F(v, 5, 6, 7, 10, -5, -2, GOLD); F(v, -1, 1, 11, 14, -4, -3, METAL); v.set(-1, 14, -4, 0xe63946); },
  map: (v, c) => { v.cyl(0, 10 * U, -4 * U, 1.7 * U, 14 * U, 0xe8d6a8, 'x'); F(v, -8, -7, 9, 11, -5, -3, c.pack); F(v, 7, 8, 9, 11, -5, -3, c.pack); F(v, -1, 1, 8, 12, -6, -2, c.pack); for (const i of [-5, -2, 1, 4]) { v.set(i, 11, -5, 0xe63946); } v.set(-4, 10, -6, 0x3a86ff); F(v, -3, -2, 5, 9, -3, -2, c.trim); F(v, 2, 3, 5, 9, -3, -2, c.trim); },
  hauler: (v, c) => { for (const i of [-3, 1]) { F(v, i, i + 2, 5, 11, 2, 3, c.pack); F(v, i, i + 2, 5, 11, -3, -2, c.pack); } F(v, -3, 3, 8, 9, 3, 4, c.pack); F(v, -1, 1, 8, 9, 4, 5, GOLD); F(v, -4, 4, 5, 6, -3, 3, shade(c.pack, 0.8)); v.cyl(0, 8 * U, -4.5 * U, 3 * U, 2 * U, c.trim, 'z'); v.cyl(0, 8 * U, -4.5 * U, 1.2 * U, 2.2 * U, DARK, 'z'); F(v, -1, 1, 11, 13, -3, -2, METAL); },
};

// ---------- assembly ----------
const geoCache = new Map(); // encoded loadout -> geometries (colours are baked in as vertex colours), shared by every mover wearing it
const CACHE_MAX = 40;
const geom = (v) => v.into(new Batch()).geometry();
function build(l) {
  const c = l.colors, kit = kitOf(l.body, c), v = new Vox(U);
  F(v, -2, 2, 11, 12, -2, 2, shade(c.skin, 0.78));                                   // neck (a kit may cover it: robot bolt)
  kit.torso(v);
  // head, face and hat are drawn one row low (head rows 11-19) and lifted onto the neck (rows 12-20, the shared SKEL head rows)
  const hv = new Vox(U); head(hv, c);
  (FACES[l.face] || FACES.plain)(hv, c);
  (HATS[l.hat] || HATS.none)(hv, c);
  const lift = SKEL.head0 - 11;
  for (const [key, col] of hv.m) { const [i, j, k] = key.split(',').map(Number); v.set(i, j + lift, k, col); }
  (BACKS[l.back] || BACKS.none)(v, c);
  const arm = new Vox(U); kit.arm.forEach((col, r) => F(arm, -1, 1, -1 - r, -r, -1, 2, col));
  const legs = [[-4, -1], [1, 4]].map(([a, b]) => { // shoes stick out a voxel at the toe, as on the crew
    const lv = new Vox(U), L = kit.leg;
    F(lv, a, b, 0, 1, -2, 3, L[0]); F(lv, a, b, 1, 2, -2, 3, L[1]); F(lv, a, b, 2, 5, -1, 2, L[2]);
    F(lv, a, b, 3, 4, -1, 2, L[3]); F(lv, a, b, 4, 5, -1, 2, L[4]);
    if (kit.foot > 1) F(lv, a, b, 0, 2, 3, 4, L[1]);
    return lv;
  });
  return { body: geom(v), arm: geom(arm), legs: legs.map(geom) };
}
function geometries(l) {
  const key = encodeLoadout(l);
  let g = geoCache.get(key);
  if (g) { geoCache.delete(key); geoCache.set(key, g); return g; }
  g = build(l); geoCache.set(key, g);
  if (geoCache.size > CACHE_MAX) { const [k0, old] = geoCache.entries().next().value; geoCache.delete(k0); old.body.dispose(); old.arm.dispose(); old.legs.forEach(x => x.dispose()); }
  return g;
}
const mesh = (g, material) => { const m = new THREE.Mesh(g, material); m.castShadow = true; m.receiveShadow = true; return m; };

/** the body Group (rig contract) for a loadout object or encoded string; material is the mover's own copy of the voxel material */
export function buildCustomBody(loadout, material) {
  const l = typeof loadout === 'string' ? decodeLoadout(loadout, null) : loadout || defaultLoadout();
  const safe = sanitizeLoadout({ ...l, colors: l.colors }, { games: 1e9, wins: 1e9, loaded: 1e9 }); // clean ids/colours (unlocks were checked by the server)
  const G = geometries(safe), g = new THREE.Group();
  g.add(mesh(G.body, material));
  for (const s of [-1, 1]) { const a = mesh(G.arm, material); a.position.set(s * 5 * U, 11 * U, 0); a.userData.arm = s; g.add(a); }
  [-1, 1].forEach((s, n) => {
    const leg = new THREE.Group(), hx = (s < 0 ? -2.5 : 2.5) * U, hy = 5 * U, m = mesh(G.legs[n], material);
    m.position.set(-hx, -hy, 0); leg.add(m); leg.position.set(hx, hy, 0); leg.userData.leg = s; g.add(leg);
    g.userData[s < 0 ? 'legL' : 'legR'] = leg;
  });
  g.userData.rig = { id: 'custom', human: true, helmet: false, head0: SKEL.head0 * U, head1: SKEL.head1 * U, height: SKEL.head1 * U };
  return g;
}
MOVER_HOOKS.custom = buildCustomBody;

/** a whole mover (root group with blob shadow), like makeMover('nova') */
export const makeCustomMover = (loadout) => makeVoxMover('custom', null, loadout);
export { PARTS, SLOTS, REGIONS };
