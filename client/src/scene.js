import * as THREE from 'three';
import { needsTwo, ITEM_TYPES, GRID, footprint, shapeCells, SUITS, spotCheck } from '../../shared/logic.js';
import { TRUCK, CELL, gridToWorld } from '../../shared/world.js';
import { levelFromSnapshot, STOREY_H, FLOOR_DZ } from '../../shared/level.js';
import { makeMover, makeItem, makeCat, sprite, labelTexture, mat } from './models.js';
import * as VX from './voxel.js';
import { warmImportedMovers } from './imported-mover.js';
import { truckDeparture } from './truck-departure.js';
import { newPose, newState, targetPose, smoothPose, advancePhase, stepBob, armAngle, legAngle, legLift, legSplay, stepLength, taskCode, dropInY, SPEED, THROW_SECS, PLACE_SECS } from './anim.js';
const RAIN_OFF = typeof location !== 'undefined' && new URLSearchParams(location.search).get('lite') === '1'; // lite mode: no rain streaks
import { TEAM_COLORS, status, teamMark, assistOn } from './a11y.js';

/** team colours: Orange, Teal, Purple (same order as the server's TEAM_NAMES) */
export { TEAM_COLORS };

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const MENU_SCREEN_ANGLES = Object.freeze({
  home: { target: [10, 1.2, 1], off: [-7, 9, 16], portraitTarget: [16, 1.2, 5], portraitOff: [-7, 9, 16] },
  play: { target: [13.5, 1.4, 0], off: [-12, 8.5, 12], portraitTarget: [14.5, 1.4, 1], portraitOff: [-11, 9.5, 13.5] },
  locker: { target: [14.5, 1.4, 2.5], off: [-3.5, 4.2, 10.5], portraitTarget: [14.5, 1.4, 2.8], portraitOff: [-3, 4.8, 12] },
  social: { target: [15.5, 1.5, 1.5], off: [2.5, 6.5, 15.5], portraitTarget: [15.5, 1.5, 2], portraitOff: [3, 7.5, 17] },
  rewards: { target: [17.5, 1.6, 0.5], off: [10.5, 6.2, 11.5], portraitTarget: [17.5, 1.6, 1], portraitOff: [11, 7.2, 13] },
  settings: { target: [11.5, 1.3, -0.5], off: [-10, 11.5, -13.5], portraitTarget: [12.5, 1.3, -0.5], portraitOff: [-9, 12.5, -15] },
  account: { target: [16.5, 1.5, -0.5], off: [8.5, 7.2, -12.5], portraitTarget: [16.5, 1.5, -0.5], portraitOff: [9.5, 8.2, -14] },
});
const MENU_SCREEN_ALIASES = Object.freeze({
  modes: 'play', 'play-modes': 'play', contracts: 'play',
  crew: 'locker', 'crew-record': 'locker',
  friends: 'social',
  trophy: 'rewards',
  options: 'settings',
  profile: 'account',
});
/** cells [x,y,z] a loaded item occupies relative to its grid anchor */
const cellsOf = (it) => {
  if (it.g.cells) return it.g.cells;
  const out = [];
  for (let x = 0; x < it.g.w; x++) for (let y = 0; y < (it.g.h || 1); y++) for (let z = 0; z < it.g.d; z++) out.push([x, y, z]);
  return out;
};

// Walls are tall enough to hide what's behind them. Movers stay findable: wherever a wall (not the mover itself) is in front
// of one, a soft warm silhouette shows through. Stencil 1 = "a mover drew this pixel", so a mover never ghosts over itself.
const XRAY = new THREE.MeshBasicMaterial({ color: 0xffc27a, transparent: true, opacity: 0.45, depthWrite: false, depthFunc: THREE.GreaterDepth,
  stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.KeepStencilOp, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp });
function addXray(body) {
  if (!body) return;
  body.traverse(o => {
    if (!o.isMesh || o.isSprite || o.userData.xr || o.userData.isXray) return;
    for (const m of [].concat(o.material)) { m.stencilWrite = true; m.stencilRef = 1; m.stencilFunc = THREE.AlwaysStencilFunc; m.stencilZPass = THREE.ReplaceStencilOp; }
    const c = new THREE.Mesh(o.geometry, XRAY);
    c.userData.isXray = true; c.renderOrder = 20; c.castShadow = c.receiveShadow = false;
    o.userData.xr = c; o.add(c);
  });
}

export class GameScene {
  constructor(container) {
    const mobile = matchMedia('(pointer: coarse)').matches;
    this.safe = (() => { try { return localStorage.getItem('sm_safe') === '1'; } catch { return false; } })();
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.safe && (!mobile || devicePixelRatio < 2), powerPreference: 'high-performance', stencil: true }); // stencil: movers show through walls
    this.mobile = mobile; this.maxPR = Math.min(devicePixelRatio, mobile ? 1.75 : 2.5); this.minPR = mobile ? Math.min(1.25, this.maxPR) : 1; // phones: never drop below 1.25x (that is what looked blurry); get speed from cheaper shadows/AA instead // sharp by default (phones render up to 2x); auto steps down only when frames are slow
    if (this.safe) { this.maxPR = Math.min(this.maxPR, 1.25); this.minPR = 1; } // safe mode after a crash
    this.renderer.setPixelRatio(this.maxPR);
    this.renderer.shadowMap.enabled = !this.safe;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1a1410); // warm night
    this.scene.fog = new THREE.Fog(0x1a1410, 45, 90);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
    this.camTarget = new THREE.Vector3(11, 0, 0);
    this.camera.position.set(11, 22, 13);
    this.cameraAngle = 'overhead'; // 'overhead' | 'ots' (over-the-shoulder)
    this.paneCameraAngles = new Map();
    this.otsState = { yaw: null };
    this.lobbyAerial = false;
    this.menuScreen = 'home';
    this.shakeT = 0;

    this.hemi = new THREE.HemisphereLight(0xfff6ec, 0x38342f, 1.4); this.scene.add(this.hemi); // soft neutral white (~4500-5000K): no pink/orange cast, not blue
    const sun = new THREE.DirectionalLight(0xfffaf3, 2.2);
    sun.position.set(12, 30, 14);
    sun.castShadow = !this.safe;
    sun.shadow.mapSize.set(2048, 2048); // (1024 on phones made the voxels shadow themselves black: keep 2048)
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05; // no self-shadow acne even if the map is ever made smaller
    // the shadow map only covers the area round the camera (it follows the player): sharper shadows for the same cost
    Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 18, bottom: -18, near: 1, far: 80 });
    this.sun = sun; this.scene.add(sun); this.scene.add(sun.target);
    this.dim = 0; // Rainy Day: 0 = normal light, 1 = overcast

    this.buildWorld();
    this.players = new Map(); // id → {root, label, char, carried}
    this.items = new Map();   // id → {obj, key, bar}
    this.cat = makeCat(); this.scene.add(this.cat);
    this.dog = null; // Runaway Pup: built the first time a snapshot says the cat is a dog
    // ghost = one translucent cube per cell, so shaped pieces (the r-lamp) preview exactly
    this.ghost = new THREE.Group();
    this.ghost.visible = false;
    this.ghostMat = new THREE.MeshBasicMaterial({ color: 0x55ffcc, transparent: true, opacity: 0.4, depthWrite: false });
    this.ghostLine = new THREE.LineBasicMaterial({ color: 0xffffff });
    this.cellGeo = new THREE.BoxGeometry(CELL * 0.98, CELL * 0.98, CELL * 0.98);
    this.cellEdges = new THREE.EdgesGeometry(this.cellGeo);
    this.ghostKey = '';
    this.scene.add(this.ghost);
    this.emotes = [];
    this.pings = [];
    this.parts = [];
    this.puffs = []; this.pal = 'off'; this.calm = false;
    this.duelTags = new Map(); // duel key -> { sprite, texKey, fl }
    this.chatBubbles = new Map(); // playerId -> { root, sprite, t, duration, baseW, baseH }
    { // soft round dust texture
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 30);
      gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(.5, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      this.dustTex = new THREE.CanvasTexture(c);
    }
    this.partGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    // guide arrow at your feet: to the truck when carrying, else to the nearest item
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 0.9); arrowShape.lineTo(0.45, 0.25); arrowShape.lineTo(0.16, 0.25); arrowShape.lineTo(0.16, -0.4);
    arrowShape.lineTo(-0.16, -0.4); arrowShape.lineTo(-0.16, 0.25); arrowShape.lineTo(-0.45, 0.25); arrowShape.closePath();
    this.arrow = new THREE.Mesh(new THREE.ShapeGeometry(arrowShape), new THREE.MeshBasicMaterial({ color: 0x55ffcc, transparent: true, opacity: 0.85, depthWrite: false }));
    this.arrow.rotation.x = -Math.PI / 2; this.arrow.visible = false; this.arrow.renderOrder = 5;
    this.arrowPivot = new THREE.Group(); this.arrowPivot.add(this.arrow); this.arrow.position.set(0, 0.06, 0);
    this.scene.add(this.arrowPivot);
    // stack-height numbers over each truck column (load mode)
    this.colLabels = [];
    for (let gx = 0; gx < GRID.W; gx++) for (let gz = 0; gz < GRID.D; gz++) {
      const sp = sprite('0', { fg: '#55ffcc', stroke: '#171310', font: '700 60px "Barlow Semi Condensed", system-ui, sans-serif', w: 96, h: 96 }, [0.55, 0.55]);
      sp.visible = false; sp.userData = { gx, gz, v: '0' };
      this.scene.add(sp); this.colLabels.push(sp);
    }
    this.raycaster = new THREE.Raycaster();
    // training objective: a bouncing arrow + pulsing ring over whatever the Coach wants next
    this.objective = new THREE.Group();
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.8, 4), new THREE.MeshBasicMaterial({ color: 0x55ffcc }));
    cone.rotation.x = Math.PI; cone.position.y = 2.9; this.objective.add(cone);
    this.objRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 40), new THREE.MeshBasicMaterial({ color: 0x55ffcc, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    this.objRing.rotation.x = -Math.PI / 2; this.objRing.position.y = 0.07; this.objective.add(this.objRing);
    this.objCone = cone; this.objective.visible = false;
    this.scene.add(this.objective);

    addEventListener('resize', () => this.resize());
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250));
    visualViewport?.addEventListener('resize', () => this.resize());
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.resize()).observe(this.renderer.domElement);
    this.resize();
  }

  /** graphics quality: 'auto' adapts resolution to the frame rate; 'high' = full resolution; 'low' = lowest resolution, no shadows */
  setQuality(q) {
    this.quality = q;
    this.renderer.shadowMap.enabled = q !== 'low' && !this.safe; this.sun.castShadow = q !== 'low' && !this.safe;
    this.scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); // shader variants with/without shadows
    this.setPR(q === 'low' ? this.minPR : this.maxPR);
  }
  setPR(pr) { pr = Math.max(this.minPR, Math.min(this.maxPR, pr)); if (Math.abs(pr - this.renderer.getPixelRatio()) < 0.01) return; this.renderer.setPixelRatio(pr); this.resize(); }
  /** auto quality: called every frame during play; steps resolution down when frames are slow, back up when there's headroom */
  adapt(dt) {
    if (this.quality !== 'auto' && this.quality !== undefined) return;
    const a = this.adaptState ||= { t: 0, n: 0, sum: 0, good: 0, need: 2, raised: false };
    a.t += dt; a.n++; a.sum += dt;
    if (a.t < 2) return;
    const fps = a.n / a.sum, pr = this.renderer.getPixelRatio();
    if (fps < 48 && pr > this.minPR) {
      if (a.raised) a.need = Math.min(a.need * 2, 32); // the last step up was too much: wait longer before the next, so it doesn't bounce
      this.setPR(pr - 0.25); a.good = 0; a.raised = false;
    } else if (fps > 56) { if (++a.good >= a.need && pr < this.maxPR) { this.setPR(pr + 0.25); a.good = 0; a.raised = true; } }
    else a.good = 0;
    a.t = 0; a.n = 0; a.sum = 0;
  }

  resize() {
    // the canvas is sized by CSS to fill the screen; match it (a Home Screen app on iPhone can report a short innerHeight at launch)
    const c = this.renderer.domElement, w = c.clientWidth || innerWidth, h = c.clientHeight || innerHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 58 : 42; // portrait phones see more
    this.camera.updateProjectionMatrix();
    // (split-screen panes set their own aspect as they draw)
  }

  buildWorld() { return VX.buildWorld(this); }

  /** (Re)build the house for a level. Every round can be a different, generated house. */
  buildHouse(level) {
    if (this.house) { this.scene.remove(this.house); this.house.traverse(o => { o.geometry?.dispose(); if (o.material?.map && o.material.transparent) o.material.map.dispose(); }); }
    const house = VX.buildHouse(this, level);
    warmImportedMovers(this.renderer, this.scene, this.camera); // no mid-round shader compile when a mover model arrives
    return house;
  }

  buildTruck() { return VX.buildTruck(this); }

  /** The truck rolls its shutter down and drives off; damaged pieces burst on the way. */
  startDriveOff(damagedIds) {
    this.drive = { t: 0, damaged: new Set(damagedIds), burst: false };
    if (this.loadSign) this.loadSign.visible = false; // the LOAD ZONE marking disappears as the truck leaves
    for (const v of this.items.values()) {
      if (v.obj.userData.dropTo !== undefined) v.obj.position.y = v.obj.userData.dropTo; // the last piece may still be dropping in
      if (v.data?.state === 'loaded') this.rememberCargoPose(v.obj);
    }
    this.shutter.visible = true;
    if (this.truckParts) { this.truckParts.shell.visible = true; this.truckWalls(this.camera, null); }
  }
  rememberCargoPose(obj) {
    obj.userData.drivePose ??= { x: obj.position.x, z: obj.position.z, yaw: obj.rotation.y };
    return obj.userData.drivePose;
  }

  resetDrive() {
    if (!this.drive) return;
    this.drive = null;
    this.truckGroup.position.set(0, 0, 0);
    this.truckGroup.rotation.y = 0;
    for (const { obj } of this.items.values()) {
      const pose = obj.userData.drivePose;
      if (!pose) continue;
      obj.position.x = pose.x;
      obj.position.z = pose.z;
      obj.rotation.y = pose.yaw;
      delete obj.userData.drivePose;
    }
    if (this.loadSign) this.loadSign.visible = true;
    this.shutter.visible = false; this.shutter.scale.y = 0.001;
    if (this.truckParts) this.truckParts.shell.visible = false;
    if (this.ramp && this.rampHome) { this.ramp.position.set(this.rampHome.x, this.rampHome.y, 0); this.ramp.rotation.z = this.rampHome.rot; this.ramp.visible = true; }
  }

  // ---------- sync ----------
  /** server position → drawn position (adds fl and y; z moves back over the ground floor). Safe to call twice. */
  project(o) {
    const L = this.level;
    if (!o || o.x === undefined || o.fl !== undefined || !L) return o;
    o.fl = L.floorOf(o.z); o.y = L.renderY(o.x, o.z); o.z -= FLOOR_DZ * o.fl;
    return o;
  }

  apply(snap, myId) {
    this.snap = snap;
    this.myId = myId;
    const lv = snap.level;
    const lvKey = lv && JSON.stringify([lv.seed, lv.classic, lv.exact, lv.mansion, lv.tutorial, lv.floors || 1]);
    if (lv && this.levelKey !== lvKey) {
      this.levelKey = lvKey;
      this.buildHouse(levelFromSnapshot(lv));
      for (const v of this.items.values()) this.scene.remove(v.obj);
      this.items.clear();
    }
    // multi-floor houses: the server keeps each floor in its own strip of the map; draw everything stacked over the
    // ground floor instead (fl = floor, y = height, z back over the footprint). Done once per snapshot, in place.
    if ((this.level?.floors || 1) > 1) {
      for (const p of snap.players) this.project(p);
      for (const it of snap.items) if (it.state !== 'loaded') this.project(it);
      this.project(snap.cat);
    }
    // players
    const seen = new Set();
    for (const p of snap.players) {
      seen.add(p.id);
      let v = this.players.get(p.id);
      const partner = !!this.partners?.has(p.id); // sabotage: my fellow saboteur (only I see this)
      if (!v || v.char !== p.char || v.name !== p.name || v.suit !== p.suit || v.custom !== p.custom || (v.team || 0) !== (p.team || 0) || !!v.partner !== partner || v.pal !== this.pal) {
        if (v) {
          this.disposePlayerExtras(p.id, v);
          this.scene.remove(v.root);
        }
        const root = makeMover(p.char, SUITS.find(x => x.id === p.suit)?.color ?? null, p.custom);
        const label = sprite(teamMark(p.team) + p.name, { fg: p.team ? TEAM_COLORS[p.team - 1] : '#fff', stroke: '#000', font: '700 40px "Barlow Semi Condensed", system-ui, sans-serif' }); // team games: names in team colours
        label.position.y = 2.5; root.add(label);
        const ready = sprite('✅ READY', { fg: '#55ffcc', stroke: '#171310', font: '700 40px "Barlow Semi Condensed", system-ui, sans-serif' }, [2, 0.5]);
        ready.position.y = 3.05; ready.visible = false; root.add(ready);
        root.position.set(p.x, 0, p.z);
        this.scene.add(root);
        if (p.team) { // a team-coloured ring at their feet
          const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.55, 28), new THREE.MeshBasicMaterial({ color: TEAM_COLORS[p.team - 1], transparent: true, opacity: 0.85, depthWrite: false }));
          ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; root.add(ring);
        }
        if (partner) { const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.58, 28), new THREE.MeshBasicMaterial({ color: 0xe63946, transparent: true, opacity: 0.9, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; root.add(ring); }
        v = { root, char: p.char, name: p.name, suit: p.suit, custom: p.custom, team: p.team || 0, partner, label, ready, face: p.face, pal: this.pal };
        this.players.set(p.id, v);
      }
      v.ready.visible = !!p.ready && (snap.phase === 'results' || snap.phase === 'lobby');
      v.data = p;
      // energy meter over the head: shows while it's below full, or while injured
      const en = p.energy ?? 1, hurt = p.injured > 0;
      const showE = (en < 0.99 || hurt) && snap.phase === 'playing' && !p.out;
      if (showE) {
        const bucket = (hurt ? 'i' + Math.ceil(p.injured) : 'e' + Math.round(en * 20)) + this.pal;
        if (!v.energy) { v.energy = sprite('', {}, [1.7, 0.31]); v.energy.position.y = 3.35; v.energy.renderOrder = 12; v.root.add(v.energy); }
        if (v.energyKey !== bucket) { v.energyKey = bucket; v.energy.material.map?.dispose(); v.energy.material.map = energyTexture(en, p.injured); v.energy.material.needsUpdate = true; }
      }
      if (v.energy) v.energy.visible = showE;
      const faded = p.out || p.ghost; // knocked out, or (sabotage) a ghost mover who was wrongly voted out
      v.root.traverse(o => { if (o.userData.isXray) { o.visible = !p.out; return; } if (o.userData.blob || o.userData.keepMat) return; /* the blob shadow, revive ring, and chat bubbles keep their own material */ if (o.material && o !== v.label) { o.material.transparent = faded; o.material.opacity = p.out ? 0.35 : p.ghost ? 0.45 : 1; } });
      this.updateReviveRing(v, p, snap.phase === 'playing' && !p.out);
    }
    for (const [id, v] of this.players) if (!seen.has(id)) { this.disposePlayerExtras(id, v); this.scene.remove(v.root); this.players.delete(id); }

    // items
    const seenI = new Set();
    for (const it of snap.items) {
      seenI.add(it.id);
      const prevData = this.items.get(it.id)?.data; // before any rebuild below (for the before/after swap)
      const look = it.look ?? (((snap.level?.seed ?? 1) + [...String(it.id)].reduce((hash, c) => Math.imul(hash, 31) + c.charCodeAt(0), 0)) >>> 0);
      const key = `${look}|${it.state === 'loaded'}|${it.wrapped}|${it.assembled}|${it.type}|${it.tell || ''}|${it.count ?? ''}`; // a relabelled box or a new tell redraws it
      let v = this.items.get(it.id);
      if (!v || v.key !== key) {
        // before → after under a dust cloud: keep the old look until the cloud is thick, then swap
        const transform = v && prevData?.state === 'floor' && it.state === 'floor' && (prevData.assembled !== it.assembled || prevData.wrapped !== it.wrapped);
        if (v && !transform) this.scene.remove(v.obj);
        if (v?.oldObj) this.scene.remove(v.oldObj);
        const obj = makeItem(it.type, { wrapped: it.wrapped, assembled: it.assembled, loaded: it.state === 'loaded', dims: it.g, count: it.count, look });
        if (it.tell) addTell(obj, it.tell);
        obj.position.set(it.x, 0, it.z);
        this.scene.add(obj);
        const bar = sprite('', {}, [1.4, 0.22]); bar.visible = false; bar.position.y = 1.9; obj.add(bar);
        const oldObj = transform ? v.obj : null;
        if (oldObj) { obj.visible = false; oldObj.children.forEach(c => { if (c.isSprite) c.visible = false; }); }
        v = { obj, key, bar, barP: -1, oldObj, swapT: oldObj ? 0.45 : 0 };
        this.items.set(it.id, v);
        if (it.state === 'loaded' && it.g) {
          const wp = gridToWorld(it.g.x, it.g.z, it.g.y, it.g.w, it.g.d);
          obj.position.set(wp.x, wp.y + 3, wp.z); // drops in from above
          obj.userData.dropTo = wp.y;
        }
      }
      if (prevData && prevData.state === 'floor') {
        if (prevData.assembled && !it.assembled) this.finishFx(it.x, it.z, it.type, 'disassemble', it);
        else if (!prevData.wrapped && it.wrapped) this.finishFx(it.x, it.z, it.type, 'wrap', it);
      }
      v.data = it;
      if (it.value !== undefined && it.state !== 'loaded') { // pulled out and left outside: losing value
        const pctV = Math.round(it.value * 100);
        if (v.valP !== pctV) {
          v.valP = pctV;
          if (!v.val) { v.val = sprite('', {}, [1.3, 0.42]); v.val.position.y = 2.2; v.obj.add(v.val); }
          v.val.material.map?.dispose();
          v.val.material.map = labelTexture(`${pctV <= 30 ? '🍂' : '⏳'} ${pctV}%`, { bg: pctV <= 30 ? '#7a3b12' : '#3a2a1a', fg: '#ffd166', font: '700 40px "Barlow Semi Condensed", system-ui, sans-serif', w: 220, h: 72 });
          v.val.material.needsUpdate = true;
        }
        v.val.visible = true;
      } else if (v.val) v.val.visible = false;
      // packing lives on the mover (the pile has no task of its own)
      const task = it.task || snap.players.filter(q => q.task?.kind === 'pack' && q.task.id === it.id).map(q => q.task)[0];
      if (task) {
        const pct = `${task.kind}${Math.round(task.p * 10)}`;
        if (pct !== v.barP) {
          v.barP = pct;
          v.bar.material.map?.dispose();
          v.bar.material.map = progressTexture(task.p, task.kind);
          v.bar.material.needsUpdate = true;
        }
        v.bar.visible = true;
      } else v.bar.visible = false;
    }
    for (const [id, v] of this.items) if (!seenI.has(id)) { this.scene.remove(v.obj); this.items.delete(id); }
    this.applySabotage(snap);
  }

  setGhostCells(cells) {
    const key = JSON.stringify(cells);
    if (key === this.ghostKey) return;
    this.ghostKey = key;
    this.ghost.clear();
    for (const [cx, cy, cz] of cells) {
      const m = new THREE.Mesh(this.cellGeo, this.ghostMat);
      m.position.set(-cz * CELL, cy * CELL + CELL / 2, cx * CELL);
      this.ghost.add(m);
    }
  }

  /** occupancy from the snapshot: occ[x][z][y] = item id */
  occupancy() {
    const occ = Array.from({ length: GRID.W }, () => Array.from({ length: GRID.D }, () => new Array(GRID.H).fill(null)));
    for (const it of this.snap?.items || []) {
      if (!it.g) continue;
      for (const [cx, cy, cz] of cellsOf(it)) if (occ[it.g.x + cx]?.[it.g.z + cz]) occ[it.g.x + cx][it.g.z + cz][it.g.y + cy] = it.id;
    }
    return occ;
  }

  heights() {
    const h = Array.from({ length: GRID.W }, () => new Array(GRID.D).fill(0));
    for (const it of this.snap?.items || []) {
      if (!it.g) continue;
      for (const [cx, cy, cz] of cellsOf(it)) { const x = it.g.x + cx, z = it.g.z + cz; if (h[x]) h[x][z] = Math.max(h[x][z], it.g.y + cy + 1); }
    }
    return h;
  }

  /** a persistent sign over one mover (e.g. TRAINING COMPLETE) */
  setBanner(id, text) {
    const v = this.players.get(id);
    if (!v) return;
    if (v.banner) { v.root.remove(v.banner); v.banner = null; }
    if (!text) return;
    v.banner = sprite(text, { fg: '#171310', bg: '#55ffcc', font: '700 36px "Barlow Semi Condensed", system-ui, sans-serif', w: 420, h: 72 }, [3.6, 0.62]);
    v.banner.position.y = 3.2; v.root.add(v.banner);
  }

  emote(id, text) {
    const v = this.players.get(id);
    if (!v) return;
    const s = sprite(text, { font: '700 52px "Barlow Semi Condensed", system-ui, sans-serif', fg: '#fff', stroke: '#2a1a5e', w: 192, h: 80 }, [1.4, 0.58]);
    s.position.set(v.root.position.x, 2.7, v.root.position.z);
    this.scene.add(s);
    this.emotes.push({ s, t: 0 });
  }

  /** colour assist changed: rebuild what was drawn in the old colours (names, rings, meters, warnings) */
  setPalette(key) {
    this.pal = key;
    for (const v of this.items.values()) { const w = v.obj?.userData?.warn; if (w) { v.obj.remove(w); v.obj.userData.warn = null; } }
    for (const v of this.players.values()) if (v.reviveRing) v.reviveRing.userData.key = '';
    for (const tag of this.duelTags.values()) tag.texKey = '';
  }

  /** Switch camera mode between 'overhead' (default) and 'ots' (over-the-shoulder). Pass playerId for a per-pane split-screen override. */
  setCameraAngle(mode, playerId = null) {
    const next = mode === 'ots' ? 'ots' : 'overhead';
    if (playerId !== null && playerId !== undefined) {
      this.paneCameraAngles.set(playerId, next);
      if (this.panes) {
        const pa = this.panes.find(p => p.id === playerId);
        if (pa) pa.cameraAngle = next;
      }
      if (playerId === this.myId) this.cameraAngle = next;
    } else {
      this.cameraAngle = next;
    }
    return next;
  }

  /** Active camera angle ('overhead' | 'ots') for the given playerId or default view. */
  getCameraAngle(playerId = null) {
    if (playerId !== null && playerId !== undefined && this.paneCameraAngles.has(playerId)) {
      return this.paneCameraAngles.get(playerId);
    }
    return this.cameraAngle || 'overhead';
  }

  /** Toggle aerial overview of the house and yard while lobby game-type settings are open. */
  setLobbyAerialView(enabled) {
    this.lobbyAerial = !!enabled;
    if (this.lobbyAerial) this.camera.clearViewOffset();
    return this.lobbyAerial;
  }

  /** Orbit the menu camera to a distinct hero angle of the moving truck for each menu screen. */
  setMenuScreenAngle(screenName) {
    const raw = String(screenName || 'home').toLowerCase().trim();
    const resolved = MENU_SCREEN_ALIASES[raw] || (MENU_SCREEN_ANGLES[raw] ? raw : raw === 'lobby' ? 'lobby' : 'home');
    this.menuScreen = resolved;
    return resolved;
  }

  /** Attach a crisp overhead speech bubble sprite above a mover's head; auto-fades after durationMs. */
  showChatBubble(playerId, text, durationMs = 3500) {
    const clean = String(text ?? '').trim().slice(0, 72);
    if (!clean) return;
    const target = this.players.get(playerId) || this.lobbyCrew?.get(playerId);
    if (!target?.root) return;
    this.clearChatBubble(playerId);
    const { tex, width, height } = chatBubbleTexture(clean);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
    const baseH = height > 96 ? 1.06 : 0.78;
    const baseW = Math.min(4.6, baseH * (width / height));
    sp.scale.set(baseW, baseH, 1);
    sp.position.y = 3.55;
    sp.renderOrder = 15;
    sp.userData.keepMat = true;
    target.root.add(sp);
    this.chatBubbles.set(playerId, {
      root: target.root,
      sprite: sp,
      t: 0,
      duration: Math.max(0.5, (Number(durationMs) || 3500) / 1000),
      baseW,
      baseH,
    });
  }

  clearChatBubble(playerId) {
    const existing = this.chatBubbles.get(playerId);
    if (!existing) return;
    existing.root?.remove(existing.sprite);
    existing.sprite.material.map?.dispose();
    existing.sprite.material.dispose();
    this.chatBubbles.delete(playerId);
  }

  disposePlayerExtras(playerId, v) {
    this.clearChatBubble(playerId);
    if (v?.reviveRing) {
      v.root.remove(v.reviveRing);
      v.reviveRing.geometry?.dispose();
      v.reviveRing.material?.map?.dispose();
      v.reviveRing.material?.dispose();
      v.reviveRing = null;
    }
  }

  updateReviveRing(v, p, active) {
    const show = !!p.downed && active;
    if (!show) {
      if (v.reviveRing) v.reviveRing.visible = false;
      return;
    }
    if (!v.reviveRing) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 256;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const matRing = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), matRing);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.08;
      mesh.renderOrder = 6;
      mesh.userData = { keepMat: true, canvas, tex, key: '' };
      v.root.add(mesh);
      v.reviveRing = mesh;
    }
    const prog = Math.max(0, Math.min(1, Number(p.reviveProg) || 0));
    const step = Math.round(prog * 60);
    const key = `${step}|${this.pal}`;
    if (v.reviveRing.userData.key !== key) {
      v.reviveRing.userData.key = key;
      drawReviveRing(v.reviveRing.userData.canvas, prog);
      v.reviveRing.userData.tex.needsUpdate = true;
    }
    v.reviveRing.visible = true;
  }

  updateDuelTags(snap, t, myFl) {
    const duels = snap?.phase === 'playing'
      ? (Array.isArray(snap.duels) ? snap.duels : snap.duel ? [snap.duel] : [])
      : [];
    const activeKeys = new Set();
    for (const d of duels) {
      if (!d) continue;
      const key = String(d.item ?? `${d.a}:${d.b}`);
      activeKeys.add(key);
      const va = d.a ? this.players.get(d.a) : null;
      const vb = d.b ? this.players.get(d.b) : null;
      const itemView = d.item ? this.items.get(d.item) : null;
      let mx = 0, my = 0, mz = 0, fl = 0;
      if (va && vb) {
        mx = (va.root.position.x + vb.root.position.x) * 0.5;
        my = (va.root.position.y + vb.root.position.y) * 0.5;
        mz = (va.root.position.z + vb.root.position.z) * 0.5;
        fl = va.data?.fl ?? vb.data?.fl ?? 0;
      } else if (va || vb) {
        const who = va || vb;
        mx = who.root.position.x; my = who.root.position.y; mz = who.root.position.z;
        fl = who.data?.fl ?? 0;
      } else if (itemView) {
        mx = itemView.obj.position.x; my = itemView.obj.position.y; mz = itemView.obj.position.z;
        fl = itemView.data?.fl ?? 0;
      } else continue;
      let tag = this.duelTags.get(key);
      const secs = d.t > 0 ? Math.ceil(d.t) : 0;
      const texKey = `${secs}|${this.pal}`;
      if (!tag) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: duelTagTexture(secs), transparent: true, depthTest: false, depthWrite: false }));
        sp.scale.set(2.9, 0.78, 1);
        sp.renderOrder = 14;
        this.scene.add(sp);
        tag = { sprite: sp, texKey, fl };
        this.duelTags.set(key, tag);
      } else if (tag.texKey !== texKey) {
        tag.texKey = texKey;
        tag.sprite.material.map?.dispose();
        tag.sprite.material.map = duelTagTexture(secs);
        tag.sprite.material.needsUpdate = true;
      }
      tag.fl = fl;
      tag.sprite.position.set(mx, my + 3.25 + (this.calm ? 0 : Math.sin(t * 7) * 0.14), mz);
      tag.sprite.visible = !this.lobbyMover && fl === myFl;
    }
    for (const [key, tag] of this.duelTags) {
      if (!activeKeys.has(key)) {
        this.scene.remove(tag.sprite);
        tag.sprite.material.map?.dispose();
        tag.sprite.material.dispose();
        this.duelTags.delete(key);
      }
    }
  }

  updateChatBubbles(dt, t) {
    for (const [playerId, b] of this.chatBubbles) {
      b.t += dt;
      if (b.t >= b.duration || !b.sprite.parent) {
        this.clearChatBubble(playerId);
        continue;
      }
      const enter = Math.min(1, b.t / 0.14);
      const scale = 0.72 + 0.28 * (1 - (1 - enter) * (1 - enter));
      const left = b.duration - b.t;
      const fade = left < 0.45 ? Math.max(0, left / 0.45) : 1;
      b.sprite.scale.set(b.baseW * scale, b.baseH * scale, 1);
      b.sprite.material.opacity = fade;
      b.sprite.position.y = 3.55 + (this.calm ? 0 : Math.sin(t * 3 + b.t) * 0.04);
    }
  }

  /** Compute target and offset for a walking mover in either 'overhead' or 'ots' (over-the-shoulder) mode. */
  computePlayerCamera(me, mode, yaw, zoom, otsState, dt, outTarget) {
    if (mode === 'ots') {
      const face = this.players.get(me.id)?.face ?? me.face ?? 0;
      if (otsState.yaw === null || otsState.yaw === undefined) otsState.yaw = face;
      else {
        let df = face - otsState.yaw;
        df = Math.atan2(Math.sin(df), Math.cos(df));
        otsState.yaw += df * (1 - Math.exp(-6 * dt));
      }
      const heading = otsState.yaw + (yaw || 0);
      const sinH = Math.sin(heading), cosH = Math.cos(heading);
      const back = 5.5 * zoom, high = 3.8 * zoom, shoulder = 0.65, ahead = 3.0;
      outTarget.set(me.x + sinH * ahead, (me.y || 0) + 1.45, me.z + cosH * ahead);
      return [-sinH * (back + ahead) - cosH * shoulder, high - 1.45, -cosH * (back + ahead) + sinH * shoulder];
    }
    otsState.yaw = null;
    outTarget.set(me.x, me.y || 0, me.z);
    let ox = 0, oy = 13 * zoom, oz = 8 * zoom;
    if (yaw) {
      const c = Math.cos(yaw), sn = Math.sin(yaw);
      [ox, oz] = [ox * c + oz * sn, -ox * sn + oz * c];
    }
    return [ox, oy, oz];
  }
  /** camera shake: `t` seconds at `amp` metres (a crunch is the default; small knocks use less) */
  shake(t = 0.4, amp = 0.5) { if (!this.noShake && t >= (this.shakeT || 0)) { this.shakeT = t; this.shakeAmp = amp; } }
  /** a quick widening of the view (a dash feels fast); decays by itself */
  kick(deg = 5) { if (!this.noShake) this.fovKick = Math.max(this.fovKick || 0, deg); }
  /** a piece settles: it squashes in and pops back */
  popItem(id) { const v = this.items.get(id); if (v?.obj && !v.obj.userData.pop) v.obj.userData.pop = 0.3; }
  /** little dust where feet or a drop land */
  scuff(x, z, scale = 0.45) { this.puff(x, 0.12, z, scale, 0xb39f80, 0.7, 0.35); }

  /** little physics particles: shards, dust, confetti */
  burst(x, y, z, colors, n = 18, speed = 4, life = 1.2, size = 1) {
    if (this.calm) { n = Math.min(n, 4); speed *= 0.5; life = Math.min(life, 0.8); } // reduced motion: a few specks instead of a shower
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.partGeo, new THREE.MeshBasicMaterial({ color: colors[i % colors.length], transparent: true }));
      m.position.set(x, y + (this.fxAt?.y || 0), z); m.scale.setScalar(size * (0.6 + Math.random() * 0.8));
      const a = Math.random() * Math.PI * 2, up = 0.5 + Math.random();
      m.userData = { v: new THREE.Vector3(Math.cos(a) * speed * Math.random(), up * speed, Math.sin(a) * speed * Math.random()), life, t: 0, spin: (Math.random() - 0.5) * 12, fl: this.fxAt?.fl || 0, y0: this.fxAt?.y || 0 };
      this.scene.add(m); this.parts.push(m);
    }
  }
  /** how big a dust cloud a piece kicks up: lamps/boxes small, beds/tables/desks/couches big */
  dustScale(type) {
    const t = ITEM_TYPES[type];
    if (!t) return 0.6;
    const size = (t.cells ? t.cells.length : t.w * t.d * (t.h || 1));
    return size >= 6 ? 1.9 : size >= 3 ? 1.5 : size >= 2 ? 1.25 : 0.65;
  }
  /** one soft billowing puff */
  puff(x, y, z, scale, color, life = 1.1, rise = 0.6) {
    const m = VX.puffMesh(color);
    m.position.set(x + (Math.random() - 0.5) * scale * 1.4, y + (this.fxAt?.y || 0) + Math.random() * 0.3 * scale, z + (Math.random() - 0.5) * scale * 1.4);
    const s0 = (0.4 + Math.random() * 0.4) * scale;
    m.scale.setScalar(s0);
    m.userData = { fl: this.fxAt?.fl || 0, t: 0, life: life * (0.8 + Math.random() * 0.4), s0, grow: 1.6 + Math.random(), vy: rise * (0.6 + Math.random() * 0.6), vx: (Math.random() - 0.5) * 0.6 * scale, vz: (Math.random() - 0.5) * 0.6 * scale };
    this.scene.add(m); this.puffs.push(m);
  }
  dustCloud(x, z, type, kind, n = 1) {
    if (this.calm) n = Math.min(n, 1);
    const sc = this.dustScale(type);
    const colors = kind === 'wrap' ? [0xb9c1d9, 0x9aa6c8, 0xd5d9e6] : [0xb39f80, 0x8f826e, 0xcdc4b4];
    for (let i = 0; i < n; i++) this.puff(x, 0.15 + Math.random() * 0.4 * sc, z, sc, colors[i % colors.length], kind === 'wrap' ? 0.9 : 1.3, kind === 'wrap' ? 0.9 : 0.5);
  }
  finishFx(x, z, type, kind, at) { // the job's done: one big burst (`at` = the piece, so upstairs dust is drawn upstairs and only shown there)
    this.fxAt = at || null;
    this.dustCloud(x, z, type, kind, Math.round(8 + 10 * this.dustScale(type)));
    if (kind === 'disassemble') this.burst(x, 0.8, z, [0x9aa3b8, 0x6b7080], 6, 3, 0.9, 0.5); // a few bolts
    this.fxAt = null;
  }

  crunchFx() { this.burst(15.4, 2.2, 0, [0xf2d16b, 0xffffff, 0xe63946], 26, 5, 1.1); }
  dropFx(x, y, z) { this.burst(x, y, z, [0xbfb8d6, 0x8f88aa], 10, 1.6, 0.6, 0.7); }
  confetti(x, z) { this.burst(x, 4, z, [0xff8a3d, 0x55ffcc, 0xffd166, 0xa66cff, 0x7bd84a], 80, 6, 2.6, 0.8); }

  /** Where the training objective is right now: an item, or the truck ramp. */
  objectivePos() {
    const id = this.tutorialTarget;
    if (!id || !this.snap) return null;
    if (id === 'ramp') return { x: 11.2, z: 0 };
    const it = this.snap.items.find(i => i.id === id);
    return it && it.state !== 'loaded' ? { x: it.x, z: it.z } : null;
  }

  /** 🆘 beacon: a pulsing ring + light pillar where someone needs a hand. */
  ping(x, z, y = 0, fl = 0) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.1, 32), new THREE.MeshBasicMaterial({ color: 0xff4466, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08; g.add(ring);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 6, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xff4466, transparent: true, opacity: 0.5, depthWrite: false }));
    pillar.position.y = 3; g.add(pillar);
    const icon = sprite('🆘', { font: '700 64px "Barlow Semi Condensed", system-ui, sans-serif', w: 96, h: 96 }, [1, 1]); icon.position.y = 3.4; g.add(icon);
    g.position.set(x, y, z);
    this.scene.add(g);
    this.pings.push({ g, ring, t: 0, fl });
  }

  /** Sabotage (pack the house): dark rooms, a packed/total meter on each room's floor, light switches, the pad crate. */
  applySabotage(snap) {
    const sab = snap.sab, L = this.level;
    if (!sab || !L) { if (this.sabGroup) { this.scene.remove(this.sabGroup); this.sabGroup = null; this.sabCache = null; } return; }
    if (!this.sabGroup || this.sabGroup.userData.seed !== L.seed) {
      if (this.sabGroup) this.scene.remove(this.sabGroup);
      this.sabGroup = new THREE.Group(); this.sabGroup.userData.seed = L.seed; this.scene.add(this.sabGroup);
      this.sabCache = { dark: new Map(), meters: new Map() };
      // a light switch just inside each room's corner (the saboteurs' "lights out")
      const plate = new THREE.BoxGeometry(0.08, 0.26, 0.16), pm = new THREE.MeshLambertMaterial({ color: 0xf4ead8 }), tm = new THREE.MeshBasicMaterial({ color: 0xe63946 });
      for (const [ri] of sab.total) {
        const r = L.rooms[ri], y0 = (r.storey || 0) * STOREY_H;
        const sw = new THREE.Mesh(plate, pm); sw.position.set(r.x0 + 0.22, y0 + 1.15, r.z0 + 0.5);
        const tg = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 0.05), tm); tg.position.set(0.05, 0, 0); sw.add(tg);
        this.sabGroup.add(sw);
      }
    }
    const C = this.sabCache;
    // dark rooms: a deep shadow over the room
    const darkNow = new Set(sab.dark || []);
    for (const [ri, m] of C.dark) if (!darkNow.has(ri)) { this.sabGroup.remove(m); C.dark.delete(ri); }
    for (const ri of darkNow) if (!C.dark.has(ri)) {
      const r = L.rooms[ri]; if (!r) continue;
      const m = new THREE.Mesh(new THREE.BoxGeometry(r.x1 - r.x0, 2.5, r.z1 - r.z0), new THREE.MeshBasicMaterial({ color: 0x05040a, transparent: true, opacity: 0.68, depthWrite: false }));
      m.position.set((r.x0 + r.x1) / 2, (r.storey || 0) * STOREY_H + 1.25, (r.z0 + r.z1) / 2); m.renderOrder = 5;
      this.sabGroup.add(m); C.dark.set(ri, m);
    }
    // room meters: "Kitchen 3/7" on the floor
    const left = new Map(sab.quota);
    for (const [ri, total] of sab.total) {
      const r = L.rooms[ri], packed = total - (left.get(ri) || 0), txt = `${r.name} ${packed}/${total}${packed === total ? ' ✓' : ''}`;
      let m = C.meters.get(ri);
      if (!m) {
        m = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.6), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
        m.rotation.x = -Math.PI / 2; m.position.set((r.x0 + r.x1) / 2, (r.storey || 0) * STOREY_H + 0.16, (r.z0 + r.z1) / 2 + 0.9); m.renderOrder = 4; // above rugs
        this.sabGroup.add(m); C.meters.set(ri, m);
      }
      if (m.userData.txt !== txt + this.pal) { m.userData.txt = txt + this.pal; m.material.map?.dispose(); m.material.map = labelTexture(txt, { fg: packed === total ? status().good : status().warn, stroke: '#171310', font: '700 44px "Barlow Semi Condensed", system-ui, sans-serif', w: 520, h: 96 }); m.material.needsUpdate = true; }
    }
    // the pad crate shows empty while the pads are stashed; a loosened wheel wobbles
    const crate = this.items.get('padcrate'); const pads = crate?.obj.getObjectByName('pads'); if (pads) pads.visible = !sab.padsOut;
    const t = performance.now() / 1000;
    for (const it of snap.items || []) if (it.tell === 'wheel') { const v = this.items.get(it.id); if (v) v.obj.rotation.z = Math.sin(t * 22) * 0.05; }
  }

  /** Screen point → truck grid cell (for drag-to-aim). null when not over the truck. */
  pickGrid(clientX, clientY) {
    const rc = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((clientX - rc.left) / rc.width) * 2 - 1, -((clientY - rc.top) / rc.height) * 2 + 1);
    this.raycaster.setFromCamera(v, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(TRUCK.floorY + CELL));
    const hit = new THREE.Vector3();
    // march along the ray and stop at the first stack (or bare floor) it actually touches, so a low gap between tall
    // stacks picks the gap you can see, not whatever the ray crosses at a fixed height
    const ray = this.raycaster.ray, hs = this.heights(), p = new THREE.Vector3();
    const top = TRUCK.floorY + GRID.H * CELL + 0.5;
    const t0 = ray.direction.y < 0 ? Math.max(0, (top - ray.origin.y) / ray.direction.y) : 0;
    for (let t = t0, end = t0 + 60; t < end; t += 0.05) {
      ray.at(t, p);
      if (p.y < TRUCK.floorY - 0.2) break;
      const cx = Math.floor((p.z - TRUCK.z0) / CELL), cz = Math.floor((TRUCK.bayX1 - p.x) / CELL);
      if (cx < 0 || cz < 0 || cx >= GRID.W || cz >= GRID.D) continue;
      if (p.y <= TRUCK.floorY + hs[cx][cz] * CELL + 0.02) return { gx: cx, gz: cz };
    }
    if (!ray.intersectPlane(plane, hit)) return null;
    const gx = Math.floor((hit.z - TRUCK.z0) / CELL), gz = Math.floor((TRUCK.bayX1 - hit.x) / CELL);
    if (gx < -1 || gz < -1 || gx > GRID.W || gz > GRID.D) return null;
    return { gx: Math.max(0, Math.min(GRID.W - 1, gx)), gz: Math.max(0, Math.min(GRID.D - 1, gz)) };
  }

  /** Which grid step looks like "up/down/left/right" on screen right now (D-pad). */
  gridStepFor(sx, sy) {
    const base = gridToWorld(1.5, 1.5, 0);
    const proj = (w) => new THREE.Vector3(w.x, TRUCK.floorY, w.z).project(this.camera);
    const o = proj(base);
    let best = null, bestDot = -Infinity;
    for (const [dgx, dgz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const q = proj(gridToWorld(1.5 + dgx, 1.5 + dgz, 0));
      const dx = q.x - o.x, dy = -(q.y - o.y), l = Math.hypot(dx, dy) || 1;
      const dot = (dx / l) * sx + (dy / l) * sy;
      if (dot > bestDot) { bestDot = dot; best = { dgx, dgz }; }
    }
    return best;
  }

  /** the guide arrow for one mover (split-screen draws it again for each pane) */
  updateArrow(me, snap, t) {
    // guide arrow
    this.arrow.visible = false;
    if (me && snap?.phase === 'playing' && !me.out && !me.spectator && !me.loadMode) {
      let tx = null, tz = null;
      const op = this.objectivePos();
      const fl = me.fl || 0, down = fl > 0 && this.level?.stairs?.find(st => st.b === fl - 1); // upstairs: the way down is the stairs
      if (op) { if (Math.hypot(op.x - me.x, op.z - me.z) > 1.8) { tx = op.x; tz = op.z; } }
      else if (this.showArrow === false) { /* guidance arrow turned off in settings */ }
      else if (snap.sab && snap.items.find(i => i.id === me.carry)?.type === 'flatbox') { // flat boxes: to a room's belongings, not the truck
        let bd = Infinity;
        for (const it of snap.items) if (it.type === 'stuff' && (it.fl || 0) === fl) { const d = Math.hypot(it.x - me.x, it.z - me.z); if (d < bd) { bd = d; tx = it.x; tz = it.z; } }
        if (bd < 2.2) tx = null;
      }
      else if (me.carry || (me.dolly && snap.items.find(i => i.id === me.dolly)?.stack?.length >= 3)) {
        if (down) { tx = (down.x0 + down.x1) / 2; tz = down.dir > 0 ? down.zh + 0.6 : down.zl - 0.6; } else { tx = 11.2; tz = 0; }
      }
      else {
        let bd = Infinity;
        for (const it of snap.items) {
          if ((it.fl || 0) !== fl) continue; // only what's on your floor
          if (ITEM_TYPES[it.type]?.tool && it.type !== 'stuff' && it.type !== 'pile') continue; // props aren't a destination
          if (it.state !== 'floor' && !(it.state === 'carried' && it.n === 1 && !it.carriers?.includes?.(me.id) && needsTwo(it.type, snap.twist === 'zerog'))) continue;
          const d = Math.hypot(it.x - me.x, it.z - me.z);
          if (d < bd) { bd = d; tx = it.x; tz = it.z; }
        }
        if (bd < 2.2) tx = null; // already there
      }
      if (tx !== null) {
        const pr = this.players.get(me.id)?.root.position;
        if (pr) {
          this.arrowPivot.position.set(pr.x, pr.y, pr.z);
          this.arrowPivot.rotation.y = Math.atan2(tx - pr.x, tz - pr.z) + Math.PI;
          this.arrow.position.z = -1.25;
          this.arrow.material.color.set(me.carry ? status().good : status().warn);
          this.arrow.material.opacity = 0.6 + Math.sin(t * 5) * 0.25;
          this.arrow.visible = true;
        }
      }
    }

  }

  /** the placement ghost in the truck for one mover */
  updateGhost(me, snap, t) {
    // ghost: where the carried piece will land, or which piece you'd pull out
    this.ghost.visible = false;
    if (me?.loadMode && me.cursor && me.carry) {
      const it = snap.items.find(i => i.id === me.carry);
      if (it) {
        const cells = shapeCells(it.type, me.cursor.rot);
        const h = this.heights();
        let y = 0, top = 0;
        const low = new Map();
        for (const [cx, cy, cz] of cells) { top = Math.max(top, cy); const k = cx + ',' + cz; if (!low.has(k) || low.get(k)[2] > cy) low.set(k, [cx, cz, cy]); }
        for (const [cx, cz, lo] of low.values()) y = Math.max(y, (h[me.cursor.gx + cx]?.[me.cursor.gz + cz] ?? 9) - lo);
        const ok = y + top < GRID.H;
        // fits, but breaks a packing rule? amber (or red if it would crush something), with the reason in the prompt
        const occ = this.occupancy(), types = new Map((snap.items || []).map(i => [i.id, { type: i.type }]));
        const chk = ok ? spotCheck({ cells: occ, items: types }, it.type, me.cursor.gx, me.cursor.gz, me.cursor.rot || 0) : null;
        this.ghostIssue = chk?.issue || null;
        this.setGhostCells(cells);
        const wp = gridToWorld(me.cursor.gx, me.cursor.gz, Math.min(y, GRID.H - 1 - top));
        this.ghost.position.set(wp.x, wp.y + (ok ? 0 : 0.4), wp.z);
        const st = status(), bad = !ok || !!this.ghostIssue?.bad;
        this.ghostMat.color.set(!ok ? st.bad : this.ghostIssue ? (this.ghostIssue.bad ? st.bad : (assistOn() ? st.warn : 0xffb340)) : st.good);
        this.ghostMat.wireframe = assistOn() && bad; // not colour alone: a see-through cage means it won't work
        this.ghostMat.opacity = 0.3 + Math.sin(t * 6) * 0.1;
        this.ghost.visible = true;
        this.ghostOk = ok;
        this.ghostY = y;
      }
    } else if (me?.loadMode && me.unloading && me.cursor) {
      const occ = this.occupancy();
      const col = occ[me.cursor.gx]?.[me.cursor.gz] || [];
      let id = null;
      for (let y = GRID.H - 1; y >= 0; y--) if (col[y]) { id = col[y]; break; }
      const it = id && snap.items.find(i => i.id === id);
      this.pullTarget = it ? ITEM_TYPES[it.type].label : null;
      if (it) {
        this.setGhostCells(cellsOf(it));
        const wp = gridToWorld(it.g.x, it.g.z, it.g.y);
        this.ghost.position.set(wp.x, wp.y + 0.05, wp.z);
        this.ghostMat.color.set(0xffd166);
        this.ghostMat.opacity = 0.35 + Math.sin(t * 6) * 0.15;
        this.ghost.visible = true;
      } else {
        this.setGhostCells([[0, 0, 0]]);
        const wp = gridToWorld(me.cursor.gx, me.cursor.gz, 0);
        this.ghost.position.set(wp.x, wp.y, wp.z);
        this.ghostMat.color.set(0x888899); this.ghostMat.opacity = 0.2;
        this.ghost.visible = true;
      }
    }

  }

  // ---------- floors and split-screen ----------
  /** does something at `o` show for a mover on floor `myFl`? */
  seenOn(myFl, o) { const f = o.fl || 0; return f === myFl || (Math.abs(f - myFl) <= 1 && Math.abs((o.y || 0) - f * STOREY_H) > 0.01); }
  /** floors above a mover are lifted off; pings and the cat follow their floor */
  showFloor(myFl) {
    (this.storeys || []).forEach((g, k) => { if (k) g.visible = k <= myFl; });
    for (const pg of this.pings || []) pg.g.visible = (pg.fl || 0) === myFl;
    for (const tag of this.duelTags?.values() || []) tag.sprite.visible = !this.lobbyMover && (tag.fl || 0) === myFl;
    if (this.cat) this.cat.visible = myFl === 0;
  }
  /** put every mover and thing on show for a mover on floor `myFl` (for the extra split-screen panes) */
  applyFloor(myFl) {
    this.showFloor(myFl);
    for (const v of this.players.values()) if (v.root.userData.seeObj) v.root.visible = this.seenOn(myFl, v.root.userData.seeObj);
    for (const v of this.items.values()) if (v.obj.userData.seeObj) v.obj.visible = this.seenOn(myFl, v.obj.userData.seeObj);
  }
  /**
   * Split-screen for couch co-op: `ids` = the movers on this screen, in order (the first is this tab's main player).
   * Entries may be player IDs or `{ id, cameraAngle }`; optional `options.cameraAngles` maps playerId -> 'overhead' | 'ots'.
   * 1 pane fills the screen, 2 sit side by side, 3 and 4 are a 2×2 grid. Pass [] to go back to one full view.
   */
  setPanes(ids, options = null) {
    const old = new Map((this.panes || []).map(p => [p.id, p]));
    const angles = options?.cameraAngles || options || null;
    const list = (ids || []).map(entry => (typeof entry === 'object' && entry !== null ? entry : { id: entry }));
    this.panes = list.length > 1 ? list.map((entry, i) => {
      const id = entry.id;
      const prev = old.get(id);
      const optAngle = entry.cameraAngle ?? (angles instanceof Map ? angles.get(id) : angles?.[id]);
      const cameraAngle = optAngle ? (optAngle === 'ots' ? 'ots' : 'overhead') : (prev?.cameraAngle || null);
      if (cameraAngle) this.paneCameraAngles.set(id, cameraAngle);
      if (prev) { prev.cameraAngle = cameraAngle; return prev; }
      return {
        id, yaw: 0, tyaw: 0, cameraAngle, otsState: { yaw: null },
        cam: i ? new THREE.PerspectiveCamera(42, 1, 0.1, 200) : this.camera, target: new THREE.Vector3(), look: null,
      };
    }) : null;
    this.resize();
  }
  /** a pane's rectangle in CSS pixels */
  paneRect(i, n, W, H) {
    if (n === 2) return { x: i * W / 2, y: 0, w: W / 2, h: H };
    if (n === 3 && i === 2) return { x: W / 4, y: H / 2, w: W / 2, h: H / 2 }; // the lone bottom pane sits in the middle
    return { x: (i % 2) * W / 2, y: Math.floor(i / 2) * H / 2, w: W / 2, h: H / 2 };
  }
  /** the camera of an extra pane (the first pane uses the main camera and its own smoothing) */
  paneCamera(pa, me, dt) {
    let ox, oy, oz;
    if (this.drive || !me) {
      pa.target.copy(this.camTarget);
      [ox, oy, oz] = this.camOff;
    } else if (me.loadMode) {
      pa.target.set(15.2, 1.5, 0);
      [ox, oy, oz] = [-6, 11, 9];
      if (pa.tyaw) { const c = Math.cos(pa.tyaw), sn = Math.sin(pa.tyaw); [ox, oz] = [ox * c + oz * sn, -ox * sn + oz * c]; }
    } else {
      const mode = pa.cameraAngle || this.getCameraAngle(pa.id);
      const zoom = !this.lobbyMover ? (this.camZoom || 1) : 1;
      pa.otsState ||= { yaw: null };
      [ox, oy, oz] = this.computePlayerCamera(me, mode, pa.yaw || 0, zoom, pa.otsState, dt, pa.target);
    }
    const k = 4, cam = pa.cam;
    if (!pa.look) { pa.look = pa.target.clone(); cam.position.set(pa.target.x + ox, pa.target.y + oy, pa.target.z + oz); }
    cam.position.x = damp(cam.position.x, pa.target.x + ox, k, dt);
    cam.position.y = damp(cam.position.y, pa.target.y + oy, k, dt);
    cam.position.z = damp(cam.position.z, pa.target.z + oz, k, dt);
    pa.look.lerp(pa.target, 1 - Math.exp(-k * dt));
    cam.lookAt(pa.look);
  }
  /** Apply the loading cutaway independently for each viewport. */
  truckWalls(cam, me) {
    if (!this.truckParts) return;
    const { sides, bulkhead, front } = this.truckParts;
    const loading = !!me?.loadMode && !this.drive;
    for (const mesh of [sides[-1], sides[1], bulkhead]) {
      const material = mesh.material;
      if (material.transparent === loading) continue;
      material.transparent = loading;
      material.opacity = loading ? 0.16 : 1;
      material.depthWrite = !loading;
      mesh.castShadow = !loading;
      material.needsUpdate = true;
    }
    for (const mesh of front) mesh.visible = !(loading && cam.position.x > TRUCK.bayX1 - 0.5);
  }
  /** draw every pane (the main player's last, so the HUD's ghost and prompts follow them) */
  renderPanes(dt, t) {
    const r = this.renderer, c = r.domElement, W = c.clientWidth || innerWidth, H = c.clientHeight || innerHeight, n = this.panes.length;
    r.setScissorTest(false); r.setViewport(0, 0, W, H); r.clear(); // (an empty 4th quarter shows dark, not the last frame)
    r.setScissorTest(true);
    const order = [...this.panes.keys()].slice(1).concat(0);
    for (const i of order) {
      const pa = this.panes[i], me = this.players.get(pa.id)?.data || null, rc = this.paneRect(i, n, W, H);
      if (i) this.paneCamera(pa, me, dt);
      const cam = pa.cam;
      cam.aspect = rc.w / rc.h; cam.fov = rc.w < rc.h ? 58 : 42; cam.updateProjectionMatrix();
      r.setViewport(rc.x, H - rc.y - rc.h, rc.w, rc.h); r.setScissor(rc.x, H - rc.y - rc.h, rc.w, rc.h);
      this.applyFloor(me?.fl || 0);
      this.updateArrow(me, this.snap, t); this.updateGhost(me, this.snap, t);
      this.truckWalls(cam, me);
      const tx = i ? pa.target.x : this.camTarget.x, tz = i ? pa.target.z : this.camTarget.z;
      const fx = Math.round(tx), fz = Math.round(tz);
      this.sun.target.position.set(fx, 0, fz); this.sun.position.set(fx + 12, 30, fz + 14);
      r.render(this.scene, cam);
    }
    r.setScissorTest(false);
    const full = this.players.get(this.myId)?.data; // leave the world as the main player sees it
    this.applyFloor(full?.fl || 0);
  }

  /** Rainy Day: a darker sky and falling streaks (one LineSegments, ~120 streaks). Off in safe / lite mode. */
  updateRain(snap, dt, t) {
    const on = snap?.twist === 'rain' && !this.safe && !RAIN_OFF;
    this.dim += ((on ? 1 : 0) - this.dim) * Math.min(1, dt * 2);
    if (this.dim < 0.005 && !on) { if (this.rain) this.rain.visible = false; this.hemi.intensity = 1.4; this.sun.intensity = 2.2; return; }
    this.hemi.intensity = 1.4 - 0.5 * this.dim; this.sun.intensity = 2.2 - 0.9 * this.dim;
    if (!this.rain) {
      const N = 120, pos = new Float32Array(N * 6);
      this.rainSeed = Array.from({ length: N }, () => [Math.random() * 36 - 18, Math.random() * 26, Math.random() * 28 - 14]);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaecbe8, transparent: true, opacity: 0.45, depthWrite: false }));
      this.rain.frustumCulled = false; this.scene.add(this.rain);
    }
    this.rain.visible = true;
    const a = this.rain.geometry.attributes.position, c = this.camTarget;
    this.rainSeed.forEach((s, i) => {
      s[1] -= 22 * dt; if (s[1] < 0) { s[1] += 26; s[0] = Math.random() * 36 - 18; s[2] = Math.random() * 28 - 14; }
      const x = c.x + s[0], z = c.z + s[2];
      a.setXYZ(i * 2, x, s[1], z); a.setXYZ(i * 2 + 1, x - 0.15, s[1] + 0.9, z);
    });
    a.needsUpdate = true;
  }

  /** Per-mover animation: derive speed from how far the (interpolated) mover really moved, pick the pose for what it is doing,
   *  ease towards it and apply it to the body and arms. Nothing is allocated per frame; arms are found once. */
  animate(v, p, snap, t, dt, rawSpeed) {
    const body = v.root.userData.body;
    let a = v.anim;
    if (!a) {
      const legL = body.userData.legL || null, legR = body.userData.legR || null;
      a = v.anim = { phase: 0, work: 0, speed: 0, idle: Math.random() * 6.28, downed: 0, cur: newPose(), tgt: newPose(), S: newState(), wasCarry: false, wasLoad: false, throwT: 0, throwKind: 0, arms: [], legL, legR, legLY: legL ? legL.position.y : 0, legRY: legR ? legR.position.y : 0 };
      body.rotation.order = 'YXZ'; // heading first, then lean and roll in the mover's own frame
      body.traverse(o => { if (o.userData.arm !== undefined) a.arms.push(o); });
    }
    const S = a.S, c = a.cur, lite = this.safe;
    a.speed += ((rawSpeed > 14 ? 0 : rawSpeed) - a.speed) * (1 - Math.exp(-dt * 10)); // teleports (stairs, respawn) are not running
    if (a.speed < 0.05) a.speed = 0;
    const iv = p.carry ? this.items.get(p.carry) : null, it = iv?.data;
    const ty = it && ITEM_TYPES[it.type];
    S.speed = a.speed; S.out = !!p.out; S.zeroG = !!snap?.zeroG; S.calm = this.calm; S.lite = lite;
    S.carry = it ? (it.n > 1 ? 2 : 1) : 0;
    S.heavy = ty ? (ty.heavy ? 1 : ty.furniture ? 0.4 : 0.1) : 0;
    S.side = 0;
    if (S.carry === 2) { const f = v.face, dx = it.x - p.x, dz = it.z - p.z; S.side = (dx * Math.cos(f) - dz * Math.sin(f)) / 0.8; } // which side of me the shared load hangs on
    S.loadMode = !!p.loadMode; S.dolly = !!(p.dolly || p.flatDolly) && !p.carry;
    S.task = p.task ? taskCode(p.task.kind) : 0;
    S.duel = false;
    const duelsList = Array.isArray(snap?.duels) ? snap.duels : snap?.duel ? [snap.duel] : null;
    if (duelsList) for (const d of duelsList) if (d && (d.a === p.id || d.b === p.id)) { S.duel = true; break; }
    S.injured = p.injured > 0 || !!p.downed; S.dash = !!p.dashing; S.energy = p.energy ?? 1;
    const carrying = !!p.carry;
    if (a.wasCarry && !carrying && !p.out) { a.throwKind = a.wasLoad ? 1 : 2; a.throwT = a.throwKind === 1 ? THROW_SECS : PLACE_SECS; } // let go: throw it in the truck / set it down
    else if (carrying && !a.wasCarry) v.squash = 0.25; // little squash when lifting
    a.wasCarry = carrying; a.wasLoad = !!p.loadMode;
    const tk = a.throwT > 0 ? a.throwKind : 0, total = a.throwKind === 1 ? THROW_SECS : PLACE_SECS;
    S.throwKind = tk; S.throwU = tk ? 1 - a.throwT / total : 0;
    if (a.throwT > 0) a.throwT -= dt;
    // gait: two carriers of one load step in time
    const sl = stepLength(S);
    if (S.carry === 2 && iv) { if (iv.gaitFrame !== this.fc) { iv.gaitFrame = this.fc; a.phase = iv.gaitPhase = advancePhase(a.phase, a.speed, dt, sl); } else a.phase = iv.gaitPhase; }
    else a.phase = advancePhase(a.phase, a.speed, dt, sl);
    a.work = (a.work + dt * c.workHz) % 6.283185307179586;
    targetPose(a.tgt, S);
    smoothPose(c, a.tgt, dt, tk ? 22 : 9);
    const sinP = Math.sin(a.phase), bt = t + a.idle;
    const breathe = lite ? 0 : c.breath * Math.max(0, 1 - a.speed / 1.5); // standing about: breathing and a shift of weight
    let y = this.calm ? 0 : stepBob(a.phase, c.bobAmp, c.limp);
    if (tk === 1 && S.throwU > 0.3 && !this.calm) y += Math.sin((S.throwU - 0.3) / 0.7 * Math.PI) * 0.1; // a little hop as it leaves the hands
    if (snap?.zeroG && !p.out) y = 0.45 + Math.sin(t * 2.5 + v.root.position.x) * 0.2;
    else if (p.out) y = 0.6 + Math.sin(t * 2) * 0.15;
    const atResults = snap?.phase === 'results' && !this.calm && !p.out;
    const result = snap?.results;
    const won = atResults && (result?.teams ? result.winTeam && p.team === result.winTeam
      : result?.sabotage ? result.winners === 'saboteur' && result.sabotage.saboteurs.some(mover => mover.id === p.id)
        || result.winners === 'crew' && !result.sabotage.saboteurs.some(mover => mover.id === p.id)
        : result?.winnerId === p.id);
    if (won) y += Math.max(0, Math.sin(bt * 4.2)) * 0.18;
    a.downed = damp(a.downed || 0, p.downed && !p.out ? 1 : 0, 10, dt);
    if (a.downed > 0.001) y -= a.downed * 0.28;
    body.position.y = a.bob = y;
    const pitch = (atResults && !won ? 0.13 : 0) + c.lean + a.downed * 0.65 + (c.wob ? Math.sin(a.work) * c.wob * 1.3 : 0) + (snap?.zeroG && !p.out ? Math.sin(t * 1.3 + a.idle) * 0.15 : 0);
    const roll = sinP * c.rollStep + a.downed * 0.42 + c.limp * 0.07 * Math.sin(a.phase * 0.5 + 0.8) * Math.min(1, a.speed) + Math.sin(bt * 0.9) * 0.022 * breathe + (c.wob ? Math.sin(t * 7.5) * c.wob : 0);
    body.rotation.set(pitch, v.face - (lite ? 0 : sinP * c.twist), roll);
    let sy = (1 - c.crouch * 0.9 + Math.sin(bt * 2.3) * 0.012 * breathe) * (1 - a.downed * 0.22);
    let sx = (1 + c.crouch * 0.25) * (1 + a.downed * 0.1);
    if (v.squash > 0) { v.squash = Math.max(0, v.squash - dt); const k = v.squash * 0.8; sx += k; sy -= k; }
    const cap = body.userData.cap || 1; body.scale.set(sx * cap, sy * cap, sx * cap);
    const arms = a.arms;
    for (let i = 0; i < arms.length; i++) {
      const o = arms[i], side = o.userData.arm;
      o.rotation.x = armAngle(c, side, a.phase, a.work) + (breathe ? Math.sin(bt * 1.7 + side) * 0.05 * breathe : 0);
      o.rotation.z = (side < 0 ? c.armZL : c.armZR) + (won ? side * (0.8 + Math.sin(bt * 4.2) * 0.15) : 0);
    }
    if (a.legL) { // procedural movers: legs alternate from the gait phase (roster models have no separate legs)
      a.legL.rotation.x = legAngle(c, -1, a.phase); a.legL.rotation.z = legSplay(c, -1);
      a.legR.rotation.x = legAngle(c, 1, a.phase); a.legR.rotation.z = legSplay(c, 1);
      const liftOn = !this.calm && a.downed < 0.5;
      a.legL.position.y = a.legLY + (liftOn ? legLift(c, -1, a.phase) : 0);
      a.legR.position.y = a.legRY + (liftOn ? legLift(c, 1, a.phase) : 0);
    }
    if (body.userData.applyImportedPose) { const x = a.ext || (a.ext = {}); x.pose = c; x.t = bt; x.dt = dt; x.speed = a.speed; x.phase = a.phase; x.won = won; x.out = !!p.out; x.lite = lite; x.S = S; body.userData.applyImportedPose(x); }
  }

  arrangeNameTags(camera, viewer, sabotage) {
    const labels = [];
    const p = new THREE.Vector3();
    camera.updateMatrixWorld();
    const crew = [...this.players.values()].sort((a, b) =>
      Number(b.data.id === viewer?.id) - Number(a.data.id === viewer?.id) ||
      (viewer ? a.root.position.distanceToSquared(viewer.root.position) - b.root.position.distanceToSquared(viewer.root.position) : 0));
    for (const mover of crew) {
      const root = mover.root.position;
      const own = mover === viewer;
      mover.label.visible = false;
      if (!mover.root.visible) continue;
      if (sabotage && viewer && !own) {
        const here = viewer.root.position, floor = mover.data.fl || 0;
        if (floor !== (viewer.data.fl || 0) || this.level?.lineBlocked(here.x, here.z + floor * FLOOR_DZ, root.x, root.z + floor * FLOOR_DZ)) continue;
      }
      p.copy(root); p.y += mover.label.position.y; p.project(camera);
      if (Math.abs(p.x) > 1.06 || Math.abs(p.y) > 1.06 || p.z < -1 || p.z > 1) continue;
      const depth = Math.max(2, camera.position.distanceTo(root));
      const h = 0.8 / (depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
      const w = h * 4 / camera.aspect;
      if (labels.some(q => Math.abs(q.x - p.x) < (q.w + w) / 2 && Math.abs(q.y - p.y) < (q.h + h) / 2)) continue;
      labels.push({ x: p.x, y: p.y, w, h });
      mover.label.visible = true;
    }
  }

  showLobbyCrew(entries, stage) {
    this.lobbyCrew ??= new Map();
    const keep = new Set(entries.map(entry => entry.playerId));
    for (const [id, mover] of this.lobbyCrew) {
      if (!keep.has(id)) {
        this.disposeLobbyMover(mover);
        this.lobbyCrew.delete(id);
      }
    }
    for (const [index, entry] of entries.entries()) {
      const { playerId, id, suit, custom, locked, name, selected, ready } = entry;
      const old = this.lobbyCrew.get(playerId);
      const key = JSON.stringify([id, suit, custom, locked]);
      let mover = old;
      if (old?.key !== key) {
        if (old) this.disposeLobbyMover(old);
        const root = makeMover(id, SUITS.find(entry => entry.id === suit)?.color, custom);
        const materials = new Set();
        const silhouette = locked ? new THREE.MeshBasicMaterial({ color: 0x111622 }) : null;
        root.userData.body.traverse(mesh => {
          if (!mesh.isMesh) return;
          for (const material of [].concat(mesh.material)) materials.add(material);
          if (silhouette) mesh.material = silhouette;
        });
        if (silhouette) materials.add(silhouette);
        const box = new THREE.Box3().setFromObject(root.userData.body);
        root.rotation.y = old?.root.rotation.y ?? -0.45;
        const locker = stage.id === 'locker-stage';
        const ringSize = locker ? [0.96, 1.1, 48] : [0.56, 0.63, 32];
        const marker = new THREE.Mesh(new THREE.RingGeometry(...ringSize),
          new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.86, depthWrite: false }));
        marker.rotation.x = -Math.PI / 2;
        marker.position.y = 0.04;
        const sane = !box.isEmpty(); // an imported mover is an empty group until its model loads: never let an empty box (±Infinity) reach the camera
        mover = { key, root, marker, materials, stage, height: sane ? box.max.y - box.min.y : 1.3, middle: sane ? (box.max.y + box.min.y) / 2 : 0.65 };
        this.scene.add(marker);
        this.lobbyCrew.set(playerId, mover);
        this.scene.add(root);
        root.userData.body.userData.whenReady?.then(() => {
          if (root.parent !== this.scene) return;
          box.setFromObject(root.userData.body);
          if (box.isEmpty()) return;
          mover.height = box.max.y - box.min.y;
          mover.middle = (box.max.y + box.min.y) / 2;
          root.userData.body.traverse(mesh => {
            if (mesh.isMesh) for (const material of [].concat(mesh.material)) materials.add(material);
          });
        });
      }
      const plateKey = JSON.stringify([name, selected, ready, locked]);
      if (mover.plateKey !== plateKey) {
        if (mover.plate) {
          mover.root.remove(mover.plate);
          mover.plate.material.map.dispose();
          mover.plate.material.dispose();
        }
        const text = locked ? `🔒 ${name}` : ready ? `✓ ${name}` : name;
        mover.plate = sprite(text, {
          bg: selected ? '#16404a' : '#101b2b', fg: '#f2f6fb',
          w: 400, h: 88, font: '700 38px system-ui',
        }, [1.43, 0.31]);
        mover.plate.position.y = -0.19;
        mover.plate.visible = stage.id !== 'locker-stage';
        mover.root.add(mover.plate);
        mover.plateKey = plateKey;
        mover.marker.material.color.set(locked ? 0xffcb69 : selected ? 0x72e9d5 : 0x788ea6);
      }
      mover.root.position.set(14.1 + (index - (entries.length - 1) / 2) * 1.58, 0, 4.3);
      mover.marker.position.x = mover.root.position.x;
      mover.marker.position.z = mover.root.position.z;
    }
    this.lobbyMover = this.lobbyCrew.get(entries[0]?.playerId) || null;
  }

  rotateLobbyMover(angle, playerId = this.myId) {
    const mover = this.lobbyCrew?.get(playerId);
    if (mover) mover.root.rotation.y += angle;
  }

  disposeLobbyMover({ root, materials, plate, marker }) {
    this.scene.remove(root, marker);
    marker.geometry.dispose();
    marker.material.dispose();
    for (const material of materials) material.dispose();
    plate.material.map.dispose();
    plate.material.dispose();
  }

  clearLobbyMover() {
    if (!this.lobbyMover) return;
    for (const mover of this.lobbyCrew.values()) this.disposeLobbyMover(mover);
    this.lobbyCrew.clear();
    this.lobbyMover = null;
    this.camera.clearViewOffset();
  }

  /** Anti-gravity hover: every mover in the crew lobby drifts up and down and sways gently, each on its own phase. The ring on the floor and the name plate stay put. */
  /** Home screen only: three movers carry boxes up the ramp behind your mover; now and then one trips, hops or waves. */
  menuCrew(t, dt) {
    const on = this.demoMode && this.lobbyMover?.stage.id === 'home-display';
    if (!on) { for (const w of this.walkers || []) w.root.visible = false; return; }
    this.walkers ??= ['glorp', 'zibble', 'sprig'].map((id, i) => {
      const root = makeMover(id);
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0xb8834f, roughness: 0.9 }));
      box.position.set(0, 0.72, 0.46); box.castShadow = true;
      const tape = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.51, 0.51), new THREE.MeshStandardMaterial({ color: 0xe8d9b0 }));
      box.add(tape); root.add(box); this.scene.add(root);
      return { root, box, d: i / 3, phase: i * 2, gag: null, ctx: { pose: { armL: 0, armR: 0, crouch: 0, armWork: 0, lean: 0 }, speed: 0, phase: 0, won: false, out: false, lite: false } };
    });
    // pavement → bottom of the ramp → up into the truck
    const path = [[6.2, 0, 3.4], [9.6, 0, 2.2], [13.2, 0.75, 1.7]];
    this.nextGag ??= t + 4;
    for (const w of this.walkers) {
      w.root.visible = true;
      const stopped = w.gag && w.gag.kind !== 'hop';
      if (!stopped && !this.calm) w.d = (w.d + dt / 11) % 1;
      const back = w.d > 0.5, u = back ? (1 - w.d) * 2 : w.d * 2;       // out with a box, back empty handed
      const k = Math.min(1, Math.floor(u * 2)), f = u * 2 - k, from = path[k], to = path[k + 1];
      w.root.position.set(from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f, from[2] + (to[2] - from[2]) * f - (back ? 0.55 : 0));
      const face = Math.atan2((to[0] - from[0]) * (back ? -1 : 1), (to[2] - from[2]) * (back ? -1 : 1));
      w.root.rotation.set(0, ['wave', 'dance', 'salute'].includes(w.gag?.kind) ? 0 : face, 0);
      w.box.visible = !back && !['trip', 'wave', 'dance', 'salute'].includes(w.gag?.kind);
      const speed = stopped || this.calm ? 0 : 2;
      w.phase += dt * speed * 4;
      Object.assign(w.ctx, { t, dt, speed, phase: w.phase });
      w.ctx.pose.armL = w.ctx.pose.armR = w.box.visible ? -1.4 : 0;
      w.root.userData.body.userData.applyImportedPose?.(w.ctx);
      if (w.gag) {
        const g = w.gag; g.t += dt;
        const e = Math.min(1, g.t / ({ trip: 2, wave: 2.4, dance: 3.6 }[g.kind] || 1.6));
        if (g.kind === 'trip') w.root.rotateX(1.4 * Math.min(1, e * 5) * Math.min(1, (1 - e) * 3)); // face first, a moment on the floor, back up
        if (g.kind === 'hop') w.root.position.y += Math.abs(Math.sin(e * Math.PI * 3)) * 0.5;
        if (e === 1) w.gag = null;
      }
    }
    if (!this.calm && t >= this.nextGag) {
      this.nextGag = t + 7 + Math.random() * 8;
      const w = this.walkers[Math.floor(Math.random() * this.walkers.length)];
      const kind = ['trip', 'hop', 'wave', 'dance', 'salute'][Math.floor(Math.random() * 5)];
      const fidget = { wave: 1, dance: 4, salute: 5 }[kind];
      if (fidget) w.root.userData.body.userData.playFidget?.(fidget);
      w.gag = { kind, t: 0 };
    }
  }

  /** the menu background shows no names, meters or score pop-ups */
  quietMenu() {
    const quiet = this.demoMode && !!this.lobbyMover;
    if (!quiet && !this.hushed) return;
    this.hushed = quiet;
    // background players are hidden on the menu, so their boxes and furniture hide with them
    for (const v of this.items.values()) {
      if (quiet) {
        if (v.oldObj) v.oldObj.visible = false;
        if (v.obj.visible) { v.obj.userData.menuHidden = true; v.obj.visible = false; }
      } else if (v.obj.userData.menuHidden) { v.obj.userData.menuHidden = false; v.obj.visible = true; }
    }
    const plates = new Set([...(this.lobbyCrew?.values() || [])].map(m => m.plate));
    this.scene.traverse(o => {
      if (!o.isSprite || plates.has(o) || o.userData.keepMat) return;
      if (quiet && o.visible) { o.userData.hushed = true; o.visible = false; }
      else if (!quiet && o.userData.hushed) { o.userData.hushed = false; o.visible = true; }
    });
  }

  floatLobbyCrew(t) {
    let i = 0;
    for (const mover of this.lobbyCrew.values()) {
      const lobby = mover.stage?.id === 'lobby-stage';
      const root = mover.root, phase = i++ * 1.7;
      const bud = root.userData.body?.userData;
      if (bud) { // lobby / locker movers aren't run through animate(): tick their clips here (Cosmo's Zero G while floating in the lobby)
        bud.floating = lobby && !this.calm;
        if (bud.applyImportedPose) { const dt = Math.min(0.1, Math.max(0, t - (this._lobbyT ?? t))); (this._lobbyCtx ||= { pose: { armL: 0, armR: 0, crouch: 0, armWork: 0, lean: 0 }, speed: 0, phase: 0, won: false, out: false, lite: false }); const x = this._lobbyCtx; x.t = t; x.dt = dt; bud.applyImportedPose(x); }
      }
      if (!lobby || this.calm) { root.position.y = 0; root.rotation.x = root.rotation.z = 0; if (mover.plate) mover.plate.position.y = -0.19; mover.marker.scale.setScalar(1); continue; }
      const rise = 0.5 + 0.5 * Math.sin(t * 1.5 + phase);       // 0..1
      const lift = 0.22 + 0.16 * rise;                          // hovers 0.22–0.38 above the floor
      root.position.y = lift;
      root.rotation.z = Math.sin(t * 0.9 + phase) * 0.045;      // slow drift-sway
      root.rotation.x = Math.sin(t * 1.1 + phase + 1) * 0.035;
      if (mover.plate) mover.plate.position.y = -0.19 - lift;   // plate stays at its floor height
      mover.marker.scale.setScalar(1 - 0.08 * rise);            // ring tightens as it rises
      mover.marker.material.opacity = 0.86 - 0.18 * rise;
    }
    this._lobbyT = t;
  }

  frameLobbyMover(t) {
    this.floatLobbyCrew(t);
    const { stage } = this.lobbyMover;
    const showcase = stage.id === 'home-display';
    const locker = stage.id === 'locker-stage';
    const redesigned = document.documentElement.classList.contains('jmi-v3');
    const crew = [...this.lobbyCrew.values()];
    const highest = Math.max(1, ...crew.map(m => m.middle + m.height / 2).filter(Number.isFinite));
    const w = this.renderer.domElement.clientWidth, h = this.renderer.domElement.clientHeight;
    const bounds = (locker ? stage.querySelector('#locker-figure') : stage.firstElementChild).getBoundingClientRect();
    if (w && h && bounds.width && bounds.height) {
      const x = w / 2 - (bounds.left + bounds.width / 2);
      const y = h / 2 - (bounds.top + bounds.height / 2);
      const view = this.camera.view;
      if (!view?.enabled || view.fullWidth !== w || view.fullHeight !== h || view.offsetX !== x || view.offsetY !== y) {
        this.camera.setViewOffset(w, h, x, y, w, h);
      }
      const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const distance = Math.max(
        (highest + (locker ? 0.3 : 0.85)) * h / (2 * tan * bounds.height * (locker ? 0.87 : showcase ? 0.84 : redesigned ? 0.77 : 0.69)),
        (1.55 + (crew.length - 1) * 1.58) * h / (2 * tan * bounds.width * 0.78),
      );
      this.camTarget.set(14.1, highest / 2 + (locker ? 0.035 : 0.175), 4.3);
      this.camOff = locker
        ? [-Math.min(1.1, distance * .14), distance * .12, distance * .98]
        : [-Math.min(crew.length > 1 ? 1.1 : 2.5, distance * 0.3), distance * (redesigned ? (showcase ? 0.08 : 0.16) : (showcase ? 0.15 : 0.26)), distance * 0.96];
    }
    for (const mover of crew) {
      mover.root.userData.body.position.y = this.calm ? 0 : 0.025 * Math.sin(t * 2);
    }
  }

  frame(dt) {
    this.fc = (this.fc || 0) + 1;
    const snap = this.snap;
    const t = performance.now() / 1000;
    if (snap?.phase !== 'lobby' && !this.demoMode) this.clearLobbyMover();
    let me = null;
    const myFl = snap?.players.find(p => p.id === this.myId)?.fl || 0;
    // only your floor's movers and things show (plus anyone on the stairs next to it); the floor below stays under the floorboards.
    // Each thing remembers what its visibility follows (userData.seeObj), so split-screen can re-apply it for another mover's floor.
    const seen = (o) => this.seenOn(myFl, o);
    this.showFloor(myFl);
    for (const [id, v] of this.players) {
      const p = v.data;
      if (!p) continue;
      if (id === this.myId) me = p;
      const r = v.root;
      const ox = r.position.x, oz = r.position.z;
      r.position.x = damp(r.position.x, p.x, 14, dt);
      r.position.z = damp(r.position.z, p.z, 14, dt);
      r.position.y = damp(r.position.y, p.y || 0, 14, dt);
      r.visible = seen(r.userData.seeObj = p) && !this.lobbyMover;
      let df = p.face - v.face; df = Math.atan2(Math.sin(df), Math.cos(df));
      v.face += df * Math.min(1, dt * 12);
      this.animate(v, p, snap, t, dt, Math.hypot(r.position.x - ox, r.position.z - oz) / Math.max(dt, 1e-4));
    }
    for (const v of this.items.values()) {
      const it = v.data;
      if (!it) continue;
      const o = v.obj;
      o.userData.seeObj = null;
      if (it.state === 'loaded') {
        if (o.userData.dropTo !== undefined) {
          const before = o.position.y;
          o.position.y = dropInY(o.position.y, o.userData.dropTo, dt, !!this.drive); // closing: seat it at once, never freeze it mid-air above the roof
          if (!this.drive && before > o.userData.dropTo && o.position.y === o.userData.dropTo) this.dropFx(o.position.x, o.position.y + 0.1, o.position.z);
        }
        continue;
      }
      // the "before" piece shudders while someone works on it, then disappears into the cloud
      if (v.oldObj) {
        v.swapT -= dt;
        v.oldObj.position.set(o.position.x + (Math.random() - 0.5) * 0.12, (it.y || 0) + Math.random() * 0.06, o.position.z + (Math.random() - 0.5) * 0.12);
        v.oldObj.visible = seen(it); // the "before" piece lives on its own floor too
        if (v.swapT <= 0) {
          this.scene.remove(v.oldObj); v.oldObj = null;
          o.visible = true; o.userData.pop = 0.3;
        }
      }
      if (o.userData.pop > 0) { o.userData.pop = Math.max(0, o.userData.pop - dt); const k = 1 - o.userData.pop / 0.3; o.scale.setScalar(0.75 + 0.25 * k + Math.sin(k * Math.PI) * 0.12); }
      const worked = it.task && it.state === 'floor';
      if (worked) o.rotation.z = Math.sin(performance.now() / 45) * 0.03 * (it.task.kind === 'disassemble' ? 1.6 : 0.8);
      else if (o.rotation.z) o.rotation.z = 0;
      if (it.type === 'flatdolly') {
        o.visible = it.state !== 'gone' && it.state !== 'parked' && seen(o.userData.seeObj = it); // resetting / parked at the truck; only on your floor
        if (!o.userData.warn) { o.userData.warn = sprite('⚠️ WOBBLING', { fg: '#ffd166', stroke: '#171310', font: '700 40px "Barlow Semi Condensed", system-ui, sans-serif' }, [2.0, 0.5]); o.userData.warn.position.y = 1.9; o.add(o.userData.warn); }
        o.userData.warn.visible = (it.wobble || 0) > 0.35; // ease off or a box slides off
        if (o.userData.warn.visible) o.userData.warn.material.opacity = 0.5 + Math.abs(Math.sin(t * (6 + it.wobble * 10))) * 0.5;
      }
      if (it.state === 'flat') { // riding the furniture dolly: one piece of furniture, or boxes 2x2 (drawn smaller to fit the deck)
        const dv = this.items.get(it.on);
        if (dv) {
          const k = dv.data?.stack?.indexOf(it.id) ?? -1;
          let ox = 0, oz = 0;
          if (k >= 0) {
            const along = (k % 2 ? 0.31 : -0.31), across = (k < 2 ? -0.27 : 0.27), ry = dv.obj.rotation.y; // local x = the dolly's length
            ox = Math.cos(ry) * along + Math.sin(ry) * across; oz = -Math.sin(ry) * along + Math.cos(ry) * across;
            o.scale.setScalar(0.62);
          }
          o.position.x = damp(o.position.x, dv.obj.position.x + ox, 16, dt);
          o.position.z = damp(o.position.z, dv.obj.position.z + oz, 16, dt);
          // the piece: long-ways (long side along the push: the dolly's local x) or sideways (rot 1), overhanging the deck;
          // a bed rides on its long edge, as it's carried by hand (its model is long along z, every other piece along x)
          const tp = ITEM_TYPES[it.type], onEdge = k < 0 && it.type === 'bed';
          o.position.y = damp(o.position.y, 0.36 + (onEdge ? 1.0 : 0) + (dv.data?.y || 0) + (k >= 0 && (dv.data?.wobble || 0) > 0.35 ? Math.sin(t * 22 + k) * 0.04 * dv.data.wobble : 0), 14, dt);
          o.visible = seen(o.userData.seeObj = dv.data || it);
          const yaw = dv.obj.rotation.y + (k < 0 ? ((tp?.d > tp?.w ? 1 : 0) + (dv.data?.rot ? 1 : 0)) * Math.PI / 2 : 0);
          if (onEdge) { o.rotation.set(0, yaw, 0); o.rotateZ(Math.PI / 2); o.userData.tallA = yaw; } // (tallA: set back flat once it's off the dolly)
          else o.rotation.y = yaw;
        }
        continue;
      }
      if (it.state === 'dolly') { // riding on a dolly: stacked in order, bottom first
        const d = this.snap.items.find(x => x.id === it.on), dv = d && this.items.get(d.id);
        if (dv) {
          const idx = d.stack.indexOf(it.id);
          o.position.x = damp(o.position.x, dv.obj.position.x, 16, dt);
          o.position.z = damp(o.position.z, dv.obj.position.z, 16, dt);
          o.position.y = damp(o.position.y, 0.14 + idx * 0.82 + (d.y || 0), 14, dt);
          o.visible = seen(o.userData.seeObj = d); // shown with the dolly it rides (its floor), never left behind on the stairs
          o.rotation.y = dv.obj.rotation.y;
        }
        continue;
      }
      if (it.type === 'flatdolly') { const pu = it.pusher && this.players.get(it.pusher); if (pu) o.rotation.y = pu.face - Math.PI / 2; } // pushed lengthwise
      if (it.type === 'dolly') {
        const pusher = it.pusher && this.players.get(it.pusher);
        if (pusher) o.rotation.y = pusher.face; // frame and grips toward the mover, nose (and the boxes) ahead
        if (!o.userData.warn) { o.userData.warn = sprite('⚠️ CRUSHING!', { fg: status().bad, stroke: '#171310', font: '700 40px "Barlow Semi Condensed", system-ui, sans-serif' }, [2.2, 0.55]); o.userData.warn.position.y = 3.1; o.add(o.userData.warn); }
        o.userData.warn.visible = it.strain > 0.25;
        if (it.strain > 0.25) o.userData.warn.material.opacity = 0.5 + Math.abs(Math.sin(t * (6 + it.strain * 10))) * 0.5;
      }
      const zg = this.snap?.twist === 'zerog';
      const solo = it.state === 'carried' && !needsTwo(it.type, zg);
      const team = it.state === 'carried' && needsTwo(it.type, zg);
      const ty = (solo ? 1.85 : team ? (it.n > 1 ? 0.9 : 0.25) : 0) + (snap?.zeroG && it.state === 'floor' ? 0.6 + Math.sin(t * 2 + it.x) * 0.3 : 0);
      // a bed is carried on its long edge: tall and narrow (2 m up, 1 m thick), along the line between the carriers
      const tall = it.type === 'bed' && it.state === 'carried';
      if (tall) {
        const hs = snap.players.filter(q => q.carry === it.id);
        const yaw = hs.length > 1 ? Math.atan2(hs[1].x - hs[0].x, hs[1].z - hs[0].z) : hs.length ? hs[0].face + Math.PI / 2 : o.userData.tallYaw || 0;
        o.userData.tallYaw = yaw;
        const cur = o.userData.tallA ?? yaw; let dA = ((yaw - cur + Math.PI * 3) % (Math.PI * 2)) - Math.PI; // shortest way round
        o.userData.tallA = cur + dA * Math.min(1, dt * 10);
        o.rotation.set(0, o.userData.tallA, 0); o.rotateZ(Math.PI / 2);
      } else if (it.type === 'bed' && o.userData.tallA !== undefined) { o.rotation.set(0, 0, 0); o.userData.tallA = undefined; }
      let ix = it.x, iz = it.z, iy = ty;
      if (solo) { // held out in front at chest height (lower when heavy or when lining up a throw), riding the carrier's bob
        let h = null; for (const pv of this.players.values()) if (pv.data?.carry === it.id) { h = pv; break; }
        if (h) { const hv = ITEM_TYPES[it.type].heavy ? 1 : 0; ix += Math.sin(h.face) * 0.3; iz += Math.cos(h.face) * 0.3; iy = (h.data.loadMode ? 0.72 : 0.55 - 0.1 * hv) + (h.anim?.bob || 0); }
      }
      o.position.x = damp(o.position.x, ix, 14, dt);
      o.position.z = damp(o.position.z, iz, 14, dt);
      o.position.y = damp(o.position.y, iy + (tall ? 1.15 : 0) + (it.y || 0), 12, dt);
      if (it.type !== 'flatdolly') o.visible = seen(o.userData.seeObj = it);
      if (!(o.userData.pop > 0)) { if (solo) o.scale.setScalar(0.75); else o.scale.setScalar(1); }
    }
    if (snap?.cat) {
      if (snap.cat.dog && !this.dog) { this.dog = VX.makeDog(); this.scene.add(this.dog); }
      const pet = snap.cat.dog ? this.dog : this.cat;
      this.cat.visible = !snap.cat.dog && myFl === 0; if (this.dog) this.dog.visible = !!snap.cat.dog && myFl === 0; // the pet lives downstairs (split-screen: showFloor)
      if (pet !== this.cat) { pet.position.x = this.cat.position.x; pet.position.z = this.cat.position.z; }
      this.cat.position.x = damp(this.cat.position.x, snap.cat.x, snap.cat.dash ? 16 : 8, dt);
      this.cat.position.z = damp(this.cat.position.z, snap.cat.z, snap.cat.dash ? 16 : 8, dt);
      pet.position.x = this.cat.position.x; pet.position.z = this.cat.position.z;
      pet.rotation.y = snap.cat.face;
      pet.position.y = Math.abs(Math.sin(t * (snap.cat.dash ? 16 : 8))) * (snap.cat.dash ? 0.12 : 0.05) + (snap.cat.y || 0);
    }
    this.updateRain(snap, dt, t);
    // per-mover extras (xray silhouette for late-loading models, task dust)
    for (const v of this.players.values()) {
      const p = v.data; if (!p) continue;
      if (!v.xrDone || (this.fc & 63) === 0) { addXray(v.root.userData.body); if (v.root.userData.body.children.length) v.xrDone = true; } // models arrive late: give new meshes a see-through-walls silhouette
      if (v.reviveRing?.visible) {
        v.reviveRing.material.opacity = this.calm ? 0.9 : 0.78 + Math.sin(t * 5) * 0.18;
      }
      if (p.task) {
        const it = snap.items.find(i => i.id === p.task.id);
        if (it) {
          const sc = this.dustScale(it.type);
          this.fxAt = it;
          if (Math.random() < dt * (5 + 7 * sc)) this.dustCloud(it.x, it.z, it.type, p.task.kind, 1);
          if (p.task.kind === 'disassemble' && Math.random() < dt * 3) this.burst(it.x, 0.9, it.z, [0x9aa3b8], 1, 2.2, 0.6, 0.45); // a stray bolt
          this.fxAt = null;
        }
      }
    }
    // particles
    this.puffs = this.puffs.filter(m => {
      const u = m.userData; u.t += dt;
      const k = u.t / u.life;
      m.position.x += u.vx * dt; m.position.z += u.vz * dt; m.position.y += u.vy * dt;
      m.visible = (u.fl || 0) === myFl; // dust from another floor stays there
      u.vx *= 0.97; u.vz *= 0.97;
      m.scale.setScalar(u.s0 * (1 + k * u.grow));
      m.material.opacity = 0.9 * (1 - k * k) * Math.min(1, u.t * 8);
      if (k >= 1) { this.scene.remove(m); m.material.dispose(); return false; }
      return true;
    });
    this.parts = this.parts.filter(m => {
      const u = m.userData; u.t += dt;
      u.v.y -= 9.8 * dt; m.position.addScaledVector(u.v, dt);
      m.visible = (u.fl || 0) === myFl;
      if (m.position.y < 0.05 + (u.y0 || 0)) { m.position.y = 0.05 + (u.y0 || 0); u.v.y *= -0.3; u.v.x *= 0.7; u.v.z *= 0.7; }
      m.rotation.x += u.spin * dt; m.rotation.y += u.spin * dt;
      m.material.opacity = Math.max(0, 1 - u.t / u.life);
      if (u.t > u.life) { this.scene.remove(m); m.material.dispose(); return false; }
      return true;
    });

    // emotes
    this.emotes = this.emotes.filter(e => {
      e.t += dt; e.s.position.y += dt * 1.2; e.s.material.opacity = 1 - e.t / 1.4;
      if (e.t > 1.4) { this.scene.remove(e.s); e.s.material.map.dispose(); return false; }
      return true;
    });

    // 🆘 beacons
    this.pings = this.pings.filter(pg => {
      pg.t += dt;
      const k = (pg.t * 1.5) % 1;
      pg.ring.scale.setScalar(1 + k * 1.5); pg.ring.material.opacity = 0.9 * (1 - k);
      if (pg.t > 7) { this.scene.remove(pg.g); return false; }
      return true;
    });

    this.updateDuelTags(snap, t, myFl);
    this.updateChatBubbles(dt, t);
    this.updateArrow(me, snap, t);

    // training objective marker
    const op = this.objectivePos();
    this.objective.visible = !!op && snap?.phase === 'playing' && !me?.loadMode;
    if (op) {
      this.objective.position.set(op.x, op.y || 0, op.z);
      this.objCone.position.y = 2.9 + Math.abs(Math.sin(t * 4)) * 0.6;
      this.objCone.rotation.y += dt * 2;
      const k = (t * 1.2) % 1; this.objRing.scale.setScalar(0.8 + k * 0.9); this.objRing.material.opacity = 1 - k;
    }

    // column heights in load mode
    const showCols = false; // no floating column numbers (the see-through preview shows where it lands)
    const hts = showCols ? this.heights() : null;
    for (const sp of this.colLabels) {
      sp.visible = showCols;
      if (!showCols) continue;
      const hv = hts[sp.userData.gx][sp.userData.gz];
      const txt = hv >= GRID.H ? 'FULL' : String(hv);
      if (sp.userData.v !== txt) {
        sp.userData.v = txt;
        sp.material.map.dispose();
        sp.material.map = labelTexture(txt, { fg: hv >= GRID.H ? '#ff4466' : '#55ffcc', stroke: '#171310', font: `bold ${txt.length > 1 ? 34 : 60}px system-ui`, w: 96, h: 96 });
        sp.material.needsUpdate = true;
      }
      const wp = gridToWorld(sp.userData.gx, sp.userData.gz, Math.min(hv, GRID.H));
      sp.position.set(wp.x, wp.y + 0.35, wp.z);
    }

    this.updateGhost(me, snap, t);

    // drive-off: shutter down, then the truck pulls away with the load
    if (this.drive) {
      const d = this.drive;
      d.t += dt;
      // 1) the ramp swings up level and slides away under the truck floor, 2) the shutter rolls down, 3) off it goes
      const ease = (k) => k * k * (3 - 2 * k), seg = (a, b) => ease(Math.min(1, Math.max(0, (d.t - a) / (b - a))));
      if (this.ramp && this.rampHome) {
        const h = this.rampHome, up = seg(0, 0.5), slide = seg(0.5, 1.3);
        this.ramp.rotation.z = h.rot * (1 - up);
        this.ramp.position.y = h.y - 0.1 * up;                      // just under the floor surface
        this.ramp.position.x = h.x + h.len * slide;                 // into the slot
        this.ramp.visible = slide < 0.98;
      }
      this.shutter.scale.y = Math.max(0.001, seg(1.3, 2.5));
      const go = Math.max(0, d.t - 2.7);
      const path = truckDeparture(d.t);
      this.truckGroup.position.x = path.x;
      this.truckGroup.position.z = path.z;
      this.truckGroup.rotation.y = path.yaw;
      this.truckGroup.position.y = go > 0 && !this.calm ? Math.abs(Math.sin(d.t * 18)) * 0.05 : 0;
      for (const v of this.items.values()) {
        if (v.data?.state !== 'loaded') continue;
        const base = this.rememberCargoPose(v.obj);
        v.obj.position.x = path.x + base.x * path.cos - base.z * path.sin;
        v.obj.position.z = path.z + base.x * path.sin + base.z * path.cos;
        v.obj.rotation.y = base.yaw + path.yaw;
        if (d.damaged.has(v.data.id) && d.t > 3.4 && v.obj.visible) {
          if (!d.burst) { d.burst = true; if (!this.noShake) this.shakeT = 0.5; }
          const b = sprite('💥', { font: '700 70px "Barlow Semi Condensed", system-ui, sans-serif', w: 96, h: 96 }, [1.4, 1.4]);
          b.position.copy(v.obj.position); b.position.y += 1.2;
          this.scene.add(b); this.emotes.push({ s: b, t: 0 });
          v.obj.visible = false;
        }
      }
      this.camTarget.set(path.centerX, 1, path.laneZ); this.camOff = [-12, 13, 11];
    }

    if (snap?.phase === 'playing' || snap?.phase === 'countdown') this.lobbyAerial = false;
    const aerialOn = this.lobbyAerial && (snap?.phase === 'lobby' || this.demoMode);
    const menuOrbit = this.demoMode && this.menuScreen && this.menuScreen !== 'home' && this.menuScreen !== 'locker' && this.menuScreen !== 'lobby';
    if (this.houseRoof) this.houseRoof.visible = (!!this.drive || !me) && !aerialOn;
    // camera
    let camYawHandled = false;
    if (this.drive) { /* following the truck (set above) */ }
    else if (aerialOn) {
      if (this.lobbyMover) this.floatLobbyCrew(t);
      this.camera.clearViewOffset();
      const sway = this.calm ? 0 : Math.sin(t * 0.25) * 1.5;
      this.camTarget.set(-2, 0.5, 0);
      this.camOff = [4 + sway, 28, 22];
    } else if (menuOrbit) {
      if (this.lobbyMover) this.floatLobbyCrew(t);
      this.camera.clearViewOffset();
      const preset = MENU_SCREEN_ANGLES[this.menuScreen] || MENU_SCREEN_ANGLES.home;
      const portrait = this.camera.aspect < 1;
      const tgt = (portrait && preset.portraitTarget) || preset.target;
      this.camTarget.set(tgt[0], tgt[1], tgt[2]);
      this.camOff = ((portrait && preset.portraitOff) || preset.off).slice();
    } else if (this.lobbyMover) this.frameLobbyMover(t);
    else if (me) {
      if (me.loadMode) { this.camTarget.set(15.2, 1.5, 0); this.camOff = [-6, 11, 9]; }
      else {
        const mode = this.getCameraAngle(this.myId);
        const zoom = this.camZoom || 1;
        this.camOff = this.computePlayerCamera(me, mode, this.camYaw || 0, zoom, this.otsState, dt, this.camTarget);
        camYawHandled = true;
      }
    } else if (this.demoMode) {
      // Frame the dispatch lane and the truck beside the menu.
      const preset = MENU_SCREEN_ANGLES[this.menuScreen] || MENU_SCREEN_ANGLES.home;
      const portrait = this.camera.aspect < 1;
      const tgt = (portrait && preset.portraitTarget) || preset.target;
      this.camTarget.set(tgt[0], tgt[1], tgt[2]);
      this.camOff = ((portrait && preset.portraitOff) || preset.off).slice();
    } else { this.camTarget.set(-2, 0, 0); this.camOff = [0, 34, 20]; }
    const zoom = !camYawHandled && me && !me.loadMode && !this.lobbyMover ? (this.camZoom || 1) : 1; // settings: Close / Normal / Far (walking around only)
    let [ox, oy, oz] = this.camOff.map(v => v * zoom);
    const yaw = camYawHandled || !me || this.drive || this.lobbyMover || aerialOn ? 0 : me.loadMode ? this.truckYaw || 0 : this.camYaw || 0; // turned by the player (walking around and in the truck)
    if (yaw) {
      const c = Math.cos(yaw), sn = Math.sin(yaw);
      [ox, oz] = [ox * c + oz * sn, -ox * sn + oz * c];
    }
    const k = 4;
    this.camera.position.x = damp(this.camera.position.x, this.camTarget.x + ox, k, dt);
    this.camera.position.y = damp(this.camera.position.y, this.camTarget.y + oy, k, dt);
    this.camera.position.z = damp(this.camera.position.z, this.camTarget.z + oz, k, dt);
    this.lookAt = this.lookAt || this.camTarget.clone();
    this.lookAt.lerp(this.camTarget, 1 - Math.exp(-k * dt));
    this.camera.lookAt(this.lookAt);
    this.truckWalls(this.camera, me);
    this.menuCrew(t, dt);
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      this.camera.position.x += (Math.random() - 0.5) * (this.shakeAmp || 0.5);
      this.camera.position.y += (Math.random() - 0.5) * (this.shakeAmp || 0.5);
    } else this.shakeAmp = 0;
    if (this.fovKick > 0.05 || this.fovApplied) { // dash kick: widen, then settle
      this.fovKick = (this.fovKick || 0) * Math.exp(-dt * 7);
      this.camera.fov = (this.camera.aspect < 1 ? 58 : 42) + (this.fovKick > 0.05 ? this.fovKick : 0);
      this.camera.updateProjectionMatrix(); this.fovApplied = this.fovKick > 0.05;
    }
    // keep the sun (and its shadow map) centred on what the camera looks at, snapped to whole metres so shadows don't shimmer
    const fx = Math.round(this.camTarget.x), fz = Math.round(this.camTarget.z);
    this.sun.target.position.set(fx, 0, fz); this.sun.position.set(fx + 12, 30, fz + 14);
    this.quietMenu();
    if (this.panes && !this.lobbyMover) this.renderPanes(dt, t);
    else {
      this.arrangeNameTags(this.camera, this.players.get(this.myId), snap?.game === 'sabotage');
      this.renderer.render(this.scene, this.camera);
    }
    if (this.shot) { const done = this.shot; this.shot = null; done(this.renderer.domElement.toDataURL('image/png')); } // same frame: the buffer is still there
  }
}

function energyTexture(e, injured) {
  const c = document.createElement('canvas');
  c.width = 220; c.height = 40;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(23,19,16,.75)'; g.beginPath(); g.roundRect(0, 0, 220, 40, 20); g.fill();
  if (injured > 0) {
    g.fillStyle = '#ff4d5e'; g.font = '700 24px "Barlow Semi Condensed", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(`🤕 HURT ${Math.ceil(injured)}s`, 110, 21);
  } else {
    const st = status();
    g.fillStyle = e > 0.5 ? st.good : e > 0.25 ? st.warn : st.bad;
    g.beginPath(); g.roundRect(4, 4, Math.max(20, 212 * Math.max(0, e)), 32, 16); g.fill();
    g.fillStyle = '#171310'; g.font = '700 20px "Barlow Semi Condensed", system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('⚡', 10, 21);
    if (assistOn()) { // not colour alone: the number, and a word once it is low
      const txt = `${Math.round(Math.max(0, e) * 100)}%${e <= 0.25 ? ' LOW' : ''}`;
      g.textAlign = 'right'; g.lineWidth = 5; g.strokeStyle = '#171310'; g.strokeText(txt, 210, 21); g.fillStyle = '#fff'; g.fillText(txt, 210, 21);
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function progressTexture(p, kind) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 40;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,.6)'; g.beginPath(); g.roundRect(0, 0, 256, 40, 20); g.fill();
  g.fillStyle = kind === 'wrap' ? '#6f95ff' : '#ffd166'; g.beginPath(); g.roundRect(4, 4, Math.max(32, 248 * Math.min(1, p)), 32, 16); g.fill();
  g.fillStyle = '#fff'; g.font = '700 22px "Barlow Semi Condensed", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(kind === 'wrap' ? 'PAD-WRAPPING…' : kind === 'pack' ? 'PACKING…' : 'DISASSEMBLING…', 128, 21);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const hexCss = (n) => '#' + n.toString(16).padStart(6, '0');

/** Crisp in-world banner shown above two duelling movers so spectators and other players see the tap battle. */
function duelTagTexture(secs) {
  const w = 360, h = 96, K = 2;
  const c = document.createElement('canvas');
  c.width = w * K; c.height = h * K;
  const g = c.getContext('2d');
  g.scale(K, K);
  const st = status();
  g.fillStyle = hexCss(0x171310);
  g.globalAlpha = 0.92;
  g.beginPath(); g.roundRect(6, 8, w - 12, h - 16, 12); g.fill();
  g.globalAlpha = 1;
  g.lineWidth = 5;
  g.strokeStyle = st.bad;
  g.stroke();
  const label = secs > 0 ? `TAP BATTLE! ${secs}s` : 'TAP BATTLE!';
  g.font = '800 38px "Barlow Semi Condensed", system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.lineJoin = 'round'; g.strokeStyle = hexCss(0x171310);
  g.strokeText(label, w / 2, h / 2 + 1);
  g.fillStyle = st.warn;
  g.fillText(label, w / 2, h / 2 + 1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Crisp 1-or-2-line speech bubble canvas texture for 3D overhead proximity chat. */
function chatBubbleTexture(text) {
  const font = '700 28px "Barlow Semi Condensed", system-ui, sans-serif';
  const maxLineW = 360, padX = 22, padY = 14, lineH = 34, tailH = 14, K = 2;
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = font;
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  let truncated = false;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = cur ? `${cur} ${word}` : word;
    if (probe.measureText(candidate).width <= maxLineW) {
      cur = candidate;
    } else if (lines.length === 0) {
      if (cur) { lines.push(cur); cur = word; }
      else { lines.push(word.slice(0, 26) + (word.length > 26 ? '…' : '')); cur = ''; }
    } else {
      truncated = true;
      break;
    }
  }
  if (cur && lines.length < 2) {
    let tail = cur + (truncated ? '…' : '');
    while (tail.length > 3 && probe.measureText(tail).width > maxLineW) tail = tail.slice(0, -2) + '…';
    lines.push(tail);
  }
  if (!lines.length) lines.push(text.slice(0, 28));
  const textW = Math.max(88, ...lines.map(l => probe.measureText(l).width));
  const boxW = Math.min(maxLineW + padX * 2, Math.ceil(textW + padX * 2));
  const boxH = lines.length * lineH + padY * 2;
  const width = boxW + 12, height = boxH + tailH + 10;
  const c = document.createElement('canvas');
  c.width = width * K; c.height = height * K;
  const g = c.getContext('2d');
  g.scale(K, K);
  const x0 = 6, y0 = 4, r = 12, cx = width / 2;
  g.fillStyle = hexCss(0xf8f5ee);
  g.strokeStyle = hexCss(0x171310);
  g.lineWidth = 4;
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(x0 + r, y0);
  g.lineTo(x0 + boxW - r, y0);
  g.quadraticCurveTo(x0 + boxW, y0, x0 + boxW, y0 + r);
  g.lineTo(x0 + boxW, y0 + boxH - r);
  g.quadraticCurveTo(x0 + boxW, y0 + boxH, x0 + boxW - r, y0 + boxH);
  g.lineTo(cx + 10, y0 + boxH);
  g.lineTo(cx, y0 + boxH + tailH);
  g.lineTo(cx - 10, y0 + boxH);
  g.lineTo(x0 + r, y0 + boxH);
  g.quadraticCurveTo(x0, y0 + boxH, x0, y0 + boxH - r);
  g.lineTo(x0, y0 + r);
  g.quadraticCurveTo(x0, y0, x0 + r, y0);
  g.closePath();
  g.fill();
  g.stroke();
  g.font = font;
  g.fillStyle = hexCss(0x171310);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const startY = y0 + padY + lineH / 2;
  lines.forEach((line, idx) => g.fillText(line, cx, startY + idx * lineH));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, width, height };
}

/** Ground revive progress ring drawn into a reusable canvas (prog 0..1). */
function drawReviveRing(canvas, prog) {
  const g = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height, cx = w / 2, cy = h / 2;
  g.clearRect(0, 0, w, h);
  const st = status();
  const radius = w * 0.39, trackW = w * 0.105;
  // Dark high-contrast backing ring so the revive ring reads on both light and dark floors
  g.beginPath();
  g.arc(cx, cy, radius, 0, Math.PI * 2);
  g.strokeStyle = hexCss(0x171310);
  g.globalAlpha = 0.72;
  g.lineWidth = trackW + 8;
  g.stroke();
  // Base alert ring (bad/warn colour so downed movers stand out immediately)
  g.beginPath();
  g.arc(cx, cy, radius, 0, Math.PI * 2);
  g.strokeStyle = prog > 0.01 ? st.warn : st.bad;
  g.globalAlpha = 0.55;
  g.lineWidth = trackW;
  g.stroke();
  // Foreground revive progress arc (fills clockwise from 12 o'clock)
  if (prog > 0.005) {
    const start = -Math.PI / 2;
    const end = start + Math.PI * 2 * Math.min(1, prog);
    g.beginPath();
    g.arc(cx, cy, radius, start, end);
    g.strokeStyle = st.good;
    g.globalAlpha = 1;
    g.lineWidth = trackW;
    g.lineCap = 'butt';
    g.stroke();
  }
  g.globalAlpha = 1;
}

/** the little signs that something has been tampered with: a sagging box, a dangling tape strip, frayed pads */
function addTell(obj, tell) {
  if (tell === 'sag') { obj.scale.set(1.04, 0.86, 1.04); return; }
  if (tell === 'tape') {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.02), new THREE.MeshLambertMaterial({ color: 0xe6c690 }));
    strip.position.set(0.12, 0.62, 0.47); strip.rotation.z = 0.5; obj.add(strip); return;
  }
  if (tell === 'frayed') {
    const m = new THREE.MeshLambertMaterial({ color: 0x5b86ff });
    for (const [x, z] of [[0.4, 0.3], [-0.35, 0.4], [0.1, -0.45]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.22), m); b.position.set(x, 0.03, z); b.rotation.y = x * 3; obj.add(b); }
  }
}
