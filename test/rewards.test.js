// Real-world rewards (employee benefits), the optional moving-plans form, lead classes, and the Ops/Wix outbox.
import { once } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import express from 'express';
import { FileStore } from '../server/store.js';
import { signupRoutes, tokenFor, accountToken } from '../server/signups.js';
import { rewardRoutes, earnReward, rewardsAfterRound, classifyLead, DEFAULT_CAMPAIGN } from '../server/rewards.js';
import { Outbox } from '../server/integrations.js';

const KEY = 'test-admin-key-0123456789';
async function serve() {
  process.env.ADMIN_KEY = KEY; process.env.EMAIL_MX_CHECK = 'off';
  const store = new FileStore(fs.mkdtempSync(path.join(os.tmpdir(), 'sm-rw-')));
  const outbox = new Outbox(store, { adapters: [] });
  const app = express(); app.set('trust proxy', true);
  signupRoutes(app, express, store); rewardRoutes(app, express, store, outbox);
  const srv = app.listen(0, '127.0.0.1'); await once(srv, 'listening');
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = (p, { method = 'GET', body, email = 'ada@x.io', acct = true } = {}) => fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-sm-email': email, 'x-sm-token': tokenFor(email), ...(acct ? { 'x-sm-account': accountToken(email) } : {}) }, body: body && JSON.stringify(body) });
  return { store, outbox, base, call, close: () => srv.close() };
}

test('the default campaign is the offer already live: 15% off, mention the game, Central Florida', () => {
  assert.equal(DEFAULT_CAMPAIGN.pct, 15); assert.match(DEFAULT_CAMPAIGN.area, /Central Florida/); assert.equal(DEFAULT_CAMPAIGN.active, true);
});

test('finishing a qualifying job earns one reward per campaign (a unique code, an expiry); guests and inactive campaigns earn none', async () => {
  const s = await serve();
  try {
    const r1 = await earnReward(s.store, 'ada@x.io'); assert.ok(r1 && /^JMI-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(r1.code), JSON.stringify(r1));
    assert.ok(r1.expires_at > r1.issued_at);
    assert.equal(await earnReward(s.store, 'ada@x.io'), null, 'one per campaign');
    assert.equal(await earnReward(s.store, ''), null, 'guests: nothing');
    await s.store.setSetting('campaign', { ...DEFAULT_CAMPAIGN, active: false, id: 'c2' });
    assert.equal(await earnReward(s.store, 'bo@x.io'), null, 'campaign off');
    const other = await earnReward(s.store, 'cy@x.io', { ...DEFAULT_CAMPAIGN, id: 'c3' });
    assert.notEqual(other.code, r1.code);
  } finally { s.close(); }
});

test('rewards API: your own rewards only; claiming shows the code and is recorded once; no newsletter needed', async () => {
  const s = await serve();
  try {
    await s.store.upsertSignup({ name: 'Ada', email: 'ada@x.io', marketing: false });
    const rw = await earnReward(s.store, 'ada@x.io');
    assert.equal((await s.call('/api/rewards', { email: 'eve@x.io' }).then(r => r.json())).rewards.length, 0, 'not someone else\'s');
    const mine = (await s.call('/api/rewards').then(r => r.json())).rewards;
    assert.equal(mine.length, 1); assert.equal(mine[0].code, undefined, 'the code shows once claimed');
    const c = await s.call('/api/rewards/claim', { method: 'POST', body: { id: rw.id } }).then(r => r.json());
    assert.equal(c.code, rw.code); assert.match(c.bookUrl, /starsidemovers\.com/);
    const again = await s.call('/api/rewards/claim', { method: 'POST', body: { id: rw.id } }).then(r => r.json());
    assert.equal(again.code, rw.code);
    const [row] = await s.store.listRewards('ada@x.io');
    assert.ok(row.claimed_at);
    assert.equal((await s.call('/api/rewards/claim', { method: 'POST', body: { id: rw.id }, email: 'eve@x.io' })).status, 404);
  } finally { s.close(); }
});

test('moving plans: optional, validated server-side, one record per email; leads are classed by what people did', async () => {
  const s = await serve();
  try {
    await s.store.upsertSignup({ name: 'Ada', email: 'ada@x.io', marketing: false });
    assert.equal((await s.call('/api/interest', { method: 'POST', body: { timeframe: 'someday-maybe' } })).status, 400);
    assert.equal((await s.call('/api/interest', { method: 'POST', body: { timeframe: '30d', zip: '32801', services: ['loading', 'hacking'], contact: 'phone', phone: '407-555-0100' } })).status, 200);
    await s.call('/api/interest', { method: 'POST', body: { timeframe: '90d', zip: 'abc', services: ['junk'] } });
    const leads = await s.store.listLeads();
    assert.equal(leads.length, 1);
    assert.equal(leads[0].timeframe, '90d'); assert.equal(leads[0].zip, null, 'a bad ZIP is dropped'); assert.deepEqual(leads[0].services, ['junk']);
    assert.equal(classifyLead({ signup: { marketing: false } }), 'Registered player');
    assert.equal(classifyLead({ signup: { marketing: true } }), 'Newsletter subscriber');
    assert.equal(classifyLead({ signup: {}, games: 5 }), 'Active player');
    assert.equal(classifyLead({ signup: {}, claimed: 1 }), 'Reward claimant');
    assert.equal(classifyLead({ signup: {}, lead: { timeframe: 'later' } }), 'Potential moving customer');
    assert.equal(classifyLead({ signup: {}, lead: { timeframe: '30d', zip: '32801' } }), 'Qualified moving lead');
    assert.equal(classifyLead({ signup: {}, lead: { timeframe: 'playing' } }), 'Registered player', '"just playing" is not a lead');
    assert.equal(classifyLead({ signup: {}, conversions: [{ type: 'quote' }] }), 'Estimate requested');
    assert.equal(classifyLead({ signup: {}, conversions: [{ type: 'booking' }] }), 'Booked customer');
  } finally { s.close(); }
});

test('the outbox: nothing is sent until an adapter is configured; then each change goes out once, signed, and failures retry', async () => {
  const st = new FileStore(fs.mkdtempSync(path.join(os.tmpdir(), 'sm-ob-')));
  const sent = []; let fail = 1;
  const adapter = { name: 'ops', send: async (msg) => { if (fail-- > 0) throw new Error('down'); sent.push(msg); } };
  const idle = new Outbox(st, { adapters: [] });
  await idle.push('lead', { email: 'a@x.io' }); await idle.flush();
  assert.equal((await st.listOutbox()).length, 0, 'no adapter: nothing queued');
  const ob = new Outbox(st, { adapters: [adapter] });
  await ob.push('lead', { email: 'a@x.io', timeframe: '30d' });
  await ob.flush(); assert.equal(sent.length, 0, 'first try failed');
  let q = await st.listOutbox(); assert.equal(q[0].tries, 1); assert.match(q[0].last_error, /down/);
  await st.updateOutbox(q[0].id, { next_at: 0 }); await ob.flush();
  assert.equal(sent.length, 1); assert.equal(sent[0].type, 'lead'); assert.equal(sent[0].data.email, 'a@x.io');
  q = await st.listOutbox(); assert.ok(q[0].sent_at);
  await ob.flush(); assert.equal(sent.length, 1, 'sent once');
});

test('rewards need a proven sign-in: signed out, or with the play token alone, nothing is shown or claimed', async () => {
  const s = await serve();
  try {
    const rw = await earnReward(s.store, 'ada@x.io');
    for (const opt of [{ acct: false }, { email: '' }]) {
      assert.deepEqual(await s.call('/api/rewards', opt).then(r => r.json()), { rewards: [], signedIn: false });
      assert.equal((await s.call('/api/rewards/claim', { ...opt, method: 'POST', body: { id: rw.id } })).status, 401);
      assert.equal((await s.call('/api/interest', { ...opt, method: 'POST', body: { timeframe: '30d' } })).status, 401);
    }
    assert.equal((await s.store.listRewards('ada@x.io'))[0].claimed_at, null);
    assert.equal((await s.store.listLeads()).length, 0);
    await s.store.updateReward(rw.id, { expires_at: new Date(Date.now() - 1000).toISOString() });
    assert.equal((await s.call('/api/rewards/claim', { method: 'POST', body: { id: rw.id } })).status, 410, 'expired');
    assert.equal((await s.store.listRewards('ada@x.io'))[0].claimed_at, null, 'an expired one is not marked claimed');
  } finally { s.close(); }
});

test('moving plans keep a phone number only when they asked for a call or text', async () => {
  const s = await serve();
  try {
    const save = async (b) => { assert.equal((await s.call('/api/interest', { method: 'POST', body: { timeframe: '30d', ...b } })).status, 200); return (await s.store.listLeads())[0]; };
    assert.equal((await save({ contact: 'text', phone: '(407) 555-0100', date: '2027-02-01' })).phone, '4075550100');
    const l = await save({ contact: 'email', phone: '407-555-0100', date: 'soon' });
    assert.equal(l.phone, null, 'switching to email removes the number'); assert.equal(l.date, null);
    assert.equal((await save({ contact: 'phone', phone: '12' })).phone, null);
    assert.equal((await save({ contact: 'pigeon', phone: '4075550100' })).phone, null);
  } finally { s.close(); }
});

test('admin campaign page: locked without a session from this site; numbers are kept in range; text is escaped', async () => {
  const s = await serve();
  const form = (p, body, headers = {}) => fetch(s.base + p, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: s.base, ...headers }, body: new URLSearchParams(body), redirect: 'manual' });
  try {
    const page = (cookie) => fetch(s.base + '/admin/rewards', { headers: cookie ? { cookie } : {}, redirect: 'manual' });
    assert.equal((await page()).headers.get('location'), '/admin');
    assert.equal((await form('/admin/campaign', { pct: 50 })).status, 404);
    const cookie = (await form('/admin/login', { key: KEY })).headers.get('set-cookie').split(';')[0];
    assert.equal((await form('/admin/campaign', { pct: 50 }, { cookie, origin: 'https://evil.example' })).status, 404, 'another site cannot post it');
    assert.equal(await s.store.getSetting('campaign') || null, null, 'nothing changed so far');
    const save = async (b) => { assert.equal((await form('/admin/campaign', b, { cookie })).status, 303); return s.store.getSetting('campaign'); };
    let c = await save({ active: 'on', pct: 900, expiresDays: 99999, minRounds: 900, offer: '<script>alert(1)</script>' });
    assert.deepEqual([c.active, c.pct, c.expiresDays, c.minRounds, c.id], [true, 50, 730, 50, DEFAULT_CAMPAIGN.id]);
    const html = await (await page(cookie)).text();
    assert.ok(html.includes('&lt;script&gt;') && !html.includes('<script>alert'));
    c = await save({ pct: -5, expiresDays: -3, minRounds: -1, newId: 'on' });
    assert.deepEqual([c.active, c.pct, c.expiresDays, c.minRounds], [false, 0, 1, 1]);
    assert.match(c.id, /^c-/);
  } finally { s.close(); }
});

test('after a round: only signed-in movers with enough jobs earn the reward, once', async () => {
  const s = await serve();
  try {
    await s.store.setSetting('campaign', { ...DEFAULT_CAMPAIGN, minRounds: 2 });
    const games = { 'ada@x.io': 2, 'bo@x.io': 1 };
    s.store.getProfile = async (e) => ({ games: games[e] || 0 });
    const crew = [{ id: 'A', email: 'ada@x.io' }, { id: 'B', email: 'bo@x.io' }, { id: 'guest' }];
    assert.deepEqual((await rewardsAfterRound(s.store, crew)).map(r => r.id), ['A']);
    assert.deepEqual(await rewardsAfterRound(s.store, crew), []);
    games['bo@x.io'] = 2;
    assert.deepEqual((await rewardsAfterRound(s.store, crew)).map(r => r.id), ['B']);
  } finally { s.close(); }
});
