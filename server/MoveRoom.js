import path from 'node:path';
import { ROLE_TUNE } from '../shared/roles.js';
import { Room, ServerError } from '@colyseus/core';
import { SabotageGame, PADS_GONE } from './sabotage/game.js';
import { SAB } from '../shared/sabotage.js';
import { debugHooksOn, limiter, isProd } from './security.js';
import { createGrid, placeItem, cloneGrid, tallyVotes, ITEM_TYPES, RULES, GRID, footprint, orientations, ORIENT_LABEL, canFitAny, isRemovable, removeFromGrid, topItemAt, SUITS, suitUnlocked, dailySeed, driveOffCheck, placementQuality, gridGaps, bestSpot, canRevive, PROXIMITY_CHAT_RADIUS, resolveQuickChat } from '../shared/logic.js';
import { Bot, BOT_NAMES, DIFFICULTY } from './bot.js';
import { levelCfg, clampLevel, saveRecording, RECORDED } from './sim.js';
import { PLAYER_SPAWNS, inRamp, TRUCK } from '../shared/world.js';
import { generateLevel, classicLevel, newSeed, freeSpot, tutorialLevel, houseCode, seedFromCode } from '../shared/level.js';
import { createNav } from './nav.js';
import { verifyToken, cleanName, cleanEmail, guestsAllowed, verifyGuest } from './signups.js';
import { needsTwo, isContractKey, isOpenContract, isWeekKey, rankedKey, rankedKind, TWISTS, TWIST_LABEL, RAIN, handTruckPiece, flatLoadDims, flatTurns } from '../shared/logic.js';
import { xpForRound } from '../shared/ranks.js';
import { requestFriend, getSocial, pushInvite, recordModerationReport } from './social.js';
import { rewardsAfterRound } from './rewards.js';
import { testLog, isTestMode } from './testlog.js';

import { sanitizeLoadout, decodeLoadout, encodeLoadout } from '../shared/custom.js';
import { CLASSIC_IDS, ALL_CHAR_IDS, charUnlocked, rosterEntry, unlockText } from '../shared/roster.js';
const joinLimit = limiter(40, 60_000); // room joins per visitor per minute (see onAuth)
const CHARS = CLASSIC_IDS; // defaults + AI movers
const SPEED = 5;
const R = 0.45;           // player radius
// Energy while carrying (round 9): drain per second at full speed for that load; scales with speed², so careful = cheap.
export const ENERGY = {
  drain: { standard: 0.14, fragile: 0.14, lamp: 0.18, heavy: 0.17, team: 0.2, soloLift: 0.3, dolly: 0.02, flatDolly: 0.03 },
  maxInjuries: 5, // this many injuries in one job and you're kicked off the truck
  regenStill: 0.35, regenWalk: 0.1, injurySecs: 7, injuryMult: 0.55,
  injuries: ['twisted an ankle', 'pulled a back muscle', 'stubbed a toe', 'tweaked a knee'],
};
// Runaway Pup: every PUP.every seconds the dog dashes at the nearest mover who is carrying something within PUP.range
const PUP = { first: 15, every: 25, retry: 2, range: 14, speed: 9, bump: 0.9, maxDash: 3.5 };
const FLAT_LEN = 1.3, FLAT_W = 1.1, FLAT_MAX_BOXES = 4; // the furniture dolly: short enough for a hallway, 2x2 boxes or one piece
const FLAT_TURN = 5.5; // rad/s: how fast a pushed furniture dolly swings round to where the stick points (a sharp swing still rattles a full load)
const FLAT_SQUEEZE = 1; // s wedged (a jamb at the wrong angle) before a piece's overhang may brush past; the pusher and the deck never pass a wall
const BOX_TYPES = ['standard', 'heavy', 'fragile'];
const STEAL_COOLDOWN = 5; // seconds before the same mover can try to steal from the same person again
const DUEL_SECONDS = 5, DUEL_TAP_COST = 0.008; // ~40 taps (a full 5 s of mashing) = a third of your energy
// tap allowance: refills at 15 taps/s and holds up to 4, so taps a phone network delivers bunched together all count,
// while an autoclicker gets a 4-tap burst and then 15/s at most
const DUEL_TAP_RATE = 15, DUEL_TAP_BURST = 4;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const SEP_STEP = 0.025;     // max push per tick when two movers overlap (well under walking pace)
const REACH = 1.7;        // interaction distance
const TICK = 50;          // ms (20 Hz)
export const TEAM_NAMES = ['Orange', 'Teal', 'Purple'];
const MAX_CREW = 6, DEFAULT_CREW = 4; // movers per round: the crew chief picks 2-6 in the lobby (this.crewSize)

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class MoveRoom extends Room {
  static store = null; // set by server/index.js; null in unit tests
  /** seconds a dropped mover's spot is held mid-round: long enough for a page refresh or a phone that killed the tab */
  static HOLD_S = 120;
  static HOLD_LOCAL_S = 30; // couch players on someone else's screen come back with that screen, or not at all
  maxClients = MAX_CREW + 2; // up to 6 movers + 2 watching (joins past crewSize + 2 are turned away in onAuth)

  onAuth(client, options, context) {
    // joins (and room creation) per visitor: 40 a minute is plenty for a real player, stops scripted floods
    const ip = (isProd() && context?.headers?.['cf-connecting-ip']) || context?.ip || 'unknown';
    if (!joinLimit.hit(String(ip))) throw new ServerError(429, 'Too many joins. Wait a minute and try again.');
    if (this.players && this.players.size >= (this.crewSize || DEFAULT_CREW) + 2) throw new ServerError(409, 'That crew is full.');
    const kickedOut = (key) => { if (this.kicked?.has(key)) throw new ServerError(403, 'The crew chief removed you from this crew.'); };
    if (isTestMode() && options?.test) {
      const n = Number(options.local ?? 0);
      if (![0, 1, 2, 3].includes(n)) throw new ServerError(400, 'Bad local player slot.');
      const key = 'test#' + n;
      kickedOut(key);
      return { email: '', test: true, ...(n ? { local: true } : {}), key, name: 'Player ' + (n + 1) };
    }
    // a guest pass (onboarding version B: one round before clocking in); no email, so nothing about them is recorded
    if (this.ranked && (options?.guest || options?.local !== undefined || [...this.players.values()].some(p => !p.bot))) {
      throw new ServerError(409, 'Ranked contracts are solo.');
    }
    if (options?.guest) {
      if (!(guestsAllowed() || options.child === true) || !verifyGuest(options.guest, options.token)) throw new ServerError(401, 'Sign in at the gate first.');
      kickedOut(String(options.guest));
      return { email: '', guest: true, key: String(options.guest), name: cleanName(options?.name) || 'New hire' };
    }
    const email = cleanEmail(options?.email);
    if (!verifyToken(email, options?.token)) throw new ServerError(401, 'Sign in at the gate first.');
    kickedOut(email); // kicked from this crew: not back in with the same code until the chief clears the list
    // couch co-op: a second, third or fourth controller on the same screen is its own mover under the account holder's
    // token. Its rounds aren't recorded (no email), and a kick sticks to its own key
    if (options?.local !== undefined) {
      const n = Number(options.local);
      if (![1, 2, 3].includes(n)) throw new ServerError(400, 'Bad local player slot.');
      kickedOut(`${email}#${n}`);
      return { email: '', local: true, key: `${email}#${n}`, name: cleanName(options?.name) || `Player ${n + 1}` };
    }
    return { email, key: email, name: cleanName(options?.name) || 'Mover' };
  }

  onCreate(options = {}) {
    // flood guard: each client's messages draw on a budget (refills 80/s, holds 200). Over it, messages are dropped;
    // a client that keeps hammering far past it is disconnected.
    const on = this.onMessage.bind(this);
    this.onMessage = (type, fn) => on(type, (c, m) => { if (this.flooding(c)) return undefined; if (this.rec && RECORDED.includes(type)) this.record(c, type, m); return fn(c, m); });
    this.phase = 'lobby';
    this.crewSize = Math.max(2, Math.min(MAX_CREW, Math.round(Number(options.crew) || DEFAULT_CREW)));
    this.teamN = 0; // 0 = everyone for themselves; 2 or 3 teams sharing the truck, scored as a team
    this.mode = ['3min', '5min', 'load'].includes(options.mode) ? options.mode : '3min'; // a contract from the job board brings its round length
    this.game = options.game === 'sabotage' ? 'sabotage' : 'classic';
    this.sab = null;
    this.difficulty = Object.hasOwn(DIFFICULTY, options.difficulty) ? options.difficulty : 'normal';
    this.bots = new Map();
    this.botLevel = isTestMode() && options.botLevel !== undefined ? clampLevel(options.botLevel) : null; // test build: the experience slider
    this.standIns = new Map(); // playerId -> Bot driving a dropped human's mover until they're back
    this.botSeq = 0;
    this.kicked = new Map(); // key (email or guest id) → { id, name }: kicked from THIS crew, until the chief clears the list
    this.kickSeq = 0;
    this.soloPending = !!options.solo;
    this.solo = !!options.solo;
    this.countdown = 0;
    this.classic = options.level === 'classic';
    this.seedOverride = Number.isInteger(options.seed) ? options.seed : null;
    this.tutorialMode = !!options.tutorial;
    this.dollyOn = options.dolly !== false;
    this.quick = !!options.quick;
    this.daily = isContractKey(options.daily) ? options.daily : null; // a day (YYYY-MM-DD) or a week (YYYY-Www)
    this.ranked = rankedKind(this.daily);
    if (this.ranked && this.daily !== rankedKey(this.ranked)) throw new ServerError(400, 'This ranked contract has closed.');
    this.twist = TWISTS.includes(options.twist) ? options.twist : 'none';
    if (this.daily) { // one board for everyone, so everyone plays the same setup
      this.seedOverride = dailySeed(this.daily); this.soloPending = true; this.solo = true;
      this.difficulty = 'normal'; this.twist = 'none'; this.game = 'classic'; this.classic = this.tutorialMode = false; this.dollyOn = true;
    }
    // floors (1–4): the crew chief picks in the lobby; the daily house picks 1 or 2 from its seed
    this.floors = this.daily ? (isWeekKey(this.daily) ? 2 : 1 + (this.seedOverride % 2)) : Math.max(1, Math.min(4, Math.round(Number(options.floors) || 1)));
    if (this.ranked) {
      this.mode = this.ranked === 'tournament' ? '5min' : '3min';
      this.floors = this.ranked === 'tournament' ? 3 : 2;
      this.game = 'classic';
      this.crewSize = DEFAULT_CREW;
      this.maxClients = 1;
      this.classic = this.tutorialMode = this.quick = false;
      this.twist = 'none';
      this.dollyOn = true;
      this.difficulty = 'hard';
    }
    if (this.quick) { this.soloPending = true; this.autoStartAt = 0; }
    if (this.tutorialMode) { this.soloPending = false; this.solo = true; }
    this.zeroG = false; this.zeroT = 0;
    this.players = new Map();
    this.items = new Map();
    this.breaks = [];
    this.grid = createGrid();
    this.hostId = null;
    this.meeting = null;
    this.results = null;
    this.timeLeft = 0;
    this.seq = 0;
    this.newLevel();
    this.resetWorld();

    this.onMessage('input', (c, m) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m || typeof m !== 'object') return;
      const axis = (v) => Number.isFinite(v = Number(v)) ? clamp(v, -1, 1) : 0; // Infinity would turn into a NaN position
      const mx = axis(m.mx), mz = axis(m.mz);
      const len = Math.hypot(mx, mz);
      p.in.mx = len > 1 ? mx / len : mx;
      p.in.mz = len > 1 ? mz / len : mz;
      p.in.hold = !!m.hold;
      if (p.resync) { p.resync = false; for (const k of ['tapN', 'dashN', 'rotN', 'flipN']) p.in[k] = Number(m[k]) | 0; return; }
      for (const k of ['tapN', 'dashN', 'rotN', 'flipN']) {
        const v = Number(m[k]) | 0;
        if (v > p.in[k]) { p.pending[k] += Math.min(3, v - p.in[k]); p.in[k] = v; }
      }
    });
    // couch players pick their own names (the account holder's name comes from their account)
    this.onMessage('name', (c, m) => {
      if (isTestMode()) return;
      const p = this.players.get(c.sessionId);
      if (!p?.local || (this.phase !== 'lobby' && this.phase !== 'results')) return;
      const n = cleanName(m?.name);
      if (n) p.name = n;
    });
    this.onMessage('sab', (c) => { const p = this.players.get(c.sessionId); if (p && this.phase === 'playing') this.sab?.onSabotage(p); });
    this.onMessage('duelTap', (c) => this.duelTap(this.players.get(c.sessionId)));
    this.onMessage('char', (c, m) => {
      const p = this.players.get(c.sessionId);
      if (!p || p.spectator || !['lobby', 'results'].includes(this.phase)) return;
      if (m?.id === 'custom') return this.setCustom(p, m.custom || p.custom || ''); // custom movers: any number at once, parts checked against the profile
      if (!ALL_CHAR_IDS.includes(m?.id)) return;
      if (!charUnlocked(m.id, p.profile)) return this.tell(p, `🔒 ${rosterEntry(m.id)?.name} unlocks when you ${unlockText(m.id).toLowerCase()}.`);
      const rival = [...this.players.values()].find(o => o !== p && o.char === m.id);
      if (rival && !rival.bot) return;
      if (rival) {
        const available = ALL_CHAR_IDS.find(id => ![...this.players.values()].some(o => o !== p && o.char === id));
        if (!available) return;
        rival.char = available;
      }
      p.char = m.id;
    });
    this.onMessage('mode', (c, m) => {
      if (this.ranked || c.sessionId !== this.hostId || !Object.hasOwn(RULES.MODES, m?.mode) || this.inRound()) return;
      const wasExact = this.isExact();
      this.mode = m.mode;
      if (this.isExact() !== wasExact && !this.classic) { this.newLevel(false); this.resetWorld(); } // Full load needs an exact-fill house (same seed)
    });
    this.onMessage('start', (c) => {
      if (c.sessionId !== this.hostId || this.inRound()) return;
      if (this.phase === 'lobby') {
        const waiting = [...this.players.values()].filter(o => !o.bot && !o.local && !o.spectator && !o.away && o.id !== this.hostId && !o.ready); // (couch players on the chief's screen don't need to ready up)
        if (waiting.length) { this.tell(this.players.get(c.sessionId), `Waiting for ${waiting.map(o => o.name).join(', ')} to ready up.`); return; }
      }
      if (this.game === 'sabotage' && this.movers().length < 4) {
        this.tell(this.players.get(c.sessionId), 'Sabotage needs at least 4 movers. Add AI movers or invite friends.');
        return;
      }
      if (this.phase === 'results') this.newLevel(); // play again → fresh house
      this.startRound();
    });
    // crew chief: kick a mover (they can't rejoin this crew with the code until the chief clears the list)
    this.onMessage('kick', (c, m) => {
      if (c.sessionId !== this.hostId || this.phase === 'meeting') return;
      const t = this.players.get(String(m?.id || ''));
      if (!t || t.id === c.sessionId || this.ranked) return;
      if (t.bot) { this.removeBot(t.id); return; }
      this.kicked.set(t.key, { id: 'k' + (++this.kickSeq), name: t.name });
      const cl = this.clients.find(x => x.sessionId === t.id);
      cl?.send?.('evt', { kind: 'kicked', text: 'The crew chief removed you from this crew.' });
      this.event({ kind: 'toast', text: `🚪 ${t.name} was removed from the crew.` });
      if (cl?.leave) cl.leave(4003, 'kicked'); else this.onLeave({ sessionId: t.id });
    });
    // friends: ask another mover in this crew to be friends, or invite one of your friends to this crew
    this.onMessage('friendReq', async (c, m) => {
      const me = this.players.get(c.sessionId), t = this.players.get(String(m?.id || ''));
      const store = MoveRoom.store;
      if (!store || !me?.email || !t?.email || t.bot) return;
      if ((me.friendAt || 0) > Date.now() - 1500) return; me.friendAt = Date.now();
      try {
        const result = await requestFriend(store, { email: me.email, name: me.name }, { email: t.email, name: t.name });
        this.clients.find(x => x.sessionId === me.id)?.send?.('evt', { kind: 'friend', result, name: t.name });
        if (result === 'sent') this.clients.find(x => x.sessionId === t.id)?.send?.('evt', { kind: 'friend', result: 'asked', name: me.name, text: `🤝 ${me.name} wants to be friends. Open Play with Friends to accept.` });
        if (result === 'friends') this.clients.find(x => x.sessionId === t.id)?.send?.('evt', { kind: 'friend', result: 'friends', name: me.name });
      } catch { /* friends are a nicety: never break the game */ }
    });
    this.onMessage('inviteFriend', async (c, m) => {
      const me = this.players.get(c.sessionId), store = MoveRoom.store;
      if (!store || !me?.email) return;
      if ((me.inviteAt || 0) > Date.now() - 2000) return; me.inviteAt = Date.now();
      try {
        const friend = (await getSocial(store, me.email))._raw.friends.find(f => f.code === String(m?.code || '').toUpperCase());
        const ok = friend && await pushInvite(store, { email: me.email, name: me.name }, friend.email, this.roomId);
        this.clients.find(x => x.sessionId === me.id)?.send?.('evt', { kind: 'friend', result: ok ? 'invited' : 'noinvite', name: friend?.name || '' });
      } catch { /* ignore */ }
    });
    this.onMessage('unkick', (c, m) => {
      if (c.sessionId !== this.hostId) return;
      for (const [k, v] of this.kicked) if (v.id === String(m?.id)) this.kicked.delete(k);
    });
    this.onMessage('kickClear', (c) => { if (c.sessionId === this.hostId) this.kicked.clear(); });
    this.onMessage('lobby', (c) => {
      if (c.sessionId === this.hostId && this.phase === 'results') { this.phase = 'lobby'; this.newLevel(); this.resetWorld(); }
    });
    // a house code typed by the crew chief: that exact house (same code + same options = same house for anyone)
    this.onMessage('seed', (c, m) => {
      const seed = seedFromCode(String(m?.code ?? ''));
      if (!hostInLobby(c) || seed === null || this.daily || this.tutorialMode || this.classic) return;
      this.seedOverride = seed; this.newLevel(); this.resetWorld();
    });
    this.onMessage('reroll', (c) => {
      if (c.sessionId === this.hostId && this.phase === 'lobby' && !this.classic) { this.newLevel(); this.resetWorld(); }
    });
    this.onMessage('skipTutorial', (c) => { if (this.tutorialMode && this.tutorial && this.phase === 'playing' && this.players.get(c.sessionId) && !this.players.get(c.sessionId).bot) this.endRound('Training skipped. You can always replay it from the main menu.'); });
    if (debugHooksOn() && !this.ranked) { // automated tests only: never in production (server/security.js)
      this.onMessage('debug_end', () => { if (this.phase === 'playing') this.timeLeft = 0.01; });
      this.onMessage('debug_tp', (c, m) => { const p = this.players.get(c.sessionId); if (p) { p.x = Number(m.x); p.z = Number(m.z); } });
      this.onMessage('debug_tutorial_done', () => { if (this.tutorial && this.phase === 'playing') this.completeTutorial(); });
      this.onMessage('debug_place', (c, m) => { // load an item straight into the truck (for drive-off tests)
        const p = this.players.get(c.sessionId);
        const it = [...this.items.values()].find(i => i.state === 'floor' && i.type === m?.type);
        if (!p || !it) return;
        it.wrapped = true; it.assembled = false; it.state = 'carried'; it.carriers = [p.id]; p.carry = it.id;
        p.cursor = { gx: m.gx | 0, gz: m.gz | 0, rot: m.rot | 0 };
        this.dropIntoTruck(p, it);
      });
      this.onMessage('debug_give', (c, m) => {
        const p = this.players.get(c.sessionId);
        const it = [...this.items.values()].find(i => i.state === 'floor' && i.type === m?.type);
        if (!p || !it || this.phase !== 'playing') return;
        it.wrapped = true; it.assembled = false; it.state = 'carried'; it.carriers = [p.id]; p.carry = it.id;
        p.x = 11.2; p.z = 0; it.x = p.x; it.z = p.z;
      });
      this.onMessage('debug_duel', (c) => { // two AI movers carry the couch right next to you, and you challenge them
        const p = this.players.get(c.sessionId), [x, y] = [...this.bots.values()].map(b => b.p);
        const it = [...this.items.values()].find(i => i.type === 'couch');
        if (!p || !x || !y || !it || this.phase !== 'playing' || p.carry) return;
        it.wrapped = true; it.state = 'carried'; it.carriers = [x.id, y.id]; x.carry = y.carry = it.id;
        x.task = y.task = null; x.x = it.x - 1.2; x.z = it.z; y.x = it.x + 1.2; y.z = it.z; p.x = it.x + 1.4; p.z = it.z + 0.6;
        this.startDuel(p, it);
      });
      this.onMessage('debug_sab', (c, m) => { // tests: make a sabotage effect happen right now (dark room, a tell on the nearest box)
        const p = this.players.get(c.sessionId), sab = this.sab; if (!p || !sab) return;
        if (m?.dark) { const ri = [...sab.total.keys()][0]; sab.dark.set(ri, 40); }
        if (m?.tape) { const it = [...this.items.values()].find(i => ['standard', 'heavy', 'fragile'].includes(i.type)); if (it) Object.assign(it, { tampered: 'cut', tell: 'tape' }); }
        if (m?.pads) sab.padsOutT = 30;
        if (m?.pack) { const st = this.items.get('flatstack'); p.x = st.x + 0.4; p.z = st.z; } // stand by the stack
        if (m?.role) { // become this role (a saboteur gets the other saboteur as partner)
          const sabs = this.movers().filter(o => o.saboteur && o !== p);
          if (m.role === 'saboteur') { for (const o of sabs.slice(1)) { o.saboteur = false; o.role = 'mover'; } }
          p.role = m.role; p.saboteur = m.role === 'saboteur';
          const partners = p.saboteur ? this.movers().filter(o => o !== p && o.saboteur).map(o => o.id) : undefined;
          p.partners = partners || [];
          c.send('evt', { kind: 'role', role: p.role, saboteur: p.saboteur, ...(partners ? { partners } : {}) });
        }
        if (m?.proof) { const s0 = this.movers().find(o => o.saboteur && o !== p); if (s0) sab.proof.set(p.id, { saboteurId: s0.id, action: 'cutTape', at: 1 }); }
        if (m?.lose) sab.lostValue = sab.houseValue;
      });
      this.onMessage('debug_drop', (c) => { const ws = c.ref; (ws?.terminate || ws?.close)?.call(ws); }); // cut the socket, no goodbye (= a phone losing signal)
      this.onMessage('debug_evt', (c, m) => { if (m && typeof m.kind === 'string') this.event({ ...m }); }); // pop-up layout tests: fire a toast / crunch / verdict
      this.onMessage('debug_long_meeting', () => { if (this.meeting) this.meeting.timeLeft = 120; }); // slow test browsers
      this.onMessage('debug_break', (c) => {
        const it = [...this.items.values()].find(i => i.state === 'floor' && i.type === 'fragile');
        if (it && this.phase === 'playing') { it.state = 'broken'; this.recordBreak(it, [c.sessionId], 'got crushed'); }
      });
    }
    this.onMessage('callout', (c) => this.callMeeting(c.sessionId));
    // results screen: everyone confirms "restart" → next round with a fresh house
    this.onMessage('ready', (c) => {
      const p = this.players.get(c.sessionId);
      if (!p || (this.phase !== 'results' && this.phase !== 'lobby')) return;
      p.ready = !p.ready;
      if (!p.local) for (const q of this.players.values()) if (q.local && q.key.startsWith(p.key + '#')) q.ready = p.ready; // their couch players follow
      if (this.phase === 'lobby') return; // in the lobby the crew chief starts once everyone is ready
      const humans = [...this.players.values()].filter(o => !o.bot && !o.away); // nobody waits on a held spot
      if (humans.length && humans.every(o => o.ready)) {
        this.newLevel(); // a fresh house (the daily house comes back as itself); AI movers and settings stay
        if (this.game === 'sabotage' && this.movers().length < 4) { // not enough movers for a rematch: back to the lobby to add some
          this.phase = 'lobby'; for (const o of this.players.values()) o.ready = false; this.resetWorld();
          this.tell(this.players.get(c.sessionId), 'Sabotage needs at least 4 movers. Add AI movers or invite friends.');
          return;
        }
        this.startRound();
      }
    });
    const editSetup = (c) => c.sessionId === this.hostId && ['lobby', 'results'].includes(this.phase) && !this.daily && !this.tutorialMode;
    this.onMessage('twist', (c, m) => {
      if (!['none', ...TWISTS].includes(m?.twist) || !editSetup(c)) return;
      this.applySetup({ floors: this.floors, twist: m.twist });
    });
    this.onMessage('floors', (c, m) => {
      const n = Math.round(Number(m?.floors));
      if (!(n >= 1 && n <= 4) || this.classic || !editSetup(c)) return;
      this.applySetup({ floors: n, twist: this.twist });
    });
    this.onMessage('custom', (c, m) => { const p = this.players.get(c.sessionId); if (p && this.phase !== 'playing' && this.phase !== 'meeting') this.setCustom(p, m?.custom); });
    this.onMessage('suit', (c, m) => {
      const p = this.players.get(c.sessionId);
      if (p && suitUnlocked(m?.id, p.profile)) p.suit = m.id;
    });
    this.onMessage('help', (c) => this.helpPing(this.players.get(c.sessionId)));
    // D-pad / drag-to-aim in the truck: set the drop column directly
    this.onMessage('aim', (c, m) => {
      const p = this.players.get(c.sessionId);
      const item = p?.carry ? this.items.get(p.carry) : null;
      if (!p?.loadMode || (!item && !p.unloading)) return;
      const { w, d } = item ? footprint(item.type, p.cursor.rot) : { w: 1, d: 1 };
      p.cursor.gx = clamp(Number(m?.gx) | 0, 0, GRID.W - w);
      p.cursor.gz = clamp(Number(m?.gz) | 0, 0, GRID.D - d);
    });
    this.onMessage('vote', (c, m) => this.castVote(this.players.get(c.sessionId), m?.target));
    this.onMessage('chat', (c, m) => this.say(this.players.get(c.sessionId), m));
    this.onMessage('block_player', (c, m) => this.blockPlayer(c, m));
    this.onMessage('report_player', (c, m) => this.reportPlayer(c, m));
    const hostInLobby = (c) => !this.ranked && c.sessionId === this.hostId && (this.phase === 'lobby' || this.phase === 'results');
    this.onMessage('difficulty', (c, m) => {
      if (!hostInLobby(c) || this.daily || !Object.hasOwn(DIFFICULTY, m?.level)) return;
      this.difficulty = m.level; this.botLevel = null;
      for (const b of this.bots.values()) b.setDifficulty(m.level);
    });
    this.onMessage('botLevel', (c, m) => {
      if (!isTestMode() || !hostInLobby(c)) return;
      this.botLevel = clampLevel(m?.level);
      for (const b of this.bots.values()) b.setDifficulty(this.difficulty, levelCfg(this.botLevel));
    });
    this.onMessage('addBot', (c) => { if (hostInLobby(c)) this.addBot(); });
    // crew size (2-6 movers): the crew chief's call. Solo games fill the crew with AI movers; with friends, extra AI step out.
    this.onMessage('crew', (c, m) => {
      const n = Math.round(Number(m?.size));
      if (!hostInLobby(c) || !(n >= 2 && n <= MAX_CREW)) return;
      const wasSolo = this.isOneVOne();
      this.crewSize = n;
      if (this.teamN === 3 && n < 6) this.teamN = 2;
      this.fitCrew();
      if (this.isOneVOne() !== wasSolo && !this.tutorialMode) { this.newLevel(false); this.resetWorld(); }
    });
    // teams: the crew chief picks off / 2 / 3 (3 needs a crew of 6); everyone shares the one truck
    this.onMessage('teams', (c, m) => {
      const n = Number(m?.n) | 0;
      if (!hostInLobby(c) || this.game === 'sabotage' || ![0, 2, 3].includes(n)) return;
      if (n === 3 && this.crewSize < 6) return this.tell(this.players.get(c.sessionId), 'Three teams need a crew of 6.');
      const wasSolo = this.isOneVOne();
      this.teamN = n; this.balanceTeams(true);
      if (this.isOneVOne() !== wasSolo && !this.tutorialMode) { this.newLevel(false); this.resetWorld(); }
    });
    // switch sides in the lobby, as long as the teams stay even (one apart at most)
    this.onMessage('team', (c, m) => {
      const p = this.players.get(c.sessionId), t = Number(m?.t) | 0;
      if (!p || p.spectator || !this.teamN || this.inRound() || t < 1 || t > this.teamN || p.team === t) return;
      const size = (k) => this.movers().filter(o => o.team === k).length;
      if (size(t) + 1 > size(p.team)) { // that would make it lopsided: an AI mover on that side swaps with you, else no room
        const bot = this.movers().find(o => o.bot && o.team === t);
        if (!bot) return this.tell(p, `The ${TEAM_NAMES[t - 1]} team is full. Teams stay even.`);
        bot.team = p.team;
      }
      p.team = t;
    });
    this.onMessage('game', (c, m) => {
      if (!hostInLobby(c) || this.daily || !['classic', 'sabotage'].includes(m?.game)) return;
      if (m.game === 'sabotage' && [...this.players.values()].some(q => q.local)) return this.tell(this.players.get(c.sessionId), 'Sabotage needs a screen each (meetings and votes), so it isn\'t available with couch players.');
      const wasExact = this.isExact();
      this.game = m.game;
      if (this.game === 'sabotage') { this.teamN = 0; this.crewSize = 6; this.fitCrew(); } // the crew against the saboteurs is a team game, built for 6
      if (this.isExact() !== wasExact && !this.classic) { this.newLevel(false); this.resetWorld(); }
    });
    this.onMessage('removeBot', (c) => {
      if (!hostInLobby(c)) return;
      const last = [...this.bots.keys()].pop();
      if (last) this.removeBot(last);
    });

    this.setSimulationInterval((dt) => this.tick(Math.min(dt, 100) / 1000), TICK);
  }

  onJoin(client, options, auth) {
    this.forceFull = true; // the newcomer needs every item
    // a friend joining a full lobby takes a bot's seat
    if (this.phase === 'lobby' && this.movers().length >= this.crewSize && this.bots.size) this.removeBot([...this.bots.keys()].pop());
    const used = new Set([...this.players.values()].map(p => p.char));
    const asked = ALL_CHAR_IDS.includes(options?.char) && !used.has(options.char) ? options.char : null;
    const want = asked && charUnlocked(asked, null) ? asked : CHARS.find(c => !used.has(c)) || 'nova';
    const movers = [...this.players.values()].filter(p => !p.spectator).length;
    const p = {
      id: client.sessionId, name: auth.name, email: auth.email, key: auth.key || auth.email || client.sessionId, char: want, ...(auth.local ? { local: true } : {}),
      x: 0, z: 0, face: 0, score: 0, strikes: 0, out: false, downed: false, reviveProg: 0, reviverId: null, blockedIds: new Set(),
      spectator: movers >= this.crewSize || this.inRound(),
      carry: null, loadMode: false, cursor: { gx: 1, gz: 0, rot: 0 }, cursorCd: 0,
      dashT: 0, dashCd: 0, loaded: 0, task: null,
      in: { mx: 0, mz: 0, hold: false, tapN: 0, dashN: 0, rotN: 0, flipN: 0 },
      pending: { tapN: 0, dashN: 0, rotN: 0, flipN: 0 },
    };
    this.placeAtSpawn(p, this.players.size);
    this.players.set(p.id, p);
    this.pickChief();
    this.event({ kind: 'toast', text: `${p.name} joined the crew${p.spectator ? ' (spectating this round)' : ''}` });
    if (this.soloPending) { this.soloPending = false; for (let i = 1; i < this.crewSize; i++) this.addBot(); } // a full crew of AI movers
    if (this.tutorialMode && !this.bots.size) { const c = this.addBot(); if (c) { c.name = 'Coach'; this.bots.get(c.id).coach = true; } }
    if (this.quick && this.phase === 'lobby' && !this.autoStartAt) this.autoStartAt = 30;
    p.suit = 'classic'; p.profile = { games: 0, wins: 0 };
    const wishCustom = typeof options?.custom === 'string' && options.char === 'custom' ? options.custom : null; // a custom mover: applied once the profile is known
    if (wishCustom && !(MoveRoom.store && auth.email)) this.setCustom(p, wishCustom); // no record to wait for: guests get the free parts
    const wish = asked && asked !== want ? asked : null; // an unlockable mover: confirm once their profile has loaded
    if (MoveRoom.store && auth.email) MoveRoom.store.getProfile(auth.email).then(pr => {
      p.profile = pr;
      if (options?.suit && suitUnlocked(options.suit, pr)) p.suit = options.suit; // the Locker's suit, once the record shows it's earned
      if (wishCustom && this.phase !== 'playing') this.setCustom(p, wishCustom);
      if (wish && charUnlocked(wish, pr) && ![...this.players.values()].some(o => o !== p && o.char === wish) && this.phase !== 'playing') p.char = wish;
    }).catch(() => {});
  }

  /** wear a custom mover: the loadout string is cleaned against this player's profile (locked parts become the free defaults) */
  setCustom(p, str) {
    if (typeof str !== 'string' || str.length > 120) return;
    p.custom = encodeLoadout(decodeLoadout(str, p.profile)); p.char = 'custom';
  }

  newPlayer(id, name, char, extra = {}) {
    return {
      id, name, char, x: 0, z: 0, face: 0, score: 0, strikes: 0, out: false, downed: false, reviveProg: 0, reviverId: null, blockedIds: new Set(), spectator: false,
      carry: null, loadMode: false, cursor: { gx: 1, gz: 0, rot: 0 }, cursorCd: 0,
      dashT: 0, dashCd: 0, loaded: 0, breaks: 0, task: null,
      in: { mx: 0, mz: 0, hold: false, tapN: 0, dashN: 0, rotN: 0, flipN: 0 },
      pending: { tapN: 0, dashN: 0, rotN: 0, flipN: 0 }, ...extra,
    };
  }

  movers() { return [...this.players.values()].filter(p => !p.spectator); }
  /** keep the crew at crewSize: AI movers leave first if there are too many; solo games fill up with AI; extra humans watch */
  fitCrew() {
    if (this.inRound()) return;
    while (this.movers().length > this.crewSize && this.bots.size) this.removeBot([...this.bots.keys()].pop());
    let i = 0;
    for (const p of this.players.values()) if (!p.bot) p.spectator = i++ >= this.crewSize;
    if (this.solo && !this.tutorialMode) while (this.movers().length < this.crewSize && this.addBot()) { /* fill */ }
  }
  /** keep every mover on a team, the teams even (at most one apart); `fresh` deals everyone out again */
  balanceTeams(fresh = false) {
    const movers = this.movers();
    if (!this.teamN) { for (const p of this.players.values()) p.team = 0; return; }
    for (const p of this.players.values()) if (p.spectator || fresh) p.team = 0;
    const cap = Math.ceil(movers.length / this.teamN), size = (k) => movers.filter(o => o.team === k).length;
    // humans first so friends get dealt out evenly before the AI fill in
    for (const p of [...movers].sort((a, b) => (a.bot ? 1 : 0) - (b.bot ? 1 : 0))) {
      if (p.team >= 1 && p.team <= this.teamN && size(p.team) <= cap) continue;
      p.team = 0;
      let best = 1; for (let k = 2; k <= this.teamN; k++) if (size(k) < size(best)) best = k;
      p.team = best;
    }
    // still lopsided (people switched, then someone left): move an AI mover over, else whoever joined last
    for (let guard = 0; guard < 6; guard++) {
      const ks = Array.from({ length: this.teamN }, (_, i) => i + 1).sort((a, b) => size(b) - size(a));
      if (size(ks[0]) - size(ks[ks.length - 1]) <= 1) break;
      const from = movers.filter(o => o.team === ks[0]), pick = from.find(o => o.bot) || from[from.length - 1];
      pick.team = ks[ks.length - 1];
    }
  }
  teamScores() {
    if (!this.teamN) return null;
    return Array.from({ length: this.teamN }, (_, i) => {
      const ms = this.movers().filter(p => p.team === i + 1);
      return { t: i + 1, name: TEAM_NAMES[i], score: ms.reduce((a, p) => a + p.score, 0), members: ms.map(p => p.id) };
    });
  }
  inRound() { return this.phase === 'playing' || this.phase === 'meeting' || this.phase === 'countdown'; }

  /** test build: keep what each human sends during a round, so it can be replayed against other AI levels (server/sim.js) */
  record(c, type, m) {
    const slot = this.rec.ids.indexOf(c.sessionId);
    if (slot >= 0 && this.phase === 'playing' && this.rec.events.length < 40000) this.rec.events.push({ t: +((this.elapsed || 0) - this.rec.at).toFixed(3), p: slot, type, m });
  }
  addBot() {
    if (this.movers().length >= this.crewSize || this.inRound()) return null;
    const used = new Set([...this.players.values()].map(p => p.char));
    const usedNames = new Set([...this.players.values()].map(p => p.name));
    const char = CHARS.find(c => !used.has(c)) || ALL_CHAR_IDS.find(c => !used.has(c)) || 'nova'; // a 5th and 6th mover come from the full roster
    const name = BOT_NAMES.find(n => !usedNames.has(n)) || 'Bot';
    const id = `bot-${++this.botSeq}`;
    const p = this.newPlayer(id, name, char, { bot: true });
    this.placeAtSpawn(p, this.players.size);
    this.players.set(id, p);
    const bot = new Bot(this, p, this.difficulty);
    if (this.botLevel !== null) bot.setDifficulty(this.difficulty, levelCfg(this.botLevel));
    this.bots.set(id, bot);
    return p;
  }

  removeBot(id) {
    const p = this.players.get(id);
    if (!p?.bot) return;
    this.releaseCarry(p);
    this.players.delete(id);
    this.bots.delete(id);
  }

  /**
   * Dropped without saying goodbye (phones drop the socket when you switch apps or kill the tab; a page refresh does too):
   * mid-round (the drive-off included: results aren't saved yet), hold their mover for HOLD_S while an AI mover keeps working in their place. Nobody is removed as idle
   * meanwhile: only onLeave (the hold ran out, or they left on purpose) takes a mover out.
   */
  onDrop(client) {
    const p = this.players.get(client.sessionId);
    if (!p || !(this.inRound() || this.phase === 'driveoff')) return; // no results pending: nothing to hold, onLeave tidies up
    p.in.mx = 0; p.in.mz = 0; p.in.hold = false; p.away = true;
    p.pending = { tapN: 0, dashN: 0, rotN: 0, flipN: 0 }; // a press that just arrived would grab a piece after they're gone
    this.pickChief();
    this.releaseCarry(p); // never leave a crewmate holding the other end
    const secs = p.local ? MoveRoom.HOLD_LOCAL_S : MoveRoom.HOLD_S;
    const standIn = this.addStandIn(p);
    this.system(`📡 ${p.name} lost connection. Holding their spot for ${secs >= 120 ? secs / 60 + ' min' : secs + ' s'}${standIn ? ' (an AI mover keeps it going)' : ''}…`);
    const wait = this.allowReconnection(client, secs); // back in time → onReconnect; not → onLeave
    wait?.catch?.(() => {});
  }

  /** an AI mover drives a dropped human's mover (classic and team games; sabotage roles and training stay with the person) */
  addStandIn(p) {
    if (p.bot || this.sab || this.game === 'sabotage' || this.tutorialMode || this.demo) return null;
    const b = new Bot(this, p, this.difficulty);
    this.standIns.set(p.id, b);
    return b;
  }
  dropStandIn(p) {
    if (!this.standIns.delete(p.id)) return;
    p.in.mx = 0; p.in.mz = 0; p.in.hold = false;
    if (p.loadMode && !p.carry) p.loadMode = false;
  }

  /** The crew chief is always someone who is here, so the others can start and change jobs. A chief who dropped out gets it back. */
  pickChief() {
    const humans = [...this.players.values()].filter(o => !o.bot), here = humans.filter(o => !o.away);
    const chief = humans.find(o => o.id === this.hostId);
    if (!humans.some(o => o.id === this.awayChief)) this.awayChief = null;
    if (chief?.away) this.awayChief ??= chief.id;
    const back = here.find(o => o.id === this.awayChief);
    if (back) { this.hostId = back.id; this.awayChief = null; }
    else if (!chief || chief.away) this.hostId = (here.find(o => !o.local) || chief || here[0] || humans[0])?.id || null; // couch players have no chief buttons
  }

  onReconnect(client) {
    const p = this.players.get(client.sessionId);
    if (!p) return client.leave?.(4003, 'kicked'); // removed while they were away
    this.dropStandIn(p);
    p.away = false; p.resync = true; // the next snapshot is a full one
    this.pickChief();
    this.sendRole(p);
    this.system(`✅ ${p.name} is back!`);
  }

  /** Gone for good: left on purpose, dropped outside a round, or didn't make it back in time. */
  async onLeave(client) {
    this.msgBudget?.delete(client.sessionId);
    const p = this.players.get(client.sessionId);
    if (!p) return;
    this.standIns.delete(p.id);
    this.sab?.onLeave(p);
    this.releaseCarry(p);
    this.players.delete(p.id);
    this.pickChief();
    this.system(`👋 ${p.name} left the game.`);
    // multiplayer: if everyone else walked off, the last human standing wins
    if (this.inRound() && this.roundHumans >= 2) {
      const left = [...this.players.values()].filter(o => !o.bot && !o.spectator);
      if (left.length === 1) this.endRound(`Everyone else left. ${left[0].name} wins by default!`, left[0].id);
    }
  }

  sendRole(p) {
    if (this.game !== 'sabotage' || p.bot) return;
    this.clients.find(c => c.sessionId === p.id)?.send('evt', { kind: 'role', saboteur: !!p.saboteur });
  }

  /** Crew score in sabotage: the value of everything packed, minus overtime drain. */
  crewScore() {
    let v = 0;
    for (const i of this.items.values()) if (i.state === 'loaded') v += ITEM_TYPES[i.type].pts;
    return Math.max(0, Math.round(v - (this.drain || 0)));
  }

  /** two-mover piece? (Zero-G: weightless, one mover carries anything) */
  needsTwo(type) { return needsTwo(type, this.twist === 'zerog'); }

  system(text) { this.broadcast('chat', { from: 'Starside', text, system: true }); }

  helpPing(p) {
    const item = p?.carry ? this.items.get(p.carry) : null;
    if (!item || !this.needsTwo(item.type) || item.carriers.length !== 1 || this.phase !== 'playing') return false;
    const now = this.clock?.currentTime ?? Date.now();
    if (p.lastHelp && now - p.lastHelp < 5000) return false;
    p.lastHelp = now;
    for (const b of this.bots.values()) b.hear?.(item); // everyone hears a 🆘
    // the nearest free AI mover drops what it's walking to and comes to help
    const free = [...this.bots.values()].filter(b => b.p !== p && this.isActive(b.p) && !b.p.carry && !b.p.loadMode && !b.p.dolly && !b.p.flatDolly && !b.p.task && !b.p.duel)
      .sort((a, b) => a.travel(a.p, item) - b.travel(b.p, item)); // walking distance: a floor away is via the stairs, not 40 m
    const helper = free.find(b => Math.random() < ({ easy: 0.7, normal: 0.95, hard: 1 }[b.difficulty] ?? 0.9));
    if (helper) {
      helper.answerHelp(item);
      this.broadcast('chat', { from: helper.p.name, char: helper.p.char, text: pick(['On my way! 🏃', 'Got you, coming!', 'Hold on, I’ll grab the other end!']), bot: true });
    }
    const label = ITEM_TYPES[item.type].label.toLowerCase();
    this.event({ kind: 'help', id: p.id, name: p.name, item: label, x: +item.x.toFixed(1), z: +item.z.toFixed(1), text: `🆘 ${p.name} needs a hand with the ${label}! Lift the other end and split the points.` });
    return true;
  }

  // ---------- world ----------
  /** 1v1 match: crewSize === 2, or 2 active non-team solo movers (no two-person items spawn). */
  isOneVOne() {
    if (this.tutorialMode || this.game === 'sabotage') return false;
    if (this.crewSize === 2) return true;
    const movers = this.movers();
    return movers.length === 2 && !this.teamN;
  }

  /** fresh = a new random house; false = same seed with the current options (floors, twist, mode changed) */
  newLevel(fresh = true) {
    const soloOnly = this.isOneVOne();
    this.level = this.tutorialMode ? tutorialLevel()
      : this.classic ? classicLevel({ soloOnly })
      : generateLevel(this.seedOverride ?? (!fresh && this.level?.seed !== undefined && !this.level.classic && !this.level.tutorial ? this.level.seed : newSeed()), { exact: this.isExact(), mansion: this.twist === 'mansion', floors: this.floors, soloOnly });
    if (this.daily) this.level.daily = this.daily; else this.seedOverride = null;
    this.level.twist = this.twist;
    this.nav = createNav(this.level);
    this.cat = { x: this.level.cat[0][0], z: this.level.cat[0][1], wp: 0 };
    this.pup = { t: 0, cd: PUP.first, dash: null }; // Runaway Pup state (see updatePup)
  }

  loadedCountCache() { let n = 0; for (const i of this.items.values()) if (i.state === 'loaded') n++; return n; }

  isExact() { return this.mode === 'load' || this.game === 'sabotage'; }
  allowsUnload() { return !this.tutorialMode; }

  resetWorld() {
    this.forceFull = true; // a new set of items: everyone gets the full list
    this.items.clear();
    this.duels = new Map();
    for (const p of this.players.values()) p.duel = null;
    this.gridVersion = 0; this.fitCache = null; this.stuckHinted = false;
    this.grid = createGrid();
    this.breaks = [];
    this.meeting = null;
    if (this.dollyOn && !this.tutorialMode) {
      const spot = freeSpot(this.level, this.level.items.map(([, x, z]) => ({ x, z })));
      this.items.set('dolly', { id: 'dolly', type: 'dolly', x: spot.x, z: spot.z, homeX: spot.x, homeZ: spot.z, state: 'floor', loaded: false, inTruck: false, stack: [], uses: 0, strainT: 0, strain: 0, pusher: null, carriers: [], earned: {}, task: null, helpers: [], g: null });
      const spot2 = freeSpot(this.level, [...this.level.items.map(([, x, z]) => ({ x, z })), spot], Math.random, 0); // the furniture dolly lives downstairs
      this.items.set('flatdolly', { id: 'flatdolly', type: 'flatdolly', x: spot2.x, z: spot2.z, homeX: spot2.x, homeZ: spot2.z, state: 'floor', loaded: false, inTruck: false, piece: null, stack: [], wobble: 0, pusher: null, respawnAt: 0, carriers: [], earned: {}, task: null, helpers: [], g: null });
    }
    const soloOnly = this.isOneVOne();
    const soloSub = { couch: 'armchair', bed: 'dresser', table: 'coffeetable', desk: 'bookshelf', piano: 'tv', aquarium: 'guitar' };
    this.level.items.forEach(([rawType, x, z], i) => {
      const type = soloOnly && ITEM_TYPES[rawType]?.teamCarry ? (soloSub[rawType] || 'dresser') : rawType;
      const t = ITEM_TYPES[type];
      this.items.set('i' + i, {
        id: 'i' + i, type, x, z, homeX: x, homeZ: z, state: 'floor', loaded: false, inTruck: false, wrapped: false,
        assembled: !!t.needsDisassemble, carriers: [], earned: {}, task: null, helpers: [], g: null,
      });
    });
    let i = 0;
    for (const p of this.players.values()) this.placeAtSpawn(p, i++);
  }

  placeAtSpawn(p, i) {
    const s = PLAYER_SPAWNS[i % PLAYER_SPAWNS.length];
    p.x = s.x; p.z = s.z; p.face = Math.PI;
  }

  /** Switch to a house setup, keeping the same seed (so a typed house code still holds). */
  applySetup({ floors, twist }) {
    const rebuild = !this.classic && (floors !== this.floors || (twist === 'mansion') !== (this.twist === 'mansion'));
    this.floors = floors; this.twist = twist;
    if (rebuild) this.newLevel(false); else this.level.twist = twist;
    return rebuild;
  }

  startRound() {
    if (isTestMode()) { this.solo = true; this.fitCrew(); }
    this.testT = 0;
    this.boardOpen = isOpenContract(this.daily); // decided at the start: a round that runs past midnight still counts
    // bots that joined before the slider was set still pick it up
    if (this.botLevel !== null) for (const b of this.bots.values()) b.setDifficulty(this.difficulty, levelCfg(this.botLevel));
    this.balanceTeams();
    if (!this.tutorialMode && !!this.level?.soloOnly !== this.isOneVOne()) this.newLevel(false);
    this.resetWorld();
    let i = 0;
    for (const p of this.players.values()) {
      Object.assign(p, { score: 0, strikes: 0, out: false, downed: false, reviveProg: 0, reviverId: null, carry: null, loadMode: false, loaded: 0, breaks: 0, task: null, dashCd: 0, dashT: 0, energy: 1, injuredT: 0, injuries: 0 });
      p.spectator = i >= this.crewSize;
      this.placeAtSpawn(p, i++);
    }
    this.timeLeft = this.tutorialMode ? 3600 : RULES.MODES[this.mode] + (this.twist === 'mansion' && this.mode !== 'load' ? 60 : 0)
      + (this.mode !== 'load' ? 45 * ((this.level.floors || 1) - 1) : 0); // more stairs, more time: 45 s for each floor above the ground
    if (isTestMode()) this.timeLeft = Math.min(this.timeLeft, 300);
    this.tutorial = this.tutorialMode ? { step: -1 } : null;
    this.autoStartAt = 0; this.zeroG = false; this.zeroT = 0; this.pup = { t: 0, cd: PUP.first, dash: null };
    if (this.quick && this.listing) Promise.resolve().then(() => this.lock()).catch(() => {}); // stop Quick Play matching into a live round
    for (const p of this.players.values()) Object.assign(p, { unloads: 0, helps: 0, wraps: 0, rampSlot: -1, ready: false, dolly: null, feeding: false, tripPlaced: 0, flatDolly: null, flatFeeding: null });
    this.results = null;
    for (const b of this.bots.values()) b.reset();
    for (const b of this.standIns.values()) b.reset();
    const humans = [...this.players.values()].filter(p => !p.bot && !p.spectator);
    this.rec = isTestMode() && !this.sim && humans.length
      ? { at: this.elapsed || 0, ids: humans.map(p => p.id), humans: humans.map((p, i) => 'Player ' + (i + 1)), seed: this.level.seed, mode: this.mode, game: this.game, floors: this.floors, twist: this.twist, crew: this.crewSize, level: this.botLevel, events: [] } : null;
    this.overtime = false; this.drain = 0; this.driveoff = null; this.pendingEnd = null; this.resultsT = 0; this.tally = null;
    for (const p of this.players.values()) { p.saboteur = false; p.lastMeeting = 0; }
    this.sab = this.game === 'sabotage' && !this.tutorialMode ? new SabotageGame(this) : null; // pack the house: its own rules
    if (this.sab) { this.sab.setupWorld(); this.sab.dealRoles(); }
    else if (this.game === 'sabotage') {
      const movers = this.movers();
      movers[Math.floor(Math.random() * movers.length)].saboteur = true;
      for (const p of movers) this.sendRole(p);
    }
    this.phase = 'countdown';
    this.countdown = 3;
    if (!this.demo) MoveRoom.store?.event('round_start').catch(() => {});
    this.roundHumans = [...this.players.values()].filter(p => !p.bot && !p.spectator).length;
    if (isTestMode() && !this.demo) testLog({ kind: 'round_start', mode: this.mode, game: this.game, humans: this.roundHumans, bots: this.bots.size, floors: this.floors });
    this.event({ kind: 'start' });
  }

  /** a meeting needs 3+ movers, at least 30 s of play since the last one, and (classic) a crunch nobody has talked about yet */
  canCallOut() {
    if (this.movers().length <= 2 || (this.elapsed || 0) < (this.meetingCdUntil || 0)) return false;
    return this.game === 'sabotage' || this.breaks.some(b => !b.resolved && !b.discussed);
  }

  isActive(p) { return p && !p.out && !p.downed && !p.spectator; }
  activePlayers() { return [...this.players.values()].filter(p => this.isActive(p)); }
  event(e) { this.broadcast('evt', e); }
  /** a private toast. Private toasts are tips the client shows once a round, unless `again` (an answer to something
   *  the mover just tried, like a refused meeting: they must see it every time) */
  tell(p, text, again = false) { const c = this.clients.find(c => c.sessionId === p.id); c?.send('evt', { kind: 'toast', text, private: true, ...(again ? { again: true } : {}) }); }

  // ---------- simulation ----------
  tick(dt) {
    this.lastDt = dt;
    if (this.teamN && !this.inRound() && this.phase !== 'driveoff') this.balanceTeams(); // people come and go in the lobby
    this.elapsed = (this.elapsed || 0) + dt;
    this.moveCat(dt);
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) { this.phase = 'playing'; this.event({ kind: 'go' }); if (this.twist === 'rain') this.event({ kind: 'toast', text: '🌧️ Rainy Day: slippery hands. Carrying is 8% slower and tires you faster.' }); if (this.tutorial) this.updateTutorial(); }
    } else if (this.phase === 'playing') {
      this.timeLeft -= dt;
      for (const b of this.bots.values()) b.think(dt);
      for (const b of this.standIns.values()) b.think(dt);
      for (const p of this.players.values()) { p.px = p.x; p.pz = p.z; }
      for (const p of this.players.values()) this.updatePlayer(p, dt);
      this.separate();
      this.updateTeamCarries(dt);
      this.applyStairs();
      this.updateEnergy(dt);
      this.updateRevives(dt);
      this.updateTasks(dt);
      this.updateDollies(dt);
      this.updateFlatDolly();
      this.updateDuels(dt);
      this.updateDecay(dt);
      this.sab?.tick(dt);
      if (this.twist === 'zerog') this.updateZeroG(dt);
      if (this.twist === 'pup') this.updatePup(dt);
      if (this.tutorial) this.updateTutorial();
      if (isTestMode() && (this.testT = (this.testT || 0) + dt) >= 300) this.endRound('Test build: 5-minute limit');
      else this.checkEnd();
    } else if (this.phase === 'meeting') {
      this.updateMeeting(dt);
    } else if (this.phase === 'driveoff') {
      if ((this.driveT -= dt) <= 0) { const [r, f, w] = this.pendingEnd; this.finishRound(r, f, w); }
    } else if (this.phase === 'results' && this.quick) {
      this.resultsT = (this.resultsT || 0) + dt;
      if (this.resultsT > 15) { this.resultsT = 0; this.phase = 'lobby'; this.newLevel(); this.resetWorld(); this.autoStartAt = 30; }
    } else if (this.phase === 'lobby') {
      for (const p of this.players.values()) this.freeMove(p, dt, 1);
      this.separate();
      this.applyStairs();
      if (this.quick && this.autoStartAt > 0 && (this.autoStartAt -= dt) <= 0) { this.autoStartAt = 0; this.startRound(); }
    }
    for (const p of this.players.values()) { p.pending.tapN = 0; p.pending.dashN = 0; p.pending.rotN = 0; p.pending.flipN = 0; }
    // the menu's demo game streams at ~7 Hz; real games at 20 Hz
    if (!this.demo || (this.demoTick = (this.demoTick || 0) + 1) % 3 === 0) this.broadcastSnap();
  }

  /** Zero-G twist: every 25 s gravity cuts out for 6 s; loose items drift and movers float faster. */
  updateZeroG(dt) {
    this.zeroT += dt;
    const was = this.zeroG;
    this.zeroG = (this.zeroT % 25) > 19;
    if (this.zeroG && !was) this.event({ kind: 'toast', text: '🪐 Gravity is failing! Loose boxes are drifting…' });
    if (!this.zeroG) {
      if (was) for (const it of this.items.values()) { it.vx = 0; it.vz = 0; } // gravity's back: everything settles where it is
      return;
    }
    // drifting things stay on their own floor and off the flights (an item that wandered onto a stair would be drawn hanging
    // in mid-air between floors, and visible from the next floor); they also keep clear of walls so a mover can always reach them
    const blocked = (x, z) => this.level.hitsWall(x, z, 0.55) || inRamp(x, z) || (this.level.floors > 1 && this.level.onStairs(x, z));
    for (const it of this.items.values()) {
      if (it.state !== 'floor') continue;
      it.vx = (it.vx || 0) * 0.98 + (Math.random() - 0.5) * 0.6 * dt; it.vz = (it.vz || 0) * 0.98 + (Math.random() - 0.5) * 0.6 * dt;
      const nx = it.x + it.vx, nz = it.z + it.vz, fl = this.level.floorOf(it.z);
      if (!blocked(nx, it.z) && this.level.floorOf(it.z) === fl) it.x = nx; else it.vx = -it.vx;
      if (!blocked(it.x, nz) && this.level.floorOf(nz) === fl) it.z = nz; else it.vz = -it.vz;
    }
  }

  /**
   * Runaway Pup twist: the ambient cat is a dog that, every ~25 s, dashes at the nearest mover who is carrying something
   * (within range, in reach of the ground floor) and bumps them: they drop it. Humans and AI movers are treated alike, and
   * there is no randomness in who it picks (nearest, ties by id), so it can be tested.
   */
  updatePup(dt) {
    const P = this.pup;
    P.t += dt;
    if (P.dash) {
      const p = this.players.get(P.dash.target), it = p?.carry ? this.items.get(p.carry) : null;
      P.dash.t += dt;
      if (!p || !this.isActive(p) || !it || p.loadMode || P.dash.t > PUP.maxDash) { P.dash = null; P.cd = PUP.retry; return; }
      const dx = p.x - this.cat.x, dz = p.z - this.cat.z, d = Math.hypot(dx, dz);
      if (d <= PUP.bump) {
        P.dash = null; P.cd = PUP.every;
        const what = ITEM_TYPES[it.type].label.toLowerCase();
        this.releaseCarry(p);
        this.event({ kind: 'emote', id: p.id, e: '🐕' });
        this.event({ kind: 'toast', text: `🐕 The pup bumped ${p.name} and the ${what} hit the floor! Pick it back up.` });
        return;
      }
      const st = Math.min(d, PUP.speed * dt), nx = this.cat.x + dx / d * st, nz = this.cat.z + dz / d * st;
      if (!this.level.hitsWall(nx, this.cat.z, 0.25)) this.cat.x = nx;
      if (!this.level.hitsWall(this.cat.x, nz, 0.25)) this.cat.z = nz;
      this.cat.face = Math.atan2(dx, dz);
      return;
    }
    if ((P.cd -= dt) > 0) return;
    let best = null, bd = PUP.range;
    for (const p of this.activePlayers()) {
      if (!p.carry || p.loadMode || p.duel || p.task) continue;
      const d = Math.hypot(p.x - this.cat.x, p.z - this.cat.z);
      if (d < bd || (d === bd && best && p.id < best.id)) { bd = d; best = p; }
    }
    if (!best) { P.cd = PUP.retry; return; }
    P.dash = { target: best.id, t: 0 };
    this.event({ kind: 'toast', text: `🐕 The pup spotted ${best.name}'s load and is charging!` });
  }

  // ---------- training ----------
  updateTutorial() {
    const T = this.tutorial;
    const human = [...this.players.values()].find(p => !p.bot);
    if (!human) return;
    const it = (type) => [...this.items.values()].find(i => i.type === type);
    // short lines; {ACT} {ROT} {HELP} become the right button for each device on the client
    const steps = [
      { text: 'Walk to the box. Tap {ACT} to pick it up.', target: 'standard', done: () => human.carry === it('standard').id || it('standard').state === 'loaded' },
      { text: 'Follow the arrow to the truck. Move to aim, then tap {ACT} to drop it in.', target: 'ramp', done: () => it('standard').state === 'loaded' },
      { text: 'Heavy box next. Heavy goes on the bottom.', target: 'heavy', done: () => it('heavy').state === 'loaded' },
      { text: 'Fragile box next. Put it on top of a box.', target: 'fragile', done: () => it('fragile').state === 'loaded' },
      { text: 'Grab the couch. Tap {HELP} to call the Coach.', target: 'couch', done: () => it('couch').carriers.length === 2 || it('couch').state === 'loaded' },
      { text: 'Carry the couch to the truck together.', target: 'couch', done: () => it('couch').state === 'loaded' },
    ];
    let step = Math.max(0, T.step);
    while (step < steps.length && steps[step].done()) step++;
    // point at the item, or at the truck once you're holding it
    if (step < steps.length) {
      const tt = steps[step].target, item = tt && tt !== 'ramp' ? it(tt) : null;
      T.target = tt === 'ramp' || (item && (item.carriers.includes(human.id))) ? 'ramp' : item ? item.id : null;
    }
    if (step !== T.step) {
      T.step = step;
      if (step >= steps.length) return this.completeTutorial();
      T.text = steps[step].text; T.targetType = steps[step].target; T.total = steps.length;
      this.event({ kind: 'tutorial', step, total: steps.length, text: T.text });
    }
  }

  completeTutorial() {
    const tutorial = this.tutorial;
    tutorial.completed = true;
    this.event({ kind: 'tutorial', step: tutorial.total, total: tutorial.total, done: true });
    this.endRound('Training complete! You’re ready for a real move.');
  }

  /** Soft push so movers never stand inside each other (names stay readable). */
  separate() {
    const ps = [...this.players.values()].filter(p => !p.out && !p.downed && !p.spectator && !p.loadMode && !(p.carry && this.items.get(p.carry)?.carriers.length > 1));
    const MIN = 0.85;
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], b = ps[j];
      let dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      if (d >= MIN) continue;
      if (d < 1e-3) { dx = 1; dz = 0; d = 1; }
      const push = Math.min((MIN - d) / 2, SEP_STEP), ux = dx / d * push, uz = dz / d * push;
      if (!this.level.hitsWall(a.x - ux, a.z - uz, R)) { a.x -= ux; a.z -= uz; }
      if (!this.level.hitsWall(b.x + ux, b.z + uz, R)) { b.x += ux; b.z += uz; }
    }
  }

  moveCat(dt) {
    if (this.pup?.dash) return; // the pup is busy chasing
    const [tx, tz] = this.level.cat[this.cat.wp];
    const dx = tx - this.cat.x, dz = tz - this.cat.z, d = Math.hypot(dx, dz);
    if (d < 0.3) { this.cat.wp = Math.floor(Math.random() * this.level.cat.length); return; }
    const sp = 1.4 * dt;
    const nx = this.cat.x + dx / d * sp, nz = this.cat.z + dz / d * sp;
    if (this.level.hitsWall(nx, nz, 0.25)) { this.cat.wp = (this.cat.wp + 1) % this.level.cat.length; return; }
    this.cat.x = nx; this.cat.z = nz; this.cat.face = Math.atan2(dx, dz);
  }

  freeMove(p, dt, mult) {
    const { mx, mz } = p.in;
    if (Math.abs(mx) + Math.abs(mz) < 0.05) return;
    const sp = SPEED * mult * dt;
    const nx = p.x + mx * sp, nz = p.z + mz * sp;
    if (!this.level.hitsWall(nx, p.z, R)) p.x = nx;
    if (!this.level.hitsWall(p.x, nz, R)) p.z = nz;
    p.face = Math.atan2(mx, mz);
  }

  updatePlayer(p, dt) {
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.dashT = Math.max(0, p.dashT - dt);
    if (p.downed) return; // downed teammate stays in place until revived
    if (!this.isActive(p)) { this.freeMove(p, dt, 1.2); return; } // ghosts float around

    const item = p.carry ? this.items.get(p.carry) : null;
    const team = item && item.carriers.length > 1;

    if (p.loadMode) return this.updateLoadMode(p, item, dt);

    if (p.pending.dashN && p.dashCd <= 0 && !(p.injuredT > 0)) { p.dashT = 0.6; p.dashCd = 5; this.event({ kind: 'emote', id: p.id, e: '🚀' }); }
    if (p.injuredT > 0) p.dashT = 0; // hurt: no sprinting

    if (!team) {
      let mult = p.dashT > 0 ? 2 : 1;
      if (item) {
        const t = ITEM_TYPES[item.type];
        if (this.needsTwo(item.type)) mult *= this.activePlayers().length === 1 ? 0.4 : 0; // solo-lift only when alone; else wait for a buddy
        else if (t.teamCarry) mult *= 0.85; // Zero-G: weightless furniture, one mover is plenty
        else if (t.heavy) mult *= 0.6;
        if (this.twist === 'rain') mult *= RAIN.carryMult; // slippery hands
      }
      if (p.task) mult = 0; // working on furniture
      if (p.duel) mult = 0; // in a tap battle
      if (p.ghost) mult *= 0.5; // sabotage: a wrongly voted-out mover keeps working as a ghost, at half speed
      if (p.injuredT > 0) mult *= ENERGY.injuryMult;
      const dly = this.dollyOf(p);
      if (dly) mult *= dly.stack.some(id => ITEM_TYPES[this.items.get(id)?.type]?.heavy) ? 0.7 : 0.85;
      const fd = this.flatOf(p);
      if (fd) mult *= fd.piece ? 0.8 : 0.95;
      if (this.twist === 'rain' && (dly || fd)) mult *= RAIN.carryMult; // wet wheels too
      const ox = p.x, oz = p.z, of = p.face;
      if (fd && fd.piece && (p.pending.rotN || p.pending.flipN)) { p.pending.rotN = 0; p.pending.flipN = 0; this.turnFlatLoad(p, fd); } // long-ways ⇄ sideways
      if (fd) this.moveFlat(p, fd, dt, mult); // the dolly (and the piece on it) can't go through walls: it swings and slides instead
      else this.freeMove(p, dt, mult);
      if (fd && this.level.floors > 1 && (this.level.onStairs(p.x, p.z) || this.level.onStairs(fd.x, fd.z) || this.level.onStairs(p.x + Math.sin(p.face) * this.flatReach(fd), p.z + Math.cos(p.face) * this.flatReach(fd)))) {
        // the four-wheel furniture dolly stays downstairs (the two-wheel dolly tips back and bumps up the steps)
        p.x = ox; p.z = oz; p.face = of;
        if (!p.bot && (this.elapsed - (p.stairHintAt || -99)) > 6) { p.stairHintAt = this.elapsed; this.tell(p, 'The furniture dolly stays downstairs. Carry the piece up or down the stairs, or use the two-wheel dolly for boxes.'); }
      }
      if (item) { item.x = p.x + Math.sin(p.face) * 0.2; item.z = p.z + Math.cos(p.face) * 0.2; }
      if (dly) { dly.x = p.x + Math.sin(p.face) * 0.9; dly.z = p.z + Math.cos(p.face) * 0.9; this.syncDollyStack(dly); }
      if (fd) { const off = this.flatReach(fd); fd.x = p.x + Math.sin(p.face) * off; fd.z = p.z + Math.cos(p.face) * off; fd.face = p.face; this.syncFlatPiece(fd); }
      if (fd) this.flatWobble(p, fd, dt, ox, oz, of);
    }

    // pushing a loaded dolly onto the ramp: boxes come off top first, one at a time
    if (p.rampLock && !inRamp(p.x, p.z) && !(item && inRamp(item.x, item.z)) && !(this.flatOf(p) && inRamp(this.flatOf(p).x, this.flatOf(p).z))) p.rampLock = false;
    const fd2 = this.flatOf(p);
    const fdAtTruck = fd2 && !p.rampLock && (inRamp(p.x, p.z) || inRamp(fd2.x, fd2.z)); // a long piece goes in first: its deck on the ramp will do
    if (fd2?.piece && !item && fdAtTruck) { // furniture dolly at the truck: you place the piece yourself
      const piece = this.items.get(fd2.piece);
      fd2.piece = null; fd2.state = 'parked';
      piece.state = 'carried'; piece.carriers = [p.id]; piece.flatId = null; piece.x = p.x; piece.z = p.z;
      p.carry = piece.id; p.loadMode = true; p.flatFeeding = fd2.id; p.cursor = bestSpot(this.aimGrid(), piece.type); p.cursorCd = 0.35;
      this.takeRampSlot(p);
      this.tell(p, `Furniture dolly: place the ${ITEM_TYPES[piece.type].label.toLowerCase()} yourself. Aim · ACTION drop · BACK puts it back on the dolly.`);
      return;
    }
    if (fd2?.stack?.length && !item && fdAtTruck) { // furniture dolly of boxes: one at a time, like the two-wheel one
      p.tripPlaced = 0; p.feedFrom = 'flat';
      this.feedFromDolly(p);
      p.cursorCd = 0.35;
      this.takeRampSlot(p);
      return;
    }
    const dly2 = this.dollyOf(p);
    if (dly2 && !item && dly2.stack.length && inRamp(p.x, p.z) && !p.rampLock) {
      p.tripPlaced = 0; p.feedFrom = 'dolly';
      this.feedFromDolly(p);
      p.cursorCd = 0.35;
      this.takeRampSlot(p);
      const pc = p.carry && this.items.get(p.carry);
      if (pc && !BOX_TYPES.includes(pc.type)) this.tell(p, `Dolly at the truck: place the ${ITEM_TYPES[pc.type].label.toLowerCase()} yourself. Aim and drop it.`);
      else this.tell(p, `Unloading the dolly: ${dly2.stack.length + 1} box${dly2.stack.length ? 'es' : ''}, top first. Aim and drop each one.`);
      return;
    }

    // empty-handed on the ramp: hold ACTION to start pulling items back out (Full load only)
    if (!item && this.allowsUnload() && inRamp(p.x, p.z) && p.in.hold && this.grid.items.size) {
      p.unloadT = (p.unloadT || 0) + dt;
      if (p.unloadT > 0.6) {
        p.unloadT = 0; p.loadMode = true; p.unloading = true; p.cursor = { gx: 1, gz: 1, rot: 0 }; p.cursorCd = 0.35;
        this.takeRampSlot(p);
        this.tell(p, 'Repacking: aim at a stack, ACTION picks up the top piece to move it (BACK with it takes it off), BACK to leave');
      }
      return;
    } else p.unloadT = 0;

    // carrying into the ramp → load mode (leader only for team carries)
    if (item && item.carriers[0] === p.id && inRamp(item.x, item.z) && !p.rampLock && !ITEM_TYPES[item.type].tool) { // (a flat box isn't cargo)
      p.loadMode = true; p.unloading = false;
      p.cursor = bestSpot(this.aimGrid(), item.type); // start on a spot that follows the packing rules (new movers follow the outline)
      this.takeRampSlot(p);
      p.cursorCd = 0.35; // grace so held movement doesn't jerk the cursor on entry
      this.tell(p, 'In the truck: aim, then place it. Turn the piece if it doesn’t fit. Back leaves the truck.');
      return;
    }

    if (p.pending.tapN) { p.pending.tapN = 0; this.onTap(p, item); } // consume: one tap = one action
  }

  onTap(p, item) {
    if (this.sab?.onTap(p, item)) return;
    if (item) { // put it on a parked dolly with room, else set it down on the floor
      if (this.putOnDolly(p, item)) return;
      this.releaseCarry(p);
      return;
    }
    if (p.dolly) return this.dollyTap(p);
    if (p.flatDolly) return this.flatTap(p);
    // an AI mover says what it walked to; use that if it's in reach, else the nearest thing (people)
    const want = p.tapWant ? this.items.get(p.tapWant) : null;
    p.tapWant = null;
    const wantOk = want && (want.state === 'floor' || (want.state === 'carried' && this.needsTwo(want.type) && want.carriers.length === 1 && !want.carriers.includes(p.id))
      || (this.holderOf(want) && this.holderOf(want) !== p)) // (an AI mover going after a box someone carries: a tap battle, below)
      && dist(p, want) - Math.max(ITEM_TYPES[want.type].w, ITEM_TYPES[want.type].d) * 0.35 < REACH + 0.3;
    const target = wantOk ? want : this.nearestItem(p);
    if (!target) return;
    const t = ITEM_TYPES[target.type];
    if (this.holderOf(target)) return this.startDuel(p, target); // someone else has it: fight for it
    if (target.type === 'flatdolly') {
      target.state = 'pushed'; target.pusher = p.id; p.flatDolly = target.id; target.blockedT = 0;
      if (Math.hypot(target.x - p.x, target.z - p.z) > 0.2) p.face = Math.atan2(target.x - p.x, target.z - p.z); // take hold facing it: it barely moves
      this.event({ kind: 'emote', id: p.id, e: '🛞' });
      this.tell(p, target.piece ? 'Furniture dolly. Push it to the truck.' : 'Furniture dolly! Tap next to a couch, bed, desk or table to load it (take desks and tables apart first). One piece, moved by you alone.');
      return;
    }
    if (target.type === 'dolly') {
      target.state = 'pushed'; target.pusher = p.id; p.dolly = target.id;
      this.event({ kind: 'emote', id: p.id, e: '🛒' });
      this.tell(p, 'Dolly! Tap next to boxes to stack up to 3. Push it to the truck to unload them.');
      return;
    }
    if (this.workedOn(target, p)) return this.tell(p, `Someone is ${target.task?.kind === 'wrap' ? 'wrapping' : 'taking apart'} that: wait until they’re done.`);
    if (target.assembled) return this.tell(p, `Hold ACTION to disassemble the ${t.label.toLowerCase()} first`);
    if (ROLE_TUNE.autoWrap && p.role === 'wrapper' && t.needsWrap && !target.wrapped) { target.wrapped = true; target.wrapBy = [p.id]; p.score += RULES.HELPER_BONUS; p.wraps = (p.wraps || 0) + 1; } // Wrapper: auto wrap
    if (this.needsTwo(target.type)) {
      if (target.state === 'carried') {
        if (target.carriers.length >= 2) return this.startDuel(p, target);
        if (this.players.get(target.carriers[0])?.loadMode) return; // already being placed in the truck
        target.carriers.push(p.id); p.carry = target.id; p.helps = (p.helps || 0) + 1;
        this.event({ kind: 'emote', id: p.id, e: '💪' });
        this.event({ kind: 'toast', text: `Team lift! ${target.carriers.map(id => this.players.get(id)?.name).join(' + ')} carry the ${t.label.toLowerCase()}` });
        return;
      }
      const solo = this.activePlayers().length === 1;
      target.state = 'carried'; target.carriers = [p.id]; p.carry = target.id;
      if (!solo) this.tell(p, `This ${t.label.toLowerCase()} is a two-mover lift — get a crewmate to grab the other end!`);
      return;
    }
    target.state = 'carried'; target.carriers = [p.id]; p.carry = target.id;
    this.event({ kind: 'emote', id: p.id, e: t.fragile ? '🥚' : t.heavy ? '😤' : '📦' });
  }

  /** is another mover wrapping or taking this apart right now? Then nobody takes it. */
  workedOn(it, p) { return !!it.task && !!it.helpers?.some(id => id !== p.id); }

  nearestItem(p) {
    let best = null, bd = REACH;
    for (const it of this.items.values()) {
      const grab = !p.bot && this.holderOf(it) && this.holderOf(it) !== p && !p.carry && !(this.teamN && this.holderOf(it).team === p.team); // a box someone carries / a dolly someone pushes
      if ((it.type === 'dolly' || it.type === 'flatdolly') && (p.bot || it.state !== 'floor') && !grab) continue; // AI movers leave the dollies alone
      const stealable = grab || (it.state === 'carried' && this.needsTwo(it.type) && it.carriers.length === 2 && !p.carry && !it.carriers.includes(p.id));
      if (it.state !== 'floor' && !(it.state === 'carried' && this.needsTwo(it.type) && it.carriers.length === 1) && !stealable) continue;
      const t = ITEM_TYPES[it.type], len = Math.max(t.w, t.d);
      const d = dist(p, it) - (len > 1 ? len * 0.35 : 0);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }

  /** who you'd have to beat to take this: the one mover carrying a box (or one-mover piece), or whoever pushes a dolly.
   *  (A two-mover lift is fought over end by end: see startDuel.) */
  holderOf(it) {
    if ((it.type === 'dolly' || it.type === 'flatdolly') && it.state === 'pushed') return this.players.get(it.pusher) || null;
    if (ITEM_TYPES[it.type].tool) return null; // props (a flat box) aren't worth a fight
    if (it.state === 'carried' && it.carriers.length === 1 && !this.needsTwo(it.type)) return this.players.get(it.carriers[0]) || null;
    return null;
  }
  /** does this mover still have it (carrying it, or pushing the dolly)? */
  stillHolds(it, who) {
    if (!it || !who) return false;
    if (it.type === 'dolly' || it.type === 'flatdolly') return it.state === 'pushed' && it.pusher === who.id;
    return it.state === 'carried' && it.carriers.includes(who.id);
  }

  // ---------- tap battles: steal an end of a two-mover lift, a box someone carries, or a dolly someone pushes ----------
  startDuel(p, item) {
    this.duels ||= new Map();
    if (this.duels.has(item.id) || p.duel || p.carry || p.dolly || p.flatDolly || !this.isActive(p)) return;
    const one = this.holderOf(item);
    const holders = one ? [one] : item.carriers.map(id => this.players.get(id)).filter(Boolean);
    if (holders.some(h => h.loadMode || h.duel || h === p)) return; // already at the truck, or busy
    if (this.teamN && holders.every(h => h.team === p.team)) return this.tell(p, 'That’s your teammate! Steal from the other team.');
    if (one && one.carry && one.carry !== item.id) return; // pushing a dolly but also holding a box (unloading it)
    const victim = holders.filter(h => !this.teamN || h.team !== p.team).sort((a, b) => dist(p, a) - dist(p, b))[0]; // never your own teammate
    if (!victim) return;
    const since = (this.elapsed || 0) - (p.stoleFrom?.[victim.id] ?? -99);
    if (since < STEAL_COOLDOWN) return this.tell(p, `🕒 You just tried that on ${victim.name}. Give it ${Math.ceil(STEAL_COOLDOWN - since)} s.`);
    const d = { item: item.id, a: p.id, b: victim.id, t: DUEL_SECONDS, ca: 0, cb: 0, tok: { [p.id]: DUEL_TAP_BURST, [victim.id]: DUEL_TAP_BURST } };
    this.duels.set(item.id, d);
    p.duel = item.id; victim.duel = item.id;
    const label = ITEM_TYPES[item.type].label.toLowerCase();
    this.event({ kind: 'duel', item: item.id, a: p.id, b: victim.id });
    const what = item.type === 'dolly' || item.type === 'flatdolly' ? `${victim.name}'s ${label}` : one ? `the ${label} ${victim.name} is carrying` : `${victim.name}'s end of the ${label}`;
    this.event({ kind: 'toast', text: `⚔️ ${p.name} is trying to steal ${what}! TAP TAP TAP!`, cls: 'help' });
  }
  duelTap(p) {
    if (!p?.duel) return;
    const d = this.duels?.get(p.duel);
    if (!d) return;
    if ((d.tok[p.id] ?? 0) < 1) return; // over the allowance: an autoclicker
    d.tok[p.id] -= 1;
    this.duelPoint(d, p);
  }
  /** one tap: worth as much as you have energy left (a worn-out mover barely moves the bar), and it tires you */
  duelPoint(d, p) {
    const e = p.energy ?? 1, w = Math.max(0.15, e);
    if (p.id === d.a) d.ca += w; else if (p.id === d.b) d.cb += w;
    p.energy = Math.max(0, e - DUEL_TAP_COST);
  }
  updateDuels(dt) {
    if (!this.duels?.size) return;
    for (const [id, d] of this.duels) {
      const a = this.players.get(d.a), b = this.players.get(d.b), item = this.items.get(id);
      for (const k of [d.a, d.b]) d.tok[k] = Math.min(DUEL_TAP_BURST, (d.tok[k] ?? 0) + dt * DUEL_TAP_RATE);
      for (const who of [a, b]) { // AI movers mash too, at a human pace set by difficulty (see Bot.duelTaps)
        const bot = who && this.bots.get(who.id);
        if (!bot) continue;
        for (let n = bot.duelTaps(d, dt, DUEL_SECONDS - d.t, DUEL_SECONDS); n > 0; n--) this.duelPoint(d, who);
      }
      d.t -= dt;
      const held = this.stillHolds(item, b);
      const over = d.t <= 0 || !a || !this.isActive(a) || !item || !held;
      if (!over) continue;
      this.duels.delete(id);
      if (a) a.duel = null; if (b) b.duel = null;
      if (a && b) (a.stoleFrom ||= {})[b.id] = this.elapsed || 0; // the 5 s cooldown against this person starts now
      const label = item ? ITEM_TYPES[item.type].label.toLowerCase() : '';
      if (!a || !item || !held) { this.event({ kind: 'duelEnd', item: id, a: d.a, b: d.b, ca: d.ca, cb: d.cb }); continue; } // it got dropped or loaded mid-fight: nothing to win
      const free = !a.carry && !a.dolly && !a.flatDolly && this.isActive(a);
      if ((d.ca > d.cb || !this.isActive(b)) && free) {
        const dollyKind = item.type === 'dolly' ? 'dolly' : item.type === 'flatdolly' ? 'flatDolly' : null;
        if (dollyKind) { // the dolly and everything on it change hands
          item.pusher = a.id; b[dollyKind] = null; a[dollyKind] = id;
          if (item.type === 'flatdolly') item.wobble = 0;
          this.event({ kind: 'emote', id: a.id, e: item.type === 'dolly' ? '🛒' : '🛞' });
          this.event({ kind: 'toast', text: `⚔️ ${a.name} wins ${Math.round(d.ca)}–${Math.round(d.cb)} and takes ${b.name}'s ${label}${item.stack?.length || item.piece ? ', load and all' : ''}!` });
        } else {
          item.carriers[item.carriers.indexOf(d.b)] = a.id;
          if (b.carry === id) b.carry = null;
          a.carry = id;
          this.event({ kind: 'emote', id: a.id, e: '💪' });
          this.event({ kind: 'toast', text: `⚔️ ${a.name} wins ${Math.round(d.ca)}–${Math.round(d.cb)} and takes ${ITEM_TYPES[item.type].teamCarry ? `${b.name}'s end of the ${label}` : `the ${label} from ${b.name}`}!` });
        }
      } else {
        this.event({ kind: 'toast', text: `🛡️ ${b?.name || 'The carrier'} holds on ${Math.round(d.cb)}–${Math.round(d.ca)}! The ${label} stays put.` });
      }
      this.event({ kind: 'duelEnd', item: id, a: d.a, b: d.b, ca: d.ca, cb: d.cb });
    }
  }

  // ---------- the furniture dolly (flat, four wheels): one two-mover piece, moved solo, single use ----------
  flatOf(p) { return p.flatDolly ? this.items.get(p.flatDolly) : null; }
  /** the rig ahead of the pusher: [length along the push, width across], the deck or the piece on it if that's bigger.
   *  rot: 0 long-ways, 1 sideways (see flatLoadDims) */
  flatDims(fd, rot = fd.rot || 0) {
    const pc = fd.piece && this.items.get(fd.piece);
    const [a, c] = pc ? flatLoadDims(pc.type, rot) : [FLAT_LEN, FLAT_W];
    return [Math.max(a, FLAT_LEN), Math.max(c, FLAT_W)];
  }
  /** how far ahead of the pusher the dolly's centre sits (half the load's length along the push) */
  flatReach(fd, rot) { return 0.55 + this.flatDims(fd, rot)[0] / 2; }
  /** is the whole rig clear of walls with the pusher at (x, z) facing `face`? The load's footprint is covered with 0.42 m
   *  circles (≤ 0.6 m apart, inset so they reach its edges). `loose` (squeezing past a jamb): the footprint may brush 25 cm
   *  into a wall all round and its ends 75 cm (tipped up round a corner); the pusher and the deck itself still may not. */
  flatClear(fd, x, z, face, { rot = fd.rot || 0, loose = false } = {}) {
    const L = this.level;
    if (L.hitsWall(x, z, R)) return false;
    const [A, C] = this.flatDims(fd, rot), off = 0.55 + A / 2, sx = Math.sin(face), sz = Math.cos(face);
    if (L.hitsWall(x + sx * off, z + sz * off, 0.4)) return false; // the deck itself
    const r = loose ? 0.17 : 0.42, ia = Math.max(0, A / 2 - 0.45 - (loose ? 0.5 : 0)), ic = Math.max(0, C / 2 - 0.45);
    const na = Math.ceil(2 * ia / 0.6), nc = Math.ceil(2 * ic / 0.6);
    for (let i = 0; i <= na; i++) {
      const k = off - ia + (na ? 2 * ia * i / na : 0);
      for (let j = 0; j <= nc; j++) {
        const l = -ic + (nc ? 2 * ic * j / nc : 0); // across: (cos f, −sin f) is the push direction turned right
        if (L.hitsWall(x + sx * k + sz * l, z + sz * k - sx * l, r)) return false;
      }
    }
    return true;
  }
  flatBlocked(p, fd) { return !this.flatClear(fd, p.x, p.z, p.face); }
  /** Pushing the furniture dolly. The rig (you, the deck, the piece on it) is one rigid thing: it swings round toward the stick
   *  at FLAT_TURN, pivoting on you or on the deck (whichever has room), then moves as far as it can the way you push:
   *  straight, else sliding along the wall it's against, else edging round a door jamb. Wedged for FLAT_SQUEEZE s, the
   *  piece may brush past a corner (a team lift squeezes through too); you and the deck still never go through a wall, and a
   *  piece turned sideways is still too wide for a hallway. */
  moveFlat(p, fd, dt, mult) {
    const { mx, mz } = p.in, mag = Math.hypot(mx, mz);
    if (mag < 0.05 || mult <= 0) { fd.blockedT = Math.max(0, (fd.blockedT || 0) - dt); return; }
    fd.squeeze = (fd.blockedT || 0) > FLAT_SQUEEZE || !this.flatClear(fd, p.x, p.z, p.face);
    const ok = (x, z, f) => this.flatClear(fd, x, z, f) || (fd.squeeze && this.flatClear(fd, x, z, f, { loose: true }));
    const sp = SPEED * mult * dt, off = this.flatReach(fd);
    // 1. swing round toward the stick
    const want = Math.atan2(mx, mz), diff = Math.atan2(Math.sin(want - p.face), Math.cos(want - p.face));
    if (Math.abs(diff) > 1e-3) {
      const step = Math.sign(diff) * Math.min(Math.abs(diff), FLAT_TURN * dt);
      const cx = p.x + Math.sin(p.face) * off, cz = p.z + Math.cos(p.face) * off;
      for (const k of [1, 0.5, 0.25]) {
        const f = p.face + step * k;
        if (ok(p.x, p.z, f)) { p.face = f; break; } // round you
        const g = p.face + Math.sign(step) * Math.min(Math.abs(step * k), sp / off); // round the deck: you walk round it, no faster than you walk
        const nx = cx - Math.sin(g) * off, nz = cz - Math.cos(g) * off;
        if (ok(nx, nz, g)) { p.x = nx; p.z = nz; p.face = g; break; }
      }
      p.face = Math.atan2(Math.sin(p.face), Math.cos(p.face));
    }
    // 2. move: the clear option that gets furthest the way you push
    const vx = mx / Math.max(1, mag) * sp, vz = mz / Math.max(1, mag) * sp, ux = Math.sin(p.face), uz = Math.cos(p.face);
    const al = vx * ux + vz * uz, ac = vx * uz - vz * ux; // along the rig, across it (to the right)
    const cands = [[vx, vz], [ux * al, uz * al], [uz * ac, -ux * ac], [vx, 0], [0, vz]];
    if (al > 0.85 * Math.hypot(vx, vz)) for (const s of [1, -1]) cands.push([vx + uz * s * 0.6 * sp, vz - ux * s * 0.6 * sp]); // round a jamb
    let best = null, bestGain = 1e-6;
    for (const [dx, dz] of cands) {
      const gain = dx * vx + dz * vz;
      if (gain > bestGain + 1e-9 && ok(p.x + dx, p.z + dz, p.face)) { best = [dx, dz]; bestGain = gain; }
    }
    const v2 = vx * vx + vz * vz;
    if (!best && al > 0.5 * Math.sqrt(v2)) { // nosed into a jamb or a wall end: shuffle sideways toward the nearer gap it fits through
      outer: for (const dd of [0.15, 0.3, 0.5, 0.75, 1.0]) for (const s of [1, -1]) {
        if (!ok(p.x + uz * s * dd + ux * sp, p.z - ux * s * dd + uz * sp, p.face)) continue;
        const m = Math.min(dd, 0.7 * sp) * s;
        if (ok(p.x + uz * m, p.z - ux * m, p.face)) { p.x += uz * m; p.z -= ux * m; }
        break outer;
      }
    }
    if (best) { p.x += best[0]; p.z += best[1]; }
    if (!best || bestGain < 0.3 * v2) fd.blockedT = (fd.blockedT || 0) + dt; else fd.blockedT = Math.max(0, (fd.blockedT || 0) - dt * 2);
  }
  /** rotate key while pushing: the piece goes long-ways ⇄ sideways on the deck, if there's room to turn it here */
  turnFlatLoad(p, fd) {
    const pc = this.items.get(fd.piece), label = ITEM_TYPES[pc?.type]?.label;
    if (!pc) return;
    if (!flatTurns(pc.type)) return this.refuse(p, `The ${label.toLowerCase()} is the same either way round on the dolly.`);
    const nr = fd.rot ? 0 : 1;
    if (!this.flatClear(fd, p.x, p.z, p.face, { rot: nr })) return this.refuse(p, `No room to turn the ${label.toLowerCase()} here. Find some open floor.`);
    fd.rot = nr; fd.blockedT = 0;
    this.event({ kind: 'emote', id: p.id, e: '↻' });
    this.tell(p, nr ? `↻ ${label} sideways: it overhangs both sides, so it won't fit through doors or hallways.` : `↻ ${label} long-ways: lined up with the push, the way through doors and hallways.`, true);
  }
  /** a clear "no" to what this mover just tried: a toast (always shown), and a small shake on their screen */
  refuse(p, text) {
    const c = this.clients.find(c => c.sessionId === p.id);
    c?.send('evt', { kind: 'toast', text, private: true, again: true, refuse: true });
    return false;
  }
  syncFlatPiece(fd) { const pc = fd.piece && this.items.get(fd.piece); if (pc) { pc.x = fd.x; pc.z = fd.z; } for (const id of fd.stack || []) { const b = this.items.get(id); if (b) { b.x = fd.x; b.z = fd.z; } } }
  flatTap(p) {
    const d = this.flatOf(p);
    d.stack ||= [];
    if (!d.piece) {
      // the nearest thing it can take: a box (up to four, 2x2) or, while it's empty, one piece of furniture
      let best = null, bd = REACH + 0.6;
      for (const it of this.items.values()) {
        if (it.state !== 'floor' || this.workedOn(it, p)) continue;
        const t = ITEM_TYPES[it.type], box = BOX_TYPES.includes(it.type);
        if (!box && (!t.furniture || t.tool || d.stack.length)) continue;
        const dd = dist(p, it) - (box ? 0 : Math.max(t.w, t.d) * 0.35);
        if (dd < bd) { bd = dd; best = it; }
      }
      if (best && BOX_TYPES.includes(best.type)) {
        if (d.stack.length >= FLAT_MAX_BOXES) return this.tell(p, `The furniture dolly is full (${FLAT_MAX_BOXES} boxes). Push it to the truck, and easy on the corners.`);
        best.state = 'flat'; best.flatId = d.id; best.carriers = []; d.stack.push(best.id); this.syncFlatPiece(d);
        this.event({ kind: 'emote', id: p.id, e: '📦' });
        if (d.stack.length === FLAT_MAX_BOXES) this.tell(p, 'Fully loaded: too fast for too long, or a sharp turn, and a box slides off. Fragile ones break; standard after two falls, heavy after three.');
        return;
      }
      if (best?.assembled) return this.tell(p, `Hold ACTION to take the ${ITEM_TYPES[best.type].label.toLowerCase()} apart first, then load it on the dolly.`);
      if (best) {
        best.state = 'flat'; best.flatId = d.id; best.carriers = []; d.piece = best.id; d.rot = 0; d.blockedT = 0; this.syncFlatPiece(d);
        this.event({ kind: 'emote', id: p.id, e: '🛞' });
        this.tell(p, `${ITEM_TYPES[best.type].label} on the furniture dolly. Push it to the truck!${flatTurns(best.type) ? ' ROTATE turns it long-ways or sideways.' : ''}`);
        return;
      }
      // boxes on it and you went for a piece of furniture: a piece rides alone
      if (d.stack.length && this.loadableNear(p, d, (t, it) => t.furniture && !t.tool && !(t.needsDisassemble && it.assembled)) && !this.refuseAgain(p))
        return this.refuse(p, 'A piece of furniture rides the dolly on its own: unload the boxes first. Tap again to set the dolly down.');
    } else if (this.loadableNear(p, d, (t, it) => BOX_TYPES.includes(it.type) || (t.furniture && !t.tool)) && !this.refuseAgain(p)) {
      // a piece of furniture on it: nothing else goes on (no boxes on top or beside it)
      return this.refuse(p, `The ${ITEM_TYPES[this.items.get(d.piece)?.type]?.label.toLowerCase() || 'piece'} rides the dolly on its own: no boxes or other pieces with it. Tap again to set the dolly down.`);
    }
    this.dropFlat(p); // nothing to load (or already loaded): set it down where you are
  }
  /** something on the floor within reach of you (or the dolly's nose) that passes `pred(type, item)` */
  loadableNear(p, d, pred) {
    for (const it of this.items.values()) {
      if (it.state !== 'floor' || it === d || this.workedOn(it, p)) continue;
      const t = ITEM_TYPES[it.type];
      if (!pred(t, it)) continue;
      const box = BOX_TYPES.includes(it.type);
      if (Math.min(dist(p, it), dist(d, it)) - (box ? 0 : Math.max(t.w, t.d) * 0.35) < REACH) return true;
    }
    return false;
  }
  /** a refused tap, tapped again within 3 s: do the plain thing (set the dolly down) instead of refusing twice */
  refuseAgain(p) {
    const again = (this.elapsed || 0) - (p.refusedAt ?? -99) < 3;
    p.refusedAt = again ? -99 : (this.elapsed || 0);
    return again || !!p.bot; // AI movers just set it down
  }
  /** A full load (4 boxes) wobbles when pushed flat out for too long or swung round a corner; at the limit the top box
   *  slides off. Easing off settles it. Fragile boxes break on the first fall, standard on the second, heavy on the third. */
  flatWobble(p, fd, dt, ox, oz, of) {
    const loaded = (fd.stack?.length || 0) >= FLAT_MAX_BOXES || (this.sab && fd.piece) || (fd.loose && (fd.stack?.length || fd.piece)); // sabotage: a piece can slide off; a loose wheel shakes any load
    if (!loaded) { fd.wobble = Math.max(0, (fd.wobble || 0) - dt * 0.5); return; }
    const moved = Math.hypot(p.x - ox, p.z - oz) / Math.max(dt, 1e-3);
    let turn = Math.abs(p.face - of); if (turn > Math.PI) turn = 2 * Math.PI - turn;
    const turnRate = turn / Math.max(dt, 1e-3), push = Math.hypot(p.in.mx, p.in.mz);
    let w = fd.wobble || 0;
    const lf = fd.loose ? 3 : 1;                                                             // a loosened wheel: 3× the wobble
    if (moved > 0.4 && (push > 0.85 || p.dashT > 0)) w += dt * (p.dashT > 0 ? 0.7 : 0.3) * lf; // flat out: ~3 s, dashing much sooner
    if (moved > 0.4 && turnRate > 4) w += turn * 0.22 * lf;                                 // a sharp swing round a corner
    if (moved <= 0.4 || (push < 0.6 && turnRate < 2)) w -= dt * 0.35;                       // taking it steady settles it
    fd.wobble = Math.max(0, w);
    if (fd.wobble >= 1) { fd.wobble = 0.5; if (this.sab && fd.piece) this.sab.pieceFalls(p, fd); else this.spillFromFlat(p, fd); }
  }
  spillFromFlat(p, fd) {
    const id = fd.stack.pop(), box = id && this.items.get(id);
    if (!box) return;
    const side = Math.random() < 0.5 ? -1 : 1, sx = Math.cos(p.face) * side, sz = -Math.sin(p.face) * side;
    let x = fd.x + sx * 1.0, z = fd.z + sz * 1.0;
    if (this.level.hitsWall(x, z, 0.45)) { x = fd.x - sx * 1.0; z = fd.z - sz * 1.0; }
    if (this.level.hitsWall(x, z, 0.45)) { x = p.x; z = p.z; }
    Object.assign(box, { state: 'floor', flatId: null, x: +x.toFixed(2), z: +z.toFixed(2) });
    box.falls = (box.falls || 0) + 1;
    const limit = { fragile: 1, standard: 2, heavy: 3 }[box.type] || 2, label = ITEM_TYPES[box.type].label.toLowerCase();
    if (box.falls >= limit) {
      p.score -= ITEM_TYPES[box.type].pts;
      box.state = 'broken';
      this.recordBreak(box, [p.id], 'fell off the furniture dolly');
      this.respawn(box);
      return;
    }
    this.event({ kind: 'emote', id: p.id, e: '😬' });
    this.tell(p, `A ${label} slid off the dolly! ${limit - box.falls === 1 ? 'One more fall and it breaks.' : `${limit - box.falls} more falls and it breaks.`}`);
  }
  dropFlat(p) {
    const d = this.flatOf(p);
    p.flatDolly = null;
    if (!d) return;
    d.state = 'floor'; d.pusher = null;
    if (this.level.hitsWall(d.x, d.z, 0.5) || inRamp(d.x, d.z)) { d.x = p.x - 1.3; d.z = p.z; }
    this.syncFlatPiece(d);
  }
  flatBack(p, item) {
    const d = this.items.get(p.flatFeeding);
    p.flatFeeding = null; p.carry = null; p.loadMode = false; p.rampLock = true; p.slotTo = null;
    if (!d || !item) return;
    item.state = 'flat'; item.flatId = d.id; item.carriers = []; d.piece = item.id;
    d.state = 'pushed'; d.pusher = p.id; p.flatDolly = d.id; this.syncFlatPiece(d);
  }
  /** the piece is in the truck: the furniture dolly is spent and turns up elsewhere in 5 s */
  finishFlat(p) {
    const d = this.items.get(p.flatFeeding);
    p.flatFeeding = null; p.flatDolly = null;
    if (!d) return;
    Object.assign(d, { state: 'gone', pusher: null, piece: null, rot: 0, blockedT: 0, respawnAt: (this.elapsed || 0) + 5 });
    this.event({ kind: 'toast', text: '🛞 Furniture dolly used up. Another one turns up in the house in 5 s.' });
  }
  updateFlatDolly() {
    const d = this.items.get('flatdolly');
    if (d?.state !== 'gone' || (this.elapsed || 0) < d.respawnAt) return;
    const spot = freeSpot(this.level, [...this.items.values()].filter(i => i.state === 'floor').map(i => ({ x: i.x, z: i.z })), Math.random, 0);
    Object.assign(d, { state: 'floor', x: spot.x, z: spot.z });
    this.event({ kind: 'toast', text: `🛞 A furniture dolly is waiting in the ${this.level.roomAt(spot.x, spot.z)}.` });
  }

  // ---------- the dolly ----------
  dollyOf(p) { return p.dolly ? this.items.get(p.dolly) : null; }
  /** the piece of furniture riding a dolly (either kind), or null: boxes only, or empty */
  dollyPiece(d) {
    if (!d) return null;
    if (d.type === 'flatdolly') return d.piece ? this.items.get(d.piece) || null : null;
    for (const id of d.stack || []) { const it = this.items.get(id); if (it && !BOX_TYPES.includes(it.type)) return it; }
    return null;
  }

  dollyTap(p) {
    const d = this.dollyOf(p);
    const piece = this.dollyPiece(d);
    if (piece) { // a dresser (or the like) rides the hand truck on its own: nothing goes on with it
      if (this.loadableNear(p, d, (t, it) => BOX_TYPES.includes(it.type) || handTruckPiece(it.type)) && !this.refuseAgain(p))
        return this.refuse(p, `The ${ITEM_TYPES[piece.type].label.toLowerCase()} rides the dolly on its own: no boxes with it. Tap again to set the dolly down.`);
      return this.dropDolly(p);
    }
    let box = null, bd = REACH;
    for (const it of this.items.values()) {
      if (it.state !== 'floor' || !BOX_TYPES.includes(it.type)) continue;
      const dd = Math.min(dist(p, it), dist(d, it)); if (dd < bd) { bd = dd; box = it; } // within reach of you or of the dolly's nose
    }
    // an empty hand truck takes one upright piece (a dresser, a bookshelf, an armchair) if that's what you went for
    let pc = null, pd = REACH + 0.2;
    for (const it of this.items.values()) {
      if (it.state !== 'floor' || !handTruckPiece(it.type) || this.workedOn(it, p)) continue;
      const dd = Math.min(dist(p, it), dist(d, it)) - 0.35; if (dd < pd) { pd = dd; pc = it; }
    }
    if (pc && (!box || pd < bd)) {
      if (d.stack.length) {
        if (!this.refuseAgain(p)) return this.refuse(p, `A ${ITEM_TYPES[pc.type].label.toLowerCase()} rides the dolly on its own: unload the boxes first. Tap again to set the dolly down.`);
        return this.dropDolly(p);
      }
      pc.state = 'dolly'; pc.dollyId = d.id; pc.carriers = [];
      d.stack.push(pc.id); this.syncDollyStack(d);
      this.event({ kind: 'emote', id: p.id, e: '😤' });
      this.tell(p, `${ITEM_TYPES[pc.type].label} on the dolly. Push it to the truck and place it yourself.`);
      return;
    }
    if (box && d.stack.length < 3) {
      box.state = 'dolly'; box.dollyId = d.id; box.carriers = [];
      d.stack.push(box.id);
      this.event({ kind: 'emote', id: p.id, e: ITEM_TYPES[box.type].heavy ? '😤' : '📦' });
      return;
    }
    if (box) return this.tell(p, 'The dolly is full (3 boxes). Push it to the truck.');
    // nothing to stack: set the dolly down (boxes stay on it)
    this.dropDolly(p);
  }

  /** The truck as the movers see it: each piece by its label (a mislabelled box reads as what its marks say). */
  aimGrid() {
    if (!this.sab) return this.grid;
    return { cells: this.grid.cells, items: new Map([...this.grid.items].map(([id, rec]) => [id, { ...rec, type: this.items.get(id)?.shownType || rec.type }])) };
  }

  /** Carrying a box (or a piece of furniture) next to a parked dolly that has room: it goes on the dolly. */
  putOnDolly(p, item) {
    const t = ITEM_TYPES[item.type], isBox = BOX_TYPES.includes(item.type);
    if (this.workedOn(item, p)) return false;
    if (!isBox && !(t.furniture && !(t.needsDisassemble && item.assembled))) return false;
    const near = ['dolly', 'flatdolly'].map(id => this.items.get(id)).filter(dl => dl && dl.state === 'floor' && dist(p, dl) <= REACH + 0.2)
      .sort((a, b) => dist(p, a) - dist(p, b));
    let why = null;
    for (const dl of near) {
      const two = dl.type === 'dolly', n = dl.stack?.length || 0, rider = this.dollyPiece(dl);
      // a piece of furniture rides alone: no boxes with it, and no piece onto boxes. The hand truck takes boxes or one upright piece.
      const room = rider ? false
        : two ? (isBox ? n < 3 : handTruckPiece(item.type) && !n)
        : isBox ? n < FLAT_MAX_BOXES : !n;
      if (!room) { // (a full dolly, or a piece too big for the hand truck: it's just set down, as before)
        const dn = two ? 'dolly' : 'furniture dolly';
        if (rider) why ||= `The ${ITEM_TYPES[rider.type].label.toLowerCase()} rides the ${dn} on its own: no ${isBox ? 'boxes' : 'other pieces'} with it.`;
        else if (!isBox && n && (!two || handTruckPiece(item.type))) why ||= `A ${t.label.toLowerCase()} rides the ${dn} on its own: take the boxes off first.`;
        continue;
      }
      for (const id of item.carriers) { const o = this.players.get(id); if (o) { o.carry = null; o.loadMode = false; } }
      item.carriers = [];
      if (two) { Object.assign(item, { state: 'dolly', dollyId: dl.id }); dl.stack.push(item.id); this.syncDollyStack(dl); }
      else { Object.assign(item, { state: 'flat', flatId: dl.id }); if (isBox) (dl.stack ||= []).push(item.id); else { dl.piece = item.id; dl.rot = 0; dl.blockedT = 0; } this.syncFlatPiece(dl); }
      this.event({ kind: 'emote', id: p.id, e: two ? '🛒' : '🛞' });
      return true;
    }
    // refused: say why and keep hold of it (a second tap within 3 s sets it down on the floor); AI movers just set it down
    if (why && !this.refuseAgain(p)) { this.refuse(p, `${why} Tap again to set it down.`); return true; }
    return false;
  }

  /** Hold next to a parked, loaded dolly: its top box (or its piece of furniture) comes off into your hands, to restack. */
  takeOffDolly(p, dl) {
    let id;
    if (dl.type === 'dolly') id = dl.stack.pop();
    else if (dl.piece) { id = dl.piece; dl.piece = null; dl.wobble = 0; }
    else id = dl.stack?.pop();
    const it = id && this.items.get(id);
    if (!it) return false;
    Object.assign(it, { state: 'carried', carriers: [p.id], dollyId: null, flatId: null, x: p.x, z: p.z });
    p.carry = it.id;
    this.event({ kind: 'emote', id: p.id, e: '📦' });
    return true;
  }
  parkedLoadedDolly(p) {
    return ['dolly', 'flatdolly'].map(id => this.items.get(id))
      .find(dl => dl && dl.state === 'floor' && dist(p, dl) <= 1.3 && (dl.stack?.length || dl.piece)) || null;
  }

  dropDolly(p) {
    const d = this.dollyOf(p);
    p.dolly = null;
    if (!d) return;
    d.state = 'floor'; d.pusher = null;
    if (this.level.hitsWall(d.x, d.z, 0.4) || inRamp(d.x, d.z)) { d.x = p.x - 1; d.z = p.z; }
    this.syncDollyStack(d);
  }
  /** boxes riding a dolly are wherever the dolly is (up the stairs included: they're on its floor, not left behind) */
  syncDollyStack(d) { for (const id of d.stack || []) { const b = this.items.get(id); if (b) { b.x = d.x; b.z = d.z; } } }

  /** next box off the dolly (top of the stack) into your hands, in the truck */
  feedFromDolly(p) {
    const d = p.feedFrom === 'flat' ? this.flatOf(p) : this.dollyOf(p);
    const id = d?.stack.pop();
    if (!id) return false;
    const box = this.items.get(id);
    box.state = 'carried'; box.carriers = [p.id]; box.dollyId = null; box.flatId = null; box.x = p.x; box.z = p.z;
    p.carry = id; p.loadMode = true; p.feeding = true;
    p.cursor = bestSpot(this.aimGrid(), box.type);
    return true;
  }

  finishDollyTrip(p) {
    if (p.feedFrom === 'flat') { p.feeding = false; p.feedFrom = null; p.tripPlaced = 0; return; } // the furniture dolly doesn't wear out on boxes
    const d = this.dollyOf(p);
    p.feeding = false;
    if (!d || !p.tripPlaced) return;
    p.tripPlaced = 0;
    d.uses += 1;
    if (d.uses >= 2) { // a wheel pops off; a fresh dolly turns up somewhere else
      for (const id of d.stack) { const b = this.items.get(id); if (b) { b.state = 'floor'; b.dollyId = null; b.x = p.x - 1.2; b.z = p.z; } }
      p.dolly = null;
      const spot = freeSpot(this.level, [...this.items.values()].filter(i => i.state === 'floor').map(i => ({ x: i.x, z: i.z })));
      Object.assign(d, { x: spot.x, z: spot.z, state: 'floor', stack: [], uses: 0, strainT: 0, strain: 0, pusher: null });
      this.event({ kind: 'toast', text: `🛒 The dolly lost a wheel! A fresh one turned up in the ${this.level.roomAt(spot.x, spot.z)}.` });
    }
  }

  /** pieces pulled out of the truck and left outside lose value (5 s grace, then ~30 s to zero) and finally rot */
  updateDecay(dt) {
    for (const it of this.items.values()) {
      if (!it.pulled || it.state !== 'floor') continue;
      it.outsideT = (it.outsideT || 0) + dt;
      if (it.outsideT < 5) continue;
      it.value = Math.max(0, (it.value ?? 1) - dt / 30);
      if (it.value > 0) continue;
      const label = ITEM_TYPES[it.type].label.toLowerCase();
      it.rottedOnce = true;
      this.respawn(it);
      this.event({ kind: 'toast', text: `🍂 A ${label} sat outside the truck too long and rotted away. A new one is back in the house.` });
    }
  }

  /** a heavy box riding on a fragile/standard box too long crushes it */
  updateDollies(dt) {
    for (const d of this.items.values()) {
      if (d.type !== 'dolly' || d.stack.length < 2) { if (d.type === 'dolly') { d.strainT = 0; d.strain = 0; } continue; }
      let under = null;
      for (let i = 1; i < d.stack.length; i++) {
        const top = this.items.get(d.stack[i]), below = this.items.get(d.stack[i - 1]);
        if (ITEM_TYPES[top.type].heavy && !ITEM_TYPES[below.type].heavy) { under = below; break; }
      }
      if (!under) { d.strainT = 0; d.strain = 0; continue; }
      const limit = ITEM_TYPES[under.type].fragile ? 6 : 10;
      d.strainT += dt; d.strain = +(d.strainT / limit).toFixed(2);
      if (d.strainT < limit) continue;
      d.strainT = 0; d.strain = 0;
      d.stack = d.stack.filter(id => id !== under.id);
      const who = this.players.get(d.pusher) ? [d.pusher] : [];
      for (const id of who) this.players.get(id).score -= ITEM_TYPES[under.type].pts;
      under.state = 'broken'; under.dollyId = null;
      this.recordBreak(under, who, 'got crushed on the dolly');
      this.respawn(under);
    }
  }

  /** let go of everything: at the truck a mover can hold a box and the dolly it came off */
  releaseCarry(p) {
    this.releaseItem(p);
    if (p.dolly) this.dropDolly(p);
    if (p.flatDolly) this.dropFlat(p);
    p.feeding = false; p.feedFrom = null;
  }
  releaseItem(p) {
    const held = p.carry && this.items.get(p.carry);
    if (held?.moving) return this.restoreMoving(held);
    if (p.flatFeeding && p.carry) this.flatBack(p, this.items.get(p.carry)); // e.g. disconnected while placing: back on the dolly
    if (p.feeding && p.feedFrom === 'flat' && p.carry) { const d = this.flatOf(p), b = this.items.get(p.carry); if (d && b) { b.state = 'flat'; b.flatId = d.id; b.carriers = []; d.stack.push(b.id); p.carry = null; p.feeding = false; p.feedFrom = null; this.syncFlatPiece(d); } }
    const item = p.carry ? this.items.get(p.carry) : null;
    p.loadMode = false;
    if (!item) { p.carry = null; return; }
    for (const id of item.carriers) {
      const o = this.players.get(id);
      if (!o) continue;
      o.carry = null; o.loadMode = false;
      // carriers may brush a wall (they slide at 0.8 R): step them out by the overlap; only someone truly inside a wall goes to the piece
      if (this.level.hitsWall(o.x, o.z, R)) this.pushOutOfWalls(o);
      if (this.level.hitsWall(o.x, o.z, R * 0.8)) { o.x = item.x; o.z = item.z; }
    }
    item.carriers = [];
    item.state = 'floor';
    // never drop inside a wall or on the ramp
    if (this.level.hitsWall(item.x, item.z, 0.3) || inRamp(item.x, item.z)) { item.x = p.x - 1; item.z = p.z; }
  }

  /** Nudge a mover out of any wall it overlaps by a few centimetres (a small step, never a jump). */
  pushOutOfWalls(o) {
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const w of this.level.walls) {
        const cx = Math.max(w.x0, Math.min(o.x, w.x1)), cz = Math.max(w.z0, Math.min(o.z, w.z1));
        const dx = o.x - cx, dz = o.z - cz, d = Math.hypot(dx, dz);
        if (d >= R || d < 1e-6) continue;
        const push = R - d + 0.01; o.x += dx / d * push; o.z += dz / d * push; moved = true;
      }
      if (!moved) return;
    }
  }

  /** What a mover is hauling right now, for the energy meter: [drain key, top speed multiplier for that load]. */
  loadOf(p) {
    if (p.flatDolly) return ['flatDolly', 0.8];
    const item = p.carry ? this.items.get(p.carry) : null;
    if (!item) return this.dollyOf(p) ? ['dolly', 0.85] : null;
    const t = ITEM_TYPES[item.type];
    if (item.carriers.length > 1) return ['team', 0.7];
    if (this.needsTwo(item.type)) return ['soloLift', 0.4];
    if (t.teamCarry) return ['heavy', 0.85]; // Zero-G: weightless, but still bulky
    return [t.heavy ? 'heavy' : item.type === 'lamp' ? 'lamp' : item.type === 'fragile' ? 'fragile' : 'standard', t.heavy ? 0.6 : 1];
  }

  /** Energy: carrying drains it (faster the faster you go), standing still refills it; empty = a short injury. */
  updateEnergy(dt) {
    for (const p of this.players.values()) {
      if (p.energy === undefined) p.energy = 1;
      if (p.injuredT > 0) { p.injuredT = Math.max(0, p.injuredT - dt); if (!p.injuredT) this.tell(p, '💪 Feeling better. Back to full speed.'); }
      if (!this.isActive(p)) continue;
      const speed = Math.hypot(p.x - (p.px ?? p.x), p.z - (p.pz ?? p.z)) / dt;
      const load = p.loadMode ? null : this.loadOf(p);
      if (load && speed > 0.15) {
        const ratio = speed / (SPEED * load[1]);
        p.energy -= ENERGY.drain[load[0]] * (this.twist === 'rain' ? RAIN.drainMult : 1) * (p.role === 'hauler' && ['heavy', 'team', 'soloLift'].includes(load[0]) ? ROLE_TUNE.haulDrain : 1) * ratio * ratio * dt;
      } else if (!p.duel) { // no catching your breath mid tap battle
        p.energy += (speed > 0.15 ? ENERGY.regenWalk : ENERGY.regenStill) * dt;
      }
      p.energy = Math.min(1, p.energy);
      if (p.energy <= 0) {
        if (this.tutorialMode) { p.energy = 0.05; continue; } // training: no injuries, just a warning bar
        p.energy = 0.5;
        p.injuredT = ENERGY.injurySecs;
        const what = ENERGY.injuries[Math.floor(Math.random() * ENERGY.injuries.length)];
        p.injuries = (p.injuries || 0) + 1;
        this.event({ kind: 'emote', id: p.id, e: '🤕' });
        if (p.injuries >= ENERGY.maxInjuries) { // too many hurt backs: downed in team mode, else off the truck
          p.injuredT = 0;
          this.releaseCarry(p);
          if (this.teamN >= 2 && p.team > 0) {
            p.downed = true; p.reviveProg = 0; p.reviverId = null; p.loadMode = false; p.unloading = false; p.task = null;
            this.event({ kind: 'downed', id: p.id, name: p.name, team: p.team, x: +p.x.toFixed(2), z: +p.z.toFixed(2) });
            this.event({ kind: 'toast', text: `🩹 ${p.name} is DOWN! A teammate can hold still beside them for ${RULES.REVIVE_SECONDS}s to revive.` });
          } else {
            p.out = true;
            this.event({ kind: 'toast', text: `🚑 ${p.name} is OFF THE TRUCK! ${p.injuries} injuries this job: that's the end of their shift.` });
          }
        } else {
          this.event({ kind: 'toast', text: `🤕 ${p.name} ${what}! Slowed down for ${ENERGY.injurySecs} s. Pace yourselves.${p.injuries === ENERGY.maxInjuries - 1 ? ` ${p.injuries} injuries: one more and ${p.name} is ${this.teamN >= 2 && p.team > 0 ? 'down' : 'off the truck'}!` : ` (${p.injuries} of ${ENERGY.maxInjuries})`}` });
        }
        if (!this.demo && !p.bot) MoveRoom.store?.event('injury').catch(() => {});
      }
    }
  }

  /** Team mode revive: a live teammate holding still within REVIVE_RADIUS increments reviveProg (0 -> 1 over 60 s). Moving resets it. */
  updateRevives(dt) {
    const isStill = (r) => {
      if (r.loadMode || r.duel || r.dashT > 0) return false;
      const moved = Math.hypot(r.x - (r.px ?? r.x), r.z - (r.pz ?? r.z)) / Math.max(dt, 1e-3);
      const inputMag = Math.hypot(r.in?.mx || 0, r.in?.mz || 0);
      return moved < 0.8 && inputMag < 0.15;
    };
    for (const p of this.players.values()) {
      if (!p.downed) continue;
      let rescuer = p.reviverId ? this.players.get(p.reviverId) : null;
      if (rescuer) {
        if (!canRevive(rescuer, p, RULES.REVIVE_RADIUS) || !isStill(rescuer)) {
          p.reviveProg = 0;
          p.reviverId = null;
          continue; // rescuer moved away or moved significantly: reset progress
        }
      } else {
        rescuer = [...this.players.values()].find(r => canRevive(r, p, RULES.REVIVE_RADIUS) && isStill(r)) || null;
        if (!rescuer) { p.reviveProg = 0; continue; }
        p.reviverId = rescuer.id;
      }
      p.reviveProg = Math.min(1, (p.reviveProg || 0) + dt / RULES.REVIVE_SECONDS);
      if (p.reviveProg >= 1) {
        p.downed = false;
        p.out = false;
        p.reviveProg = 0;
        p.reviverId = null;
        p.injuries = 0;
        p.injuredT = 0;
        p.energy = 1;
        this.event({ kind: 'revived', id: p.id, name: p.name, by: rescuer.id, byName: rescuer.name, team: p.team });
        this.event({ kind: 'emote', id: p.id, e: '💚' });
        this.event({ kind: 'toast', text: `💚 ${rescuer.name} revived ${p.name}! Back in action.` });
      }
    }
  }

  updateTeamCarries(dt) {
    for (const item of this.items.values()) {
      if (item.state !== 'carried') continue;
      const cs = item.carriers.map(id => this.players.get(id)).filter(Boolean);
      if (cs.length < 2) { item.axis = undefined; continue; }
      if (cs[0].loadMode || this.duels?.has(item.id)) continue; // tug-of-war: nobody moves
      let mx = 0, mz = 0;
      for (const c of cs) { mx += c.in.mx; mz += c.in.mz; }
      mx /= cs.length; mz /= cs.length;
      const off = this.carryOffset(item);
      if (item.axis === undefined) item.axis = Math.atan2(cs[1].z - cs[0].z, cs[1].x - cs[0].x);
      const spots = (x, z, a) => [[x - Math.cos(a) * off, z - Math.sin(a) * off], [x + Math.cos(a) * off, z + Math.sin(a) * off]];
      const clear = (x, z, a) => !this.level.hitsWall(x, z, 0.45) && spots(x, z, a).every(([sx, sz]) => !this.level.hitsWall(sx, sz, R * 0.8));
      // squeezed already, or wedged for a second (a doorway at the wrong angle): let the furniture itself through;
      // the carriers still walk round and never stand in a wall
      const wedged = (item.blockedT || 0) > 1;
      const stuckNow = wedged || !clear(item.x, item.z, item.axis);
      const ok = (x, z, a) => clear(x, z, a) || (stuckNow && !this.level.hitsWall(x, z, 0.45));
      const bx = item.x, bz = item.z;
      const moving = Math.abs(mx) + Math.abs(mz) > 0.05;
      if (moving) { // swing the pole round toward the walking line (either end can lead)
        let want = Math.atan2(mz, mx), diff = ((want - item.axis) % Math.PI + Math.PI * 1.5) % Math.PI - Math.PI / 2;
        const turn = Math.sign(diff) * Math.min(Math.abs(diff), 1.6 * dt);
        if (turn && ok(item.x, item.z, item.axis + turn)) item.axis += turn;
      }
      const sp = SPEED * 0.7 * (this.twist === 'rain' ? RAIN.carryMult : 1) * dt;
      const nx = item.x + mx * sp, nz = item.z + mz * sp;
      if (ok(nx, item.z, item.axis)) item.x = nx;
      if (ok(item.x, nz, item.axis)) item.z = nz;
      if (moving && Math.hypot(item.x - bx, item.z - bz) < sp * 0.2) item.blockedT = (item.blockedT || 0) + dt; else if (moving) item.blockedT = Math.max(0, (item.blockedT || 0) - dt * 2);
      const sp2 = spots(item.x, item.z, item.axis), maxStep = SPEED * dt;
      let lost = false;
      cs.slice(0, 2).forEach((c, k) => { // walk into position (sliding along walls); never jump
        const [tx, tz] = sp2[k], dx = tx - c.x, dz = tz - c.z, d = Math.hypot(dx, dz);
        const nx2 = d <= maxStep ? tx : c.x + dx / d * maxStep, nz2 = d <= maxStep ? tz : c.z + dz / d * maxStep;
        if (!this.level.hitsWall(nx2, c.z, R * 0.8)) c.x = nx2;
        if (!this.level.hitsWall(c.x, nz2, R * 0.8)) c.z = nz2;
        c.face = moving ? Math.atan2(mx, mz) : Math.atan2(item.x - c.x, item.z - c.z);
        if (Math.hypot(tx - c.x, tz - c.z) > 3) lost = true;
      });
      if (lost) { // someone got stuck round a corner: they lose their grip and the piece is set down
        this.event({ kind: 'toast', text: `😬 Lost grip on the ${ITEM_TYPES[item.type].label.toLowerCase()}! Set it down and lift again.` });
        this.releaseCarry(cs[0]);
        continue;
      }
      // a tap from either carrier sets it down
      if (cs.some(c => c.pending.tapN)) this.releaseCarry(cs[0]);
    }
  }

  /** Past the middle of a flight you're on the next floor (a different strip of the map, same spot on screen).
   *  Whatever you hold comes with you; a team lift moves when the piece itself crosses, carriers and all. */
  applyStairs() {
    const L = this.level;
    if (!(L.floors > 1)) return;
    const move = (o, dz) => { o.z += dz; if (o.pz !== undefined) o.pz += dz; };
    for (const p of this.players.values()) {
      if (p.loadMode) continue;
      const item = p.carry ? this.items.get(p.carry) : null;
      if (item && item.carriers.length > 1) continue;
      const dz = L.stairShift(p.x, p.z);
      if (!dz) continue;
      move(p, dz);
      if (item) move(item, dz);
      const dly = this.dollyOf(p), fd = this.flatOf(p);
      if (dly) { move(dly, dz); this.syncDollyStack(dly); } // its boxes change floor with it
      if (fd) { move(fd, dz); this.syncFlatPiece(fd); }
    }
    for (const item of this.items.values()) {
      if (item.state === 'carried' && item.carriers.length > 1) {
        const dz = L.stairShift(item.x, item.z);
        if (!dz) continue;
        move(item, dz);
        for (const id of item.carriers) { const c = this.players.get(id); if (c) move(c, dz); }
      } else if (item.state === 'floor') { const dz = L.stairShift(item.x, item.z); if (dz) move(item, dz); } // set down on the stairs: it rests on that step
    }
  }

  carryOffset(item) { const t = ITEM_TYPES[item.type]; return Math.max(t.w, t.d) * 0.48 + 0.1; }

  updateTasks(dt) {
    for (const it of this.items.values()) it.helpers = [];
    for (const p of this.players.values()) {
      p.task = null;
      if (this.sab && this.isActive(p) && p.in.hold && this.sab.onHold(p, dt)) continue; // packing, repairs, sabotage holds
      if (!p.in.hold) p.unstackT = 0;
      if (!this.isActive(p) || p.carry || !p.in.hold) continue;
      const dl = !p.dolly && !p.flatDolly ? this.parkedLoadedDolly(p) : null;
      if (dl) { // hold by a loaded dolly: take the top thing off (restack)
        p.unstackT = (p.unstackT || 0) + dt; p.task = { id: dl.id, kind: 'unstack' };
        if (p.unstackT >= 0.4) { p.unstackT = 0; this.takeOffDolly(p, dl); }
        continue;
      }
      const it = this.nearestItem(p);
      if (!it || it.state !== 'floor') continue;
      const t = ITEM_TYPES[it.type];
      const kind = it.assembled ? 'disassemble' : (t.needsWrap && !it.wrapped ? 'wrap' : null);
      if (!kind) continue;
      if (kind === 'wrap' && this.sab?.padsOutT > 0) { this.sab.hint(p, PADS_GONE, true); continue; }
      if (it.jam > 0 && kind === 'disassemble' && !p.saboteur && !it.jamNoticed) { it.jamNoticed = true; this.tell(p, '🔩 These bolts are way too tight… someone has been messing with this.'); }
      if (!it.task || it.task.kind !== kind) it.task = { kind, progress: 0, contributors: [] };
      if (p.saboteur && kind === 'disassemble') { // looks like helping; actually over-tightens the bolts
        it.jam = Math.min(8, (it.jam || 0) + dt * 1.3);
        p.task = { id: it.id, kind };
        continue;
      }
      const secs = (kind === 'wrap' ? RULES.WRAP_SECONDS * (it.snag ? 2 : 1) : RULES.DISASSEMBLE_SECONDS + (it.jam || 0)) * (p.injuredT > 0 ? 1.6 : 1) / (p.role === 'wrapper' ? ROLE_TUNE.wrapSpeed : 1);
      it.task.progress += dt / secs;
      it.helpers.push(p.id);
      if (!it.task.contributors.includes(p.id)) it.task.contributors.push(p.id);
      p.task = { id: it.id, kind };
      if (it.task.progress >= 1) {
        if (kind === 'wrap') { it.wrapped = true; it.wrapBy = [...it.task.contributors]; } else it.assembled = false;
        for (const id of it.task.contributors) { const h = this.players.get(id); if (h) { h.score += RULES.HELPER_BONUS; h.wraps = (h.wraps || 0) + 1; } }
        this.event({ kind: 'toast', text: `${kind === 'wrap' ? '🧣 Pad-wrapped' : '🔧 Disassembled'} the ${t.label.toLowerCase()}! +${RULES.HELPER_BONUS} each` });
        it.task = null;
      }
    }
  }

  updateLoadMode(p, item, dt) {
    if (!item && !p.unloading) { p.loadMode = false; return; }
    if (p.slotTo) { // walk over to our spot on the ramp at normal pace (no teleports)
      const dx = p.slotTo[0] - p.x, dz = p.slotTo[1] - p.z, d = Math.hypot(dx, dz), st = SPEED * dt;
      if (d <= st) { p.x = p.slotTo[0]; p.z = p.slotTo[1]; p.slotTo = null; } else { p.x += dx / d * st; p.z += dz / d * st; }
      if (item && item.carriers.length < 2) { item.x = p.x; item.z = p.z; }
    }
    const c = p.cursor;
    p.cursorCd = Math.max(0, p.cursorCd - dt);
    const { mx, mz } = p.in;
    if (!item) { // unloading: pick which item to pull back out
      if (p.cursorCd <= 0 && (Math.abs(mx) > 0.5 || Math.abs(mz) > 0.5)) {
        if (Math.abs(mz) > 0.5) c.gx += Math.sign(mz);
        if (Math.abs(mx) > 0.5) c.gz -= Math.sign(mx);
        p.cursorCd = 0.18;
      }
      c.gx = clamp(c.gx, 0, GRID.W - 1); c.gz = clamp(c.gz, 0, GRID.D - 1);
      if (p.pending.dashN) { p.loadMode = false; p.unloading = false; p.rampLock = true; p.slotTo = null; return; }
      if (p.pending.tapN) { if (p.bot) this.pullFromTruck(p); else this.liftInTruck(p); }
      return;
    }
    if (p.cursorCd <= 0 && (Math.abs(mx) > 0.5 || Math.abs(mz) > 0.5)) {
      if (Math.abs(mz) > 0.5) c.gx += Math.sign(mz);
      if (Math.abs(mx) > 0.5) c.gz -= Math.sign(mx); // pushing right = deeper toward the cab (gz 0)
      p.cursorCd = 0.18;
    }
    const ors = orientations(item.type), nOr = ors.length;
    // ROTATE turns the piece on the same side (same height); FLIP tips it onto another side (lying flat / on its side / standing up)
    const turn = (sameSide) => {
      const h0 = ors[((c.rot % nOr) + nOr) % nOr].h;
      for (let k = 1; k < nOr; k++) { const j = (c.rot + k) % nOr; if ((ors[j].h === h0) === sameSide) return j; }
      return null;
    };
    if (nOr > 1 && (p.pending.rotN || p.pending.flipN)) {
      const j = p.pending.flipN ? turn(false) : (turn(true) ?? turn(false));
      const label = ITEM_TYPES[item.type].label;
      if (j === null) this.tell(p, p.pending.flipN ? `${label} only sits one way up. Rotate turns it.` : `${label} looks the same turned. Try flip.`);
      else { c.rot = j; const f = footprint(item.type, c.rot); this.tell(p, `${p.pending.flipN ? '⤾' : '↻'} ${label} ${ORIENT_LABEL(f)} (${f.w}×${f.d}×${f.h})`); }
    }
    const { w, d } = footprint(item.type, c.rot);
    c.gx = clamp(c.gx, 0, GRID.W - w);
    c.gz = clamp(c.gz, 0, GRID.D - d);

    if (p.pending.dashN && p.flatFeeding) { this.flatBack(p, item); return; } // BACK: the piece goes back on the furniture dolly
    if (p.pending.dashN && p.feeding) { // BACK: the box goes back on top of the dolly
      const flat = p.feedFrom === 'flat', d = flat ? this.flatOf(p) : this.dollyOf(p);
      if (flat) { item.state = 'flat'; item.flatId = d.id; } else { item.state = 'dolly'; item.dollyId = d.id; }
      item.carriers = []; d.stack.push(item.id); if (flat) this.syncFlatPiece(d);
      p.carry = null; p.loadMode = false; p.rampLock = true; p.slotTo = null;
      this.finishDollyTrip(p);
      return;
    }
    if (p.pending.dashN && item.moving) { this.takeOffTruck(p, item); return; } // BACK with a piece you lifted in the truck: it comes off
    if (p.pending.dashN) { // BACK out of the truck: step off the ramp so it doesn't re-trigger
      p.loadMode = false; p.rampLock = true; p.slotTo = null;
      return;
    }
    if (p.pending.tapN) this.dropIntoTruck(p, item);
  }

  /** Movers aiming in the truck each stand in their own spot on the ramp. */
  takeRampSlot(p) {
    const SLOTS = [[11.4, -1.7], [11.4, -0.55], [11.4, 0.6], [11.4, 1.75], [10.3, -1.15], [10.3, 1.15]]; // a second row for crews of 5-6
    const used = new Set([...this.players.values()].filter(o => o !== p && o.loadMode).map(o => o.rampSlot));
    const i = SLOTS.findIndex((_, k) => !used.has(k));
    p.rampSlot = i;
    if (i < 0) return;
    const item = p.carry ? this.items.get(p.carry) : null;
    if (item && item.carriers.length > 1) return; // team carries keep their formation
    p.slotTo = SLOTS[i];
  }

  /** the top piece of the column the mover is aiming at, if it can come out */
  pickInTruck(p) {
    const id = topItemAt(this.grid, p.cursor.gx, p.cursor.gz);
    if (!id) { this.tell(p, 'That column is empty.'); return null; }
    if (!isRemovable(this.grid, id)) { this.tell(p, 'Something is resting on it. Pull the top piece first.'); return null; }
    return this.items.get(id);
  }

  /** repacking: pick a piece up and put it somewhere else in the truck. Its points stay where they are until it's moved. */
  liftInTruck(p) {
    const item = this.pickInTruck(p);
    if (!item) return;
    const rec = this.grid.items.get(item.id);
    item.moving = { x: rec.x, y: rec.y, z: rec.z, rot: rec.rot || 0, loaderIds: rec.loaderIds || [] };
    removeFromGrid(this.grid, item.id);
    this.gridVersion++;
    Object.assign(item, { state: 'carried', carriers: [p.id], loaded: false, inTruck: false, g: null });
    p.carry = item.id;
    p.cursor = { gx: item.moving.x, gz: item.moving.z, rot: item.moving.rot }; p.cursorCd = 0.35;
    this.tell(p, `Moving the ${ITEM_TYPES[item.type].label.toLowerCase()}: aim and place it. BACK takes it off the truck.`);
  }

  /** the first time a mover moves someone's piece they take half of every share on it (once: moving it again changes nothing) */
  moveShare(item, p) {
    item.earned ||= {};
    if (p.id in item.earned) return;
    let got = 0;
    for (const [id, amt] of Object.entries(item.earned)) {
      const take = Math.floor(amt / 2);
      item.earned[id] = amt - take; got += take;
      const o = this.players.get(id); if (o) o.score -= take;
    }
    item.earned[p.id] = got; item.moved = true;
    p.score += got; p.loaded = (p.loaded || 0) + 1;
    this.event({ kind: 'emote', id: p.id, e: `+${got}` });
  }

  /** a moving piece whose mover let go (hurt, disconnected, round over): back where it was, else off the truck */
  restoreMoving(item) {
    const m = item.moving, p = this.players.get(item.carriers[0]);
    const spec = { id: item.id, type: item.type, wrapped: item.wrapped, loaderIds: m.loaderIds };
    const dry = placeItem(cloneGrid(this.grid), spec, m.x, m.z, m.rot);
    if (p) { p.carry = null; p.loadMode = false; p.unloading = false; p.slotTo = null; p.rampLock = true; }
    item.carriers = []; item.moving = null;
    if (!dry.ok || dry.broken.length || dry.y !== m.y) return this.sendHome(item, p);
    placeItem(this.grid, spec, m.x, m.z, m.rot);
    this.gridVersion++;
    const rec = this.grid.items.get(item.id);
    Object.assign(item, { state: 'loaded', loaded: true, inTruck: true, g: { x: rec.x, y: rec.y, z: rec.z, w: rec.w, d: rec.d, h: rec.h, ...(ITEM_TYPES[item.type].cells ? { cells: rec.cells } : {}) } });
  }

  takeOffTruck(p, item) {
    item.moving = null; p.carry = null;
    this.sendHome(item, p);
  }

  pullFromTruck(p) {
    const item = this.pickInTruck(p);
    if (!item) return;
    removeFromGrid(this.grid, item.id);
    this.gridVersion++;
    this.sendHome(item, p);
  }

  /** a piece that has left the truck goes back to the house and everyone holding points for it loses them */
  sendHome(item, p) {
    const deducted = [];
    for (const [pid, amt] of Object.entries(item.earned || {})) {
      const o = this.players.get(pid);
      if (o) {
        o.score -= amt;
        o.loaded = Math.max(0, o.loaded - 1);
        deducted.push({ id: pid, amt });
      }
    }
    const t = ITEM_TYPES[item.type];
    const taken = [...this.items.values()].filter(i => i !== item && i.state === 'floor').map(i => ({ x: i.x, z: i.z }));
    let spot = null;
    if (Number.isFinite(item.homeX) && Number.isFinite(item.homeZ)
      && !this.level.hitsWall(item.homeX, item.homeZ, 0.45)
      && !taken.some(q => Math.hypot(q.x - item.homeX, q.z - item.homeZ) < 0.6)) {
      spot = { x: item.homeX, z: item.homeZ };
    } else {
      const homeFloor = Number.isFinite(item.homeZ) ? this.level.floorOf(item.homeZ) : null;
      spot = freeSpot(this.level, taken, Math.random, homeFloor);
    }
    Object.assign(item, {
      state: 'floor', x: spot.x, z: spot.z, loaded: false, inTruck: false,
      wrapped: false, assembled: !!t.needsDisassemble, carriers: [], earned: {}, g: null, task: null,
      pulled: false, outsideT: 0, value: 1, prevOwners: null, falls: 0, flatId: null, dollyId: null, moving: null, moved: false,
    });
    if (!p) return;
    p.carry = null; p.cursor.rot = 0; p.unloads = (p.unloads || 0) + 1;
    if (this.grid.items.size === 0) { p.loadMode = false; p.unloading = false; p.rampLock = true; p.slotTo = null; }
    const roomName = this.level.roomAt(item.x, item.z);
    this.event({
      kind: 'unload', itemId: item.id, itemType: item.type, by: p.id, byName: p.name,
      x: +item.x.toFixed(2), z: +item.z.toFixed(2), room: roomName, deducted,
    });
    this.event({ kind: 'emote', id: p.id, e: '↩️' });
    if (isTestMode() && !this.demo) testLog({ kind: 'unload', by: p.name, item: item.type });
    this.tell(p, `Unloaded the ${t.label.toLowerCase()} back to the ${roomName} — loader's points deducted.`);
  }

  respawn(item) {
    if (this.sab?.onBreak(item)) return; // sabotage: broken is gone for good
    const t = ITEM_TYPES[item.type];
    const taken = [...this.items.values()].filter(i => i.state === 'floor').map(i => ({ x: i.x, z: i.z }));
    const spot = freeSpot(this.level, taken);
    Object.assign(item, { state: 'floor', x: spot.x, z: spot.z, loaded: false, inTruck: false, wrapped: false, assembled: !!t.needsDisassemble, carriers: [], earned: {}, g: null, task: null, value: 1, pulled: false, outsideT: 0, prevOwners: null, falls: 0, flatId: null, dollyId: null }); // a fresh one: no falls yet
    this.event({ kind: 'toast', text: `📦 A replacement ${t.label.toLowerCase()} turned up in the ${this.level.roomAt(spot.x, spot.z)}.` });
  }

  dropIntoTruck(p, item) {
    const t = ITEM_TYPES[item.type];
    const loaderIds = [...item.carriers];
    const { gx, gz, rot } = p.cursor;
    const res = placeItem(this.grid, { id: item.id, type: item.type, wrapped: item.wrapped, loaderIds }, gx, gz, rot);
    if (!res.ok) return this.tell(p, res.reason === 'full' ? 'That stack is full — try another column!' : "Won't fit there!");

    const moving = item.moving; item.moving = null;
    for (const id of loaderIds) { const o = this.players.get(id); if (o) { o.carry = null; if (!moving) { o.loadMode = false; o.slotTo = null; } } } // repacking: stay at it
    item.carriers = [];
    if (p.flatFeeding) this.finishFlat(p);
    if (p.feeding) { // next box off the dolly, or the trip is done
      p.tripPlaced = (p.tripPlaced || 0) + 1;
      if (!this.feedFromDolly(p)) this.finishDollyTrip(p);
    }
    for (const id of loaderIds) { const o = this.players.get(id); if (o && !o.loadMode) o.rampLock = true; }
    if (moving) p.cursor = { gx, gz, rot: 0 };

    if (res.selfBroken) {
      if (moving) for (const [id, amt] of Object.entries(item.earned || {})) { const o = this.players.get(id); if (o) o.score -= amt; }
      item.state = 'broken';
      this.recordBreak(item, loaderIds, 'shattered (it was not pad-wrapped)');
      this.respawn(item);
      return;
    }
    this.gridVersion++;
    item.state = 'loaded';
    item.loaded = true;
    item.inTruck = true;
    const rec = this.grid.items.get(item.id);
    item.g = { x: rec.x, y: rec.y, z: rec.z, w: rec.w, d: rec.d, h: rec.h, ...(ITEM_TYPES[item.type].cells ? { cells: rec.cells } : {}) };
    if (moving) {
      if (rec.x !== moving.x || rec.y !== moving.y || rec.z !== moving.z || (rec.rot || 0) !== moving.rot) this.moveShare(item, p);
      return this.crushed(res.broken, loaderIds);
    }
    let pts = Math.round(t.pts * (item.value ?? 1));
    item.pulled = false;
    if (t.needsWrap && !item.wrapped) { pts = Math.round(pts / 2); this.event({ kind: 'toast', text: `😬 The ${t.label.toLowerCase()} got scuffed! Half points — pad-wrap next time.` }); }
    // claim window: pulled out and put straight back → the points go back to whoever placed it first
    const CLAIM_SECONDS = 8;
    const prev = (item.prevOwners || []).filter(id => this.players.has(id));
    const payTo = prev.length && (this.elapsed || 0) - (item.pulledAt || 0) < CLAIM_SECONDS ? prev : loaderIds;
    item.prevOwners = null;
    const share = Math.round(pts / payTo.length);
    item.earned = {};
    if (ROLE_TUNE.wrapShare > 0 && t.needsWrap && item.wrapped && item.wrapBy?.length) { // a Wrapper is paid part of the half the scuff would have cost
      const saved = Math.round(t.pts * (item.value ?? 1)) / 2, cut = Math.round(saved * ROLE_TUNE.wrapShare / item.wrapBy.length);
      for (const id of item.wrapBy) { const w = this.players.get(id); if (w && cut) { w.score += cut; w.wrapPay = (w.wrapPay || 0) + cut; } }
    }
    for (const id of payTo) {
      const o = this.players.get(id);
      if (!o) continue;
      o.score += share; o.loaded += 1; item.earned[id] = share;
      this.event({ kind: 'emote', id, e: `+${share}` });
    }
    if (isTestMode() && !this.demo) testLog({ kind: 'load', by: payTo.map(id => this.players.get(id)?.name || id).join('+'), item: item.type, pts: share });
    this.crushed(res.broken, loaderIds);
  }

  /** pieces the one just placed flattened */
  crushed(ids, loaderIds) {
    for (const bid of ids) {
      const b = this.items.get(bid);
      if (!b) continue;
      b.state = 'broken'; b.loaded = false; b.inTruck = false; b.g = null;
      for (const [id, amt] of Object.entries(b.earned || {})) { const o = this.players.get(id); if (o) o.score -= amt; }
      this.recordBreak(b, loaderIds, 'got crushed');
      this.respawn(b);
    }
  }

  recordBreak(item, culpritIds, how) {
    this.breaks.push({ id: item.id, type: item.type, culpritIds, resolved: false, at: Date.now() });
    for (const id of culpritIds) { const o = this.players.get(id); if (o) o.breaks = (o.breaks || 0) + 1; }
    for (const b of this.bots.values()) b.onCrunch(culpritIds);
    this.seq++;
    this.event({ kind: 'crunch', text: `💥 CRUNCH! A ${ITEM_TYPES[item.type].label.toLowerCase()} ${how}. Who did it? Hit CALL OUT!`, itemType: item.type });
  }

  // ---------- meetings ----------
  callMeeting(callerId) {
    const p = this.players.get(callerId);
    if (this.phase !== 'playing' || this.meeting || !this.isActive(p)) return;
    if (this.movers().length <= 2) return; // 1v1: nobody else to accuse
    let info = null;
    if (this.sab) { // proof any time; else after the cooldown: a breakage you can see, or one of your emergency meetings
      const pass = this.sab.meetingPass(p, (this.meetingCdUntil || 0) - (this.elapsed || 0));
      if (pass.no) return this.tell(p, pass.no, true);
      info = this.sab.meetingInfo(pass, p);
    } else if ((this.elapsed || 0) < (this.meetingCdUntil || 0)) return this.tell(p, `Back to work first: the next meeting can be called in ${Math.ceil(this.meetingCdUntil - this.elapsed)} s.`, true);
    else if (this.game === 'sabotage') {
      const now = Date.now();
      if (now - (p.lastMeeting || 0) < 20000) return this.tell(p, 'You called a meeting recently. Wait a bit.', true);
      p.lastMeeting = now;
    } else if (!this.breaks.some(b => !b.resolved && !b.discussed)) return this.tell(p, this.breaks.some(b => !b.resolved) ? 'The crew already talked about that crunch. Call out at the next one!' : 'Nothing is broken… yet. Call out when you hear a CRUNCH!');
    this.phase = 'meeting';
    this.meeting = { callerId, timeLeft: RULES.MEETING_SECONDS, votes: {}, botAt: {} };
    for (const id of this.bots.keys()) if (this.isActive(this.players.get(id))) this.meeting.botAt[id] = 3 + Math.random() * 9;
    for (const o of this.players.values()) { o.task = null; }
    this.meeting.info = info;
    this.event({ kind: 'meeting', caller: p.name, ...(info || {}) });
    this.sab?.onMeetingStart();
  }

  castVote(p, t) {
    if (!this.meeting || !p || !this.isActive(p) || p.ghost || this.meeting.votes[p.id]) return;
    if (t !== 'skip' && !this.players.has(t)) return;
    this.meeting.votes[p.id] = t;
    p.votes = (p.votes || 0) + 1;
  }

  flooding(c) {
    const t = Date.now(), b = (this.msgBudget ||= new Map()).get(c.sessionId) || { tok: 200, at: t, over: 0 };
    b.tok = Math.min(200, b.tok + (t - b.at) * 0.08); b.at = t;
    this.msgBudget.set(c.sessionId, b);
    if (b.tok >= 1) { b.tok -= 1; b.over = Math.max(0, b.over - 0.01); return false; }
    if (++b.over > 400) { try { c.leave?.(4008, 'Too many messages'); } catch {} }
    return true;
  }

  say(p, raw) {
    if (!p) return false;
    const now = Date.now();
    if (!p.bot && now - (p.lastChat || 0) < 600) return false;
    let text = '', presetId = null;
    if (p.bot) {
      const s = typeof raw === 'object' ? raw?.text : raw;
      text = String(s || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, '').trim().slice(0, 120);
      if (!text) return false;
    } else {
      const resolved = resolveQuickChat(raw, [...this.players.values()].map(o => ({ id: o.id, name: o.name })));
      if (!resolved) return false; // reject arbitrary free-typed strings
      text = resolved.text;
      presetId = resolved.id;
    }
    p.lastChat = now;
    const floor = this.level?.floorOf ? this.level.floorOf(p.z) : 0;
    const msg = {
      fromId: p.id, from: p.name, char: p.char, text, ...(presetId ? { presetId } : {}),
      x: +p.x.toFixed(2), z: +p.z.toFixed(2), floor,
      proximity: !this.meeting, meeting: !!this.meeting, bot: !!p.bot,
    };
    for (const c of this.clients || []) {
      const r = this.players.get(c.sessionId);
      if (!r) continue;
      if (r.id !== p.id && r.blockedIds?.has(p.id)) continue;
      if (r.id !== p.id && !this.meeting) {
        const rFloor = this.level?.floorOf ? this.level.floorOf(r.z) : 0;
        if (rFloor !== floor || Math.hypot(r.x - p.x, r.z - p.z) > PROXIMITY_CHAT_RADIUS) continue;
      }
      c.send?.('chat', msg);
    }
    return true;
  }

  /** Block (or unblock) another player for this session: hides all future chat/bubbles from them for the blocker. */
  blockPlayer(c, m) {
    const me = this.players.get(c?.sessionId);
    const targetId = String(m?.targetId || '');
    if (!me || !targetId || targetId === me.id || !this.players.has(targetId)) return false;
    me.blockedIds ||= new Set();
    if (m?.unblock) me.blockedIds.delete(targetId);
    else me.blockedIds.add(targetId);
    c.send?.('evt', { kind: 'block_ack', targetId, blocked: me.blockedIds.has(targetId), blockedIds: [...me.blockedIds] });
    return true;
  }

  /** Log a structured moderation report (no PII) and acknowledge back to the reporter. */
  reportPlayer(c, m) {
    const me = this.players.get(c?.sessionId);
    const targetId = String(m?.targetId || '');
    const target = targetId ? this.players.get(targetId) : null;
    if (!me || !target || target.id === me.id) return false;
    const now = Date.now();
    if (now - (me.lastReportAt || 0) < 3000) return false;
    me.lastReportAt = now;
    const filePath = MoveRoom.moderationLogPath !== undefined
      ? MoveRoom.moderationLogPath
      : (MoveRoom.store ? path.join(process.env.DATA_DIR || 'data', 'moderation.jsonl') : null);
    const entry = recordModerationReport({
      reporterId: me.id, reporterName: me.name,
      targetId: target.id, targetName: target.name,
      reason: String(m?.reason || 'other'), roomId: this.roomId || '', now,
    }, { filePath });
    c.send?.('evt', { kind: 'report_ack', ok: true, reportId: entry.id, targetId: target.id, reason: entry.reason });
    this.tell(me, 'Report received. Thank you for helping keep Starside friendly.', true);
    return true;
  }

  updateMeeting(dt) {
    const m = this.meeting;
    m.timeLeft -= dt;
    for (const [id, at] of Object.entries(m.botAt)) {
      m.botAt[id] = at - dt;
      if (m.botAt[id] > 0) continue;
      delete m.botAt[id];
      const bot = this.bots.get(id), p = this.players.get(id);
      if (!bot || !p) continue;
      const target = bot.meetingVote();
      if (Math.random() < 0.6) this.say(p, bot.meetingLine(target));
      this.castVote(p, target);
    }
    const active = this.activePlayers().filter(a => !a.ghost);
    if (m.timeLeft > 0 && !active.every(a => m.votes[a.id])) return;

    const target = tallyVotes(m.votes, m.callerId);
    const caller = this.players.get(m.callerId);
    if (this.game === 'sabotage') return this.resolveSabotageVote(target, m.votes);
    const open = this.breaks.filter(b => !b.resolved);
    const guilty = target !== 'skip' && open.some(b => b.culpritIds.includes(target));
    let penalized, text;
    if (guilty) {
      penalized = this.players.get(target);
      open.filter(b => b.culpritIds.includes(target)).forEach(b => { b.resolved = true; });
      text = `✅ Correct! ${penalized?.name} broke it. −${RULES.PENALTY} and a strike.`;
    } else {
      penalized = caller;
      const who = target === 'skip' ? 'Nobody was voted out' : `${this.players.get(target)?.name} was innocent`;
      text = `❌ ${who}! ${caller?.name || 'The caller'} takes −${RULES.PENALTY} and a strike for the false alarm.`;
    }
    if (penalized) {
      penalized.score -= RULES.PENALTY;
      penalized.strikes += 1;
      if (penalized.strikes >= RULES.MAX_STRIKES) {
        penalized.out = true;
        this.releaseCarry(penalized);
        text += ` ${penalized.name} is OFF THE TRUCK! 🚪`;
      }
    }
    this.event({ kind: 'verdict', text, target, guilty, penalizedId: penalized?.id, votes: m.votes });
    this.endMeeting();
  }

  /** back to work: every crunch so far has had its meeting, and nobody can call another for 30 s of play */
  endMeeting() {
    this.meeting = null;
    this.phase = 'playing';
    for (const b of this.breaks) b.discussed = true;
    this.meetingCdUntil = (this.elapsed || 0) + SAB.MEETING_COOLDOWN;
    this.sab?.onMeetingEnd();
  }

  resolveSabotageVote(target, votes) {
    this.endMeeting();
    const t = target !== 'skip' ? this.players.get(target) : null;
    if (!t) { this.event({ kind: 'verdict', text: '🤷 No one was voted off. Back to work!', votes }); return; }
    if (this.sab) { // pack the house: a saboteur is out for good; wrongly voted-out crew keep working as ghosts
      if (t.saboteur) { t.out = true; this.releaseCarry(t); this.event({ kind: 'verdict', text: `🎯 ${t.name} WAS a saboteur! They're off the job.`, guilty: true, votes }); }
      else { t.ghost = true; this.event({ kind: 'verdict', text: `😬 ${t.name} was NOT a saboteur. They keep working as a ghost (no votes, no meetings).`, guilty: false, votes }); }
      return;
    }
    if (t.saboteur) {
      this.event({ kind: 'verdict', text: `🎯 ${t.name} WAS the saboteur! The crew wins!`, guilty: true, votes });
      return this.endRound(`The crew caught the saboteur: ${t.name}!`, null, 'crew');
    }
    t.out = true;
    this.releaseCarry(t);
    this.event({ kind: 'verdict', text: `😬 ${t.name} was NOT the saboteur. They're off the truck.`, guilty: false, votes });
    if (!this.activePlayers().some(p => !p.saboteur)) this.endRound('The saboteur outlasted the crew!', null, 'saboteur');
  }

  // ---------- end ----------
  checkEnd() {
    if (this.sab) { // sabotage has its own endings and no clock
      const r = this.sab.checkEnd();
      if (r) this.endRound(r.reason, null, r.winner);
      return;
    }
    const all = [...this.items.values()];
    const remaining = all.filter(i => !ITEM_TYPES[i.type].tool && (i.state === 'floor' || i.state === 'carried' || i.state === 'dolly' || i.state === 'flat'));
    let filled = 0;
    for (const col of this.grid.cells) for (const stack of col) for (const c of stack) if (c) filled++;
    if (this.fitCache?.v !== this.gridVersion || this.fitCache?.n !== remaining.length) {
      this.fitCache = { v: this.gridVersion, n: remaining.length, fits: canFitAny(this.grid, remaining.map(i => i.type)) };
    }
    let doneReason = null;
    if (this.isExact()) {
      const gaps = gridGaps(this.grid);
      if (filled === GRID.W * GRID.D * GRID.H) doneReason = 'Perfect load! The truck is packed to the roof.';
      else if (!remaining.length) doneReason = 'Full load! Everything is in the truck.';
      else if (gaps.empty <= 2 && gaps.open === 0) doneReason = `Full load! Only ${gaps.empty === 1 ? 'one gap' : 'two gaps'} left, buried in the load.`; // holes under the load can't be reached; holes at the top still can
      else if (remaining.length && !this.fitCache.fits && !this.stuckHinted) {
        this.stuckHinted = true;
        this.event({ kind: 'toast', text: '🧩 Nothing else fits! Hold ACTION on the ramp to pull pieces back out and repack.' });
      }
      if (this.fitCache.fits) this.stuckHinted = false;
    } else if (!remaining.length) doneReason = 'Truck loaded!';
    else if (!this.fitCache.fits) doneReason = 'Truck full! Nothing else fits.';
    const done = !!doneReason;
    const humans = [...this.players.values()].filter(p => !p.bot && !p.spectator);
    const noneLeft = (this.activePlayers().length === 0 && this.players.size > 0) || (humans.length > 0 && humans.every(h => h.out) && this.bots.size > 0);
    if (this.game === 'sabotage') {
      if (done) return this.endRound('Perfect load! The crew beat the saboteur.', null, 'crew');
      if (this.timeLeft <= 0) {
        if (!this.overtime) { this.overtime = true; this.event({ kind: 'toast', text: '⏰ Overtime! The crew score is draining. Finish the load before it hits zero!' }); }
        this.drain += 4 * this.lastDt;
        if (this.crewScore() <= 0) return this.endRound('The crew score hit zero. The saboteur wins!', null, 'saboteur');
      }
      if (!this.activePlayers().some(p => !p.saboteur)) return this.endRound('The saboteur outlasted the crew!', null, 'saboteur');
      return;
    }
    if (this.timeLeft <= 0 || done || noneLeft) this.endRound(done ? doneReason : noneLeft ? 'Everyone got kicked off the truck!' : "Time's up!");
  }

  /** Competitive rounds end with the truck driving off; a sloppy load costs whoever placed the wobbly pieces. */
  endRound(reason, forcedWinnerId = null, winners = null) {
    if (this.phase === 'driveoff' || this.phase === 'results') return;
    for (const it of this.items.values()) if (it.moving) this.restoreMoving(it);
    const drive = (this.game === 'classic' && !this.tutorialMode && !forcedWinnerId && this.grid.items.size > 0) || !!this.sab?.driving; // sabotage: the truck leaves when the house is empty
    if (!drive) return this.finishRound(reason, forcedWinnerId, winners);
    for (const p of this.players.values()) { if (p.carry) this.releaseCarry(p); p.loadMode = false; p.task = null; }
    const check = driveOffCheck(this.grid);
    const lost = {};
    for (const d of check.damaged) {
      const it = this.items.get(d.id);
      if (!it) continue;
      it.damaged = d.reason;
      const value = ITEM_TYPES[it.type].pts;
      const payers = d.culpritIds.length ? d.culpritIds : Object.keys(it.earned || {});
      for (const id of payers) { const o = this.players.get(id); if (o) { const amt = Math.round(value / payers.length); o.score -= amt; lost[id] = (lost[id] || 0) + amt; } }
      d.name = ITEM_TYPES[it.type].label;
      d.by = payers.map(id => this.players.get(id)?.name).filter(Boolean).join(' + ');
    }
    this.driveoff = { ...check, lost: Object.entries(lost).map(([id, amt]) => ({ id, name: this.players.get(id)?.name, amt })) };

    // final tally: who placed each piece still in the truck, how well, and in what condition
    const tally = {};
    const row = (id) => (tally[id] ||= { pieces: 0, base: 0, condition: 0, placement: 0, damage: 0, final: 0 });
    for (const it of this.items.values()) {
      if (it.state !== 'loaded') continue;
      const payees = Object.keys(it.earned || {});
      if (!payees.length) continue;
      const full = Math.round(ITEM_TYPES[it.type].pts / payees.length);
      if (it.damaged) { // still counts as placed; the damage line takes it away
        for (const pid of payees) { const r = row(pid); r.pieces++; const b = it.moved ? it.earned[pid] : full; r.base += b; r.condition += it.earned[pid] - b; }
        continue;
      }
      const { q } = placementQuality(this.grid, it.id);
      for (const pid of payees) {
        const o = this.players.get(pid); if (!o) continue;
        const share = it.earned[pid], fin = Math.round(share * (o.role === 'loader' ? 1 - (1 - q) * ROLE_TUNE.loaderPenalty : q)), r = row(pid);
        r.pieces++; const b = it.moved ? share : full; r.base += b; r.condition += share - b; r.placement += fin - share;
        o.score += fin - share; it.earned[pid] = fin;
      }
    }
    for (const l of this.driveoff.lost) row(l.id).damage -= l.amt;
    // final = what those pieces are worth now (other bonuses/penalties in the round are separate)
    for (const r of Object.values(tally)) r.final = r.base + r.condition + r.placement + r.damage;
    this.tally = tally;
    this.pendingEnd = [reason, forcedWinnerId, winners];
    this.phase = 'driveoff';
    this.driveT = check.damaged.length ? 8 : 6; // ramp in, shutter down, then the drive
    this.event({ kind: 'driveoff', safety: check.safety, damaged: check.damaged.map(d => ({ id: d.id, name: d.name, reason: d.reason, by: d.by })) });
  }

  finishRound(reason, forcedWinnerId = null, winners = null) {
    this.phase = 'results';
    if (this.rec?.events.length) { try { saveRecording({ ...this.rec, ids: undefined, at: undefined }); } catch (e) { console.error('replay not saved:', e.message); } }
    this.rec = null;
    const players = [...this.players.values()].filter(p => !p.spectator)
      .map(p => ({ id: p.id, name: p.name, char: p.char, score: p.score, strikes: p.strikes, out: p.out, loaded: p.loaded, breaks: p.breaks || 0, bot: !!p.bot }))
      .sort((a, b) => b.score - a.score);
    const sab = [...this.players.values()].find(p => p.saboteur);
    let winner = (forcedWinnerId && players.find(p => p.id === forcedWinnerId)) || players.find(p => !p.out) || null;
    if (winners === 'saboteur' && sab) winner = players.find(p => p.id === sab.id) || winner;
    if (this.sab && winners === 'crew') winner = players.find(p => !this.players.get(p.id)?.saboteur) || winner;
    if (winners === 'crew') winner = players.find(p => sab ? p.id !== sab.id : true) || winner;
    const teams = this.teamScores()?.sort((a, b) => b.score - a.score) || null;
    const tie = teams && teams.length > 1 && teams[0].score === teams[1].score;
    const teamWinner = !teams ? null : forcedWinnerId ? this.players.get(forcedWinnerId)?.team || null : tie ? null : teams[0].t; // a tie: no team wins
    if (teams) winner = teamWinner ? players.find(p => this.players.get(p.id)?.team === teamWinner) || null : null; // the team's top scorer
    const loaded = [...this.items.values()].filter(i => i.state === 'loaded' && !i.damaged);
    const teamTotal = loaded.reduce((s, i) => s + Object.values(i.earned || {}).reduce((a, b) => a + b, 0), 0);
    const unresolved = this.breaks.filter(b => !b.resolved).map(b => ({
      type: ITEM_TYPES[b.type].label,
      culprits: b.culpritIds.map(id => this.players.get(id)?.name || 'a mover who left').join(' + '),
    }));
    const movers = [...this.players.values()].filter(p => !p.spectator);
    const best = (key) => movers.reduce((b, p) => ((p[key] || 0) > (b?.[key] || 0) ? p : b), null);
    // performance awards: funny titles, earned from what each mover actually did (none for a zero)
    const awards = [
      ['loaded', '📦 Professional Stacker'], ['helps', '💪 Certified Couch Wrestler'], ['wraps', '🧣 Furniture Whisperer'], ['unloads', '🧩 Certified Box Goblin'],
      ['packed', '🩹 Packing Tape Enthusiast'], ['breaks', '💥 Fragile’s Worst Enemy'], ['strikes', '🚨 Walking Insurance Claim'],
    ].map(([k, title]) => { const p = best(k); return p ? { id: p.id, name: p.name, title, value: p[k] } : null; }).filter(Boolean);
    this.results = { reason, awards, players, winnerId: winner?.id || null, teamTotal, unresolved, loadedCount: loaded.length, totalItems: this.items.size, broken: this.breaks.length, difficulty: this.bots.size ? this.difficulty : null, tally: this.tally || null,
      driveoff: this.driveoff ? { safety: this.driveoff.safety, damaged: this.driveoff.damaged.map(d => ({ name: d.name, reason: d.reason, by: d.by })), lost: this.driveoff.lost } : null,
      teams, winTeam: teamWinner, sabotage: this.sab ? this.sab.results() : null, game: this.game, winners, saboteurId: sab?.id || null, saboteurName: sab?.name || null, crewScore: this.game === 'sabotage' ? this.crewScore() : null };
    for (const p of this.players.values()) { if (p.carry) this.releaseCarry(p); p.loadMode = false; p.task = null; }
    this.event({ kind: 'end' });
    if (isTestMode() && !this.demo) testLog({ kind: 'round_end', mode: this.mode, game: this.game, reason, durationS: Math.round(this.testT || 0), scores: players.map(p => ({ name: p.name, score: p.score, bot: p.bot })) });
    this.recordResults();
    if (this.quick) { if (this.listing) Promise.resolve().then(() => this.unlock()).catch(() => {}); this.autoStartAt = 30; }
  }

  /** did this mover actually play? loaded or helped lift something, wrapped, repacked, or (sabotage) voted in a meeting */
  tookPart(p) { return (p.loaded || 0) + (p.helps || 0) + (p.wraps || 0) + (p.unloads || 0) + (p.votes || 0) > 0; }

  /** Save stats + leaderboard entries for human players (never blocks the game). */
  recordResults() {
    const store = MoveRoom.store, r = this.results;
    if (!store || !r || this.demo || this.tutorialMode) return;
    r.xp = {};
    const saves = [], earners = [];
    store.event('round_end').catch(() => {});
    for (const p of this.players.values()) {
      if (p.bot || p.spectator || !p.email) continue;
      if (!this.tookPart(p)) continue; // AFK: standing around all round doesn't count as a move (unlocks are earned)
      const won = r.sabotage ? (r.winners === 'saboteur' ? !!p.saboteur : r.winners === 'crew' && !p.saboteur) : r.teams ? !!r.winTeam && p.team === r.winTeam : r.game === 'sabotage' ? (r.winners === 'saboteur' ? p.id === r.saboteurId : p.id !== r.saboteurId && r.winners === 'crew') : r.winnerId === p.id;
      const xp = xpForRound({ loaded: p.loaded, wraps: p.wraps, helps: p.helps, packed: p.packed, breaks: p.breaks, won, daily: !!this.level?.daily, weekly: isWeekKey(this.level?.daily) });
      if (r.xp) r.xp[p.id] = xp; // shown on the results invoice
      saves.push(store.recordGame(p.email, { won, loaded: p.loaded, xp }).catch(() => {}));
      earners.push(p);
      if (this.boardOpen) store.addScore({ day: this.level.daily, email: p.email, name: p.name, score: p.score, detail: `${this.level.name} · ${this.mode === 'load' ? 'Full load' : this.mode}` }).catch(() => {});
    }
    // a real-world employee benefit for qualifying movers (once the round is saved): told only to them
    if (store.getSetting) Promise.all(saves).then(() => rewardsAfterRound(store, earners)).then(list => {
      for (const { id, reward } of list) this.clients.find(c => c.sessionId === id)?.send('evt', { kind: 'reward', offer: reward.offer, pct: reward.pct, area: reward.area });
    }).catch(() => {});
  }

  /** The server is about to restart (a new version going live): tell everyone first, so it isn't a mystery freeze. */
  onBeforeShutdown() {
    this.event({ kind: 'restart' });
    this.broadcastSnap?.();
    return new Promise(res => setTimeout(() => { this.disconnect(4001).catch(() => {}).finally(res); }, 600));
  }

  onUncaughtException(err, method) {
    // Colyseus wraps auth failures with the client object and its sign-in options.
    console.error('room error in', method, err.message);
    MoveRoom.store?.logError({ where: 'room:' + method, message: err.message, stack: err.stack, ua: '' }).catch(() => {});
  }

  /** Send the snapshot with only the items that changed since the last one; every item again once a second, when someone
   *  joins and when the house changes (clients merge with shared/snap.js). Cuts the bytes per update about three-fold. */
  broadcastSnap() {
    this.snapN = (this.snapN || 0) + 1;
    const full = this.forceFull || !this.sentItems || this.snapN % (this.demo ? 7 : 20) === 0;
    if (full) this.sentItems = new Map();
    const s = this.snapshot(this.sentItems);
    if (!full) s.itemsDelta = true;
    this.forceFull = false;
    this.broadcast('snap', s);
  }

  snapshot(sent = null) {
    const players = [...this.players.values()].map(p => ({
      id: p.id, name: p.name, char: p.char, x: +p.x.toFixed(2), z: +p.z.toFixed(2), face: +p.face.toFixed(2),
      carry: p.carry, loadMode: p.loadMode, cursor: p.loadMode ? p.cursor : null, score: p.score, loaded: p.loaded || 0, strikes: p.strikes,
      out: p.out, downed: !!p.downed, reviveProg: +(p.reviveProg || 0).toFixed(3), ...(p.reviverId ? { reviverId: p.reviverId } : {}), spectator: p.spectator, task: p.task, team: p.team || 0, ...(p.ghost ? { ghost: true } : {}), unloading: !!p.unloading && !p.carry, dolly: p.dolly || null, flatDolly: p.flatDolly || null, dashCd: +p.dashCd.toFixed(1), dashing: p.dashT > 0, energy: +(p.energy ?? 1).toFixed(2), injured: +(p.injuredT || 0).toFixed(1),
      room: this.level.roomAt(p.x, p.z), setup: p.setup || null, bot: !!p.bot, away: !!p.away, suit: p.suit || 'classic', ...(p.char === 'custom' && p.custom ? { custom: p.custom } : {}), ready: !!p.ready, ...(p.local ? { local: true } : {}),
    }));
    const items = [];
    let loadedCount = 0;
    for (const i of this.items.values()) {
      if (i.state === 'loaded') loadedCount++;
      if (i.state === 'broken') continue;
      const previous = sent?.get(i.id);
      // Ordinary furniture often stays untouched for hundreds of ticks.
      // Never reuse a comparison for mutable stacks, tasks or packed geometry.
      const simple = sent && i.state === 'floor' && !i.task && i.g === null &&
        !i.tell && !i.shownType && !i.pulled && i.count == null && i.look == null &&
        i.type !== 'stuff' && i.type !== 'roomflats' && i.type !== 'dolly' && i.type !== 'flatdolly';
      if (simple && previous?.simple && previous.x === i.x && previous.z === i.z &&
          previous.type === i.type && previous.wrapped === i.wrapped &&
          previous.assembled === i.assembled && previous.n === i.carriers.length &&
          previous.damaged === !!i.damaged) continue;
      const item = {
        id: i.id, type: i.shownType || i.type, x: +i.x.toFixed(2), ...(i.tell ? { tell: i.tell } : {}), z: +i.z.toFixed(2), state: i.state, wrapped: i.wrapped,
        assembled: i.assembled, g: i.g, n: i.carriers.length, damaged: i.damaged ? 1 : 0, ...(i.pulled && i.value < 1 ? { value: +i.value.toFixed(2) } : {}), ...(i.count != null ? { count: i.count } : {}), ...(i.look != null ? { look: i.look } : {}), ...(i.type === 'stuff' || i.type === 'roomflats' ? { room: i.room } : {}),
        ...(i.type === 'dolly' ? { stack: i.stack, uses: i.uses, strain: i.strain, pusher: i.pusher } : {}), ...(i.state === 'dolly' ? { on: i.dollyId } : {}), ...(i.type === 'flatdolly' ? { piece: i.piece, pusher: i.pusher, stack: i.stack || [], wobble: +(i.wobble || 0).toFixed(2), rot: i.rot || 0 } : {}), ...(i.state === 'flat' ? { on: i.flatId } : {}),
        task: i.task ? { kind: i.task.kind, p: +i.task.progress.toFixed(2) } : null,
      };
      if (sent) {
        const key = JSON.stringify(item);
        sent.set(i.id, simple ? {
          key, simple: true, x: i.x, z: i.z, type: i.type, wrapped: i.wrapped,
          assembled: i.assembled, n: i.carriers.length, damaged: !!i.damaged,
        } : { key });
        if (previous?.key === key) continue;
      }
      items.push(item);
    }
    return {
      phase: this.phase, mode: this.mode, hostId: this.hostId, kicked: [...this.kicked.values()].map(({ id, name }) => ({ id, name })), timeLeft: Math.max(0, Math.round(this.timeLeft)),
      ...(isTestMode() ? { testLeft: Math.max(0, Math.round(300 - (this.testT || 0))) } : {}),
      countdown: this.phase === 'countdown' ? Math.ceil(this.countdown) : 0, driveT: this.phase === 'driveoff' ? +this.driveT.toFixed(2) : 0,
      canCallOut: this.canCallOut(), meetingCd: Math.max(0, Math.ceil((this.meetingCdUntil || 0) - (this.elapsed || 0))),
      game: this.game, overtime: !!this.overtime, sab: this.sab ? this.sab.snapshot() : null, crewScore: this.game === 'sabotage' ? this.crewScore() : null,
      duels: [...(this.duels?.values() || [])].map(d => ({ item: d.item, a: d.a, b: d.b, t: +Math.max(0, d.t).toFixed(1), ca: +d.ca.toFixed(1), cb: +d.cb.toFixed(1) })),
      quick: this.quick, autoStart: this.quick && this.autoStartAt > 0 ? Math.ceil(this.autoStartAt) : 0, twist: this.twist, zeroG: this.zeroG,
      daily: this.daily, ranked: this.ranked, tutorial: this.tutorial && this.tutorial.step >= 0 ? { step: this.tutorial.step, total: this.tutorial.total, text: this.tutorial.text, target: this.tutorial.target, completed: !!this.tutorial.completed } : null,
      floors: this.floors,
      level: { seed: this.level.seed, code: this.level.classic || this.level.tutorial ? null : houseCode(this.level.seed), classic: !!this.level.classic, exact: !!this.level.exact, mansion: !!this.level.mansion, floors: this.level.floors || 1, ...(this.level.soloOnly ? { soloOnly: true } : {}), theme: this.level.theme?.name || null, tutorial: !!this.level.tutorial, daily: this.level.daily || null, name: this.level.name, rooms: this.level.rooms.length, yard: this.level.yardDistance }, difficulty: this.difficulty, solo: this.solo, crewSize: this.crewSize, teamN: this.teamN, teams: this.teamScores(),
      loadedCount, totalItems: this.items.size,
      players, items, cat: { x: +this.cat.x.toFixed(2), z: +this.cat.z.toFixed(2), face: this.cat.face || 0, ...(this.twist === 'pup' ? { dog: true, dash: !!this.pup?.dash } : {}) },
      openBreaks: this.breaks.filter(b => !b.resolved).length,
      meeting: this.meeting ? { callerId: this.meeting.callerId, timeLeft: Math.ceil(this.meeting.timeLeft), voted: Object.keys(this.meeting.votes) } : null,
      results: this.phase === 'results' ? this.results : null,
    };
  }
}
