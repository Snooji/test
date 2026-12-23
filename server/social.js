// Friends and invites. Players find each other by a short friend code (or from the same crew); both sides have to agree;
// nobody's email is ever shown. A friend in your crew can be invited: the invite waits ten minutes for them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { isContractKey, streakFrom, REPORT_REASONS } from '../shared/logic.js';
import { verifyToken, verifyAccount, cleanEmail, friendSecret, tokenFor, accountToken } from './signups.js';
import { clientIp, limiter } from './security.js';

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** a stable, short, public code for a player (derived from a secret + their email, so it can't be reversed to the email) */
export function friendCode(email) {
  const h = crypto.createHmac('sha256', friendSecret()).update('friend:' + cleanEmail(email)).digest();
  const c = Array.from(h.subarray(0, 8), b => ALPHA[b % ALPHA.length]).join('');
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}
const entry = (u) => ({ code: friendCode(u.email), name: u.name, email: cleanEmail(u.email) });
const pub = (e) => ({ code: e.code, name: e.name });
const empty = () => ({ friends: [], incoming: [], outgoing: [] });

export async function getSocial(store, email) {
  const d = (await store.getSocial(cleanEmail(email))) || empty();
  return { friends: d.friends.map(pub), incoming: d.incoming.map(pub), outgoing: d.outgoing.map(pub), _raw: d };
}
const raw = async (store, email) => (await store.getSocial(cleanEmail(email))) || empty();
const has = (list, code) => list.some(e => e.code === code);

// shortcut: friend changes run one at a time in this process (each reads two records, then writes both); more than one server needs a database transaction
let turn = Promise.resolve();
const inTurn = (fn) => (...args) => { const run = turn.then(() => fn(...args)); turn = run.catch(() => {}); return run; };

/** from asks to be friends with to (or accepts a request to): 'sent' | 'friends' | 'already' | 'self' */
export const requestFriend = inTurn(async (store, from, to) => {
  if (cleanEmail(from.email) === cleanEmail(to.email)) return 'self';
  const f = await raw(store, from.email), t = await raw(store, to.email), fe = entry(from), te = entry(to);
  if (has(f.friends, te.code)) return 'already';
  if (has(t.incoming, fe.code) || has(f.outgoing, te.code)) return has(f.incoming, te.code) ? await befriend() : 'already';
  if (has(f.incoming, te.code)) return await befriend();
  f.outgoing.push(te); t.incoming.push(fe);
  await store.setSocial(cleanEmail(from.email), f); await store.setSocial(cleanEmail(to.email), t);
  return 'sent';
  async function befriend() {
    f.incoming = f.incoming.filter(e => e.code !== te.code); f.outgoing = f.outgoing.filter(e => e.code !== te.code);
    t.incoming = t.incoming.filter(e => e.code !== fe.code); t.outgoing = t.outgoing.filter(e => e.code !== fe.code);
    f.friends.push(te); t.friends.push(fe);
    await store.setSocial(cleanEmail(from.email), f); await store.setSocial(cleanEmail(to.email), t);
    return 'friends';
  }
});
/** remove a friend (or cancel/decline a request) by their code, on both sides */
export const removeFriend = inTurn(async (store, email, code) => {
  const me = await raw(store, email), other = [...me.friends, ...me.incoming, ...me.outgoing].find(e => e.code === code);
  const mc = friendCode(email);
  for (const l of ['friends', 'incoming', 'outgoing']) me[l] = me[l].filter(e => e.code !== code);
  await store.setSocial(cleanEmail(email), me);
  if (other) { const o = await raw(store, other.email); for (const l of ['friends', 'incoming', 'outgoing']) o[l] = o[l].filter(e => e.code !== mc); await store.setSocial(other.email, o); }
});

// ---- invites: in memory (they only matter for ten minutes) ----
const INVITE_TTL = 10 * 60_000;
const invites = new Map(); // email → [{ from, fromCode, room, at }]
/** from invites a friend to their crew (a room id); false unless they really are friends */
export async function pushInvite(store, from, toEmail, room, { now = Date.now() } = {}) {
  const f = await raw(store, from.email);
  if (!has(f.friends, friendCode(toEmail)) || !/^[\w-]{4,40}$/.test(String(room))) return false;
  const k = cleanEmail(toEmail), list = (invites.get(k) || []).filter(i => now - i.at < INVITE_TTL && i.room !== room);
  list.push({ from: from.name, fromCode: friendCode(from.email), room: String(room), at: now });
  invites.set(k, list.slice(-5));
  return true;
}
/** the invites waiting for someone (public fields only) */
export function invitesFor(email, { now = Date.now() } = {}) {
  const k = cleanEmail(email), list = (invites.get(k) || []).filter(i => now - i.at < INVITE_TTL);
  if (list.length) invites.set(k, list); else invites.delete(k);
  return list.map(({ from, fromCode, room, at }) => ({ from, fromCode, room, at }));
}
export const dismissInvite = (email, room) => { const k = cleanEmail(email); invites.set(k, (invites.get(k) || []).filter(i => i.room !== room)); };

// Device link: a signed-in device shows a short one-time code; typing it on another device (the iOS Home Screen app keeps its own
// storage, separate from Safari) signs that one in too. Works with email on or off; the code lives five minutes and works once.
const LINK_TTL = 5 * 60 * 1000, linkCodes = new Map();
export function makeLinkCode(email, name, { now = Date.now() } = {}) {
  for (const [k, v] of linkCodes) if (v.exp < now) linkCodes.delete(k);
  for (const [k, v] of linkCodes) if (v.email === cleanEmail(email)) linkCodes.delete(k); // one live code per player
  const c = Array.from(crypto.randomBytes(8), b => ALPHA[b % ALPHA.length]).join('');
  const code = `${c.slice(0, 4)}-${c.slice(4)}`;
  linkCodes.set(code, { email: cleanEmail(email), name, exp: now + LINK_TTL });
  return { code, ttl: LINK_TTL / 1000 };
}
/** trade a link code for a sign-in (single use); null when unknown or expired */
export function redeemLinkCode(raw, { now = Date.now() } = {}) {
  const code = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{4})(.{4})$/, '$1-$2'), v = linkCodes.get(code);
  if (!v || v.exp < now) { linkCodes.delete(code); return null; }
  linkCodes.delete(code);
  return { token: tokenFor(v.email), account: accountToken(v.email), name: v.name, email: v.email };
}
const linkTries = limiter(12, 10 * 60_000); // guesses per visitor

export function socialRoutes(app, express, store) {
  const json = express.json({ limit: '2kb' });
  const who = async (req) => {
    const email = cleanEmail(req.get('x-sm-email')), token = String(req.get('x-sm-token') || ''), account = String(req.get('x-sm-account') || '');
    if (!verifyToken(email, token) || !verifyAccount(email, account)) return null;
    const row = await store.getSignup(email);
    return { email, name: row?.name || 'Mover' };
  };
  app.post('/api/link/create', json, async (req, res) => {
    const me = await who(req); if (!me) return res.status(401).json({ error: 'Clock in first.' });
    res.json(makeLinkCode(me.email, me.name));
  });
  app.post('/api/link/redeem', json, (req, res) => {
    if (!linkTries.hit(clientIp(req))) return res.status(429).json({ error: 'Too many tries. Wait a few minutes.' });
    const j = redeemLinkCode(req.body?.code);
    if (!j) return res.status(400).json({ error: 'That link code is wrong or has expired. Get a new one on the device you are signed in on.' });
    res.json(j);
  });
  app.get('/api/friends', async (req, res) => {
    const me = await who(req); if (!me) return res.status(401).json({ error: 'Clock in first.' });
    const s = await getSocial(store, me.email);
    res.json({ code: friendCode(me.email), friends: s.friends, incoming: s.incoming, outgoing: s.outgoing, invites: invitesFor(me.email) });
  });
  app.post('/api/friends/add', json, async (req, res) => {
    const me = await who(req); if (!me) return res.status(401).json({ error: 'Clock in first.' });
    const code = String(req.body?.code || '').trim().toUpperCase();
    const target = code && (await store.findSocialByCode?.(code)) || (code && await findByCode(store, code));
    if (!target) return res.status(404).json({ error: 'No mover has that friend code.' });
    res.json({ result: await requestFriend(store, me, target) });
  });
  app.post('/api/friends/remove', json, async (req, res) => {
    const me = await who(req); if (!me) return res.status(401).json({ error: 'Clock in first.' });
    await removeFriend(store, me.email, String(req.body?.code || '').toUpperCase()); res.json({ ok: true });
  });
  // the board among me and my friends (never emails): same day/week keys as the public board
  app.get('/api/leaderboard/friends', async (req, res) => {
    const me = await who(req); if (!me) return res.status(401).json({ error: 'Clock in first.' });
    const day = isContractKey(req.query.day) ? req.query.day : new Date().toISOString().slice(0, 10);
    const d = await raw(store, me.email), mine = new Set([me.email, ...d.friends.map(f => cleanEmail(f.email))]);
    const rows = await store.topScores(day, 20, [...mine]);
    res.json({ day, rows: rows.map(r => ({ name: r.name, score: r.score, detail: r.detail, me: cleanEmail(r.email) === me.email })) });
  });
  // consecutive days with a daily contract finished
  app.get('/api/streak', async (req, res) => {
    const email = cleanEmail(req.get('x-sm-email')); // like /api/profile: the play token is enough for your own streak
    if (!verifyToken(email, String(req.get('x-sm-token') || ''))) return res.status(401).json({ error: 'Clock in first.' });
    res.json(streakFrom(await store.playedDays(email)));
  });
  app.post('/api/invites/dismiss', json, async (req, res) => {
    const me = await who(req); if (!me) return res.status(401).json({ error: 'Clock in first.' });
    dismissInvite(me.email, String(req.body?.room || '')); res.json({ ok: true });
  });
}
/** find a signed-up player by friend code (codes are derived, so check each registered player) */
async function findByCode(store, code) {
  for (const s of await store.listSignups()) if (friendCode(s.email) === code) return { email: s.email, name: s.name };
  return null;
}

// ---- moderation reports: structured log (no PII — no emails or IPs), in-memory + optional JSONL file ----
const MAX_MOD_LOG = 1000;
const moderationLog = [];

/** Record a structured player moderation report (no PII). Returns the recorded entry. */
export function recordModerationReport({ reporterId, reporterName, targetId, targetName, reason, roomId = '', now = Date.now() }, { filePath = null } = {}) {
  const cleanReason = REPORT_REASONS.includes(reason) ? reason : 'other';
  const entry = {
    id: `rep_${now}_${crypto.randomBytes(4).toString('hex')}`,
    reporterId: String(reporterId || '').slice(0, 64),
    reporterName: String(reporterName || '').slice(0, 32),
    targetId: String(targetId || '').slice(0, 64),
    targetName: String(targetName || '').slice(0, 32),
    reason: cleanReason,
    roomId: String(roomId || '').slice(0, 64),
    timestamp: new Date(now).toISOString(),
  };
  moderationLog.push(entry);
  if (moderationLog.length > MAX_MOD_LOG) moderationLog.splice(0, moderationLog.length - MAX_MOD_LOG);
  if (filePath) {
    try { fs.appendFileSync(filePath, JSON.stringify(entry) + '\n', { mode: 0o600 }); } catch { /* ignore */ }
  }
  return entry;
}

export function getModerationLog() { return moderationLog.slice(); }
/** the newest reports for the admin page, newest first: from the file (survives restarts), else from memory */
export function recentReports(filePath, limit = 50) {
  let rows = moderationLog;
  try { rows = fs.readFileSync(filePath, 'utf8').split('\n').flatMap(l => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } }); } catch { /* no file yet */ }
  return rows.slice(-limit).reverse();
}
export function clearModerationLog() { moderationLog.length = 0; }
