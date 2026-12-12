// Small pictures of the box (or furniture) a mover is holding, drawn once per kind with the game's own models and cached as data URLs.
import * as THREE from 'three';
import { makeItem } from './voxel.js';

let r = null, scene = null, cam = null;
const cache = new Map();
const listeners = new Set();
const MODEL_TYPES = new Set(['couch', 'bed', 'lamp', 'desk', 'table']); // these arrive as downloaded models: draw again once they have loaded

function setup() {
  if (r) return true;
  try { r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch { return false; }
  r.setPixelRatio(1); r.setSize(144, 144, false); r.setClearColor(0x000000, 0); r.outputColorSpace = THREE.SRGBColorSpace;
  scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff4e6, 0x7a3a14, 2.2));
  const key = new THREE.DirectionalLight(0xffffff, 2); key.position.set(2.5, 4, 5); scene.add(key);
  cam = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
  return true;
}

function render(group) {
  if (!setup()) return null;
  scene.add(group); group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  let url = null;
  if (!box.isEmpty()) {
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()), d = Math.max(size.x, size.y, size.z, 0.3) * 2.0;
    cam.position.set(c.x + d * 0.55, c.y + d * 0.5, c.z + d * 0.75); cam.lookAt(c);
    r.render(scene, cam); url = r.domElement.toDataURL('image/png');
  }
  scene.remove(group);
  return url;
}
const build = (type, opts) => { const g = new THREE.Group(); g.add(makeItem(type, opts)); g.rotation.y = -0.6; return g; };

/** a data URL for this kind of item (null until it can be drawn); onReady is called with (key, url) if it only becomes available later */
export function itemIcon(type, opts = {}) {
  const key = itemIconKey(type, opts);
  if (cache.has(key)) return cache.get(key);
  const group = build(type, opts), url = render(group);
  if (url && !MODEL_TYPES.has(type)) { cache.set(key, url); return url; }
  if (!cache.has(`pending|${key}`)) {
    cache.set(`pending|${key}`, 1);
    let tries = 0;
    const retry = () => { // the downloaded model may take a moment: look again at the same object until it has arrived
      const u = render(group);
      if (u) { cache.set(key, u); listeners.forEach(fn => fn(key, u)); cache.delete(`pending|${key}`); }
      else if (++tries < 14) setTimeout(retry, 600);
      else cache.delete(`pending|${key}`);
    };
    setTimeout(retry, 600);
  }
  return url;
}
export const onItemIcon = (fn) => { listeners.add(fn); };
export const itemIconKey = (type, opts = {}) => `${type}|${opts.wrapped ? 1 : 0}|${opts.assembled ? 1 : 0}`;
