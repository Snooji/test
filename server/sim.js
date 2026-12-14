// Test build only: bot experience levels, recording of human inputs, and headless replays of them against AI.
import fs from 'node:fs';
import path from 'node:path';
import { DIFFICULTY, DUEL_TAPS } from './bot.js';

const dataDir = (...p) => path.join(process.env.DATA_DIR || path.resolve('data'), 'testlogs', ...p);
export const RECORDED = ['input', 'sab', 'duelTap', 'callout', 'vote'];
export const clampLevel = (v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));

/** experience 0 (easy) to 50 (normal) to 100 (hard), every bot number blended between them */
export function levelCfg(level) {
  const l = clampLevel(level), [a, b, k] = l <= 50 ? ['easy', 'normal', l / 50] : ['normal', 'hard', (l - 50) / 50];
  const mix = (x, y) => (Array.isArray(x) ? x.map((v, i) => v + (y[i] - v) * k) : x + (y - x) * k);
  const cfg = Object.fromEntries(Object.keys(DIFFICULTY[a]).map(key => [key, mix(DIFFICULTY[a][key], DIFFICULTY[b][key])]));
  if (l <= 50) cfg.dashEvery = l ? DIFFICULTY.normal.dashEvery / k : 0; // seconds between dashes; 0 = never
  cfg.taps = mix(DUEL_TAPS[a], DUEL_TAPS[b]);
  return cfg;
}

export function saveRecording(rec) {
  fs.mkdirSync(dataDir('replays'), { recursive: true, mode: 0o700 });
  const file = `replay-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  fs.writeFileSync(dataDir('replays', file), JSON.stringify(rec), { mode: 0o600 });
  return file;
}
export const listRecordings = () => { try { return fs.readdirSync(dataDir('replays')).filter(f => f.endsWith('.json')).sort().reverse().slice(0, 30); } catch { return []; } };
export const loadRecording = (name) => (listRecordings().includes(name) ? JSON.parse(fs.readFileSync(dataDir('replays', name), 'utf8')) : null);

export function saveShot(dataUrl) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
  if (!m) return null;
  fs.mkdirSync(dataDir('shots'), { recursive: true, mode: 0o700 });
  const file = `shot-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
  fs.writeFileSync(dataDir('shots', file), Buffer.from(m[1], 'base64'), { mode: 0o600 });
  return dataDir('shots', file);
}

const seeded = (n) => () => { n |= 0; n = n + 0x6D2B79F5 | 0; let t = Math.imul(n ^ n >>> 15, 1 | n); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const DT = 0.05;

/** one round with no network: recorded humans (if any) play their inputs back, AI fills the rest of the crew */
export function runRound(MoveRoom, { level = 50, seed = 1, recording = null, crew = 4 } = {}) {
  const random = Math.random; Math.random = seeded(seed);
  try {
    const room = new MoveRoom(), on = {};
    Object.assign(room, { sim: true, onMessage: (type, fn) => { on[type] = fn; }, setSimulationInterval: () => {}, broadcast: () => {}, clients: [], flooding: () => false });
    room.onCreate({ seed: recording?.seed ?? seed, mode: recording?.mode, game: recording?.game });
    room.botLevel = clampLevel(level);
    if (recording) { room.floors = recording.floors; room.twist = recording.twist; room.seedOverride = recording.seed; room.newLevel(); room.resetWorld(); }
    room.crewSize = recording?.crew || crew;
    const humans = (recording?.humans || []).map((name, i) => {
      const c = { sessionId: 'sim' + i, send: () => {} };
      room.clients.push(c); room.onJoin(c, {}, { name, email: '', key: 'sim#' + i });
      return c;
    });
    while (room.addBot()) { /* fill the crew */ }
    room.startRound(); room.phase = 'playing';
    const events = recording?.events || [];
    for (let t = 0, i = 0; t < 900 && room.phase !== 'results'; t += DT) {
      while (i < events.length && events[i].t <= t) { const e = events[i++]; if (humans[e.p]) on[e.type]?.(humans[e.p], e.m); }
      room.tick(DT);
    }
    const all = [...room.players.values()].filter(p => !p.spectator);
    const mean = (bot) => { const s = all.filter(p => !!p.bot === bot).map(p => p.score); return s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length) : null; };
    return { level: room.botLevel, seed, loaded: [...room.items.values()].filter(x => x.state === 'loaded').length, items: room.items.size, ai: mean(true), human: mean(false), breaks: room.breaks.length };
  } finally { Math.random = random; }
}

/** the same seeds at every level, so the only thing that changes between rows is the AI's experience */
export async function sweep(MoveRoom, { levels, rounds, recording }) {
  const rows = [];
  for (const level of levels.slice(0, 5)) {
    const runs = [];
    for (let n = 0; n < Math.max(1, Math.min(5, rounds | 0)); n++) {
      runs.push(runRound(MoveRoom, { level, seed: 1000 + n, recording }));
      await new Promise(setImmediate); // let live rooms tick between rounds
    }
    const avg = (k) => (runs[0][k] === null ? null : Math.round(runs.reduce((s, r) => s + r[k], 0) / runs.length * 10) / 10);
    rows.push({ level: clampLevel(level), rounds: runs.length, loaded: avg('loaded'), items: avg('items'), ai: avg('ai'), human: avg('human'), breaks: avg('breaks') });
  }
  return rows;
}
