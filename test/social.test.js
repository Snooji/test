// Friends: add by a short friend code or from the same lobby (no emails are ever shown), both sides must agree,
// and a friend in your crew can be invited, which shows up for them as an invite to join.
import { once } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import express from 'express';
import { FileStore } from '../server/store.js';
import { signupRoutes, tokenFor, accountToken } from '../server/signups.js';
import { friendCode, requestFriend, getSocial, removeFriend, socialRoutes, pushInvite, invitesFor } from '../server/social.js';

const A = { email: 'ada@x.io', name: 'Ada' }, B = { email: 'bo@x.io', name: 'Bo' }, C = { email: 'cy@x.io', name: 'Cy' };
const store = () => new FileStore(fs.mkdtempSync(path.join(os.tmpdir(), 'sm-soc-')));

test('friend codes are short, stable, unique and never contain the email', async () => {
  const c1 = friendCode(A.email); assert.match(c1, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(friendCode(A.email), c1); assert.notEqual(friendCode(B.email), c1);
  assert.ok(!c1.toLowerCase().includes('ada'));
});

test('a request waits for the other side; when both ask (or one accepts) they become friends', async () => {
  const st = store();
  assert.equal(await requestFriend(st, A, B), 'sent');
  assert.equal(await requestFriend(st, A, B), 'already', 'no spamming the same request');
  let b = await getSocial(st, B.email); assert.deepEqual(b.incoming.map(x => x.name), ['Ada']); assert.equal(b.friends.length, 0);
  assert.equal(await requestFriend(st, B, A), 'friends', 'accepting = asking back');
  const a = await getSocial(st, A.email); b = await getSocial(st, B.email);
  assert.deepEqual(a.friends.map(x => x.name), ['Bo']); assert.deepEqual(b.friends.map(x => x.name), ['Ada']);
  assert.equal(a.incoming.length + a.outgoing.length + b.incoming.length + b.outgoing.length, 0);
  assert.equal(await requestFriend(st, A, B), 'already');
  assert.equal(await requestFriend(st, A, A), 'self');
});

test('removing a friend removes both sides, and they can ask again later', async () => {
  const st = store(); await requestFriend(st, A, B); await requestFriend(st, B, A);
  await removeFriend(st, A.email, friendCode(B.email));
  assert.equal((await getSocial(st, A.email)).friends.length, 0); assert.equal((await getSocial(st, B.email)).friends.length, 0);
  assert.equal(await requestFriend(st, A, B), 'sent');
});

async function serve() {
  process.env.EMAIL_MX_CHECK = 'off';
  const st = store(), app = express(); app.set('trust proxy', true);
  signupRoutes(app, express, st); socialRoutes(app, express, st);
  const srv = app.listen(0, '127.0.0.1'); await once(srv, 'listening');
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = (p, who, body) => fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-sm-email': who.email, 'x-sm-token': tokenFor(who.email), 'x-sm-account': accountToken(who.email) }, body: body && JSON.stringify(body) });
  for (const u of [A, B, C]) await st.upsertSignup({ name: u.name, email: u.email, marketing: false });
  return { st, call, close: () => srv.close() };
}

test('friends API: your code, add by someone\'s code, accept, list; strangers see nothing of yours', async () => {
  const s = await serve();
  try {
    const mine = await s.call('/api/friends', A).then(r => r.json());
    assert.equal(mine.code, friendCode(A.email)); assert.deepEqual(mine.friends, []);
    assert.equal((await s.call('/api/friends/add', A, { code: 'NOPE-NOPE' })).status, 404);
    assert.equal((await s.call('/api/friends/add', A, { code: friendCode(B.email) }).then(r => r.json())).result, 'sent');
    const bs = await s.call('/api/friends', B).then(r => r.json()); assert.deepEqual(bs.incoming.map(x => x.name), ['Ada']);
    assert.equal((await s.call('/api/friends/add', B, { code: bs.incoming[0].code }).then(r => r.json())).result, 'friends');
    const as = await s.call('/api/friends', A).then(r => r.json());
    assert.deepEqual(as.friends.map(x => x.name), ['Bo']); assert.ok(!JSON.stringify(as).includes('@'), 'no email addresses anywhere');
  } finally { s.close(); }
});

test('invites: only friends can invite you; they wait ten minutes, show who from, and are taken once', async () => {
  const st = store(); await requestFriend(st, A, B); await requestFriend(st, B, A);
  assert.equal(await pushInvite(st, A, B.email, 'room123'), true);
  assert.equal(await pushInvite(st, A, C.email, 'room123'), false, 'not a friend');
  const inv = invitesFor(B.email); assert.equal(inv.length, 1);
  assert.deepEqual({ from: inv[0].from, room: inv[0].room }, { from: 'Ada', room: 'room123' });
  assert.ok(!JSON.stringify(inv).includes('@'));
  await pushInvite(st, A, B.email, 'room123'); assert.equal(invitesFor(B.email).length, 1, 'same room: one invite');
  assert.equal(invitesFor(B.email, { now: Date.now() + 11 * 60_000 }).length, 0, 'expired');
});

test('inside a crew: "add friend" on another mover and "invite" a friend (only friends, only from this crew)', async () => {
  const { MoveRoom } = await import('../server/MoveRoom.js');
  const st = store(), prev = MoveRoom.store; MoveRoom.store = st;
  try {
    const r = new MoveRoom(), handlers = {}, sent = [];
    r.onMessage = (t, fn) => { handlers[t] = fn; }; r.setSimulationInterval = () => {}; r.clients = []; r.broadcast = () => {};
    r.onCreate({}); Object.defineProperty(r, 'roomId', { value: 'crew-abc1', configurable: true });
    for (const u of [A, B, C]) { const id = u.name[0]; r.clients.push({ sessionId: id, send: (t, m) => sent.push({ to: id, ...m }) }); r.onJoin({ sessionId: id }, {}, { email: u.email, name: u.name }); }
    const send = (id, t, m) => handlers[t]({ sessionId: id }, m);
    await send('A', 'friendReq', { id: 'B' }); await new Promise(r2 => setTimeout(r2, 20));
    assert.ok(sent.some(m => m.to === 'A' && m.kind === 'friend' && m.result === 'sent'));
    assert.ok(sent.some(m => m.to === 'B' && m.kind === 'friend' && /Ada/.test(m.text)), 'Bo is told');
    await send('B', 'friendReq', { id: 'A' }); await new Promise(r2 => setTimeout(r2, 20));
    assert.ok(sent.some(m => m.to === 'B' && m.kind === 'friend' && m.result === 'friends'));
    await send('A', 'inviteFriend', { code: friendCode(B.email) }); await new Promise(r2 => setTimeout(r2, 20));
    assert.deepEqual(invitesFor(B.email).map(i => i.room), ['crew-abc1']);
    await send('A', 'inviteFriend', { code: friendCode(C.email) }); await new Promise(r2 => setTimeout(r2, 20));
    assert.equal(invitesFor(C.email).length, 0, 'Cy isn\'t a friend');
  } finally { MoveRoom.store = prev; }
});
