// The crew: every built-in mover's voxel body, all on ONE shared skeleton so a crowd reads as one family.
//
// SKELETON (voxel rows on a 1/14 m grid, the custom mover uses the same one):
//   feet y = 0 … hips at row 5 … torso rows 5-10 (belt on row 5) … neck row 11 … head rows 12-20 … skull top at row 21 (1.5 m).
//   Arms hang from the shoulder (row 11) just outside the torso; legs pivot at the hips (row 5), 3 voxels wide with a 2-voxel gap.
//   Every human head is the same 10 × 9 × 10 bevelled block, so head height / body height = 9 / 21 for all of them (HEAD_RATIO).
//   Helmets (astronauts), the frog, the robot and the two classic aliens are styled freely but stay on this skeleton and scale.
// Each body follows the RIG CONTRACT in voxel.js: one merged mesh for torso + head + hair + hat + back item, one mesh per arm (both
// share one geometry), one Group per leg, plus an optional glow mesh: at most 6 draw calls per mover.
// The `suit` argument (Locker suit colour) recolours each character's main clothing region (c.suit).
import * as THREE from 'three';
import { Vox, Batch } from './voxel.js';

export const U = 1 / 14;
export const SKEL = { hip: 5, shoulder: 11, head0: 12, head1: 21 };
export const HEAD_RATIO = (SKEL.head1 - SKEL.head0) / SKEL.head1;

export const shade = (hex, k) => { const c = new THREE.Color(hex); c.multiplyScalar(k); return c.getHex(); };
export const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
const EYE = 0x1b1b3a, WHITE = 0xffffff, GOLD = 0xf4b400, SOLE = 0x2b2d36, METAL = 0x9aa0a6, BLUSH = 0xf29a9a;

// ---------- index-space voxel pen: box(v, i0,i1, j0,j1, k0,k1, colour, mode, test) ----------
// mode 0 = set, 1 = paint (recolour existing voxels only), 2 = add (only where empty), 3 = erase. colour may be (i,j,k) => hex.
export function box(v, i0, i1, j0, j1, k0, k1, c, mode = 0, test = null) {
  for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) for (let k = k0; k < k1; k++) {
    if (test && !test(i, j, k)) continue;
    const key = i + ',' + j + ',' + k, has = v.m.has(key);
    if (mode === 3) { v.m.delete(key); continue; }
    if ((mode === 1 && !has) || (mode === 2 && has)) continue;
    v.m.set(key, typeof c === 'function' ? c(i, j, k) : c);
  }
  return v;
}
/** the same box on both sides of x = 0 (i0..i1 and its mirror) */
const sym = (v, i0, i1, j0, j1, k0, k1, c, mode = 0, test = null) => { box(v, i0, i1, j0, j1, k0, k1, c, mode, test); return box(v, -i1, -i0, j0, j1, k0, k1, c, mode, test); };
const dot = (v, i, j, k, c) => v.m.set(i + ',' + j + ',' + k, c);

// ---------- head ----------
/** the standard head: 10 wide × 9 tall × 10 deep, bevelled edges, a shaded jaw row; ears at the sides */
export function skull(v, skin, { ears = true, j0 = SKEL.head0 } = {}) {
  const j1 = j0 + 9;
  box(v, -5, 5, j0, j1, -5, 5, (i, j) => (j === j0 ? shade(skin, 0.86) : skin), 0, (i, j, k) => {
    const ei = i === -5 || i === 4, ek = k === -5 || k === 4;
    return !((ei && ek) || ((j === j1 - 1 || j === j0) && (ei || ek)));
  });
  if (ears) sym(v, 5, 6, j0 + 2, j0 + 5, -1, 1, shade(skin, 0.9));
  return v;
}
/** eyes, brows, nose, mouth, cheeks on the front face (k = 4) */
function face(v, c, o = {}) {
  const M = c.mouthCol ?? shade(c.skin, 0.5), eyes = o.eyes ?? 'dot';
  if (eyes !== 'none') {
    for (const i of [-3, 1]) { box(v, i, i + 2, 15, 17, 4, 5, c.eye ?? EYE); dot(v, i, 16, 4, WHITE); }
    if (eyes === 'lash') { dot(v, -4, 17, 4, EYE); dot(v, 3, 17, 4, EYE); }
    if (eyes === 'happy') { for (const i of [-3, 1]) { box(v, i, i + 2, 15, 16, 4, 5, c.skin); } }
  }
  if (c.brow != null) {
    if (o.angry) { dot(v, -4, 18, 4, c.brow); dot(v, -3, 18, 4, c.brow); dot(v, -2, 17, 4, c.brow); dot(v, 3, 18, 4, c.brow); dot(v, 2, 18, 4, c.brow); dot(v, 1, 17, 4, c.brow); }
    else { box(v, -3, -1, 18, 19, 4, 5, c.brow); box(v, 1, 3, 18, 19, 4, 5, c.brow); }
  }
  if (o.nose !== false) box(v, -1, 1, 14, 15, 5, 6, shade(c.skin, 0.9));
  const mouth = o.mouth ?? 'smile';
  if (mouth === 'smile') { box(v, -2, 2, 13, 14, 4, 5, M); dot(v, -3, 14, 4, M); dot(v, 2, 14, 4, M); }
  else if (mouth === 'grin') { box(v, -2, 2, 13, 14, 4, 5, WHITE); box(v, -2, 2, 12, 13, 4, 5, M); dot(v, -3, 14, 4, M); dot(v, 2, 14, 4, M); dot(v, -3, 13, 4, M); dot(v, 2, 13, 4, M); }
  else if (mouth === 'flat') box(v, -2, 2, 13, 14, 4, 5, M);
  else if (mouth === 'smirk') { box(v, -1, 2, 13, 14, 4, 5, M); dot(v, 2, 14, 4, M); }
  else if (mouth === 'lips') { box(v, -2, 2, 13, 14, 4, 5, c.lips ?? 0xd63a4a); }
  if (o.cheeks) { dot(v, -4, 14, 4, o.cheeks === true ? BLUSH : o.cheeks); dot(v, 3, 14, 4, o.cheeks === true ? BLUSH : o.cheeks); }
}
// ---------- hair: painted onto the skull, plus an outer layer for depth ----------
const HAIR = {
  short(v, h) {
    box(v, -5, 5, 19, 21, -5, 4, h, 1); box(v, -5, 5, 20, 21, 4, 5, h, 1);           // top + fringe line
    box(v, -5, 5, 14, 21, -5, -3, h, 1);                                             // back
    sym(v, 4, 5, 16, 21, -5, 2, h, 1);                                               // sides above the ears
    box(v, -4, 4, 21, 22, -4, 4, h);                                                 // volume on top
  },
  swept(v, h) { // short, spiky, swept back (sprinter)
    HAIR.short(v, h);
    for (const [i, k, n] of [[-3, -1, 1], [0, 0, 1], [2, -2, 1], [-1, -3, 2], [1, -4, 1], [-3, -4, 1]]) box(v, i, i + 2, 22, 22 + n, k, k + 2, h);
    box(v, -3, 3, 19, 21, -6, -5, h);
  },
  spiky(v, h) {
    HAIR.short(v, h);
    for (const [i, k] of [[-4, 1], [-1, 2], [2, 1], [-3, -2], [1, -2], [-1, -4]]) box(v, i, i + 2, 22, 23, k, k + 2, h);
    dot(v, -4, 19, 4, h); dot(v, 3, 19, 4, h); dot(v, -1, 19, 4, h);
  },
  long(v, h) {
    HAIR.short(v, h);
    box(v, -5, -1, 19, 20, 4, 5, h, 1);                                              // side-swept fringe
    box(v, -6, -5, 10, 21, -5, 3, h); box(v, 5, 6, 10, 21, -5, 3, h);                // falls past the shoulders at the sides
    box(v, -5, 5, 9, 21, -6, -5, h);                                                 // and down the back
    box(v, -5, 5, 9, 10, -6, -5, shade(h, 0.85));
  },
  bob(v, h) {
    HAIR.short(v, h);
    box(v, -5, 5, 19, 21, 4, 5, h, 1);                                               // straight bangs
    box(v, -6, -5, 13, 21, -5, 3, h); box(v, 5, 6, 13, 21, -5, 3, h);
    box(v, -5, 5, 13, 21, -6, -5, h); box(v, -6, 6, 13, 14, -6, 3, shade(h, 0.85), 1);
  },
  afro(v, h) {
    const col = (i, j, k) => (((i + j + k) & 1) ? shade(h, 0.82) : h);
    box(v, -6, 6, 17, 25, -7, 5, col, 0, (i, j, k) => ((i + 0.5) / 6.2) ** 2 + ((j + 0.5 - 20.5) / 4.2) ** 2 + ((k + 1.3) / 6.2) ** 2 <= 1 && (j >= 20 || k <= -3 || i <= -6 || i >= 5));
    box(v, -5, 5, 15, 20, -5, -3, col, 1); sym(v, 4, 5, 17, 20, -5, 2, h, 1);
    box(v, -5, 5, 20, 21, 4, 5, h, 1);
  },
  mohawk(v, h, c) {
    const stub = mix(c.skin, h, 0.3);
    box(v, -5, 5, 18, 21, -5, 4, stub, 1); box(v, -5, 5, 16, 21, -5, -4, stub, 1); sym(v, 4, 5, 17, 21, -5, 2, stub, 1);
    for (let k = -6; k < 5; k++) { const n = 1 + Math.round(3 * Math.sin(((k + 6.5) / 11) * Math.PI)); box(v, -1, 1, 20, 21 + n, k, k + 1, (k & 1) ? h : shade(h, 0.8), k < -5 || k > 3 ? 2 : 0); }
  },
  bald(v, h) { box(v, -5, 5, 15, 18, -5, -3, h, 1); sym(v, 4, 5, 15, 18, -5, 1, h, 1); },
  none() {},
};

// ---------- body parts ----------
/** torso box with rounded shoulders, a belt row and a neck */
function torso(v, c, W, shirt, belt) {
  box(v, -W, W, 5, 11, -2, 2, shirt);
  sym(v, W - 1, W, 10, 11, -2, 2, 0, 3, (i, j, k) => k === -2 || k === 1);
  if (belt != null) box(v, -W, W, 5, 6, -2, 2, belt);
  box(v, -2, 2, 11, 12, -2, 2, shade(c.skin, 0.78));
}
const buckle = (v, c = GOLD) => box(v, -1, 1, 5, 6, 2, 3, c);
/** front pocket / patch protruding one voxel at the front (k = 2) */
const patch = (v, i0, i1, j0, j1, c) => box(v, i0, i1, j0, j1, 2, 3, c);
/** an arm: rows top → bottom (6 rows, the last is the hand), 2 wide × 3 deep */
function armVox(rows, extra) {
  const a = new Vox(U);
  rows.forEach((col, r) => box(a, -1, 1, -1 - r, -r, -1, 2, col));
  extra?.(a);
  return a;
}
/** a leg on side s (-1 left / +1 right): o = { pants, cuff, shoe, sole, top (shoe top colour), boot, shorts (skin rows), sock } */
function legVox(s, o) {
  const a = s < 0 ? -4 : 1, b = a + 3, v = new Vox(U);
  box(v, a, b, 0, 1, -2, 3, o.sole ?? SOLE);
  box(v, a, b, 1, 2, -2, 3, o.shoe);
  if (o.lace) box(v, a + 1, a + 2, 1, 2, 1, 3, o.lace);
  box(v, a, b, 2, 5, -1, 2, o.pants);
  if (o.boot) box(v, a, b, 2, 3, -1, 2, o.boot);
  if (o.sock) box(v, a, b, 2, 3, -1, 2, o.sock);
  if (o.shorts) box(v, a, b, o.sock ? 3 : 2, 4, -1, 2, o.shorts);
  if (o.cuff) box(v, a, b, 2, 3, -1, 2, o.cuff);
  if (o.stripe) box(v, s < 0 ? a : b - 1, s < 0 ? a + 1 : b, 2, 5, -1, 2, o.stripe);
  o.extra?.(v, a, b);
  return v;
}

/** a standard human: skull + ears + face + hair, then the character draws the rest */
function head(v, c, o = {}) {
  skull(v, c.skin, { ears: o.ears !== false });
  face(v, c, o);
  (HAIR[o.hair ?? 'short'])(v, c.hair, c);
}

// ---------- the characters ----------
// Each: { human, c (default colours, c.suit = the suit region), W (half torso width), body(v, c, W), arm(c) → rows, leg(c) → leg options,
//         armExtra?, glow?(gv, c), armY?, legX? }. Humans use head() so their heads are identical in size.
export const CREW = {
  // ---- classic astronauts: big bevelled helmet (styled, same skeleton) ----
  nova: astronaut(0xff8a3d, 0x1d2b6b),
  cosmo: astronaut(0x2ec4b6, 0xe0a526),
  glorp: {
    c: { suit: 0x7bd84a, belt: 0xff8a3d },
    body(v, c) {
      const g = c.suit, dk = shade(g, 0.78);
      box(v, -6, 6, 3, 19, -5, 5, (i, j, k) => (((i * 7 + j * 3 + k * 5) % 11 === 0) ? dk : g), 0, (i, j, k) => ((i + 0.5) / 6.3) ** 2 + ((j + 0.5 - 11) / 8.4) ** 2 + ((k + 0.5) / 5.4) ** 2 <= 1);
      box(v, -6, 6, 6, 8, -6, 6, c.belt, 1);                                     // tool belt (paints the blob's waist)
      box(v, -2, 0, 6, 8, 5, 6, GOLD); box(v, 2, 4, 6, 7, 4, 6, 0x8a5a2b);          // buckle + pouch
      box(v, -4, 4, 11, 18, 3, 5, WHITE, 0, (i, j) => ((i + 0.5) / 4) ** 2 + ((j + 0.5 - 14.5) / 3.6) ** 2 <= 1); // the one big eye
      box(v, -2, 2, 13, 17, 5, 6, 0x2a7de1); box(v, -1, 1, 14, 16, 6, 7, EYE); dot(v, -2, 16, 5, WHITE);
      box(v, -4, 4, 18, 19, 3, 5, dk);                                                 // brow ridge
      box(v, -3, 3, 9, 10, 4, 6, 0x2b5a14); dot(v, -4, 10, 4, 0x2b5a14); dot(v, 3, 10, 4, 0x2b5a14); // grin
      sym(v, 2, 3, 19, 24, 0, 1, shade(g, 0.7));                                      // antenna stalks
    },
    glow(gv) { sym(gv, 2, 4, 24, 26, -1, 1, 0xc6ff8f); },
    // four arms: an upper and a lower arm hang from each shoulder pivot
    arm: (c) => [c.suit, c.suit, c.suit, c.suit, shade(c.suit, 0.8), shade(c.suit, 0.8)],
    armExtra: (a, c) => { box(a, -1, 1, -9, -4, -2, 0, shade(c.suit, 0.9)); box(a, -1, 1, -10, -9, -2, 0, shade(c.suit, 0.72)); },
    armX: 6.5, armY: 13,
    leg: (c) => ({ pants: shade(c.suit, 0.72), shoe: c.belt, sole: shade(c.belt, 0.6) }),
  },
  zibble: {
    c: { suit: 0xa66cff, body: 0x7d45d9, gold: 0xffd166 },
    body(v, c) {
      const p = c.suit, b = c.body;
      box(v, -4, 4, 5, 11, -2, 2, b); sym(v, 3, 4, 10, 11, -2, 2, 0, 3, (i, j, k) => k === -2 || k === 1);
      patch(v, -3, 3, 7, 9, c.gold); box(v, -2, 2, 8, 9, 2, 3, shade(c.gold, 0.7)); // chest panel
      box(v, -4, 4, 5, 6, -2, 2, shade(b, 0.7));
      box(v, -6, 6, 11, 22, -5, 5, p, 0, (i, j, k) => ((i + 0.5) / 6.4) ** 2 + ((j + 0.5 - 16.2) / 5.4) ** 2 + ((k + 0.5) / 5.4) ** 2 <= 1);
      for (const [i, j] of [[-4, 16], [-1, 18], [2, 16]]) { box(v, i, i + 2, j, j + 2, 4, 6, WHITE); box(v, i, i + 2, j, j + 1, 5, 6, EYE); dot(v, i, j + 1, 5, WHITE); }
      box(v, -2, 2, 13, 14, 4, 6, shade(p, 0.45), 1); box(v, -2, 2, 13, 14, 5, 6, shade(p, 0.45)); dot(v, -3, 14, 5, shade(p, 0.45)); dot(v, 2, 14, 5, shade(p, 0.45));
      sym(v, 2, 3, 21, 25, 0, 1, b); sym(v, 3, 4, 24, 26, 0, 1, b);
    },
    glow(gv, c) { sym(gv, 3, 5, 26, 28, -1, 1, c.gold); },
    arm: (c) => [c.suit, c.suit, c.suit, c.suit, c.body, c.body],
    leg: (c) => ({ pants: shade(c.body, 0.8), shoe: c.gold, sole: shade(c.gold, 0.6) }),
  },

  // ---- the voxel crew ----
  c04: { // Atlas, heavy lifter: broad, striped tee, lifting belt, wrist wraps
    human: true, W: 5, c: { suit: 0xff8a3d, skin: 0x7a4e34, hair: 0x1e1a18, brow: 0x1e1a18 },
    body(v, c, W) {
      head(v, c, { hair: 'afro', mouth: 'grin' });
      const st = mix(c.suit, WHITE, 0.55);
      torso(v, c, W, (i, j) => (j === 7 || j === 9 ? st : c.suit), null);
      box(v, -W, W, 5, 7, -2, 2, 0x6b3d1f); box(v, -W, W, 5, 7, 2, 3, 0x6b3d1f, 0, (i) => Math.abs(i + 0.5) < 2.5); // wide lifting belt
      box(v, -1, 1, 5, 7, 3, 4, GOLD);
      box(v, -2, 2, 11, 12, -3, 2, shade(c.suit, 0.8)); box(v, -1, 1, 11, 12, 1, 2, shade(c.skin, 0.78)); // collar
    },
    arm: (c) => [c.suit, mix(c.suit, WHITE, 0.55), c.skin, c.skin, 0xf1ece2, c.skin],
    leg: () => ({ pants: 0x3d5a8a, cuff: 0x2f4870, shoe: 0x3a3a3a, lace: 0xdddddd }),
  },
  c03: { // Vega, navigator: purple hair, pink jacket over a white tee, compass badge, map tube on the back
    human: true, c: { suit: 0xe85d8a, skin: 0xf2c7a5, hair: 0x7b3fc4, brow: 0x5a2c94 },
    body(v, c, W) {
      head(v, c, { hair: 'long', eyes: 'lash', cheeks: true, ears: false });
      torso(v, c, W, c.suit, 0x3d4f7a);
      box(v, -1, 1, 6, 11, 1, 2, 0xf4f1ea); box(v, -2, 2, 11, 12, -2, -1, c.suit);           // open front, tee underneath
      patch(v, 2, 4, 8, 10, GOLD); dot(v, 2, 9, 3, 0x2a7de1);                               // compass badge
      buckle(v, 0xc9ccd6);
      box(v, -5, 5, 8, 10, -4, -2, 0xe8d6a8, 0, (i, j) => true); box(v, -5, -4, 8, 10, -4, -2, 0xb04a2a); box(v, 4, 5, 8, 10, -4, -2, 0xb04a2a); // map tube
      for (let t = 0; t < 5; t++) dot(v, 2 - t, 10 - t, 2, 0x5a3b26);                       // tube strap across the chest
    },
    arm: (c) => [c.suit, c.suit, c.suit, c.suit, shade(c.suit, 0.8), c.skin],
    leg: () => ({ pants: 0x456b9c, cuff: 0x34557f, shoe: 0xf4f1ea, lace: 0xe85d8a, sole: 0x8a8f99 }),
  },
  c01: { // Kroak, frog alien: wide head, bulging eyes on top, orange jumpsuit, webbed feet
    c: { suit: 0xf07a2a, skin: 0x6fae3c, mouth: 0x8e3b6e },
    body(v, c, W) {
      const sk = c.skin, dk = shade(sk, 0.78);
      box(v, -6, 6, 12, 19, -5, 5, (i, j, k) => (j === 12 ? shade(sk, 0.85) : ((i * 5 + k * 3 + j) % 9 === 0 ? dk : sk)), 0, (i, j, k) => !((i === -6 || i === 5) && (k === -5 || k === 4)) && !(j === 18 && (i === -6 || i === 5 || k === -5 || k === 4)));
      for (const s of [-1, 1]) { const i0 = s < 0 ? -6 : 2; box(v, i0, i0 + 4, 18, 22, -1, 3, sk); box(v, i0, i0 + 4, 19, 22, 3, 4, WHITE); box(v, i0 + 1, i0 + 3, 19, 21, 4, 5, EYE); dot(v, i0 + 1, 20, 4, WHITE); box(v, i0, i0 + 4, 21, 22, 3, 4, dk); }
      box(v, -5, 5, 13, 15, 4, 5, c.mouth); box(v, -4, 4, 14, 15, 4, 5, shade(c.mouth, 0.6)); box(v, -4, 4, 13, 14, 5, 6, 0xd07aa8); // wide mouth + tongue tip
      sym(v, 1, 2, 16, 17, 4, 5, shade(sk, 0.55));
      torso(v, c, W, c.suit, 0x6b6f7a); buckle(v, 0xc9ccd6);
      box(v, -1, 1, 6, 11, 2, 3, shade(c.suit, 0.7)); dot(v, 0, 10, 3, 0xc9ccd6);                     // zip
      patch(v, -4, -2, 8, 10, 0xf4f1ea); dot(v, -4, 9, 3, 0x2a7de1);                                    // name patch
      box(v, -3, 3, 11, 12, -3, 2, shade(c.suit, 0.82));
    },
    arm: (c) => [c.suit, c.suit, c.suit, c.suit, shade(c.suit, 0.75), c.skin],
    armExtra: (a, c) => box(a, -1, 1, -7, -6, 1, 3, c.skin),
    leg: (c) => ({ pants: c.suit, cuff: shade(c.suit, 0.75), shoe: c.skin, sole: shade(c.skin, 0.7), extra: (v, a, b) => box(v, a - 0, b, 0, 1, 3, 4, shade(c.skin, 0.85)) }),
  },
  c00: { // Halley, courier: long black hair, shades, black jacket, white shirt + red tie, messenger bag
    human: true, c: { suit: 0x2a2a35, skin: 0xf0c8a8, hair: 0x1c1c22, brow: 0x1c1c22 },
    body(v, c, W) {
      head(v, c, { hair: 'long', mouth: 'smirk', ears: false });
      box(v, -5, 5, 15, 17, 5, 6, 0x111116); box(v, -1, 1, 16, 17, 5, 6, 0x111116); box(v, -4, -2, 16, 17, 5, 6, 0x5a6a8a); box(v, 1, 3, 16, 17, 5, 6, 0x5a6a8a); // shades
      sym(v, 5, 6, 16, 17, -3, 5, 0x111116, 2);
      torso(v, c, W, c.suit, 0x16161c);
      box(v, -1, 1, 6, 11, 1, 2, 0xf4f4f4); box(v, -1, 1, 6, 10, 2, 3, 0xd62839); box(v, -2, 2, 10, 11, 2, 3, 0xf4f4f4, 0, (i) => i !== -1 && i !== 0); // shirt + tie
      sym(v, 1, 2, 9, 11, 2, 3, shade(c.suit, 1.4));                                                       // lapels
      for (let t = 0; t < 6; t++) { dot(v, -3 + t, 10 - t, 2, 0x7a4a24); dot(v, -3 + t, 10 - t, -3, 0x7a4a24); } // bag strap, front and back
      box(v, 4, 6, 4, 8, -2, 2, 0x8a5a2b); box(v, 4, 6, 7, 8, -2, 2, 0x6b3d1f); dot(v, 5, 6, 2, GOLD);       // messenger bag at the hip
    },
    arm: (c) => [c.suit, c.suit, c.suit, c.suit, 0xf4f4f4, c.skin],
    leg: () => ({ pants: 0x1d1d24, shoe: 0x111111, sole: 0xeeeeee }),
  },
  c02: { // Rex Ryder, bruiser: mohawk, black tee with a skull, studded wristbands, ripped jeans, boots
    human: true, c: { suit: 0x26262b, skin: 0xc98d6a, hair: 0x161616, brow: 0x161616 },
    body(v, c, W) {
      head(v, c, { hair: 'mohawk', mouth: 'flat', angry: true });
      box(v, -4, 4, 12, 13, 4, 5, mix(c.skin, 0x161616, 0.25), 1);                                          // stubble
      dot(v, 5, 15, 0, GOLD); dot(v, -6, 15, 0, GOLD);                                                       // earrings
      torso(v, c, W, c.suit, 0x3a2a22); buckle(v, 0xc9ccd6);
      box(v, -2, 2, 7, 10, 1, 2, 0xf2f2f2); box(v, -2, 0, 8, 9, 1, 2, 0x26262b); box(v, 0, 2, 8, 9, 1, 2, 0x26262b); box(v, -1, 1, 7, 8, 1, 2, 0x26262b, 0, (i) => i === 0); // skull print
      box(v, -1, 1, 11, 12, 1, 2, shade(c.skin, 0.78));
    },
    arm: (c) => [c.suit, c.skin, c.skin, c.skin, 0x111111, c.skin],
    armExtra: (a) => { dot(a, -1, -5, 2, 0xc9ccd6); dot(a, 0, -5, 2, 0xc9ccd6); },
    leg: (c) => ({ pants: 0x4a6a92, shoe: 0x1a1a1a, boot: 0x1a1a1a, extra: (v, a) => dot(v, a + 1, 3, 1, 0xdfe6ef) }),
  },
  v08: { // Tycho, long-hauler: trucker cap, navy coveralls, name patch, moustache, work boots
    human: true, c: { suit: 0x1f3a73, skin: 0xe3a87a, hair: 0x5a3a22, brow: 0x4a2e1a },
    body(v, c, W) {
      head(v, c, { hair: 'short' });
      box(v, -3, 3, 14, 15, 5, 6, c.hair); box(v, -2, 2, 13, 14, 4, 5, shade(c.skin, 0.5));             // moustache over a mouth
      truckerCap(v, c.suit, 0xa9b0bd);
      torso(v, c, W, c.suit, 0x16223f); buckle(v, 0xc9ccd6);
      patch(v, -3, 0, 8, 10, 0xf2f2f2); box(v, -3, 0, 9, 10, 2, 3, 0xd62839);                               // name patch with a red stripe
      patch(v, 1, 3, 7, 9, shade(c.suit, 0.8));                                                               // chest pocket
      box(v, -1, 1, 6, 11, 1, 2, shade(c.suit, 0.75));                                                        // zip
      box(v, -3, 3, 11, 12, -3, 2, c.suit); box(v, -1, 1, 11, 12, 1, 2, shade(c.skin, 0.78));                  // collar
    },
    arm: (c) => [c.suit, c.suit, c.suit, shade(c.suit, 0.8), c.skin, c.skin],
    leg: (c) => ({ pants: c.suit, shoe: 0x6b3d1f, boot: 0x6b3d1f, lace: 0xc79a5a }),
  },
  v20: { // Stella, packer: brown bob, teal tee, blue overalls, tape roll on the hip
    human: true, c: { suit: 0x2f6fd6, skin: 0xf5c9a6, hair: 0x6a3b1c, brow: 0x5a2f14, tee: 0x2ec4b6 },
    body(v, c, W) {
      head(v, c, { hair: 'bob', eyes: 'lash', cheeks: true, ears: false });
      torso(v, c, W, c.tee, null);
      box(v, -W, W, 5, 8, -2, 2, c.suit); box(v, -3, 3, 8, 10, 1, 2, c.suit); box(v, -3, 3, 8, 10, -2, -1, c.suit); // overalls + bib
      sym(v, 1, 3, 10, 11, -2, 2, c.suit);                                                                    // straps
      dot(v, -3, 9, 2, GOLD); dot(v, 2, 9, 2, GOLD); patch(v, -1, 1, 8, 9, shade(c.suit, 0.8));
      box(v, 4, 6, 5, 7, -1, 1, 0xd9b77a); box(v, 4, 6, 5, 7, 1, 2, 0xb8945a);                                   // packing tape roll
    },
    arm: (c) => [c.tee, c.tee, c.skin, c.skin, c.skin, c.skin],
    leg: (c) => ({ pants: c.suit, cuff: shade(c.suit, 0.8), shoe: 0x7a4a24, lace: 0xe8d6a8 }),
  },
  v21: { // Sunny Dunes, scout: straw sun hat, red shirt + neckerchief, khaki shorts, badge sash
    human: true, c: { suit: 0xc9302c, skin: 0xe8b48a, hair: 0x3a2618, brow: 0x3a2618 },
    body(v, c, W) {
      head(v, c, { hair: 'short', cheeks: 0xe59078 });
      sunHat(v, 0xd9c27a, c.suit);
      torso(v, c, W, c.suit, 0x6b4a2b); buckle(v);
      box(v, -2, 2, 9, 11, 2, 3, 0xffd166); dot(v, -1, 8, 2, 0xffd166); dot(v, 0, 8, 2, 0xffd166);            // neckerchief
      sym(v, 2, 4, 7, 9, 2, 3, shade(c.suit, 0.8)); dot(v, -3, 8, 3, 0x39a04a); dot(v, 3, 8, 3, GOLD);        // pockets + badges
      box(v, -2, 2, 11, 12, -3, 2, 0xffd166); box(v, -1, 1, 11, 12, 1, 2, shade(c.skin, 0.78));
      box(v, -3, 3, 5, 11, -5, -2, 0x8a7a4a); box(v, -3, 3, 9, 10, -5, -2, 0x6b5c32);                           // small khaki pack
    },
    arm: (c) => [c.suit, c.suit, shade(c.suit, 0.8), c.skin, c.skin, c.skin],
    leg: () => ({ pants: 0xb59a63, shorts: 0xe8b48a, sock: 0xf4f1ea, shoe: 0x6b3d1f, lace: 0xc79a5a }),
  },
  v10: { // Juno, rookie: spiky black hair, red headband, bright tee with a trainee badge, blue shorts
    human: true, c: { suit: 0x3a86ff, skin: 0xf0c09a, hair: 0x1a1a1a, brow: 0x1a1a1a },
    body(v, c, W) {
      head(v, c, { hair: 'spiky', mouth: 'grin', cheeks: true });
      box(v, -5, 5, 18, 19, -5, 5, 0xe63946, 1); box(v, -1, 1, 17, 19, -7, -5, 0xe63946); dot(v, 0, 16, -7, 0xe63946); dot(v, -1, 15, -7, 0xe63946); // headband + tails
      torso(v, c, W, c.suit, 0x1d1d24); buckle(v, 0xc9ccd6);
      patch(v, -3, 1, 8, 10, 0xffd166); box(v, -3, 1, 9, 10, 2, 3, 0x1d1d24, 0, (i) => i === -2 || i === 0);   // TRAINEE badge
      box(v, -3, 3, 11, 12, -2, 2, mix(c.suit, WHITE, 0.5)); box(v, -1, 1, 11, 12, 1, 2, shade(c.skin, 0.78));
    },
    arm: (c) => [c.suit, mix(c.suit, WHITE, 0.5), c.skin, c.skin, c.skin, c.skin],
    leg: () => ({ pants: 0x2f4a9e, shorts: 0xf0c09a, sock: 0xf4f4f4, shoe: 0x22222a, lace: 0xf4f4f4 }),
  },
  v02: { // Dash, sprinter: swept hair, headphones, tracksuit with white stripes, race bib, white trainers
    human: true, c: { suit: 0x1d1d26, skin: 0xe9b991, hair: 0x221a14, brow: 0x221a14 },
    body(v, c, W) {
      head(v, c, { hair: 'swept', mouth: 'smirk' });
      sym(v, 5, 7, 14, 19, -3, 2, 0xff8a3d); sym(v, 6, 7, 15, 18, -2, 1, 0x222222); sym(v, 5, 6, 19, 22, -1, 1, 0xff8a3d); box(v, -5, 5, 22, 23, -1, 1, 0xff8a3d); // headphones
      torso(v, c, W, c.suit, null);
      sym(v, 3, 4, 5, 11, -2, 2, WHITE, 1, (i, j, k) => k === -2 || k === 1 || true);                              // side stripes
      patch(v, -2, 2, 7, 10, WHITE); box(v, -1, 1, 8, 9, 2, 3, 0xd62839);                                       // race bib
      box(v, -2, 2, 11, 12, -2, 2, WHITE); box(v, -1, 1, 11, 12, 1, 2, shade(c.skin, 0.78));
    },
    arm: (c) => [c.suit, c.suit, c.suit, c.suit, WHITE, c.skin],
    armExtra: (a) => box(a, -1, 1, -5, -1, -1, 0, WHITE),
    leg: (c) => ({ pants: c.suit, stripe: WHITE, shoe: WHITE, lace: 0xff8a3d, sole: 0xff8a3d }),
  },
  v23: { // Frost, explorer: fur-lined hood up, brown parka, mittens, snow boots
    human: true, c: { suit: 0x7a4a24, skin: 0xf1c4a0, hair: 0x6a4a2a, brow: 0x5a3a1a, fur: 0xf2f0ea },
    body(v, c, W) {
      head(v, c, { hair: 'short', cheeks: 0xf08080, ears: false });
      const hood = (i, j, k) => !((i === -6 || i === 5) && (j === 22 || k === -7)) && !(j === 22 && k === -7);
      box(v, -6, 6, 11, 23, -7, -5, c.suit, 0, hood); sym(v, 5, 6, 11, 22, -5, 4, c.suit); box(v, -6, 6, 21, 23, -6, 4, c.suit, 0, hood); // hood
      box(v, -6, 6, 11, 23, 4, 5, c.fur, 0, (i, j) => (i <= -5 || i >= 4 || j >= 20 || j <= 11) && !((i === -6 || i === 5) && (j === 22 || j === 11))); // fur ring around the face
      box(v, -5, 5, 22, 23, -6, 4, shade(c.suit, 1.12), 1);
      box(v, -1, 1, 23, 24, -5, 1, shade(c.suit, 0.85));                                                       // seam over the crown
      torso(v, c, W, c.suit, null); box(v, -W, W, 5, 6, -2, 2, c.fur);                                       // parka with a fur hem
      box(v, -1, 1, 6, 11, 2, 3, shade(c.suit, 0.7)); sym(v, 1, 2, 7, 10, 2, 3, 0xc79a5a, 0, (i, j) => j !== 8); // zip + toggles
      sym(v, 2, 4, 6, 8, 2, 3, shade(c.suit, 0.82));                                                          // pockets
      box(v, -W, W, 5, 6, -3, 3, c.fur, 0, (i, j, k) => true);
    },
    arm: (c) => [c.suit, c.suit, c.suit, c.suit, c.fur, 0x2e5fa8],
    leg: (c) => ({ pants: shade(c.suit, 0.55), shoe: c.fur, boot: c.fur, sole: 0x5a5f6e }),
  },
  c05: { // Captain Orion: captain's cap, dark beard, double-breasted coat, gold epaulettes, red cape
    human: true, c: { suit: 0x22325a, skin: 0xd9a07c, hair: 0x2a1f1a, brow: 0x2a1f1a },
    body(v, c, W) {
      head(v, c, { hair: 'short' });
      box(v, -5, 5, 12, 15, 4, 6, c.hair, 0, (i, j, k) => k === 4 || j <= 13); box(v, -2, 2, 13, 14, 5, 6, shade(c.skin, 0.5)); // beard + mouth
      sym(v, 4, 5, 12, 16, -2, 4, c.hair, 1); box(v, -3, 3, 11, 12, 3, 5, c.hair);
      captainCap(v, c.suit, GOLD);
      torso(v, c, W, c.suit, 0x16161c); buckle(v);
      for (const j of [6, 8]) sym(v, 1, 2, j, j + 1, 2, 3, GOLD);                                              // double row of buttons
      box(v, -1, 1, 8, 11, 1, 2, 0xf4f4f4); box(v, -1, 1, 8, 10, 2, 3, 0xd62839, 0, (i, j) => j === 9 || i === 0);
      sym(v, 3, 6, 10, 11, -2, 2, GOLD);                                                                      // epaulettes
      box(v, -W, W, 1, 11, -4, -3, 0xb3202c); box(v, -W - 1, W + 1, 1, 3, -5, -3, 0x8f1823);                     // cape
      sym(v, 3, 4, 10, 11, 1, 3, GOLD);
    },
    arm: (c) => [GOLD, c.suit, c.suit, c.suit, GOLD, c.skin],
    leg: () => ({ pants: 0x1a1a22, shoe: 0x111111, boot: 0x111111, sole: 0x111111 }),
  },
  v05: { // Lumen, pilot: flight helmet with a blue visor, dark flight suit with glowing chest lights, green boots
    human: true, c: { suit: 0x2b2f3a, skin: 0xe8b996, hair: 0x5a3416, brow: 0x5a3416, shell: 0xe6e9ef },
    body(v, c, W) {
      head(v, c, { hair: 'short', mouth: 'smile', ears: false });
      box(v, -5, 5, 18, 21, -5, 5, c.shell, 1); box(v, -5, 5, 14, 21, -5, -3, c.shell, 1); sym(v, 4, 5, 14, 21, -5, 4, c.shell, 1); // helmet shell
      box(v, -4, 4, 21, 22, -4, 4, c.shell); box(v, -1, 1, 21, 22, -4, 4, 0xd62839);                              // crest stripe
      sym(v, 5, 6, 14, 18, -2, 2, 0x8a8f99);                                                                       // ear cups
      box(v, -5, 5, 15, 18, 5, 6, 0x1f6fe0); box(v, -5, 5, 18, 19, 5, 6, 0x8a8f99); dot(v, -4, 17, 5, 0xbfe3ff); dot(v, -3, 17, 5, 0xbfe3ff); dot(v, -4, 16, 5, 0x9cc8ff);
      torso(v, c, W, c.suit, 0x1a1c22); buckle(v, 0xc9ccd6);
      sym(v, 2, 3, 6, 11, 2, 3, 0x9be32b);                                                                          // harness straps
      box(v, -2, 2, 7, 8, 2, 3, 0x9be32b);
      patch(v, -3, -1, 9, 10, 0xf2f2f2);                                                                            // wings patch
    },
    glow(gv) { gv.set(-2, 9, 2, 0x39ff88); gv.set(1, 9, 2, 0x39ff88); },
    arm: (c) => [c.suit, c.suit, c.suit, 0x9be32b, 0x1a1c22, 0x1a1c22],
    leg: (c) => ({ pants: c.suit, shoe: 0x2e9e4a, boot: 0x2e9e4a, sole: 0x1a1c22 }),
  },
  v16: { // Mime Moon: white face paint, beret, striped shirt, red lips, white gloves
    human: true, c: { suit: 0x1b1b22, skin: 0xf4f4f6, hair: 0x1b1b22, brow: 0x1b1b22, lips: 0xd62839 },
    body(v, c, W) {
      head(v, c, { hair: 'short', eyes: 'lash', mouth: 'lips' });
      dot(v, 2, 15, 4, 0x2a7de1);                                                                                     // painted tear
      beret(v, 0x16161c);
      torso(v, c, W, (i, j) => (j % 2 ? 0xf4f4f6 : c.suit), null);
      box(v, -W, W, 5, 6, -2, 2, c.suit);
      sym(v, 2, 3, 6, 11, 2, 3, 0x16161c);                                                                          // braces
      box(v, -2, 2, 11, 12, -2, 2, 0xf4f4f6); box(v, -1, 1, 10, 12, 2, 3, 0xd62839);                                  // neck scarf
    },
    arm: (c) => [c.suit, 0xf4f4f6, c.suit, 0xf4f4f6, c.suit, WHITE],
    leg: () => ({ pants: 0x16161c, shoe: 0x111111, sole: 0x111111, sock: 0xf4f4f6 }),
  },
  v00: { // Gramps Gravity: flat cap, big white beard, round specs, long coat, bow tie
    human: true, c: { suit: 0x6f7684, skin: 0xe8b996, hair: 0xe8e4dc, brow: 0xe8e4dc },
    body(v, c, W) {
      head(v, c, { hair: 'bald', mouth: 'none', eyes: 'dot' });
      box(v, -5, 5, 11, 15, 4, 6, c.hair, 0, (i, j, k) => k === 4 || j <= 13); box(v, -4, 4, 9, 11, 3, 6, c.hair); box(v, -3, 3, 8, 9, 3, 5, shade(c.hair, 0.92)); // beard
      sym(v, 4, 5, 11, 16, -2, 4, c.hair, 2); box(v, -3, 3, 15, 16, 5, 6, c.hair);                                                // sideburns + moustache
      box(v, -4, -1, 14, 17, 5, 6, 0xb08d57, 0, (i, j) => j !== 15 || i === -4 || i === -2); box(v, 1, 4, 14, 17, 5, 6, 0xb08d57, 0, (i, j) => j !== 15 || i === 1 || i === 3); box(v, -1, 1, 16, 17, 5, 6, 0xb08d57); // specs
      flatCap(v, 0x8d8f96);
      torso(v, c, W, c.suit, null);
      box(v, -W, W, 2, 6, -2, 2, c.suit); box(v, -W - 1, W + 1, 2, 4, -3, 3, c.suit); box(v, -W - 1, W + 1, 2, 3, -3, 3, shade(c.suit, 0.8)); // coat skirt
      box(v, -1, 1, 2, 11, 2, 3, shade(c.suit, 0.75)); sym(v, 1, 2, 4, 9, 2, 3, 0xc79a5a, 0, (i, j) => j % 2 === 0);  // seam + buttons
      sym(v, 2, 4, 3, 5, 3, 4, shade(c.suit, 0.85));                                                                  // pockets
      box(v, -2, 2, 10, 11, 2, 3, 0xd62839); dot(v, -1, 10, 3, 0xa61d2a); dot(v, 0, 10, 3, 0xa61d2a);              // bow tie
    },
    arm: (c) => [c.suit, c.suit, c.suit, c.suit, shade(c.suit, 0.8), c.skin],
    leg: () => ({ pants: 0x4a4f5e, shoe: 0x6b3d1f, lace: 0x3a2412 }),
  },
  v09: { // Bolt-9, robot: boxy head with a glowing screen face, antenna bolt, plated orange body, piston legs
    c: { suit: 0xe07a1f, metal: 0x9aa0a6, dark: 0x3a3f4c },
    body(v, c, W) {
      box(v, -5, 5, 12, 21, -5, 5, (i, j, k) => (j === 12 || j === 20 ? shade(c.suit, 0.8) : c.suit), 0, (i, j, k) => !((i === -5 || i === 4) && (k === -5 || k === 4)));
      box(v, -4, 4, 13, 19, 4, 5, c.dark); box(v, -4, 4, 13, 19, 5, 6, c.dark, 0, (i, j) => i === -4 || i === 3 || j === 13 || j === 18);
      sym(v, 5, 6, 14, 18, -2, 2, c.metal); sym(v, 6, 7, 15, 17, -1, 1, c.dark);                                    // ear bolts
      box(v, -1, 1, 21, 24, -1, 1, c.metal); box(v, -2, 2, 21, 22, -2, 2, c.dark);
      for (const [i, j] of [[-5, 13], [4, 13], [-5, 20], [4, 20]]) dot(v, i, j, 4, c.metal);
      torso(v, { skin: c.metal }, W, c.suit, c.dark);
      box(v, -3, 3, 6, 10, 2, 3, c.metal); box(v, -2, 2, 7, 9, 2, 3, c.dark);                                         // chest panel
      for (const [i, j] of [[-4, 6], [3, 6], [-4, 9], [3, 9]]) dot(v, i, j, 2, c.metal);
      box(v, -3, 3, 6, 11, -3, -2, c.metal); sym(v, 1, 2, 7, 10, -4, -3, c.dark);                                    // back vents
    },
    glow(gv) { gv.set(-3, 16, 5, 0x55d6ff); gv.set(-2, 16, 5, 0x55d6ff); gv.set(1, 16, 5, 0x55d6ff); gv.set(2, 16, 5, 0x55d6ff); gv.set(-2, 14, 5, 0x55d6ff); gv.set(-1, 14, 5, 0x55d6ff); gv.set(0, 14, 5, 0x55d6ff); gv.set(1, 14, 5, 0x55d6ff); gv.set(-1, 8, 3, 0xff4d4d); gv.set(0, 8, 3, 0x39ff88); gv.set(-1, 24, 0, 0xffd166); gv.set(0, 24, 0, 0xffd166); },
    arm: (c) => [c.suit, c.metal, c.dark, c.suit, c.metal, c.dark],
    leg: (c) => ({ pants: c.metal, shoe: c.suit, sole: c.dark, extra: (v, a, b) => { box(v, a, b, 3, 4, -1, 2, c.dark); box(v, a, b, 1, 2, 3, 4, c.suit); } }),
  },
  v22: { // Gizmo, engineer: ginger tufts, brass goggles, white lab coat over a teal shirt, tool belt with a wrench
    human: true, c: { suit: 0xeef1f5, skin: 0xf0c7a2, hair: 0xb5652b, brow: 0xb5652b, shirt: 0x2ec4b6 },
    body(v, c, W) {
      head(v, c, { hair: 'bald', eyes: 'none', mouth: 'smile' });
      sym(v, 3, 4, 19, 21, -2, 1, c.hair); box(v, -1, 1, 21, 22, -1, 1, c.hair);                                    // tufts
      box(v, -5, 5, 15, 18, -5, 5, 0x6b4a2b, 1); box(v, -5, 5, 15, 18, 5, 6, 0x6b4a2b, 0, (i, j) => j === 16 && (i === -1 || i === 0));
      for (const i of [-4, 1]) { box(v, i, i + 3, 15, 18, 5, 6, 0xc79a5a); box(v, i + 1, i + 2, 16, 17, 5, 6, 0x55d6ff); dot(v, i, 17, 5, 0xffe08a); } // goggles
      sym(v, 5, 6, 15, 18, -5, 5, 0x6b4a2b, 2, (i, j) => j === 16);
      torso(v, c, W, c.suit, null);
      box(v, -2, 2, 6, 11, 1, 2, c.shirt); box(v, -2, 2, 11, 12, -2, 2, c.shirt);
      box(v, -W, W, 5, 6, -3, 3, 0x6b4a2b); buckle(v);                                                                // tool belt
      box(v, -4, -3, 2, 6, 2, 4, METAL); box(v, -5, -2, 2, 3, 2, 4, METAL);                                          // wrench
      box(v, 2, 4, 3, 6, 2, 4, 0x8a5a2b);                                                                            // pouch
      patch(v, 2, 4, 8, 10, shade(c.suit, 0.85)); dot(v, 2, 10, 2, 0xd62839); dot(v, 3, 10, 2, 0x3a86ff);           // pocket + pens
      box(v, -W, W, 2, 5, -2, -1, c.suit); sym(v, W - 1, W, 2, 5, -2, 1, c.suit);                                    // coat tails, open at the front
    },
    arm: (c) => [c.suit, c.suit, c.suit, c.suit, shade(c.suit, 0.85), c.skin],
    leg: () => ({ pants: 0x3a3f4c, shoe: 0x22222a, lace: 0x6b4a2b }),
  },
  v19: { // Noir, night shift: fedora, black eye mask, turned-up trench coat over a striped jumper, loot sack
    human: true, c: { suit: 0x2a2a33, skin: 0xe49a7a, hair: 0x16161c, brow: 0x16161c },
    body(v, c, W) {
      head(v, c, { hair: 'short', mouth: 'smirk' });
      box(v, -5, 5, 15, 18, 4, 5, 0x16161c, 1); box(v, -5, 5, 15, 18, -5, 4, 0x16161c, 1, (i) => i === -5 || i === 4);
      for (const i of [-3, 1]) { box(v, i, i + 2, 16, 17, 4, 5, WHITE); dot(v, i + 1, 16, 4, EYE); }            // eyes through the mask
      box(v, -1, 1, 16, 18, -7, -5, 0x16161c); dot(v, -1, 15, -7, 0x16161c); dot(v, 0, 15, -6, 0x16161c);         // mask ties
      fedora(v, 0x1a1a1f, 0x6a6a7a);
      torso(v, c, W, c.suit, 0x16161c); buckle(v, 0x6a6a7a);
      box(v, -2, 2, 6, 11, 1, 2, (i, j) => (j % 2 ? 0xf4f4f6 : 0x16161c));                                      // striped jumper
      sym(v, 2, 3, 6, 11, 2, 3, shade(c.suit, 1.35));                                                             // coat edges
      box(v, -W, W, 2, 5, -2, -1, c.suit); sym(v, W - 1, W, 2, 5, -2, 1, c.suit); sym(v, W - 1, W, 2, 5, 1, 2, shade(c.suit, 1.35)); // coat skirt, open at the front
      box(v, -4, 4, 11, 13, -3, 2, c.suit, 2, (i, j, k) => (k <= -2 || i <= -3 || i >= 2)); box(v, -2, 2, 11, 12, 1, 2, 0x16161c); // turned-up collar
      box(v, -3, 3, 4, 10, -6, -2, 0x8a8f99); box(v, -2, 2, 10, 12, -5, -3, 0x6a6f7a); box(v, -1, 1, 6, 8, -7, -6, 0x2a2a33); // loot sack
    },
    arm: (c) => [c.suit, c.suit, c.suit, c.suit, shade(c.suit, 1.35), 0x16161c],
    leg: () => ({ pants: 0x16161c, shoe: 0x0e0e12, sole: 0x0e0e12 }),
  },
};

function astronaut(trim, visor) {
  return {
    helmet: true, c: { suit: trim, visor },
    body(v, c) {
      const WH = 0xf4f5fa, SH = 0xdfe3ec, rim = 0x9aa3b5, hi = shade(c.visor, 2.2) & 0xffffff, t = c.suit;
      box(v, -4, 4, 5, 11, -2, 2, WH); sym(v, 3, 4, 10, 11, -2, 2, 0, 3, (i, j, k) => k === -2 || k === 1);
      box(v, -4, 4, 5, 6, -2, 2, t); box(v, -1, 1, 5, 6, 2, 3, 0xc9ccd6);                                          // belt + buckle
      sym(v, 3, 4, 5, 7, 2, 3, shade(t, 0.8));                                                                    // belt pouches
      box(v, -2, 2, 7, 10, 2, 3, SH); dot(v, -2, 8, 3, 0xe63946); dot(v, -1, 8, 3, 0x3a86ff); dot(v, 0, 8, 3, 0xffd166); dot(v, 1, 9, 3, 0x2ec4b6); // chest panel
      box(v, -4, -3, 8, 10, 1, 2, t); box(v, 3, 4, 8, 10, 1, 2, t);                                               // shoulder flashes
      box(v, -3, 3, 5, 11, -4, -2, SH); box(v, -3, 3, 9, 10, -4, -2, t); sym(v, 1, 2, 6, 8, -5, -4, 0x9aa3b5);    // backpack + vents
      // helmet: 12 × 11 × 10 with bevelled edges, a coloured neck ring
      box(v, -6, 6, 11, 22, -5, 5, (i, j) => (j === 11 ? t : WH), 0, (i, j, k) => {
        const ei = i === -6 || i === 5, ek = k === -5 || k === 4;
        return !((ei && ek) || ((j === 21 || j === 11) && (ei || ek)));
      });
      box(v, -5, 5, 12, 20, 5, 6, rim); box(v, -4, 4, 13, 19, 5, 6, c.visor);                                     // visor rim + visor
      dot(v, -3, 17, 5, hi); dot(v, -2, 17, 5, hi); dot(v, -3, 16, 5, hi); dot(v, 2, 14, 5, shade(c.visor, 1.5));
      sym(v, 6, 7, 14, 18, -2, 2, t);                                                                             // ear pieces
      box(v, 2, 3, 22, 25, 0, 1, 0xb9c0cf);                                                                       // antenna
      box(v, -4, 4, 22, 23, -3, 3, SH, 0, (i, j, k) => Math.abs(i + 0.5) + Math.abs(k + 0.5) < 5);                 // dome top
    },
    glow(gv, c) { gv.set(2, 25, 0, c.suit); },
    arm: (c) => [0xf4f5fa, c.suit, 0xf4f5fa, 0xf4f5fa, shade(c.suit, 0.85), shade(c.suit, 0.85)],
    leg: (c) => ({ pants: 0xf4f5fa, cuff: 0xdfe3ec, shoe: 0xb9c0cf, sole: 0x4a4f5e, extra: (v, a, b) => box(v, a, b, 4, 5, -1, 2, c.suit) }),
  };
}

// ---------- hats ----------
function truckerCap(v, c, front) {
  box(v, -5, 5, 20, 23, -5, 5, c, 0, (i, j, k) => !((i === -5 || i === 4) && (k === -5 || k === 4)) && !(j === 22 && (i === -5 || i === 4 || k === -5 || k === 4)));
  box(v, -4, 4, 20, 23, 4, 5, front, 1); box(v, -4, 4, 20, 21, 5, 8, shade(c, 0.85)); box(v, -1, 1, 23, 24, -1, 1, front);
}
function sunHat(v, c, band) {
  box(v, -9, 9, 21, 22, -9, 9, (i, j, k) => (((i + k) & 3) === 0 ? shade(c, 0.88) : c), 0, (i, j, k) => (i + 0.5) ** 2 + (k + 0.5) ** 2 < 80);
  box(v, -5, 5, 22, 25, -5, 5, c, 0, (i, j, k) => (i + 0.5) ** 2 + (k + 0.5) ** 2 < (j === 24 ? 18 : 28));
  box(v, -5, 5, 22, 23, -5, 5, band, 0, (i, j, k) => (i + 0.5) ** 2 + (k + 0.5) ** 2 < 28 && (i + 0.5) ** 2 + (k + 0.5) ** 2 > 14);
}
function captainCap(v, c, gold) {
  box(v, -6, 6, 21, 23, -6, 6, c, 0, (i, j, k) => (i + 0.5) ** 2 + (k + 0.5) ** 2 < 34);
  box(v, -5, 5, 20, 21, -5, 5, 0x16161c, 0, (i, j, k) => (i + 0.5) ** 2 + (k + 0.5) ** 2 < 26);
  box(v, -5, 5, 20, 21, 5, 8, 0x16161c); box(v, -5, 5, 21, 22, -6, 6, gold, 1, (i, j, k) => k >= 3);
  box(v, -6, 6, 23, 24, -6, 6, shade(c, 1.15), 0, (i, j, k) => (i + 0.5) ** 2 + (k + 0.5) ** 2 < 30);
  box(v, -1, 1, 21, 23, 6, 7, gold);
}
function beret(v, c) {
  box(v, -6, 5, 20, 23, -6, 5, c, 0, (i, j, k) => ((i + 1) / 6.2) ** 2 + ((j + 0.5 - 21) / 2.2) ** 2 + ((k + 0.5) / 6) ** 2 <= 1 && j >= 20);
  box(v, -5, 5, 19, 20, -5, 5, shade(c, 0.8), 1, (i, j, k) => k < 4); box(v, -1, 1, 23, 25, -1, 1, c);
}
function flatCap(v, c) {
  box(v, -5, 5, 20, 23, -5, 5, (i, j, k) => (((i + k) & 1) && j === 21 ? shade(c, 0.88) : c), 0, (i, j, k) => (i + 0.5) ** 2 / 30 + (k + 0.5) ** 2 / 30 < (j === 22 ? 0.75 : 1));
  box(v, -4, 4, 20, 22, 4, 7, shade(c, 0.85), 0, (i, j, k) => j === 20 || k <= 5); box(v, -1, 1, 22, 23, 4, 6, c);
}
function fedora(v, c, band) {
  box(v, -7, 7, 20, 21, -7, 7, c, 0, (i, j, k) => (i + 0.5) ** 2 + (k + 0.5) ** 2 < 52);
  box(v, -5, 5, 21, 25, -5, 5, c, 0, (i, j, k) => (i + 0.5) ** 2 + (k + 0.5) ** 2 < 28 && !(j === 24 && Math.abs(i + 0.5) < 1.5));
  box(v, -5, 5, 21, 22, -5, 5, band, 1);
}

// ---------- assembly ----------
const geom = (v) => v.into(new Batch()).geometry();
const mesh = (g, material) => { const m = new THREE.Mesh(g, material); m.castShadow = true; m.receiveShadow = true; return m; };
export const CREW_IDS = Object.keys(CREW);

/** the body Group (rig contract) for a crew member; suit = Locker suit colour (null keeps the character's own) */
export function buildCrewBody(id, suit, material, glowMaterial) {
  const spec = CREW[id] || CREW.nova;
  const c = { ...spec.c }; if (suit != null) c.suit = suit;
  const W = spec.W ?? 4;
  const v = new Vox(U); spec.body(v, c, W);
  const g = new THREE.Group();
  g.add(mesh(geom(v), material));
  const ag = geom(armVox(spec.arm(c), spec.armExtra && ((a) => spec.armExtra(a, c))));
  const ax = (spec.armX ?? W + 1) * U, ay = (spec.armY ?? SKEL.shoulder) * U;
  for (const s of [-1, 1]) { const a = mesh(ag, material); a.position.set(s * ax, ay, 0); a.userData.arm = s; g.add(a); }
  const lo = spec.leg(c);
  [-1, 1].forEach((s) => {
    const leg = new THREE.Group(), hx = s * 2.5 * U, hy = SKEL.hip * U, m = mesh(geom(legVox(s, lo)), material);
    m.position.set(-hx, -hy, 0); leg.add(m); leg.position.set(hx, hy, 0); leg.userData.leg = s; g.add(leg);
    g.userData[s < 0 ? 'legL' : 'legR'] = leg;
  });
  if (spec.glow) { const gv = new Vox(U); spec.glow(gv, c); if (gv.m.size) { const gm = new THREE.Mesh(geom(gv), glowMaterial); g.add(gm); } }
  g.userData.rig = { id, human: !!spec.human, helmet: !!spec.helmet, head0: SKEL.head0 * U, head1: SKEL.head1 * U, height: SKEL.head1 * U };
  return g;
}
