// Fair contract boards, friend requests that cross, link-code guesses, player reports, and pages that fail instead of hanging.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
process.env.EMAIL_MX_CHECK = 'off';
const { FileStore } = await import('../server/store.js');
const { MoveRoom } = await import('../server/MoveRoom.js');
const { catchAsync } = await import('../server/security.js');
const { signupRoutes } = await import('../server/signups.js');
const { requestFriend, getSocial, socialRoutes, recentReports, recordModerationReport } = await import('../server/social.js');
const { isOpenContract, weekKey, rankedKey } = await import('../shared/logic.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sm-hard-'));
const today = () => new Date().toISOString().slice(0, 10);
async function serve(routes) {
  const app = catchAsync(express()); routes(app);
  app.use((_err, _req, res, _next) => res.status(500).send('Something went wrong.'));
  const srv = app.listen(0, '127.0.0.1'); await new Promise(r => srv.once('listening', r));
  return { base: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() };
}
function contractRoom(opts) {
  const room = new MoveRoom(), on = {};
  room.onMessage = (t, fn) => { on[t] = fn; }; room.setSimulationInterval = () => {}; room.broadcast = () => {}; room.clients = [{ sessionId: 'A', send() {} }];
  room.onCreate(opts); room.onJoin({ sessionId: 'A' }, {}, { name: 'Ada', email: 'ada@x.io' });
  return { room, on };
}
function finish(room) {
  const days = [];
  MoveRoom.store = { event: async () => {}, recordGame: async () => {}, addScore: async (s) => { days.push(s.day); } };
  try { room.startRound(); Object.assign(room.players.get('A'), { loaded: 2, score: 50 }); room.phase = 'playing'; room.endRound('Time'); } finally { MoveRoom.store = null; }
  return days;
}

test('contract boards: only the current day, week, season and tournament are open', () => {
  const d = new Date('2026-12-23T12:00:00Z');
  for (const k of ['2026-12-23', weekKey(d), rankedKey('season', d), rankedKey('tournament', d)]) assert.ok(isOpenContract(k, d), k);
  for (const k of ['2026-12-22', '2031-05-05', '2026-W01', 'season-2026-11', null]) assert.ok(!isOpenContract(k, d), String(k));
});

test('a daily contract is the same setup for everyone, whatever the browser asks for', () => {
  const { room, on } = contractRoom({ daily: today(), difficulty: 'easy', twist: 'zerog', game: 'sabotage', level: 'classic', tutorial: true, dolly: false });
  const same = () => assert.deepEqual([room.difficulty, room.twist, room.game, room.classic, room.tutorialMode, room.dollyOn], ['normal', 'none', 'classic', false, false, true]);
  same();
  on.difficulty({ sessionId: 'A' }, { level: 'easy' }); on.game({ sessionId: 'A' }, { game: 'sabotage' });
  same();
});

test('scores go on today\'s board only: not on a future or a past one', () => {
  assert.deepEqual(finish(contractRoom({ daily: today() }).room), [today()]);
  assert.deepEqual(finish(contractRoom({ daily: '2031-05-05' }).room), []);
  assert.deepEqual(finish(contractRoom({ daily: '2026-01-02' }).room), []);
});

test('friend requests at the same moment are all kept', async () => {
  const s = new FileStore(tmp()), get = s.getSocial.bind(s);
  s.getSocial = async (e) => { const d = await get(e); await new Promise(r => setTimeout(r, 5)); return d; }; // a database takes a moment
  const who = (n) => ({ email: n + '@x.io', name: n });
  await Promise.all(['bo', 'cy', 'di'].map(n => requestFriend(s, who(n), who('ada'))));
  assert.equal((await getSocial(s, 'ada@x.io')).incoming.length, 3);
  assert.deepEqual((await Promise.all([requestFriend(s, who('eve'), who('fay')), requestFriend(s, who('fay'), who('eve'))])).sort(), ['friends', 'sent'], 'asking each other makes friends');
  await s.flush();
});

test('link codes: guesses are counted per visitor even when they fake X-Forwarded-For', async () => {
  const was = process.env.RENDER; process.env.RENDER = 'true';
  const s = await serve(app => { app.set('trust proxy', true); socialRoutes(app, express, new FileStore(tmp())); });
  try {
    const codes = [];
    for (let i = 0; i < 14; i++) codes.push((await fetch(s.base + '/api/link/redeem', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '9.9.9.9', 'x-forwarded-for': '1.2.3.' + i }, body: '{"code":"AAAA-AAAA"}' })).status);
    assert.equal(codes[11], 400); assert.equal(codes[12], 429);
  } finally { if (was === undefined) delete process.env.RENDER; else process.env.RENDER = was; s.close(); }
});

test('a failing database gives an error page, not an endless wait', async () => {
  const s = await serve(app => signupRoutes(app, express, { topScores: async () => { throw new Error('database down'); } }));
  try { assert.equal((await fetch(s.base + '/api/leaderboard', { signal: AbortSignal.timeout(3000) })).status, 500); } finally { s.close(); }
});

test('player reports survive a restart and show on the admin page, escaped', async () => {
  const file = path.join(tmp(), 'moderation.jsonl'), key = process.env.ADMIN_KEY; process.env.ADMIN_KEY = 'test-admin-key-0123456789';
  recordModerationReport({ reporterId: 'a', reporterName: 'Ada', targetId: 'b', targetName: '<b>Rude</b>', reason: 'spam' }, { filePath: file });
  fs.appendFileSync(file, '{"torn line');
  assert.equal(recentReports(file).length, 1);
  const s = await serve(app => signupRoutes(app, express, new FileStore(tmp()), () => recentReports(file)));
  try {
    const login = await fetch(s.base + '/admin/login', { method: 'POST', redirect: 'manual', headers: { origin: s.base, 'content-type': 'application/x-www-form-urlencoded' }, body: 'key=' + process.env.ADMIN_KEY });
    const html = await (await fetch(s.base + '/admin', { headers: { cookie: login.headers.get('set-cookie').split(';')[0] } })).text();
    assert.match(html, /Player reports/); assert.match(html, /&lt;b&gt;Rude/); assert.doesNotMatch(html, /<b>Rude/);
  } finally { s.close(); if (key === undefined) delete process.env.ADMIN_KEY; else process.env.ADMIN_KEY = key; }
});

test('an empty input message is ignored instead of throwing', async () => {
  const { MoveRoom } = await import('../server/MoveRoom.js');
  const on = {}, room = new MoveRoom();
  room.onMessage = (type, fn) => { on[type] = fn; };
  room.setSimulationInterval = room.broadcast = () => {}; room.setMetadata = room.setPrivate = async () => {}; room.clients = [];
  room.onCreate({}); room.onJoin({ sessionId: 'a', send() {} }, {}, { name: 'a', email: 'a@example.com' });
  assert.doesNotThrow(() => on.input({ sessionId: 'a' }, null));
});
