// Custom movers: build your own from body parts of the characters you have unlocked, pick colours, save up to three loadouts.
// Pure data + validation (no rendering): the client draws it (client/src/custom.js), the server only checks it is allowed.
import { charUnlocked, rosterEntry } from './roster.js';

/** each slot has free parts (from: null) and parts borrowed from a roster / classic mover (unlocked with that mover) */
export const SLOTS = ['hat', 'face', 'back', 'body'];
export const PARTS = {
  hat: [
    { id: 'none', label: 'Bare head', from: null },
    { id: 'cap', label: 'Crew cap', from: null },
    { id: 'bubble', label: 'Bubble helmet', from: 'nova' },
    { id: 'antenna', label: 'Antenna', from: 'zibble' },
    { id: 'mohawk', label: 'Mohawk', from: 'c02' },
    { id: 'sunhat', label: 'Sun hat', from: 'v21' },
    { id: 'hood', label: 'Hood', from: 'v23' },
    { id: 'captain', label: 'Captain’s cap', from: 'c05' },
    { id: 'beret', label: 'Beret', from: 'v16' },
    { id: 'headband', label: 'Headband', from: 'v10' },
    { id: 'phones', label: 'Headphones', from: 'v02' },
    { id: 'ponytail', label: 'Ponytail', from: 'v20' },
    { id: 'hardhat', label: 'Dock helmet', from: null },
    { id: 'halo', label: 'Orbital halo', from: 'nova' },
  ],
  face: [
    { id: 'plain', label: 'Plain', from: null },
    { id: 'visor', label: 'Visor', from: 'cosmo' },
    { id: 'shades', label: 'Shades', from: 'c00' },
    { id: 'goggles', label: 'Goggles', from: 'v22' },
    { id: 'pilot', label: 'Pilot visor', from: 'v05' },
    { id: 'beard', label: 'Big beard', from: 'v00' },
    { id: 'mask', label: 'Night mask', from: 'v19' },
    { id: 'eyes', label: 'Frog eyes', from: 'c01' },
    { id: 'scanner', label: 'Cargo scanner', from: 'cosmo' },
  ],
  back: [
    { id: 'none', label: 'Nothing', from: null },
    { id: 'pack', label: 'Backpack', from: null },
    { id: 'jet', label: 'Jetpack', from: 'nova' },
    { id: 'tank', label: 'Air tank', from: 'cosmo' },
    { id: 'strap', label: 'Lifting strap', from: 'c04' },
    { id: 'cape', label: 'Cape', from: 'c05' },
    { id: 'bolts', label: 'Bolt pack', from: 'v09' },
    { id: 'map', label: 'Route map', from: 'c03' },
    { id: 'hauler', label: 'Hauler harness', from: 'v08' },
    { id: 'toolcase', label: 'Tool case', from: null },
    { id: 'beacon', label: 'Rescue beacon', from: 'nova' },
  ],
  body: [
    { id: 'suit', label: 'Space suit', from: null },
    { id: 'overalls', label: 'Overalls', from: null },
    { id: 'vest', label: 'Hi-vis vest', from: 'glorp' },
    { id: 'robot', label: 'Robot plating', from: 'v09' },
    { id: 'coat', label: 'Long coat', from: 'v00' },
    { id: 'hoodie', label: 'Hoodie', from: 'v23' },
  ],
};

/** colour regions and the swatches on offer for each */
export const REGIONS = ['suit', 'trim', 'skin', 'hat', 'pack'];
export const SWATCHES = [
  0xff8a3d, 0xf4b400, 0xe8d6a8, 0x2ec4b6, 0x3a86ff, 0x1d2b6b, 0x8d5bff, 0xe63946,
  0x39ff88, 0xf5f0e3, 0x9aa0a6, 0x252826, 0x6b4a2b, 0xffc6a5, 0xc68642, 0x5b3a1e,
];
export const MAX_SLOTS = 3;
export const NAME_MAX = 14;

export const partEntry = (slot, id) => (PARTS[slot] || []).find(p => p.id === id) || null;
/** can this player use that part? (their saved profile decides, like the character and suit unlocks) */
export const partUnlocked = (slot, id, profile) => { const p = partEntry(slot, id); return !!p && (!p.from || charUnlocked(p.from, profile)); };
/** why a part is locked, in plain words ("Unlocks with Halley") */
export const partLockText = (slot, id) => { const p = partEntry(slot, id); if (!p?.from) return ''; const r = rosterEntry(p.from); return `Unlocks with ${r?.name || ({ nova: 'Nova', cosmo: 'Cosmo', glorp: 'Glorp', zibble: 'Zibble' }[p.from] || p.from)}`; };

export const defaultLoadout = () => ({ name: 'My mover', hat: 'cap', face: 'plain', back: 'pack', body: 'suit',
  colors: { suit: 0xff8a3d, trim: 0x1d2b6b, skin: 0xffc6a5, hat: 0x1d2b6b, pack: 0x9aa0a6 } });

const colour = (v, fb) => (Number.isInteger(v) && v >= 0 && v <= 0xffffff ? v : fb);
/** a clean loadout: unknown or locked parts fall back to the free default for that slot, colours are clamped to 24-bit, the name is trimmed.
 *  Colours are free (any hex): only parts are gated. */
export function sanitizeLoadout(l, profile) {
  const d = defaultLoadout(), out = { name: String(l?.name ?? d.name).replace(/[^\p{L}\p{N} '’.-]/gu, '').trim().slice(0, NAME_MAX) || d.name, colors: {} };
  for (const s of SLOTS) out[s] = partUnlocked(s, l?.[s], profile) ? l[s] : d[s];
  for (const r of REGIONS) out.colors[r] = colour(l?.colors?.[r], d.colors[r]);
  return out;
}
/** the part ids + colours in a short stable string (for snapshots and for comparing): "cap.plain.pack.suit/ff8a3d,1d2b6b,ffc6a5,1d2b6b,9aa0a6" */
export const encodeLoadout = (l) => `${SLOTS.map(s => l[s]).join('.')}/${REGIONS.map(r => l.colors[r].toString(16).padStart(6, '0')).join(',')}`;
export function decodeLoadout(str, profile = null) {
  const [parts, cols] = String(str || '').split('/'), p = (parts || '').split('.'), c = (cols || '').split(',');
  const l = { name: 'My mover', colors: {} };
  SLOTS.forEach((s, i) => { l[s] = p[i]; });
  REGIONS.forEach((r, i) => { const n = parseInt(c[i], 16); l.colors[r] = Number.isFinite(n) ? n : undefined; });
  return profile ? sanitizeLoadout(l, profile) : l;
}
/** the saved loadouts (an array of up to MAX_SLOTS), cleaned */
export const sanitizeSlots = (arr, profile) => (Array.isArray(arr) ? arr : []).slice(0, MAX_SLOTS).map(l => sanitizeLoadout(l, profile));
/** how many parts of each slot this player has unlocked, for the Locker's "7 of 12 parts" line */
export function partsProgress(profile) {
  let have = 0, all = 0;
  for (const s of SLOTS) for (const p of PARTS[s]) { all++; if (!p.from || charUnlocked(p.from, profile)) have++; }
  return { have, all };
}
