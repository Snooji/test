// AI movers. A Bot drives a normal player record by writing its inputs each tick,
// so it obeys exactly the same movement, carry and loading rules as a human.
import { ITEM_TYPES, GRID, footprint, cloneGrid, placeItem, shapeCells, shapeDrop, isRemovable, topItemAt, canFitAny } from '../shared/logic.js';
import { sabThink, sabVote } from './sabotage/bot.js';
import { canSee } from './sabotage/evidence.js';
import { inRamp } from '../shared/world.js';

// Bots walk a little slower than a person at full stick, see only what's near them (sight, in metres,
// blocked by walls), remember what they saw, and only dash now and then (dashEvery seconds at most).
export const DIFFICULTY = {
  easy:   { pace: 0.12, rest: 0.03, speed: 0.65, react: [1.0, 1.8],  sloppy: 1,    wrap: 0.3, help: 0.4, callout: 0.15, accuracy: 0.4,  dashEvery: 0,  follow: 0.5,  sight: 6 },
  normal: { pace: 0.35, rest: 0.1, speed: 0.78, react: [0.5, 1.0],  sloppy: 0.3,  wrap: 0.7, help: 0.8, callout: 0.35, accuracy: 0.6,  dashEvery: 45, follow: 0.7,  sight: 7.5 },
  hard:   { pace: 0.45, rest: 0.14, speed: 0.88, react: [0.3, 0.6],  sloppy: 0.12, wrap: 1,   help: 1,   callout: 0.6,  accuracy: 0.8,  dashEvery: 30, follow: 0.85, sight: 9 },
};
const NO_DASH_BEFORE = 6; // nobody gets a rocket start
const BOX_TYPES = ['standard', 'heavy', 'fragile'];

export const BOT_NAMES = ['Beep', 'Sprocket', 'Orbit', 'Nebby', 'Kip', 'Bolt', 'Pixel', 'Comet'];
const RAMP_TARGET = { x: 11.2, z: 0 };
const LINES = {
  accuse: (n) => [`I saw ${n} at the truck right before the crunch!`, `${n} was carrying something heavy… just saying.`, `It was ${n}. Trust me, I have three eyes.`],
  defend: ['Wasn’t me, I was in the kitchen.', 'I only carry standard boxes, I swear.', 'Beep boop, I am innocent.', 'Check the cat. The cat knows.'],
};
const pick = (arr, rng = Math.random) => arr[Math.floor(rng() * arr.length)];

/** Choose where to drop `item` in the truck. Returns {gx, gz, rot} or null when nothing fits.
 *  evil = saboteur: crush something if it can. */
export function choosePlacement(grid, item, difficulty, rng = Math.random, evil = false) {
  const t = ITEM_TYPES[item.type];
  const opts = [];
  const top = (x, z) => { const col = grid.cells[x][z]; for (let y = GRID.H - 1; y >= 0; y--) if (col[y]) return y + 1; return 0; };
  for (const rot of t.w !== t.d ? [0, 1] : [0]) {
    const { w, d } = footprint(item.type, rot);
    for (let gx = 0; gx <= GRID.W - w; gx++) for (let gz = 0; gz <= GRID.D - d; gz++) {
      const res = placeItem(cloneGrid(grid), { ...item, loaderIds: [] }, gx, gz, rot);
      if (!res.ok) continue;
      let score = -res.broken.length * 1000 - (res.selfBroken ? 500 : 0);
      if (t.heavy || t.furniture) score -= res.y * 10;
      else if (t.fragile) score += res.y * 4;
      else score -= res.y * 2;
      score -= gz * 1.5;                 // fill from the cab end
      // gaps left underneath make the load wobble on the drive (and can never be filled)
      const low = new Map();
      for (const [cx, cy, cz] of shapeCells(item.type, rot)) { const k = cx + ',' + cz; if (!low.has(k) || low.get(k)[2] > cy) low.set(k, [cx, cz, cy]); }
      let gaps = 0;
      for (const [cx, cz, lo] of low.values()) gaps += Math.max(0, res.y + lo - top(gx + cx, gz + cz));
      score -= gaps * 9;
      score += rng() * 0.5;              // tie-break
      opts.push({ gx, gz, rot, score });
    }
  }
  if (!opts.length) return null;
  if (evil) {
    const crushers = opts.filter(o => o.score <= -500);
    if (crushers.length && rng() < 0.75) return crushers[Math.floor(rng() * crushers.length)];
    return opts[Math.floor(rng() * opts.length)];
  }
  const cfg = DIFFICULTY[difficulty] || DIFFICULTY.normal;
  const safeAll = opts.filter(o => o.score > -500);
  if (rng() < cfg.sloppy) { const from = difficulty === 'easy' || !safeAll.length ? opts : safeAll; return from[Math.floor(rng() * from.length)]; } // careful movers are sloppy, not destructive
  opts.sort((a, b) => b.score - a.score);
  // decent, not perfect: pick among the few best spots that don't crush anything (a person eyeballing the stack)
  const safe = opts.filter(o => o.score > -500), pool = (safe.length ? safe : opts).slice(0, { easy: 8, normal: 5, hard: 3 }[difficulty] || 5);
  return pool[Math.floor(rng() ** 1.6 * pool.length)];
}

export class Bot {
  constructor(room, player, difficulty = 'normal', rng = Math.random) {
    this.room = room; this.p = player; this.rng = rng;
    this.setDifficulty(difficulty);
    this.reset();
  }
  setDifficulty(d) { this.difficulty = DIFFICULTY[d] ? d : 'normal'; this.cfg = DIFFICULTY[this.difficulty]; }
  reset() {
    this.targetId = null; this.path = null; this.pathI = 0; this.repathT = 0;
    this.waitT = this.react(); this.waitAlone = 0; this.stuckT = 0; this.last = null; this.placed = null;
    this.wantsWrap = false; this.calloutAt = null;
    this.sus = {}; this.skipUntil = new Map(); this.setAside = null; this.holdT = 0; this.t = 0; this.stuckCache = null;
    this.known = new Map();      // itemId -> { x, z, at } : things this bot has actually seen
    this.seenAtTruck = {};       // playerId -> time last seen loading at the truck
    this.visited = {};           // room name -> time last walked through
    this.lookT = 0; this.lastDash = -1e9; this.exploreTo = null;
  }

  // ---------- eyesight & memory ----------
  canSeePoint(x, z) {
    const p = this.p, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
    if (d > this.cfg.sight) return false;
    if (this.room.sab) return canSee(this.room.level, p, { x, z }, this.room.sab); // sabotage: the same rule as witnesses (dark rooms too)
    return !this.room.level.lineBlocked(p.x, p.z, x, z); // walls block eyesight exactly (no peeking past corners)
  }
  canSee(it) { return !!it && this.canSeePoint(it.x, it.z); }
  hear(it) { if (it) this.known.set(it.id, { x: it.x, z: it.z, at: this.t }); } // a 🆘 call everyone hears
  /** chosen to answer a 🆘: head straight for the other end of that lift */
  answerHelp(it) { this.hear(it); this.targetId = it.id; this.path = null; this.skipUntil.delete(it.id); this.waitT = Math.min(this.waitT, 0.3); this.exploreTo = null; }
  perceive(force = false, dt = 0.05) {
    if (!force && (this.lookT -= dt) > 0) return;
    this.lookT = 0.25;
    const room = this.room, p = this.p;
    for (const it of room.items.values()) {
      if (it.type === 'dolly' || it.type === 'flatdolly') continue;
      const inView = this.canSee(it);
      if (inView && (it.state === 'floor' || it.state === 'carried')) this.known.set(it.id, { x: it.x, z: it.z, at: this.t });
      else if (inView) this.known.delete(it.id); // seen it: already in the truck (or broken), so forget the old floor spot
      else if (this.known.has(it.id)) { const k = this.known.get(it.id); if (this.canSeePoint(k.x, k.z)) this.known.delete(it.id); } // looked: it's gone
    }
    for (const o of room.players.values()) {
      if (o === p || !room.isActive(o)) continue;
      if ((o.loadMode || inRamp(o.x, o.z)) && this.canSeePoint(o.x, o.z)) this.seenAtTruck[o.id] = this.t;
    }
    const here = room.level.roomAt(p.x, p.z);
    this.visited[here] = this.t;
    if (this.exploreTo && here === this.exploreTo.name) this.exploreTo = null;
  }
  /** where this bot believes an item is: live if in view, else where it last saw it */
  seenAt(it) { return this.canSee(it) ? it : this.known.get(it.id) || null; }
  /** walking distance, roughly: on another floor it's via the stairwell (each floor is its own 40 m strip of the map,
   *  so a straight line to something upstairs would read as 40 m too far, and AI movers left upstairs for last) */
  travel(a, b) {
    const L = this.room.level;
    if (!(L.floors > 1)) return Math.hypot(a.x - b.x, a.z - b.z);
    const fa = L.floorOf(a.z), fb = L.floorOf(b.z), az = a.z - 40 * fa, bz = b.z - 40 * fb;
    if (fa === fb) return Math.hypot(a.x - b.x, az - bz);
    const w = this.well ||= (() => { const r = L.rooms.find(q => q.role === 'stairs' && !q.storey); return r ? { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 } : { x: a.x, z: az }; })();
    return Math.hypot(a.x - w.x, az - w.z) + Math.abs(fa - fb) * 7 + Math.hypot(w.x - b.x, bz - w.z);
  }
  /** multi-floor houses: like a real crew, AI movers split up ("you take upstairs") — each sweeps its own floor first */
  homeFloor() {
    const L = this.room.level;
    if (!(L.floors > 1)) return 0;
    if (this.home === undefined) { const i = [...this.room.bots.values()].filter(b => !b.coach).indexOf(this); this.home = Math.max(0, i) % L.floors; }
    return this.home;
  }
  explore(dt) {
    const rooms = this.room.level.rooms || [];
    if (!rooms.length) return this.wander(dt);
    if (!this.exploreTo) {
      const p = this.p;
      let best = null, bs = Infinity;
      const home = this.homeFloor(), homeLeft = rooms.some(r => (r.storey || 0) === home && this.visited[r.name] === undefined && r.role !== 'hall');
      const others = new Set([...this.room.bots.values()].filter(b => b !== this && b.exploreTo).map(b => b.exploreTo.name));
      for (const r of rooms) {
        const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
        let s = (this.visited[r.name] ?? -60) * 2 + this.travel(p, { x: cx, z: cz }) + this.rng() * 3;
        if (homeLeft && (r.storey || 0) !== home) s += 25; // my floor first
        if (others.has(r.name)) s += 20;                   // someone's already heading there
        if (s < bs && this.room.level.roomAt(p.x, p.z) !== r.name) { bs = s; best = { name: r.name, x: cx, z: cz }; }
      }
      this.exploreTo = best;
      this.path = null;
    }
    if (!this.exploreTo) return this.wander(dt);
    this.goTo(this.exploreTo, dt, false);
    if (this.noHeadway) { this.visited[this.exploreTo.name] = this.t; this.noHeadway = false; } // can't get in there right now: count it as looked at
    if (!this.path) this.exploreTo = null;
  }
  skipping(id) { return (this.skipUntil.get(id) || 0) > this.t; }

  // ---------- Full load: follow the known-good packing ----------
  plan() { return null; } // AI movers pack like people do: no peeking at the level's perfect packing
  colTop(x, z) { const col = this.room.grid.cells[x][z]; for (let y = GRID.H - 1; y >= 0; y--) if (col[y]) return y + 1; return 0; }
  slotReady(sl) {
    const g = this.room.grid;
    if (!sl.cells.every(([x, y, z]) => !g.cells[x][z][y])) return false;
    if (shapeDrop(g, shapeCells(sl.type, sl.rot), sl.gx, sl.gz) !== sl.y) return false;
    // no gap underneath any column of the piece (an arm or a bed over an empty cell can never be filled later)
    const low = new Map();
    for (const [x, y, z] of sl.cells) { const k = x + ',' + z; if (!low.has(k) || low.get(k)[2] > y) low.set(k, [x, z, y]); }
    for (const [x, z, y] of low.values()) if (this.colTop(x, z) !== y) return false;
    return true;
  }
  openSlot(type) { return this.plan()?.find(sl => sl.type === type && this.slotReady(sl)) || null; }
  misplaced() {
    const plan = this.plan(), g = this.room.grid, out = [];
    const keys = new Set(plan.map(sl => sl.type + ':' + sl.cells.map(c => c.join(',')).sort().join(';')));
    for (const [id, rec] of g.items) {
      const abs = rec.cells.map(([x, y, z]) => [rec.x + x, rec.y + y, rec.z + z]);
      const k = rec.type + ':' + abs.map(c => c.join(',')).sort().join(';');
      // sitting over a gap is as bad as being in the wrong spot
      const overGap = abs.some(([x, y, z]) => y > 0 && !g.cells[x][z][y - 1]);
      if ((!keys.has(k) || overGap) && isRemovable(g, id)) out.push(rec);
    }
    return out.sort((a, b) => b.y - a.y);
  }
  truckStuck() {
    const room = this.room;
    const key = room.gridVersion + ':' + room.loadedCountCache();
    if (this.stuckCache?.key === key) return this.stuckCache.v;
    const remaining = [...room.items.values()].filter(i => i.state === 'floor' || i.state === 'carried');
    const v = remaining.length > 0 && !remaining.some(i => this.openSlot(i.type)) && this.misplaced().length > 0;
    this.stuckCache = { key, v };
    return v;
  }
  isUnloader() {
    for (const b of this.room.bots.values()) if (this.room.isActive(b.p) && !b.p.saboteur) return b === this;
    return false;
  }
  unload(dt) {
    const p = this.p;
    if (p.loadMode && p.unloading) {
      this.idle();
      const m = this.misplaced()[0];
      if (!m) { p.pending.dashN = 1; return; }
      for (const [x, , z] of m.cells) {
        if (topItemAt(this.room.grid, m.x + x, m.z + z) === m.id) { p.cursor.gx = m.x + x; p.cursor.gz = m.z + z; break; }
      }
      p.pending.tapN = 1;
      this.waitT = this.react();
      return;
    }
    if (!inRamp(p.x, p.z)) return this.goTo(RAMP_TARGET, dt, false);
    this.idle();
    p.in.hold = true; // hold on the ramp → unload mode
  }
  react() { const [a, b] = this.cfg.react; return a + this.rng() * (b - a); }
  idle() { this.p.in.mx = 0; this.p.in.mz = 0; this.p.in.hold = false; }
  /** am I the one who should go and see to this? (the closest mover, so not everyone runs) */
  fixerOf(it) {
    const room = this.room, me = Math.hypot(it.x - this.p.x, it.z - this.p.z);
    return !room.movers().some(o => o !== this.p && room.isActive(o) && !o.ghost && Math.hypot(it.x - o.x, it.z - o.z) < me - 0.5) || me < 3;
  }

  // ---------- per tick ----------
  think(dt) {
    const room = this.room, p = this.p;
    this.t += dt;
    if (room.phase !== 'playing' || !room.isActive(p)) { this.idle(); return; }
    this.perceive(false, dt);
    if (this.calloutAt !== null && (this.calloutAt -= dt) <= 0) { this.calloutAt = null; room.callMeeting(p.id); }
    if (this.waitT > 0) { this.waitT -= dt; this.idle(); return; }
    if (room.sab && sabThink(this, dt)) return; // pack the house: packing, repairs, partners, (saboteurs) sabotage

    const item = p.carry ? room.items.get(p.carry) : null;
    if (p.loadMode && item) return this.load(item);
    if (item) return this.carry(item, dt);
    if (this.plan() && (p.unloading || (this.isUnloader() && this.truckStuck()))) return this.unload(dt);
    this.fetch(dt);
  }

  load(item) {
    this.idle();
    const plan = this.plan();
    if (plan && !this.p.saboteur) {
      const slot = this.openSlot(item.type);
      if (slot && this.rng() < this.cfg.follow) {
        this.p.cursor = { gx: slot.gx, gz: slot.gz, rot: slot.rot };
        this.p.pending.tapN = 1;
        this.waitT = this.react(); this.targetId = null; this.path = null;
        return;
      }
      if (!slot && this.difficulty !== 'easy') { // nowhere for it yet: set it aside by the truck
        this.p.pending.dashN = 1;
        this.setAside = item.id;
        return;
      }
    }
    if (plan && this.p.saboteur && this.rng() < 0.4) { // blend in: sometimes place it right
      const slot = this.openSlot(item.type);
      if (slot) { this.p.cursor = { gx: slot.gx, gz: slot.gz, rot: slot.rot }; this.p.pending.tapN = 1; this.waitT = this.react(); return; }
    }
    const spot = choosePlacement(this.room.grid, { id: item.id, type: item.type, wrapped: item.wrapped }, this.difficulty, this.rng, !!this.p.saboteur);
    if (!spot) { this.p.pending.dashN = 1; this.giveUp(item); return; } // truck full: back out
    this.p.cursor = { gx: spot.gx, gz: spot.gz, rot: spot.rot };
    this.p.pending.tapN = 1;
    this.waitT = this.react();
    this.targetId = null; this.path = null;
  }

  giveUp(item) { this.room.releaseCarry(this.p); this.skipUntil.set(item.id, this.t + 12); this.waitT = this.react(); }

  carry(item, dt) {
    const t = ITEM_TYPES[item.type];
    // nearly out of energy: stop for a breather (standing still refills it) rather than get hurt
    if (this.resting || (this.p.energy ?? 1) < this.cfg.rest) {
      this.resting = (this.p.energy ?? 1) < 0.55;
      if (this.resting) { this.idle(); return; }
    }
    if (this.setAside === item.id && !inRamp(this.p.x, this.p.z)) { // staged next to the truck for later
      this.setAside = null; this.idle();
      this.p.pending.tapN = 1;
      this.skipUntil.set(item.id, this.t + 8);
      this.targetId = null; this.path = null;
      this.waitT = this.react();
      return;
    }
    if (this.room.needsTwo(item.type) && item.carriers.length === 1 && this.room.activePlayers().length > 1) {
      // waiting for a buddy; don't deadlock forever
      this.idle();
      if (this.waitAlone === 0 || this.waitAlone > 5) this.room.helpPing?.(this.p); // call for a buddy
      this.waitAlone += dt;
      if (this.waitAlone > 10) { this.waitAlone = 0; this.giveUp(item); }
      return;
    }
    this.waitAlone = 0;
    if (item.carriers.length > 1 && item.carriers[0] === this.p.id) { // leader: a lift that makes no progress for 10 s is set down and left for later
      const prog = this.liftProg;
      if (!prog || prog.id !== item.id || Math.hypot(item.x - prog.x, item.z - prog.z) > 0.6) this.liftProg = { id: item.id, x: item.x, z: item.z, t: this.t };
      else if (this.t - prog.t > 10) {
        this.liftProg = null;
        for (const b of this.room.bots.values()) if (item.carriers.includes(b.p.id)) { b.skipUntil.set(item.id, b.t + 20); b.targetId = null; b.path = null; }
        this.room.releaseCarry(this.p);
        this.waitT = this.react();
        return;
      }
    }
    // in a team lift, steer the furniture itself, not our own body, so it threads doorways
    this.goTo(RAMP_TARGET, dt, t.heavy && !t.furniture, item.carriers.length > 1 ? item : null);
  }

  fetch(dt) {
    const room = this.room, p = this.p;
    let target = this.targetId ? room.items.get(this.targetId) : null;
    if (!target || !this.stillValid(target) || this.skipping(target.id) || (this.plan() && !p.saboteur && target.state === 'floor' && !this.openSlot(target.type))) { this.wantsWrap = false; target = this.chooseTarget(); this.targetId = target?.id || null; this.path = null; }
    if (!target) { this.idle(); if (this.coach) this.wander(dt); else this.explore(dt); return; }
    const t = ITEM_TYPES[target.type];
    const where = this.seenAt(target);
    if (!where) { this.targetId = null; this.path = null; return; }
    const d = Math.hypot(where.x - p.x, where.z - p.z);
    if (d > 1.15) {
      this.goTo(where, dt, false);
      if (this.noHeadway) { this.noHeadway = false; this.skipUntil.set(target.id, this.t + 15); this.targetId = null; this.path = null; } // leave it for now
      return;
    }
    if (!this.canSee(target) || !this.stillValid(target)) { this.known.delete(target.id); this.targetId = null; this.path = null; return; }
    this.idle();
    // at the item
    if (target.assembled || (this.wantsWrap && t.needsWrap && !target.wrapped)) {
      if (room.nearestItem(p)?.id !== target.id) { this.goTo(target, dt, false); return; } // get closer
      p.in.hold = true;
      if (p.saboteur && target.assembled && (this.holdT += dt) > 3 + this.rng() * 2) { // jammed it; slip away
        this.holdT = 0; this.skipUntil.set(target.id, this.t + 30); this.targetId = null; p.in.hold = false;
      }
      return;
    }
    p.pending.tapN = 1;
    p.tapWant = target.id; // pick up the thing we walked to, not whatever happens to be nearest (a coffee table next to a couch)
    this.waitT = this.react() * 0.5;
  }

  stillValid(it) {
    if (!this.canSee(it)) return this.known.has(it.id); // out of sight: assume it's still where we saw it
    if (it.state !== 'floor' && !(it.state === 'carried' && this.room.needsTwo(it.type) && it.carriers.length === 1)) { this.known.delete(it.id); return false; }
    if (it.state === 'floor') return true;
    return it.state === 'carried' && this.room.needsTwo(it.type) && it.carriers.length === 1 && !it.carriers.includes(this.p.id);
  }

  claimed(it) {
    // another bot is already walking over for it (its carrier doesn't count: they need a helper)
    for (const b of this.room.bots.values()) if (b !== this && b.targetId === it.id && b.p.carry !== it.id) return true;
    return false;
  }

  chooseTarget() {
    const room = this.room, p = this.p, cfg = this.cfg;
    if (this.coach) { // training Coach: only ever answers a 🆘 on a two-mover lift
      for (const it of room.items.values()) if (it.state === 'carried' && room.needsTwo(it.type) && it.carriers.length === 1 && !it.carriers.includes(p.id)) return it;
      return null;
    }
    const alone = room.activePlayers().length === 1;
    const knownItems = [...this.known.keys()].map(id => room.items.get(id)).filter(Boolean);
    // 1) someone is holding one end of a two-mover lift (seen, or heard the 🆘): help them
    for (const it of knownItems) {
      if (it.state === 'carried' && room.needsTwo(it.type) && it.carriers.length === 1 && !it.carriers.includes(p.id) && !room.players.get(it.carriers[0])?.loadMode && !this.claimed(it) && this.rng() < cfg.help) return it;
    }
    const someoneWaiting = knownItems.some(it => it.state === 'carried' && room.needsTwo(it.type) && it.carriers.length === 1);
    const loaded = room.grid.items.size; // anyone can see the truck
    // multi-floor: until my floor has been looked over, that's where I go (whatever I spotted on the way stays for the others)
    const L = room.level, home = this.homeFloor();
    const homeUnseen = L.floors > 1 && home > 0 && L.rooms.some(r => (r.storey || 0) === home && r.role !== 'hall' && r.role !== 'stairs' && this.visited[r.name] === undefined);
    let best = null, bestScore = -Infinity;
    for (const it of knownItems) {
      const seen = this.seenAt(it);
      if (homeUnseen && seen && L.floorOf(seen.z) !== home) continue;
      if (!seen || (this.canSee(it) && it.state !== 'floor') || ITEM_TYPES[it.type].tool || this.skipping(it.id) || this.claimed(it)) continue;
      const t = ITEM_TYPES[it.type];
      const box = BOX_TYPES.includes(it.type); // a closed box: what's inside is a surprise until you lift it
      if (room.needsTwo(it.type) && !alone && someoneWaiting) continue;
      let score = -this.travel(p, seen) - this.travel(seen, RAMP_TARGET) * 0.4;
      if (this.difficulty === 'hard') {
        if (t.furniture) score += loaded < 12 ? 14 : 4;   // big pieces first: they build the floor
        score += box ? 2 : t.pts * 0.15;                  // a box is worth "a box" until you know what it is
      } else if (this.difficulty === 'easy') score += this.rng() * 20;
      else score += this.rng() * 6;
      if (t.teamCarry && !alone) score -= 6;
      if (this.plan() && !p.saboteur && !this.openSlot(it.type)) continue; // Full load: only fetch what can go in now
      if (p.saboteur && it.assembled) score += 25;
      if (score > bestScore) { bestScore = score; best = it; }
    }
    if (best) {
      const t = ITEM_TYPES[best.type];
      this.wantsWrap = t.needsWrap && !BOX_TYPES.includes(best.type) && this.rng() < cfg.wrap; // can't see a box needs care from outside
    }
    return best;
  }

  wander(dt) {
    if (this.coach) { const d = Math.hypot(this.p.x - 6, this.p.z - 4); if (d > 0.6) this.goTo({ x: 6, z: 4 }, dt, false); else this.idle(); return; }
    this.goTo({ x: 6, z: (this.p.id.charCodeAt(0) % 5) - 2 }, dt, false);
  }

  goTo(target, dt, heavy, mover = null) {
    const p = this.p;
    this.noHeadway = false;
    const src = mover || p;
    this.repathT -= dt;
    const tgtMoved = this.path && Math.hypot(this.path[this.path.length - 1].x - target.x, this.path[this.path.length - 1].z - target.z) > 1;
    if (!this.path || this.repathT <= 0 || tgtMoved) {
      this.path = this.room.nav.findPath({ x: src.x, z: src.z }, { x: target.x, z: target.z });
      this.pathI = 1; this.repathT = 1.5;
      if (!this.path) { this.idle(); this.targetId = null; return; }
    }
    // waypoints on another floor are seen from this floor (same spot, one strip over): walking at them climbs the stairs
    const L = this.room.level, here = (q) => (L.floors > 1 ? { x: q.x, z: q.z - 40 * (L.floorOf(q.z) - L.floorOf(src.z)) } : q);
    let wp = this.path[this.pathI] && here(this.path[this.pathI]);
    while (wp && Math.hypot(wp.x - src.x, wp.z - src.z) < 0.35 && this.pathI < this.path.length - 1) wp = here(this.path[++this.pathI]);
    if (!wp) { this.idle(); return; }
    const dx = wp.x - src.x, dz = wp.z - src.z, d = Math.hypot(dx, dz) || 1;
    // headway: how much route is left. Moving isn't enough (sliding along a door frame while two equally good routes take
    // turns is movement); the route has to get shorter. No metre gained in 6 s: give this goal up (the caller picks another).
    let left = d;
    for (let i = this.pathI + 1; i < this.path.length; i++) left += Math.hypot(this.path[i].x - this.path[i - 1].x, this.path[i].z - this.path[i - 1].z);
    const goalKey = Math.round(target.x * 2) + ',' + Math.round(target.z * 2);
    const fresh = !this.head || this.head.key !== goalKey || this.t - this.head.seen > 0.5; // (a pause to rest or wait doesn't count)
    if (fresh) this.head = { key: goalKey, best: left, at: this.t, seen: this.t };
    this.head.seen = this.t;
    if (fresh) { /* just started on this goal */ }
    else if (left < this.head.best - 1) { this.head.best = left; this.head.at = this.t; }
    else if (this.t - this.head.at > 6) {
      this.head = null; this.path = null; this.repathT = 0; this.noHeadway = true;
      this.side = -(this.side || 1); this.nudge = 0.7; // and step aside out of whatever corner this was
    }
    let sp = this.cfg.speed;
    const hauling = p.carry || p.dolly || p.flatDolly;
    if (hauling && (p.energy ?? 1) < this.cfg.pace) sp *= 0.55; // getting tired: carry carefully
    p.in.mx = dx / d * sp; p.in.mz = dz / d * sp; p.in.hold = false;
    if (this.nudge > 0) { this.nudge -= dt; p.in.mx = -dz / d * sp * this.side; p.in.mz = dx / d * sp * this.side; }

    // stuck detection: nudge sideways and repath
    if (this.last && Math.hypot(this.last.x - src.x, this.last.z - src.z) < 0.02 && !p.task) this.stuckT += dt; else this.stuckT = 0;
    this.last = { x: src.x, z: src.z };
    if (this.stuckT > 0.8) { this.side = -(this.side || 1); p.in.mx = -dz / d * sp * this.side; p.in.mz = dx / d * sp * this.side; this.repathT = 0; this.stuckT = 0; } // sidestep, alternating sides

    // an occasional dash on a long open run (never off the start line, never on cooldown)
    const every = this.cfg.dashEvery;
    if (!every || heavy || p.carry || p.dashCd > 0 || this.t < NO_DASH_BEFORE || this.t - this.lastDash < every || inRamp(p.x, p.z)) return;
    if (!this.path) return; // (just gave up on this goal: a new route comes next tick)
    const remaining = this.path.slice(this.pathI).reduce((s, q, i, a) => s + (i ? Math.hypot(q.x - a[i - 1].x, q.z - a[i - 1].z) : Math.hypot(q.x - p.x, q.z - p.z)), 0);
    if (remaining > 12 && this.rng() < 0.05) { p.pending.dashN = 1; this.lastDash = this.t; }
  }

  // ---------- social ----------
  /** A crunch everyone hears. The bot only knows who did it if it watched them (in sight, not behind a wall);
   *  otherwise it can only go on who it last saw hanging around the truck. */
  onCrunch(culpritIds) {
    const room = this.room, p = this.p;
    if (culpritIds.includes(p.id) || !room.isActive(p) || p.saboteur) return;
    let sawIt = false;
    for (const c of culpritIds) {
      const o = room.players.get(c);
      if (!o || !this.canSeePoint(o.x, o.z)) continue;
      sawIt = true;
      if (this.rng() < this.cfg.accuracy) this.sus[c] = (this.sus[c] || 0) + 1;
      else this.sus[c] = (this.sus[c] || 0) + 0.5; // saw them there, not sure they did it
    }
    if (!sawIt) { // hunch: whoever it noticed at the truck lately, only a little
      for (const [id, at] of Object.entries(this.seenAtTruck)) if (this.t - at < 8 && id !== p.id) this.sus[id] = (this.sus[id] || 0) + 0.25;
    }
    const top = Math.max(0, ...Object.values(this.sus));
    if (room.canCallOut?.() === false) return;
    if (top >= 1 && sawIt && this.rng() < this.cfg.callout) this.calloutAt = 2 + this.rng() * 4;
  }

  meetingVote() {
    if (this.room.sab) return sabVote(this);
    const room = this.room, p = this.p;
    const others = room.activePlayers().filter(o => o.id !== p.id);
    if (!others.length) return 'skip';
    // only someone who could have done it: they've loaded something, or this mover saw them at the truck. Never someone
    // who hasn't been near the load (a player standing still in the house is no suspect).
    const plausible = others.filter(o => (o.loaded || 0) > 0 || this.seenAtTruck[o.id] !== undefined || (this.sus[o.id] || 0) > 0);
    const ranked = Object.entries(this.sus).filter(([id]) => plausible.some(o => o.id === id)).sort((a, b) => b[1] - a[1]);
    if (room.game === 'sabotage') {
      if (p.saboteur) return plausible.length ? pick(plausible, this.rng).id : 'skip'; // a bluff has to sound believable
      if (ranked.length && ranked[0][1] >= 1 && this.rng() < this.cfg.accuracy) return ranked[0][0];
      return 'skip';
    }
    const guilty = room.breaks.some(b => !b.resolved && b.culpritIds.includes(p.id)); // it knows what it did itself
    if (guilty) return plausible.length && this.rng() < 0.6 ? pick(plausible, this.rng).id : 'skip'; // bluff, but only believably
    if (ranked.length && ranked[0][1] >= 1 && this.rng() < this.cfg.accuracy) return ranked[0][0];
    return 'skip'; // no evidence: no accusation
  }

  meetingLine(target) {
    if (target && target !== 'skip') return pick(LINES.accuse(this.room.players.get(target)?.name || 'someone'), this.rng);
    return pick(LINES.defend, this.rng);
  }
}
