import { once } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { FileStore } from '../server/store.js';
import { signupRoutes } from '../server/signups.js';
import { healthInfo, healthRoute, appVersion, groupErrors, errorRoutes } from '../server/ops.js';

const KEY = 'test-admin-key-0123456789';

test('health: uptime, version, rooms, players and memory, and nothing else', () => {
  const h = healthInfo([{ clients: 3, roomId: 'SECRET1' }, { clients: 2 }], { mem: 50 * 1048576, env: { RENDER_GIT_COMMIT: 'abcdef1234567890abcd', ADMIN_KEY: 'x'.repeat(20) } });
  assert.deepEqual(Object.keys(h).sort(), ['ok', 'players', 'rooms', 'rssMB', 'uptime', 'version']);
  assert.equal(h.ok, true); assert.equal(h.rooms, 2); assert.equal(h.players, 5); assert.equal(h.rssMB, 50);
  assert.equal(h.version, 'abcdef123456', 'short git sha from Render');
  assert.ok(Number.isInteger(h.uptime) && h.uptime >= 0);
  assert.doesNotMatch(JSON.stringify(h), /SECRET1|xxxx/);
  assert.equal(appVersion({}), JSON.parse(fs.readFileSync('package.json', 'utf8')).version, 'package.json version without a sha');
  assert.equal(appVersion({ RENDER_GIT_COMMIT: '<script>' }), appVersion({}), 'junk in the env is not echoed');
});

test('GET /health is never cached and survives the room query failing', async () => {
  const app = express();
  let fail = false;
  healthRoute(app, () => (fail ? Promise.reject(new Error('down')) : [{ clients: 4 }]));
  const srv = app.listen(0, '127.0.0.1'); await once(srv, 'listening');
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const r = await fetch(base + '/health');
    assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
    const b = await r.json(); assert.equal(b.players, 4); assert.equal(b.rooms, 1);
    fail = true;
    const b2 = await (await fetch(base + '/health')).json(); assert.equal(b2.ok, true); assert.equal(b2.rooms, 0);
  } finally { srv.close(); }
});

test('errors are grouped by where + message with counts, first/last seen, latest stack and user agent, newest first', () => {
  const g = groupErrors([
    { at: '2026-12-03T10:00:00Z', where: 'client', message: 'boom', stack: 'old', ua: 'Phone' },
    { at: '2026-12-04T09:00:00Z', where: 'client', message: 'boom', stack: 'new', ua: 'Desktop' },
    { at: '2026-12-04T08:00:00Z', where: 'server', message: 'boom', stack: '', ua: '' },
    { at: '2026-12-01T00:00:00Z', where: 'http', message: '', stack: '' },
  ]);
  assert.equal(g.length, 3);
  assert.deepEqual(g.map(x => x.where), ['client', 'server', 'http']);
  assert.equal(g[0].count, 2); assert.equal(g[0].last, '2026-12-04T09:00:00Z'); assert.equal(g[0].first, '2026-12-03T10:00:00Z');
  assert.equal(g[0].stack, 'new'); assert.equal(g[0].ua, 'Desktop'); assert.equal(g[0].devices, 2);
  assert.equal(g[2].message, '(no message)');
});

test('/admin/errors: admins only, grouped, filterable, and everything escaped', async () => {
  process.env.ADMIN_KEY = KEY; process.env.EMAIL_MX_CHECK = 'off';
  const store = new FileStore(fs.mkdtempSync(path.join(os.tmpdir(), 'sm-ops-')));
  const app = express(); app.set('trust proxy', true);
  signupRoutes(app, express, store); errorRoutes(app, store);
  const srv = app.listen(0, '127.0.0.1'); await once(srv, 'listening');
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    await store.logError({ where: 'client', message: '<img src=x onerror=alert(1)>', stack: 'at <b>evil</b>', ua: 'UA "quoted"' });
    await store.logError({ where: 'client', message: '<img src=x onerror=alert(1)>', stack: 'at <b>evil</b>', ua: 'UA "quoted"' });
    await store.logError({ where: 'server', message: 'db down', stack: 'Error: db down', ua: '' });
    const anon = await fetch(base + '/admin/errors', { redirect: 'manual' });
    assert.equal(anon.status, 303); assert.equal(anon.headers.get('location'), '/admin');
    const forged = await fetch(base + '/admin/errors', { redirect: 'manual', headers: { cookie: 'sm_admin=99999999999999.deadbeef' } });
    assert.equal(forged.status, 303);
    const login = await fetch(base + '/admin/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base }, body: 'key=' + KEY, redirect: 'manual' });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const r = await fetch(base + '/admin/errors', { headers: { cookie } });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store'); assert.match(r.headers.get('x-robots-tag'), /noindex/);
    const html = await r.text();
    assert.doesNotMatch(html, /<img src=x|<b>evil/, 'no raw HTML from error reports');
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/); assert.match(html, /UA &quot;quoted&quot;/);
    assert.match(html, /<td class="n">2<\/td>/, 'the repeated error is counted once with 2');
    assert.ok(html.indexOf('db down') < html.indexOf('&lt;img'), 'newest first');
    const only = await (await fetch(base + '/admin/errors?where=server', { headers: { cookie } })).text();
    assert.match(only, /db down/); assert.doesNotMatch(only, /onerror/);
    assert.match(await (await fetch(base + '/admin', { headers: { cookie } })).text(), /href="\/admin\/errors"/, 'linked from the admin page');
  } finally { srv.close(); }
});
