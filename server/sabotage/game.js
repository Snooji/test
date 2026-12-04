// Sabotage, "pack the house" (docs/superpowers/specs/2026-11-28-sabotage-packing-design.md).
// MoveRoom creates one of these when game === 'sabotage' and calls its hooks; every other mode never touches this file.
import { ITEM_TYPES, GRID, orientations, spotCheck } from '../../shared/logic.js';
import { FLOOR_DZ, mulberry32 } from '../../shared/level.js';
import { TRUCK } from '../../shared/world.js';
import { roomQuotas, mixBag, SAB, HOLD, pileValueFactor, sabotageOutcome } from '../../shared/sabotage.js';
import { inRamp } from '../../shared/world.js';
import { dealRoles, jobsFor } from './roles.js';
import { pickSabotage, blocked, applySabotage, pickRepair, applyRepair } from './actions.js';
import { driveOffCheck } from '../../shared/logic.js';
import { canSee, witness, inspect } from './evidence.js';

const BOXES = new Set(['standard', 'heavy', 'fragile']);
/** the pads were stashed: where to get them back (the garage shelf is beside the breaker box) */
export const PADS_GONE = '🧣 The moving pads are gone! Refill them at the garage shelf by the breaker box (HOLD 2 s).';

export class SabotageGame {
  constructor(room) {
    this.room = room;
    this.quota = new Map();   // roomIndex -> boxes still to pack there (counts down)
    this.total = new Map();   // roomIndex -> boxes the room started with
    this.bags = new Map();    // roomIndex -> the room's box types, in packing order
    this.log = [];            // work log: { at, text }
    this.packing = new Map(); // packerId -> { roomIndex, t, partnerId }
    this.seq = 0;
    this.houseValue = 0;      // everything the house holds, furniture + every box it will be packed into
    this.lostValue = 0;       // broken, damaged or spoiled: the saboteurs' score
    this.cooldown = new Map();  // saboteurId -> seconds until they can sabotage again
    this.sabHolds = new Map();  // saboteurId -> { action, id|room, t, x, z }
    this.history = [];          // every finished sabotage: { by, action, at, x, z } (the end screen tells all)
    this.fixes = new Map();     // repair key -> { t, tick }
    this.dark = new Map();      // roomIndex -> seconds of darkness left
    this.padsOutT = 0; this.weakLeft = 0;
    this.strapped = new Set();  // truck pieces the Driver strapped down
    this.proof = new Map();     // witnessId -> { saboteurId, action, at }
    this.inspected = [];        // recent inspection results (shown at meetings)
    this.breakSpots = [];       // breakages: { x, z, at, reported } (anyone who sees one can report it)
  }
  canSee(from, to) { return canSee(this.level, from, to, this); }
  onSabotageDone(p, job) { witness(this, p, job); }

  get level() { return this.room.level; }

  /** which room (index into level.rooms) a point is in, or -1 */
  roomAt(x, z) {
    const L = this.level, k = L.floorOf ? L.floorOf(z) : 0, zz = z - FLOOR_DZ * k;
    return L.rooms.findIndex(r => (r.storey || 0) === k && x >= r.x0 && x <= r.x1 && zz >= r.z0 && zz <= r.z1);
  }

  /** The house starts unpacked: furniture stays, loose boxes become room quotas; the flat-box stack, the pads and the breaker go out. */
  setupWorld() {
    const room = this.room, items = room.items;
    let boxCells = 0;
    for (const [id, it] of [...items]) if (BOXES.has(it.type)) { boxCells++; items.delete(id); }
    const q = roomQuotas(this.level.rooms, boxCells), rng = mulberry32((this.level.seed >>> 0) ^ 0x5ab07a6e);
    for (const [ri, n] of q) { this.quota.set(ri, n); this.total.set(ri, n); this.bags.set(ri, mixBag(this.level.rooms[ri].role, n, rng)); }
    const prop = (id, type, x, z, extra = {}) => items.set(id, { id, type, x, z, state: 'floor', wrapped: false, assembled: false, carriers: [], earned: {}, task: null, helpers: [], g: null, ...extra });
    const rx = TRUCK.ramp.x0 - 1.2;
    prop('flatstack', 'flatstack', rx, TRUCK.ramp.z1 + 1.0);
    prop('padcrate', 'padcrate', rx, TRUCK.ramp.z0 - 1.0);
    const rooms = this.level.rooms.map((r, i) => [r, i]).filter(([r]) => !r.storey);
    const [br] = rooms.find(([r]) => r.role === 'garage') || rooms.find(([r]) => r.role === 'laundry') || rooms.find(([r]) => !['hall', 'passage', 'stairs'].includes(r.role)) || rooms[0];
    prop('breaker', 'breaker', br.x0 + 0.6, (br.z0 + br.z1) / 2);
    for (const [ri, n] of q) this.placeBelongings(ri, n, rng);
    for (const it of items.values()) if (!ITEM_TYPES[it.type].tool) this.houseValue += ITEM_TYPES[it.type].pts;
    for (const bag of this.bags.values()) for (const t of bag) this.houseValue += ITEM_TYPES[t].pts;
  }

  /** a room's boxes start as piles of belongings on its floor, one per box, spread round the room (clear of walls and furniture) */
  placeBelongings(ri, n, rng) {
    const r = this.level.rooms[ri], dz = FLOOR_DZ * (r.storey || 0), items = this.room.items;
    const furniture = [...items.values()].filter(i => !ITEM_TYPES[i.type].tool || ['breaker', 'padcrate', 'flatstack'].includes(i.type));
    const sw = this.switchOf(ri), props = [...items.values()].filter(i => ['breaker', 'padcrate', 'flatstack'].includes(i.type));
    const spots = [];
    for (let x = r.x0 + 0.7; x <= r.x1 - 0.7 + 1e-6; x += 0.9) for (let z = r.z0 + 0.7; z <= r.z1 - 0.7 + 1e-6; z += 0.9) {
      const px = +x.toFixed(2), pz = +(z + dz).toFixed(2);
      if (this.level.hitsWall(px, pz, 0.45) || inRamp(px, pz) || Math.hypot(sw.x - px, sw.z - pz) < 1.2 || props.some(o => Math.hypot(o.x - px, o.z - pz) < 1.5)) continue;
      spots.push({ x: px, z: pz, clear: Math.min(9, ...furniture.map(f => Math.hypot(f.x - px, f.z - pz))) });
    }
    for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
    spots.sort((a, b) => (b.clear >= 1 ? 1 : 0) - (a.clear >= 1 ? 1 : 0)); // clear of furniture first
    const placed = [];
    for (const minGap of [1.6, 1.2, 0.8]) for (const sp of spots) {
      if (placed.length >= n) break;
      if (placed.some(o => Math.hypot(o.x - sp.x, o.z - sp.z) < minGap)) continue;
      placed.push(sp);
    }
    while (placed.length < n) { const c = this.walkable((r.x0 + r.x1) / 2 + placed.length * 0.8, (r.z0 + r.z1) / 2 + dz); placed.push(c); } // a tiny room: squeeze in
    placed.slice(0, n).forEach((sp, k) => this.newItem('stuff', sp.x, sp.z, { room: ri, look: k % 4 }));
  }

  worth(it) { return ITEM_TYPES[it.type].pts * (it.value ?? 1); }
  lose(amount) { this.lostValue = +(this.lostValue + amount).toFixed(3); }

  /** the nearest spot a mover can reach (never inside a wall or on the ramp) */
  walkable(x, z) {
    const ok = (a, b) => !this.level.hitsWall(a, b, 0.45) && !inRamp(a, b);
    if (ok(x, z)) return { x, z };
    for (let r = 0.25; r <= 4; r += 0.25) for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (ok(px, pz)) return { x: +px.toFixed(2), z: +pz.toFixed(2) };
    }
    return { x: 6, z: 0 }; // the yard by the truck
  }

  /** Something broke. Sabotage keeps it broken: a fragile box (or a broken piece) is lost; a standard or heavy box bursts
   *  into a pile that can be repacked. Returns true so the room doesn't respawn it. */
  onBreak(item) {
    this.room.items.delete(item.id);
    this.breakSpots.push({ x: item.x, z: item.z, at: this.room.elapsed || 0, reported: false });
    if (item.type === 'standard' || item.type === 'heavy') {
      const at = this.walkable(item.x, item.z);
      this.newItem('pile', at.x, at.z, { contents: item.type, value: item.value ?? 1, bornAt: this.room.elapsed || 0, room: item.room });
      this.room.event({ kind: 'toast', text: `💥 A ${ITEM_TYPES[item.type].label.toLowerCase()} burst! Repack the pile quickly to save what's inside.`, cls: 'crunch' });
    } else this.lose(this.worth(item));
    return true;
  }

  /** a piece of furniture got knocked about: worth half from now on, and it counts against the drive-off */
  damage(item, why) {
    if (item.damaged) return;
    const before = this.worth(item);
    item.damaged = why; item.value = (item.value ?? 1) * SAB.DAMAGED_VALUE;
    this.lose(before - this.worth(item));
  }

  /** the furniture dolly wobbled too much with a piece on it: the piece slides off and is damaged */
  pieceFalls(p, fd) {
    const piece = this.room.items.get(fd.piece);
    fd.piece = null;
    if (!piece) return;
    const at = this.walkable(fd.x + Math.cos(p.face) * 1.2, fd.z - Math.sin(p.face) * 1.2);
    Object.assign(piece, { state: 'floor', flatId: null, x: at.x, z: at.z, carriers: [] });
    this.damage(piece, 'fell off the dolly');
    this.room.event({ kind: 'toast', text: `😬 The ${ITEM_TYPES[piece.type].label.toLowerCase()} slid off the furniture dolly. Damaged!`, cls: 'crunch' });
  }

  /** deal roles at the start of the round and tell each mover theirs (saboteurs also learn their partner) */
  dealRoles(rng = Math.random) {
    const movers = this.room.movers(), roles = dealRoles(movers, rng);
    for (const p of movers) {
      p.role = roles.get(p.id); p.saboteur = p.role === 'saboteur';
      p.meetingsLeft = p.role === 'foreman' ? SAB.EMERGENCY_FOREMAN : SAB.EMERGENCY_EACH; p.meetingBack = []; p.ghost = false;
    }
    this.hadDriver = movers.length >= 5;
    for (const p of movers) {
      const card = { kind: 'role', role: p.role, saboteur: p.saboteur };
      if (p.saboteur) card.partners = movers.filter(o => o !== p && o.saboteur).map(o => o.id);
      p.partners = card.partners || []; // what this mover was told (a saboteur knows its partner; the crew knows nobody)
      this.room.clients.find(c => c.sessionId === p.id)?.send('evt', card);
    }
  }
  jobsFor(p) { return jobsFor(this, p); }
  /** a crew role whose holder is gone passes to a living crew mover (only the Driver needs passing on) */
  keepDriver() {
    if (!this.hadDriver) return;
    const live = this.room.movers().filter(p => this.room.isActive(p) && !p.ghost && !p.saboteur);
    if (live.some(p => p.role === 'driver')) return;
    const next = live.find(p => p.role === 'mover') || live[0];
    if (next) { next.role = 'driver'; this.room.event({ kind: 'toast', text: `🚚 ${next.name} is the Driver now.` }); }
  }

  tick(dt) {
    this.keepDriver();
    for (const [id, t] of this.cooldown) this.cooldown.set(id, Math.max(0, t - dt));
    for (const [ri, t] of this.dark) { if (t - dt <= 0) this.dark.delete(ri); else this.dark.set(ri, t - dt); }
    if (this.padsOutT > 0) this.padsOutT = Math.max(0, this.padsOutT - dt);
    this.tickSabotage(dt);
    this.tickTampered(dt);
    // everyone's job list, privately, every 2 s (the same list a saboteur gets: it's their cover)
    if ((this.jobsT = (this.jobsT || 0) - dt) <= 0) {
      this.jobsT = 2;
      for (const p of this.room.movers()) {
        const m = this.meetingStatus(p); // private: my emergency meetings and whether I hold proof (the call button)
        this.room.clients.find(c => c.sessionId === p.id)?.send('evt', { kind: 'jobs', jobs: this.jobsFor(p).map(j => j.text), meet: { left: m.left, backIn: m.backIn, proof: this.proof.has(p.id) } });
      }
    }
    // everything packed: leftover flat boxes are put away (hands free for loading the truck)
    if (![...this.quota.values()].some(n => n > 0) && ![...this.room.items.values()].some(i => i.type === 'pile')) {
      for (const it of [...this.room.items.values()]) {
        if (it.type !== 'flatbox' && it.type !== 'roomflats') continue;
        for (const id of it.carriers || []) { const o = this.room.players.get(id); if (o && o.carry === it.id) o.carry = null; }
        this.room.items.delete(it.id);
      }
    }
    // a pack job stops (and starts over) the moment its packer lets go or the pile is gone
    for (const [id, job] of this.packing) {
      const p = this.room.players.get(id);
      if (!p || !p.in.hold || job.seen !== this.room.elapsed || !this.room.items.has(job.targetId)) this.packing.delete(id);
    }
  }

  carrying(p, type) { const it = p.carry && this.room.items.get(p.carry); return it && it.type === type ? it : null; }
  near(p, it, r = 1.6) { return Math.hypot(p.x - it.x, p.z - it.z) < r; }
  /** a private hint, at most once every 4 s for the same text */
  hint(p, text, again = false) { const t = this.room.elapsed || 0; if (p.sabHint?.text === text && t - p.sabHint.at < 4) return; p.sabHint = { text, at: t }; this.room.tell(p, text, again); }
  note(text) { this.log.push({ at: Math.round(this.room.elapsed || 0), text }); if (this.log.length > 30) this.log.shift(); }
  newItem(type, x, z, extra = {}) {
    const id = 's' + (++this.seq);
    this.room.items.set(id, { id, type, x, z, state: 'floor', wrapped: false, assembled: false, carriers: [], earned: {}, task: null, helpers: [], g: null, value: 1, ...extra });
    return this.room.items.get(id);
  }

  /** taps on the Sabotage props: the stack hands you a flat box; the crate, breaker and piles are worked by holding */
  onTap(p, item) {
    if (p.dolly || p.flatDolly) return false;
    const items = this.room.items, st = items.get('flatstack'), bundle = this.carrying(p, 'flatbox');
    if (bundle) {
      if (st && this.near(p, st)) { // another one off the stack, up to a bundle
        if (bundle.count >= SAB.FLAT_BUNDLE) this.hint(p, `📦 That's all you can carry (${SAB.FLAT_BUNDLE}). Take them to a room that needs packing.`);
        else { bundle.count++; if (this.weakLeft > 0) { this.weakLeft--; bundle.weakN++; } }
        return true;
      }
      const ri = this.roomAt(p.x, p.z);
      if (ri >= 0 && this.quota.get(ri) > 0) { // set them down: this room's flat boxes
        let stack = [...items.values()].find(i => i.type === 'roomflats' && i.room === ri);
        if (!stack) { const at = this.walkable(p.x + Math.sin(p.face) * 0.6, p.z + Math.cos(p.face) * 0.6); stack = this.newItem('roomflats', at.x, at.z, { room: ri, count: 0, weakN: 0 }); }
        stack.count += bundle.count; stack.weakN += bundle.weakN;
        items.delete(bundle.id); p.carry = null;
        this.room.event({ kind: 'emote', id: p.id, e: '📦' });
        return true;
      }
      this.hint(p, ri >= 0 && this.total.has(ri) ? `✅ The ${this.level.rooms[ri].name.toLowerCase()} is all packed. Take these to another room.` : '📦 Set flat boxes down inside a room that still needs packing.');
      return true;
    }
    if (item) return false;
    const target = this.room.nearestItem(p);
    if (st && (target?.id === 'flatstack' || this.near(p, st))) { // right by the stack: a flat box, whatever else is near
      const fb = this.newItem('flatbox', p.x, p.z, { state: 'carried', carriers: [p.id], count: 1, weakN: 0 });
      if (this.weakLeft > 0) { this.weakLeft--; fb.weakN = 1; }
      p.carry = fb.id;
      this.room.event({ kind: 'emote', id: p.id, e: '📦' });
      return true;
    }
    // a room's flat boxes: only when they're what you're at (a piece of furniture right here is picked up, not the boxes beside it)
    const stack = target?.type === 'roomflats' ? target : (!target || isProp(target.type)) && [...items.values()].find(i => i.type === 'roomflats' && this.near(p, i, 1.2));
    if (stack) { // pick a bundle back up (to take to another room)
      const n = Math.min(SAB.FLAT_BUNDLE, stack.count), w = Math.min(n, stack.weakN);
      const fb = this.newItem('flatbox', p.x, p.z, { state: 'carried', carriers: [p.id], count: n, weakN: w });
      stack.count -= n; stack.weakN -= w; if (stack.count <= 0) items.delete(stack.id);
      p.carry = fb.id;
      return true;
    }
    // the pad crate and the breaker stay put: say what they're for instead of doing nothing
    if (target?.type === 'padcrate') this.hint(p, this.padsOutT > 0 ? PADS_GONE : '🧣 The moving pads stay in the crate. HOLD next to a piece of furniture to pad-wrap it.', true);
    else if (target?.type === 'breaker') this.hint(p, this.padsOutT > 0 || this.dark.size ? '💡 HOLD here to flip the breaker or refill the moving pads.' : '💡 The breaker box and the pad shelf: HOLD here when the lights go out or the pads are gone.', true);
    return !!target && ['padcrate', 'breaker', 'pile', 'stuff'].includes(target.type); // not things you pick up
  }

  /** the pile of belongings (or a burst box's spill) a mover is standing at */
  packTarget(p) {
    let best = null, bd = 1.3;
    for (const it of this.room.items.values()) {
      if (it.type !== 'stuff' && it.type !== 'pile') continue;
      const d = Math.hypot(it.x - p.x, it.z - p.z);
      if (d >= 1.3) continue;
      const score = d - (it.type === 'pile' ? 1.3 : 0); // a burst box's spill first: it loses value by the second
      if (score < bd) { bd = score; best = it; }
    }
    return best;
  }

  /** holding ACTION: pack the pile of belongings you're at (a flat box from your hands or the room's), repairs, or partner */
  onHold(p, dt) {
    let target = (!p.carry || this.carrying(p, 'flatbox')) && this.packTarget(p);
    // nothing to pack with here and a repair in reach (the breaker, a taped box...): the repair
    if (target && !this.flatFor(p, target) && !p.carry && !p.ghost && pickRepair(this, p)) target = null;
    if (target) {
      // someone is already packing this one: you're their partner (their job does the counting)
      for (const [id, job] of this.packing) {
        const q = this.room.players.get(id);
        if (id !== p.id && job.targetId === target.id && q && Math.hypot(q.x - p.x, q.z - p.z) <= SAB.PAIR_RADIUS + 0.5) { p.task = { id: target.id, kind: 'pack', p: +Math.min(1, job.t).toFixed(2) }; return true; }
      }
      return this.pack(p, target, dt);
    }
    if (!p.carry && !p.ghost) {
      const job = pickRepair(this, p);
      if (job) {
        p.task = { id: job.key, kind: job.kind };
        const f = this.fixes.get(job.key) || { t: 0, tick: -1 };
        // a two-mover repair only moves with a second mover holding beside it
        const helpers = job.pair ? [...this.room.players.values()].filter(o => this.room.isActive(o) && !o.carry && o.in.hold && Math.hypot(o.x - job.pair.x, o.z - job.pair.z) < 1.6).length : 1;
        if (helpers >= (job.pair ? 2 : 1) && f.tick !== this.room.elapsed) { f.t += dt / job.secs; f.tick = this.room.elapsed; }
        this.fixes.set(job.key, f);
        if (f.t >= 1 - 1e-6) { this.fixes.delete(job.key); applyRepair(this, job); this.note(`${p.name} ${{ restrap: 'strapped the load', breaker: 'flipped the breaker', refillPads: 'refilled the pads', fixWheel: 'fixed a dolly wheel', retape: 're-taped a box' }[job.kind]}`); }
        return true;
      }
    }
    return false;
  }

  /** where the flat box for packing at this target comes from: your hands first, else the room's stack */
  flatFor(p, target) {
    const bundle = this.carrying(p, 'flatbox');
    if (bundle) return bundle;
    const ri = target.room ?? this.roomAt(target.x, target.z);
    return [...this.room.items.values()].find(i => i.type === 'roomflats' && i.room === ri && i.count > 0) || null;
  }
  /** use one flat box from a bundle or a room's stack; true if it was a weakened one */
  useFlat(p, src) {
    const weak = src.weakN > 0; if (weak) src.weakN--;
    if (--src.count <= 0) { this.room.items.delete(src.id); if (p.carry === src.id) p.carry = null; }
    return weak;
  }

  pack(p, target, dt) {
    const src = this.flatFor(p, target);
    if (!src) { this.hint(p, '📦 No flat boxes here yet. Bring some from the stack by the truck and set them down in this room.'); return false; } // (false: wrapping or taking apart a piece beside the pile still works)
    const job = this.packing.get(p.id)?.targetId === target.id ? this.packing.get(p.id) : { targetId: target.id, t: 0, partnerId: null };
    const partner = this.partnerOf(p);
    const repack = target.type === 'pile';
    job.partnerId = partner?.id || null;
    job.t += dt / (repack ? (partner ? SAB.REPACK_PAIR : SAB.REPACK_SOLO) : (partner ? SAB.PACK_PAIR : SAB.PACK_SOLO));
    job.seen = this.room.elapsed;
    this.packing.set(p.id, job);
    p.task = { id: target.id, kind: 'pack', p: +Math.min(1, job.t).toFixed(2) };
    if (job.t < 1 - 1e-6) return true;
    this.packing.delete(p.id);
    const weak = this.useFlat(p, src) ? { tampered: 'weak', tell: 'sag' } : {};
    const who = [p.id, partner?.id].filter(Boolean), names = partner ? `${p.name} + ${partner.name}` : p.name;
    this.room.items.delete(target.id);
    if (repack) {
      const contents = ITEM_TYPES[target.contents].pts * (target.value ?? 1), f = pileValueFactor((this.room.elapsed || 0) - target.bornAt);
      this.lose(contents * (1 - f));
      this.newItem('fragile', target.x, target.z, { value: (contents * f) / ITEM_TYPES.fragile.pts, repacked: target.contents, shownType: 'fragile', room: target.room, lastHandlers: who, ...weak });
      this.note(`${names} repacked a burst box (${Math.round(f * 100)}% saved)`);
      return true;
    }
    const ri = target.room, type = this.bags.get(ri).shift() || 'standard';
    this.quota.set(ri, this.quota.get(ri) - 1);
    this.newItem(type, target.x, target.z, { room: ri, shownType: type, lastHandlers: who, ...weak });
    p.packed = (p.packed || 0) + 1; if (partner) partner.packed = (partner.packed || 0) + 1;
    this.note(`${names} packed a box in the ${this.level.rooms[ri].name}`);
    this.room.event({ kind: 'emote', id: p.id, e: '📦' });
    return true;
  }

  partnerOf(p) { return [...this.room.players.values()].find(o => o !== p && this.room.isActive(o) && !o.carry && o.in.hold && Math.hypot(o.x - p.x, o.z - p.z) <= SAB.PAIR_RADIUS) || null; }

  /** a room's light switch: just inside its corner */
  switchOf(ri) { const r = this.level.rooms[ri]; return { x: r.x0 + 0.5, z: r.z0 + 0.5 + FLOOR_DZ * (r.storey || 0) }; }

  /** the Sabotage button: start the best sabotage in reach (it finishes after its hold if the saboteur stays put) */
  onSabotage(p) {
    if (p.role === 'inspector' && !p.ghost && this.room.isActive(p)) return this.startInspect(p);
    if (!p.saboteur || !this.room.isActive(p) || p.ghost) return;
    if (this.sabHolds.has(p.id)) { this.sabHolds.delete(p.id); this.holdEvt(p, 0); return; } // pressed again: called off, no cooldown
    if ((this.cooldown.get(p.id) || 0) > 0) return this.hint(p, `🤫 Lie low: ${Math.ceil(this.cooldown.get(p.id))} s until you can sabotage again.`);
    const job = pickSabotage(this, p);
    if (!job) return this.hint(p, '🤫 Nothing to sabotage right here.');
    const why = blocked(this, p, job);
    if (why) return this.hint(p, `🤫 ${why}`);
    this.sabHolds.set(p.id, { ...job, t: 0, x: p.x, z: p.z }); this.holdEvt(p, HOLD[job.action]);
  }
  /** a sabotage or inspection in progress is told only to the mover doing it (never in the shared snapshot: anyone could read it) */
  holdEvt(p, secs) { this.room.clients.find(c => c.sessionId === p.id)?.send('evt', { kind: 'hold', secs }); }
  /** the Inspector's role button: hold still 2 s next to a box, pile, dolly or piece of furniture */
  startInspect(p) {
    if ((this.cooldown.get(p.id) || 0) > 0) return this.hint(p, `🔎 ${Math.ceil(this.cooldown.get(p.id))} s until you can inspect again.`);
    let best = null, bd = 1.5;
    for (const it of this.room.items.values()) {
      if (!['standard', 'heavy', 'fragile', 'pile', 'dolly', 'flatdolly'].includes(it.type) && !ITEM_TYPES[it.type].furniture) continue;
      const d = Math.hypot(it.x - p.x, it.z - p.z); if (d < bd) { bd = d; best = it; }
    }
    if (!best) return this.hint(p, '🔎 Stand next to a box, a pile, a dolly or a piece of furniture to inspect it.');
    this.sabHolds.set(p.id, { action: 'inspect', id: best.id, t: 0, x: p.x, z: p.z }); this.holdEvt(p, HOLD.inspect);
  }
  tickSabotage(dt) {
    for (const [id, job] of this.sabHolds) {
      const p = this.room.players.get(id);
      const gone = !p || !this.room.isActive(p) || Math.hypot(p.x - job.x, p.z - job.z) > 1.2 || (job.id && !this.room.items.has(job.id));
      if (gone) { this.sabHolds.delete(id); if (p) this.holdEvt(p, 0); continue; }
      if ((job.t += dt) < HOLD[job.action] - 1e-6) continue;
      this.sabHolds.delete(id); this.holdEvt(p, 0);
      if (job.action === 'inspect') { inspect(this, p, this.room.items.get(job.id)); this.cooldown.set(id, SAB.INSPECT_COOLDOWN); continue; }
      if (blocked(this, p, job)) continue;
      applySabotage(this, p, job);
      this.cooldown.set(id, SAB.SAB_COOLDOWN);
      this.history.push({ by: id, action: job.action, at: Math.round(this.room.elapsed || 0), x: +p.x.toFixed(1), z: +p.z.toFixed(1) });
      this.onSabotageDone?.(p, job);
    }
  }

  /** tampered boxes: cut tape bursts on the first lift; a weak box may burst on lifting and while carried; a loose
   *  two-wheel dolly drops its top box every few seconds it's pushed */
  tickTampered(dt) {
    const rng = this.rng || Math.random;
    for (const it of [...this.room.items.values()]) {
      if (it.state === 'carried' && (it.tampered === 'cut' || it.tampered === 'weak')) {
        const first = !it.liftSeen; it.liftSeen = true;
        if ((first && (it.tampered === 'cut' || rng() < SAB.WEAK_BURST_ON_LIFT)) || (it.tampered === 'weak' && rng() < SAB.WEAK_BURST_PER_S * dt)) this.burst(it, 'burst open');
      } else if (it.state !== 'carried') it.liftSeen = false;
      if (it.type === 'dolly' && it.loose && it.state === 'pushed' && it.stack.length) {
        const pu = this.room.players.get(it.pusher);
        if (pu && Math.hypot(pu.in.mx, pu.in.mz) > 0.5 && (it.looseT = (it.looseT || 0) + dt) >= 6) { it.looseT = 0; this.dropTop(it); }
      }
    }
  }
  dropTop(d) {
    const box = this.room.items.get(d.stack.pop());
    if (!box) return;
    const at = this.walkable(d.x + 0.9, d.z);
    Object.assign(box, { state: 'floor', dollyId: null, x: at.x, z: at.z });
    if (box.type === 'fragile') this.burst(box, 'fell off the wobbly dolly');
    else this.room.event({ kind: 'toast', text: '😬 A box fell off the wobbly dolly!' });
  }
  /** a packed box gives way: whoever held it drops it, and it breaks (fragile: lost; else a pile to repack) */
  burst(it, how) {
    for (const id of it.carriers || []) { const o = this.room.players.get(id); if (o) { o.carry = null; o.loadMode = false; } }
    it.carriers = []; it.state = 'broken';
    this.room.recordBreak(it, [], how);
    this.onBreak(it);
  }

  /** pieces in the truck that would topple off a wobbly tower at the drive-off (and aren't strapped) */
  wobbly() { return driveOffCheck(this.room.grid).damaged.filter(d => /topple/.test(d.reason) && !this.strapped.has(d.id)).map(d => d.id); }
  /** the drive-off safety % as it stands: strapped pieces don't topple */
  liveSafety() {
    const chk = driveOffCheck(this.room.grid), total = this.room.grid.items.size;
    if (!total) return 100;
    const bad = chk.damaged.filter(d => !(/topple/.test(d.reason) && this.strapped.has(d.id))).length;
    return Math.round((100 * (total - bad)) / total);
  }
  /** may this mover call a meeting now? Proof always; otherwise after the cooldown, a breakage they can see or an
   *  emergency meeting they still have. Returns the reason used, or a refusal message. */
  meetingPass(p, cooldownLeft) {
    if (p.ghost) return { no: '👻 Ghosts can\'t call meetings.' };
    const proof = this.proof.get(p.id);
    if (proof) { this.proof.delete(p.id); return { proof }; }
    if (cooldownLeft > 0) return { no: `Back to work first: the next meeting can be called in ${Math.ceil(cooldownLeft)} s.` };
    const seen = this.breakSpots.find(b => !b.reported && this.canSee(p, b));
    if (seen) { seen.reported = true; return { report: true }; }
    const st = this.meetingStatus(p);
    if (st.left > 0) { p.meetingsLeft--; (p.meetingBack ||= []).push((this.room.elapsed || 0) + SAB.EMERGENCY_RECHARGE_S); return { emergency: true }; }
    return { no: `No emergency meeting left: your next one is back in ${st.backIn} s. Proof or a breakage you can see calls one sooner.` };
  }
  /** this mover's emergency meetings: how many they hold now, and seconds until a used one comes back (0 = none pending) */
  meetingStatus(p) {
    const now = this.room.elapsed || 0;
    p.meetingBack ||= [];
    while (p.meetingBack.length && p.meetingBack[0] <= now + 1e-9) { p.meetingBack.shift(); p.meetingsLeft = (p.meetingsLeft || 0) + 1; }
    return { left: p.meetingsLeft || 0, backIn: p.meetingBack.length ? Math.ceil(p.meetingBack[0] - now) : 0 };
  }
  meetingInfo(pass, p) {
    const ps = this.room.players;
    return {
      proof: pass.proof ? { witness: p.name, saboteur: ps.get(pass.proof.saboteurId)?.name || '?', action: pass.proof.action } : null,
      report: !!pass.report, inspected: this.inspected.slice(-3), log: this.log.slice(-6),
    };
  }
  onMeetingStart() {}
  onMeetingEnd() {}
  onLeave(p) {
    this.sabHolds.delete(p.id);
    const fb = this.carrying(p, 'flatbox');
    if (fb) { this.room.items.delete(fb.id); p.carry = null; }
    this.packing.delete(p.id);
  }
  /** nothing left to load: every room packed, no piles, no cargo outside the truck (broken things are gone) */
  houseEmpty() {
    for (const n of this.quota.values()) if (n > 0) return false;
    for (const it of this.room.items.values()) {
      if (it.type === 'pile') return false;
      if (!ITEM_TYPES[it.type].tool && it.state !== 'loaded') return false;
    }
    return true;
  }
  /** the drive-off safety: the truck's own check (strapped pieces don't topple), and damaged furniture counts against it */
  driveSafety() {
    const loaded = [...this.room.items.values()].filter(i => i.state === 'loaded' && !ITEM_TYPES[i.type].tool);
    const base = this.liveSafety(), total = this.room.grid.items.size;
    const damaged = loaded.filter(i => i.damaged).length;
    return Math.max(0, Math.round(base - (100 * damaged) / Math.max(1, total || loaded.length)));
  }
  /** no stalls: 150 s with nothing packed, repacked or loaded sends the truck off; whatever is still outside, packed
   *  or not, is left behind (lost) */
  progressMark() {
    // the most ever loaded at once: a piece pulled out and put back again isn't progress
    this.loadedMost = Math.max(this.loadedMost || 0, [...this.room.items.values()].filter(i => i.state === 'loaded').length);
    const left = [...this.quota.values()].reduce((a, b) => a + b, 0), piles = [...this.room.items.values()].filter(i => i.type === 'pile').length;
    const key = `${this.loadedMost}|${left}|${piles}`;
    if (key !== this.progressKey) { this.progressKey = key; this.progressAt = this.room.elapsed || 0; }
    return (this.room.elapsed || 0) - this.progressAt >= SAB.STALL_S;
  }
  leaveBehind(why = '🚚 Nothing has moved for a while: the truck leaves with what\'s on it. The rest is left behind.') {
    for (const it of [...this.room.items.values()]) {
      if (it.type === 'pile') { this.lose(ITEM_TYPES[it.contents].pts * (it.value ?? 1)); this.room.items.delete(it.id); continue; }
      if (ITEM_TYPES[it.type].tool || it.state === 'loaded') continue;
      for (const id of it.carriers || []) { const o = this.room.players.get(id); if (o) { o.carry = null; o.loadMode = false; } }
      this.lose(this.worth(it)); this.room.items.delete(it.id);
    }
    for (const it of [...this.room.items.values()]) if (it.type === 'stuff' || it.type === 'roomflats') this.room.items.delete(it.id);
    // boxes nobody packed stay in the house too
    for (const [ri, bag] of this.bags) { for (const t of bag.splice(0, this.quota.get(ri) || 0)) this.lose(ITEM_TYPES[t].pts); this.quota.set(ri, 0); }
    this.room.event({ kind: 'toast', text: why });
  }
  /** nothing left outside fits anywhere in the truck (an unpacked box counts as a one-cell box) */
  truckFull() {
    const fits = (type) => { const rots = orientations(type).length;
      for (let rot = 0; rot < rots; rot++) for (let gz = 0; gz < GRID.D; gz++) for (let gx = 0; gx < GRID.W; gx++) if (spotCheck(this.room.grid, type, gx, gz, rot).y >= 0) return true;
      return false; };
    const left = new Set();
    if ([...this.quota.values()].some(n => n > 0)) left.add('standard');
    for (const it of this.room.items.values()) {
      if (it.type === 'pile') left.add('fragile');
      else if (!ITEM_TYPES[it.type].tool && it.state !== 'loaded') left.add(it.type);
    }
    return left.size > 0 && ![...left].some(fits);
  }
  checkEnd() {
    if ((this.fullCheckT = (this.fullCheckT || 0) - 1) <= 0) { // a few times a second is plenty
      this.fullCheckT = 5;
      const now = this.room.elapsed || 0;
      if (!this.truckFull()) this.fullSince = null;
      else if (this.fullSince == null) { // a warning first: unloading and repacking can make room (a badly packed truck isn't the end)
        this.fullSince = now;
        this.room.event({ kind: 'toast', text: `🚚 The truck is full and what's left won't fit! Unload and repack to make room: it leaves in ${SAB.FULL_GRACE_S} s.` });
      } else if (now - this.fullSince >= SAB.FULL_GRACE_S) { this.fullSince = null; this.leaveBehind('🚚 The truck is full: it leaves with what\'s on it. The rest is left behind.'); }
    }
    if (this.progressMark()) this.leaveBehind();
    const movers = this.room.movers();
    const sabs = movers.filter(p => p.saboteur), live = (p) => this.room.isActive(p) && !p.ghost;
    const houseEmpty = this.houseEmpty();
    const out = sabotageOutcome({
      houseValue: this.houseValue, lostValue: this.lostValue,
      saboteursAlive: sabs.filter(live).length, crewAlive: movers.filter(p => !p.saboteur && live(p)).length,
      saboteursOut: sabs.length > 0 && !sabs.some(live), houseEmpty, safety: houseEmpty ? this.driveSafety() : 100,
    });
    if (out) { this.driving = houseEmpty && !out.reason.includes('caught') && !out.reason.includes('outnumber') && !out.reason.includes('broken'); this.finalSafety = houseEmpty ? this.driveSafety() : null; }
    return out;
  }
  /** what the end screen shows */
  results() {
    const ps = this.room.players, label = { weaken: 'weakened the flat boxes', cutTape: 'cut the tape on a box', mislabel: 'switched a box\'s label', loosen: 'loosened a dolly wheel', snag: 'snagged the pads on a piece', stashPads: 'stashed the moving pads', lightsOut: 'turned the lights out', pullTruck: 'pulled a piece out of the truck' };
    return {
      lostValue: Math.round(this.lostValue), houseValue: this.houseValue, lossLine: Math.round(SAB.LOSS_LINE * 100), lostPct: Math.round(100 * this.lostValue / Math.max(1, this.houseValue)),
      safety: this.finalSafety ?? this.driveSafety(), safetyLine: SAB.SAFETY_LINE,
      saboteurs: [...ps.values()].filter(p => p.saboteur).map(p => ({ id: p.id, name: p.name, char: p.char })),
      log: this.history.map(h => ({ at: h.at, text: `${ps.get(h.by)?.name || 'A saboteur'} ${label[h.action] || h.action}` })),
    };
  }
  snapshot() {
    const roles = {};
    for (const p of this.room.players.values()) if (p.role) roles[p.id] = p.role === 'saboteur' ? 'mover' : p.role; // never who the saboteurs are
    return { quota: [...this.quota], total: [...this.total], roles, lost: Math.round(this.lostValue), houseValue: this.houseValue,
      dark: [...this.dark.keys()], padsOut: this.padsOutT > 0, safety: this.liveSafety(),
      lostPct: Math.round(100 * this.lostValue / Math.max(1, this.houseValue)), lossLine: Math.round(SAB.LOSS_LINE * 100), safetyLine: SAB.SAFETY_LINE };
  }
}

export const isProp = (type) => !!ITEM_TYPES[type]?.tool;
