// Persistence: signups (with consent), funnel counters, daily leaderboard, player profiles, error log.
// PgStore when DATABASE_URL is set (survives redeploys anywhere); FileStore otherwise (a JSON file in DATA_DIR).
import fs from 'node:fs';
import path from 'node:path';
import { suitCredits } from '../shared/logic.js';

const now = () => new Date().toISOString();
const today = () => now().slice(0, 10);
const MAX_ERRORS = 200;

export class FileStore {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.file = path.join(dir, 'store.json');
    this.d = { signups: {}, events: {}, scores: {}, profiles: {}, errors: [], conversions: [], settings: {}, rewards: [], leads: {}, outbox: [], social: {} };
    if (fs.existsSync(this.file)) {
      try { Object.assign(this.d, JSON.parse(fs.readFileSync(this.file, 'utf8'))); } catch { /* corrupt: start fresh, keep the file */ fs.copyFileSync(this.file, this.file + '.bad'); }
    } else {
      // one-time import of the original append-only signup log
      const legacy = path.join(dir, 'signups.jsonl');
      if (fs.existsSync(legacy)) {
        for (const line of fs.readFileSync(legacy, 'utf8').split('\n')) {
          try { const r = JSON.parse(line); this.d.signups[r.email] = { email: r.email, name: r.name, marketing: true, confirmed: null, unsubscribed: false, created_at: this.d.signups[r.email]?.created_at || r.ts, last_seen: r.ts }; } catch { /* skip blank lines */ }
        }
        this.save(true);
      }
    }
  }
  async init() {}
  save(now_ = false) {
    const write = () => { this.timer = null; const tmp = this.file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(this.d), { mode: 0o600 }); fs.renameSync(tmp, this.file); }; // owner-only file: emails live here
    if (now_) { clearTimeout(this.timer); write(); } else this.timer ??= setTimeout(write, 400); // never pushed back: under steady traffic it would not fire
  }
  async flush() { this.save(true); }

  /** one record per email. marketing only ever turns on with an explicit yes (and records when/where); the onboarding
   *  version, anonymous session and referral are kept from the first visit */
  async upsertSignup({ name, email, marketing, variant = null, sid = null, ref = null, source = 'hire_form' }) {
    const r = this.d.signups[email];
    const consent = marketing ? { consent_at: now(), consent_source: source } : {};
    if (r) {
      const m = r.unsubscribed ? !!marketing : (r.marketing || !!marketing);
      Object.assign(r, { name, last_seen: now(), marketing: m, unsubscribed: r.unsubscribed && !marketing, ...(marketing && !r.marketing ? consent : {}) });
      r.variant ??= variant; r.sid ??= sid; r.ref ??= ref;
    } else this.d.signups[email] = { email, name, marketing: !!marketing, confirmed: null, unsubscribed: false, created_at: now(), last_seen: now(), consent_at: null, consent_source: null, ...consent, variant, sid, ref };
    this.save();
    return { isNew: !r };
  }
  async getSignup(email) { return this.d.signups[email] || null; }
  async listSignups() { return Object.values(this.d.signups).sort((a, b) => a.created_at.localeCompare(b.created_at)); }
  async confirm(email) { const r = this.d.signups[email]; if (r) { r.confirmed = true; this.save(); } return !!r; }
  async unsubscribe(email) { const r = this.d.signups[email]; if (r) { r.unsubscribed = true; r.marketing = false; this.save(); } return !!r; }
  async setMarketing(email, on) { const r = this.d.signups[email]; if (r) { r.marketing = !!on; r.unsubscribed = !on; this.save(); } return !!r; }
  async event(name, n = 1) { const k = today() + '|' + name; this.d.events[k] = (this.d.events[k] || 0) + n; this.save(); }
  async funnel(days) {
    const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
    return Object.entries(this.d.events).map(([k, n]) => { const [day, name] = k.split('|'); return { day, name, n }; }).filter(r => r.day >= since);
  }
  async addScore({ day, email, name, score, detail }) {
    const byDay = (this.d.scores[day] ||= {});
    const cur = byDay[email];
    if (!cur || score > cur.score) byDay[email] = { email, name, score, detail, at: now() };
    this.save();
  }
  async topScores(day, limit, emails = null) {
    return Object.values(this.d.scores[day] || {})
      .filter(row => emails === null || emails.includes(row.email))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
  async playedDays(email) { return Object.entries(this.d.scores).filter(([day, by]) => /^\d{4}-\d{2}-\d{2}$/.test(day) && by[email]).map(([day]) => day); }
  async getProfile(email) { return { email, games: 0, wins: 0, loaded: 0, xp: 0, ...(this.d.profiles[email] || {}) }; }
  async buySuit(email, suit) {
    const p = this.d.profiles[email];
    if (!p || (!p.ownedSuits?.includes(suit.id) && suitCredits(p) < suit.cost)) return null;
    p.ownedSuits ??= [];
    if (!p.ownedSuits.includes(suit.id)) {
      p.ownedSuits.push(suit.id);
      p.suitSpent = (p.suitSpent || 0) + suit.cost;
      this.save(true);
    }
    return this.getProfile(email);
  }
  async recordGame(email, { won, loaded, xp = 0 }) {
    const p = (this.d.profiles[email] ||= { games: 0, wins: 0, loaded: 0, xp: 0 });
    p.games++; if (won) p.wins++; p.loaded += loaded || 0; p.xp = (p.xp || 0) + (xp || 0);
    this.save();
  }
  async logError(e) { this.d.errors.unshift({ ...e, at: now() }); this.d.errors.length = Math.min(this.d.errors.length, MAX_ERRORS); this.save(); }
  async addConversion({ type, email, name, value, source, note }) {
    (this.d.conversions ||= []).unshift({ at: now(), type, email: (email || '').toLowerCase(), name: name || '', value: Number(value) || 0, source, note: note || '' });
    await this.event(type);
    this.save();
  }
  async listConversions(limit) {
    return (this.d.conversions || []).slice(0, limit).map(c => ({ ...c, player: !!(c.email && this.d.signups[c.email]) }));
  }
  async recentErrors(limit) { return this.d.errors.slice(0, limit); }

  // ---- settings (admin-controlled campaign etc.), rewards, leads, integration outbox ----
  async getSocial(email) { return this.d.social?.[email] ? JSON.parse(JSON.stringify(this.d.social[email])) : null; }
  async setSocial(email, doc) { (this.d.social ||= {})[email] = doc; this.save(); }
  async getSetting(k) { return this.d.settings?.[k] ?? null; }
  async setSetting(k, v) { (this.d.settings ||= {})[k] = v; this.save(); }
  async addReward(r) { (this.d.rewards ||= []).push(r); this.save(); }
  async listRewards(email = null) { return (this.d.rewards || []).filter(r => !email || r.email === email).map(r => ({ ...r })); }
  async findReward(where) { return (this.d.rewards || []).find(r => Object.entries(where).every(([k, v]) => r[k] === v)) || null; }
  async updateReward(id, patch) { const r = (this.d.rewards || []).find(x => x.id === id); if (r) { Object.assign(r, patch); this.save(); } return r ? { ...r } : null; }
  async upsertLead(email, data) { const cur = (this.d.leads ||= {})[email]; this.d.leads[email] = { ...(cur || { email, created_at: now() }), ...data, updated_at: now() }; this.save(); return { ...this.d.leads[email] }; }
  async getLead(email) { return this.d.leads?.[email] ? { ...this.d.leads[email] } : null; }
  async listLeads() { return Object.values(this.d.leads || {}).map(l => ({ ...l })); }
  async addOutbox(m) { (this.d.outbox ||= []).push(m); if (this.d.outbox.length > 2000) this.d.outbox = this.d.outbox.filter(x => !x.sent_at).concat(this.d.outbox.filter(x => x.sent_at).slice(-500)); this.save(); }
  async listOutbox() { return (this.d.outbox || []).map(m => ({ ...m, data: m.data })); }
  async updateOutbox(id, patch) { const m = (this.d.outbox || []).find(x => x.id === id); if (m) { Object.assign(m, patch); this.save(); } }
}

export class PgStore {
  constructor(pool) { this.pool = pool; }
  q(sql, args = []) { return this.pool.query(sql, args); }
  async init() {
    await this.q(`create table if not exists signups (email text primary key, name text, marketing boolean, confirmed boolean, unsubscribed boolean default false, created_at text, last_seen text)`);
    await this.q(`create table if not exists events (day text, name text, n integer, primary key (day, name))`);
    await this.q(`create table if not exists scores (day text, email text, name text, score integer, detail text, at text, primary key (day, email))`);
    await this.q(`create table if not exists profiles (email text primary key, games integer, wins integer, loaded integer)`);
    await this.q(`create table if not exists errors (id serial primary key, at text, where_ text, message text, stack text, ua text)`);
    await this.q(`create table if not exists conversions (id serial primary key, at text, type text, email text, name text, value integer, source text, note text)`);
    for (const col of ['consent_at', 'consent_source', 'variant', 'sid', 'ref']) await this.q(`alter table signups add column if not exists ${col} text`);
    await this.q('alter table profiles add column if not exists xp integer default 0');
    await this.q('alter table profiles add column if not exists suit_spent integer not null default 0');
    await this.q("alter table profiles add column if not exists owned_suits text not null default ','");
    await this.q(`create table if not exists settings (k text primary key, v jsonb)`);
    await this.q(`create table if not exists rewards (id text primary key, email text, campaign_id text, code text unique, data jsonb)`);
    await this.q(`create table if not exists leads (email text primary key, data jsonb)`);
    await this.q(`create table if not exists social (email text primary key, data jsonb)`);
    await this.q(`create table if not exists outbox (id text primary key, data jsonb)`);
  }
  async flush() {}
  async upsertSignup({ name, email, marketing, variant = null, sid = null, ref = null, source = 'hire_form' }) {
    const { rows } = await this.q('select marketing, unsubscribed from signups where email = $1', [email]);
    if (rows.length) {
      const r = rows[0];
      const m = r.unsubscribed ? !!marketing : (r.marketing || !!marketing);
      const newConsent = marketing && !r.marketing;
      await this.q(`update signups set name = $2, last_seen = $3, marketing = $4, unsubscribed = $5,
        consent_at = case when $6 then $3 else consent_at end, consent_source = case when $6 then $7 else consent_source end,
        variant = coalesce(variant, $8), sid = coalesce(sid, $9), ref = coalesce(ref, $10) where email = $1`,
      [email, name, now(), m, r.unsubscribed && !marketing, newConsent, source, variant, sid, ref]);
      return { isNew: false };
    }
    await this.q(`insert into signups (email, name, marketing, confirmed, unsubscribed, created_at, last_seen, consent_at, consent_source, variant, sid, ref)
      values ($1, $2, $3, null, false, $4, $4, $5, $6, $7, $8, $9)`, [email, name, !!marketing, now(), marketing ? now() : null, marketing ? source : null, variant, sid, ref]);
    return { isNew: true };
  }
  async getSignup(email) { return (await this.q('select * from signups where email = $1', [email])).rows[0] || null; }
  async listSignups() { return (await this.q('select * from signups order by created_at')).rows; }
  async confirm(email) { return (await this.q('update signups set confirmed = true where email = $1', [email])).rowCount > 0; }
  async unsubscribe(email) { return (await this.q('update signups set unsubscribed = true, marketing = false where email = $1', [email])).rowCount > 0; }
  async setMarketing(email, on) { return (await this.q('update signups set marketing = $2, unsubscribed = $3 where email = $1', [email, !!on, !on])).rowCount > 0; }
  async event(name, n = 1) {
    const day = today();
    const { rowCount } = await this.q('update events set n = n + $3 where day = $1 and name = $2', [day, name, n]);
    if (!rowCount) await this.q('insert into events (day, name, n) values ($1, $2, $3)', [day, name, n]).catch(() => this.q('update events set n = n + $3 where day = $1 and name = $2', [day, name, n]));
  }
  async funnel(days) {
    const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
    return (await this.q('select day, name, n from events where day >= $1', [since])).rows;
  }
  async addScore({ day, email, name, score, detail }) {
    await this.q(`insert into scores (day, email, name, score, detail, at) values ($1, $2, $3, $4, $5, $6)
      on conflict (day, email) do update set name = excluded.name, score = excluded.score, detail = excluded.detail, at = excluded.at
      where excluded.score > scores.score`, [day, email, name, score, detail, now()]);
  }
  async topScores(day, limit, emails = null) {
    if (emails === null) return (await this.q('select name, score, detail, email from scores where day = $1 order by score desc limit $2', [day, limit])).rows;
    return (await this.q('select name, score, detail, email from scores where day = $1 and email = any($3::text[]) order by score desc limit $2', [day, limit, emails])).rows;
  }
  async playedDays(email) { return (await this.q("select day from scores where email = $1 and day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'", [email])).rows.map(r => r.day); }
  async getProfile(email) {
    const { rows } = await this.q('select games, wins, loaded, coalesce(xp, 0) as xp, suit_spent, owned_suits from profiles where email = $1', [email]);
    const { suit_spent: suitSpent = 0, owned_suits = '', ...stats } = rows[0] || {};
    return { email, games: 0, wins: 0, loaded: 0, xp: 0, ...stats, suitSpent, ownedSuits: owned_suits.split(',').filter(Boolean) };
  }
  async buySuit(email, suit) {
    await this.q(`update profiles set suit_spent = suit_spent + $2, owned_suits = owned_suits || $3 || ','
      where email = $1 and games * 30 + wins * 10 - suit_spent >= $2 and owned_suits not like $4`,
    [email, suit.cost, suit.id, '%,' + suit.id + ',%']);
    const profile = await this.getProfile(email);
    return profile.ownedSuits.includes(suit.id) ? profile : null;
  }
  async recordGame(email, { won, loaded, xp = 0 }) {
    await this.q(`insert into profiles (email, games, wins, loaded, xp) values ($1, 1, $2, $3, $4)
      on conflict (email) do update set games = profiles.games + 1, wins = profiles.wins + excluded.wins,
      loaded = profiles.loaded + excluded.loaded, xp = coalesce(profiles.xp, 0) + excluded.xp`, [email, won ? 1 : 0, loaded || 0, xp || 0]);
  }
  async logError({ where, message, stack, ua }) {
    await this.q('insert into errors (at, where_, message, stack, ua) values ($1, $2, $3, $4, $5)', [now(), where, String(message).slice(0, 500), String(stack || '').slice(0, 2000), String(ua || '').slice(0, 300)]);
  }
  async recentErrors(limit) { return (await this.q('select at, where_ as "where", message, stack, ua from errors order by id desc limit $1', [limit])).rows; }
  async addConversion({ type, email, name, value, source, note }) {
    await this.q('insert into conversions (at, type, email, name, value, source, note) values ($1, $2, $3, $4, $5, $6, $7)', [now(), type, (email || '').toLowerCase(), name || '', Number(value) || 0, source, note || '']);
    await this.event(type);
  }
  async listConversions(limit) {
    const { rows } = await this.q('select id, at, type, email, name, value, source, note from conversions order by id desc limit $1', [limit]);
    const known = new Set();
    for (const r of rows) if (r.email) { const x = await this.q('select 1 from signups where email = $1', [r.email]); if (x.rows.length) known.add(r.email); }
    return rows.map(r => ({ ...r, player: known.has(r.email) }));
  }
  async getSocial(email) { const { rows } = await this.q('select data from social where email = $1', [email]); return rows[0]?.data || null; }
  async setSocial(email, doc) { await this.q('insert into social (email, data) values ($1, $2) on conflict (email) do update set data = $2', [email, JSON.stringify(doc)]); }
  async getSetting(k) { const { rows } = await this.q('select v from settings where k = $1', [k]); return rows[0]?.v ?? null; }
  async setSetting(k, v) { await this.q('insert into settings (k, v) values ($1, $2) on conflict (k) do update set v = $2', [k, JSON.stringify(v)]); }
  async addReward(r) { await this.q('insert into rewards (id, email, campaign_id, code, data) values ($1, $2, $3, $4, $5)', [r.id, r.email, r.campaign_id, r.code, JSON.stringify(r)]); }
  async listRewards(email = null) { const { rows } = email ? await this.q('select data from rewards where email = $1', [email]) : await this.q('select data from rewards'); return rows.map(r => r.data); }
  async findReward(where) { const all = await this.listRewards(where.email || null); return all.find(r => Object.entries(where).every(([k, v]) => r[k] === v)) || null; }
  async updateReward(id, patch) { const { rows } = await this.q("update rewards set data = data || $2::jsonb where id = $1 returning data", [id, JSON.stringify(patch)]); return rows[0]?.data || null; }
  async upsertLead(email, data) {
    const cur = await this.getLead(email), next = { ...(cur || { email, created_at: now() }), ...data, updated_at: now() };
    await this.q('insert into leads (email, data) values ($1, $2) on conflict (email) do update set data = $2', [email, JSON.stringify(next)]);
    return next;
  }
  async getLead(email) { const { rows } = await this.q('select data from leads where email = $1', [email]); return rows[0]?.data || null; }
  async listLeads() { return (await this.q('select data from leads')).rows.map(r => r.data); }
  async addOutbox(m) { await this.q('insert into outbox (id, data) values ($1, $2)', [m.id, JSON.stringify(m)]); }
  async listOutbox() { return (await this.q("select data from outbox order by data->>'created_at' desc limit 500")).rows.map(r => r.data); }
  async updateOutbox(id, patch) { await this.q('update outbox set data = data || $2::jsonb where id = $1', [id, JSON.stringify(patch)]); }
}

/** Pick the store for this deployment. */
export async function openStore() {
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import('pg');
    // SSL: local → off; a private network host with no dots (Render's internal URL) → encrypted, its certificate names the
    // public host so it isn't checked; any public host → encrypted AND the certificate verified (stops a man in the middle).
    let host = ''; try { host = new URL(process.env.DATABASE_URL).hostname; } catch {}
    const ssl = /^(localhost|127\.0\.0\.1|::1)$/.test(host) ? false
      : !host.includes('.') || process.env.DB_SSL_NO_VERIFY === '1' ? { rejectUnauthorized: false } : { rejectUnauthorized: true };
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 10_000 });
    const s = new PgStore(pool);
    await s.init();
    console.log('📦 store: Postgres');
    return s;
  }
  const dir = process.env.DATA_DIR || path.resolve('data');
  console.log('📦 store: file', dir);
  return new FileStore(dir);
}
