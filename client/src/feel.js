// Game feel: turn "what changed between two snapshots" into sound and effect events. Client-only; the server doesn't know.
const STRIDE = 0.8; // metres per footstep
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** how loud and how far left/right something at `ev` sounds to a listener at `me` (your own sounds are full and centred) */
export function mixFor(ev, me) {
  if (ev.mine || !me) return { vol: 1, pan: 0 };
  const dx = ev.x - me.x, d = Math.hypot(dx, ev.z - me.z);
  return { vol: +clamp(1 - d / 30, 0.05, 1).toFixed(2), pan: +clamp(dx / 14, -1, 1).toFixed(2) * 0.8 };
}

export class Feel {
  constructor() { this.prev = null; this.acc = new Map(); }
  /** feed each new snapshot; returns the events it caused: { k, x, z, mine, type?, id?, n? } */
  update(s, myId) {
    const prev = this.prev; this.prev = s;
    const out = [];
    if (!prev) return out;
    if (s.phase === 'countdown') { if (prev.phase === 'countdown' && prev.countdown !== s.countdown && s.countdown > 0) out.push({ k: 'count', n: s.countdown, mine: true, x: 0, z: 0 }); return out; }
    if (s.phase !== 'playing' || prev.phase !== 'playing') { this.acc.clear(); return out; }
    const items = new Map((s.items || []).map(i => [i.id, i])), pitems = new Map((prev.items || []).map(i => [i.id, i]));
    const pp = new Map((prev.players || []).map(p => [p.id, p]));
    const me = (s.players || []).find(p => p.id === myId) || null;
    for (const p of s.players || []) {
      const o = pp.get(p.id); if (!o) continue;
      const mine = p.id === myId, at = { x: p.x, z: p.z, mine };
      if (!o.carry && p.carry) out.push({ k: 'pickup', type: items.get(p.carry)?.type, id: p.carry, ...at });
      else if (o.carry && !p.carry) { const it = items.get(o.carry); out.push({ k: it?.state === 'loaded' ? 'load' : 'drop', type: it?.type, id: o.carry, ...at }); }
      if (!o.dolly && p.dolly) out.push({ k: 'dolly', ...at });
      if (!o.dashing && p.dashing) out.push({ k: 'dash', ...at });
      if (!(o.injured > 0) && p.injured > 0) out.push({ k: 'hurt', ...at });
      if (mine && o.energy >= 0.2 && p.energy < 0.2) out.push({ k: 'tired', ...at });
      const d = Math.hypot(p.x - o.x, p.z - o.z);
      if (d > 3) this.acc.set(p.id, 0); // a jump (new floor, respawn), not a run of steps
      else {
        const a = (this.acc.get(p.id) || 0) + d;
        if (a >= STRIDE) { this.acc.set(p.id, a - STRIDE); out.push({ k: 'step', ...at }); } else this.acc.set(p.id, a);
      }
    }
    for (const it of items.values()) { const o = pitems.get(it.id); if (o && !o.wrapped && it.wrapped) out.push({ k: 'wrap', type: it.type, id: it.id, x: it.x, z: it.z, mine: !!me && Math.hypot(it.x - me.x, it.z - me.z) < 1.8 }); }
    if ((s.duels || []).length > (prev.duels || []).length) { const d = s.duels[s.duels.length - 1], a = (s.players || []).find(p => p.id === d.a); out.push({ k: 'duel', x: a?.x ?? 0, z: a?.z ?? 0, mine: d.a === myId || d.b === myId }); }
    if (s.mode !== 'load' && !s.tutorial && !s.level?.tutorial && s.timeLeft != null && prev.timeLeft != null) {
      if (prev.timeLeft > 30 && s.timeLeft <= 30) out.push({ k: 'warn', mine: true, x: 0, z: 0 });
      else if (s.timeLeft <= 10 && Math.floor(s.timeLeft) < Math.floor(prev.timeLeft) && s.timeLeft > 0) out.push({ k: 'tick', n: Math.floor(s.timeLeft), mine: true, x: 0, z: 0 });
    }
    return out;
  }
}
