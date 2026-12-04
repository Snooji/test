import * as THREE from 'three';
import * as VX from './voxel.js';

const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.05, ...opts }));
  return matCache.get(key);
}

export function labelTexture(text, { bg = null, fg = '#fff', font = '700 48px "Barlow Semi Condensed", system-ui, sans-serif', w = 256, h = 64, stroke = null } = {}) {
  const K = 2; // draw at double resolution so labels stay crisp on phones; long text shrinks to fit instead of being cut off
  const c = document.createElement('canvas');
  c.width = w * K; c.height = h * K;
  const g = c.getContext('2d');
  g.scale(K, K);
  if (bg) { g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, w, h, h / 3); g.fill(); }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const px = +(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] || 48);
  g.font = font;
  const room = w - (stroke ? 14 : 10), wide = g.measureText(text).width;
  if (wide > room) g.font = font.replace(/\d+(?:\.\d+)?px/, `${Math.max(10, Math.floor(px * room / wide * 10) / 10)}px`);
  if (stroke) { g.lineWidth = 8; g.lineJoin = 'round'; g.strokeStyle = stroke; g.strokeText(text, w / 2, h / 2 + 2); }
  g.fillStyle = fg; g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function sprite(text, opts = {}, scale = [2.4, 0.6]) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(text, opts), depthTest: false, transparent: true }));
  s.scale.set(scale[0], scale[1], 1);
  s.renderOrder = 10;
  return s;
}

import './custom.js'; // registers the 'custom' mover
export function makeMover(char, suit = null, loadout = null) { return VX.makeMover(char, suit, loadout); }

// ---------- items ----------
export function makeItem(type, opts = {}) { return VX.makeItem(type, opts); }

export function makeCat() { return VX.makeCat(); }
