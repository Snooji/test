import { sweep, listRecordings, loadRecording, saveShot } from './sim.js';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { Server, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { MoveRoom } from './MoveRoom.js';
import { DemoRoom } from './DemoRoom.js';
import { signupRoutes, mail, signupHooks } from './signups.js';
import { rewardRoutes } from './rewards.js';
import { socialRoutes, recentReports } from './social.js';
import { menuNoteRoutes } from './menu-notes.js';
import { Outbox } from './integrations.js';
import { openStore } from './store.js';
import { healthRoute, errorRoutes, gzipModels } from './ops.js';
import { catchAsync, securityHeaders, rateLimit, checkEnv, debugHooksOn } from './security.js';
import { testLog, isTestMode } from './testlog.js';

const PORT = Number(process.env.PORT) || 2567;
checkEnv();
const store = await openStore();
MoveRoom.store = store;
// Starside Ops / Wix: off until OPS_WEBHOOK_* / WIX_WEBHOOK_* are set (server/integrations.js)
const outbox = new Outbox(store).start();
MoveRoom.outbox = outbox;
signupHooks.onSignin = (row) => outbox.push('contact', row).catch(() => {});

process.on('uncaughtException', (err) => { console.error(err); store.logError({ where: 'server', message: err.message, stack: err.stack, ua: '' }).catch(() => {}); });
process.on('unhandledRejection', (err) => { console.error(err); store.logError({ where: 'server', message: String(err?.message || err), stack: err?.stack || '', ua: '' }).catch(() => {}); });

const app = catchAsync(express());
app.set('trust proxy', true);
app.disable('x-powered-by');                 // don't advertise the framework
app.use(securityHeaders);
app.use('/api', rateLimit(300, 60_000));      // every API route: 300 a minute per visitor (tighter limits per route in signups.js)
app.use(['/admin', '/confirm', '/unsubscribe'], rateLimit(60, 60_000));
healthRoute(app, () => matchMaker.query({})); // uptime, version, rooms, players, memory (docs/ops.md)
// tests only (never in production): sign-in codes go to an in-memory outbox instead of real email
if (debugHooksOn() && process.env.FAKE_MAIL === '1') {
  const outbox = [];
  mail.enabled = () => true; mail.send = async (m) => { outbox.push({ to: m.to, subject: m.subject }); return true; };
  app.get('/debug/outbox', (_req, res) => res.json(outbox));
}
signupRoutes(app, express, store, () => recentReports(path.join(process.env.DATA_DIR || 'data', 'moderation.jsonl')));
rewardRoutes(app, express, store, outbox);
socialRoutes(app, express, store);
errorRoutes(app, store);

if (isTestMode()) {
  const VALID_KINDS = new Set(['btn', 'axis', 'key', 'rating', 'meta']);
  // simulation lab (test build only)
  let simBusy = false;
  app.get('/api/sim/recordings', (_req, res) => res.json(listRecordings()));
  app.post('/api/sim/run', express.json({ limit: '4kb' }), async (req, res) => {
    if (simBusy) return res.status(429).json({ error: 'A simulation is already running.' });
    const { levels, rounds, replay } = req.body || {};
    if (!Array.isArray(levels) || !levels.length) return res.status(400).json({ error: 'Pick a level.' });
    const recording = replay ? loadRecording(replay) : null;
    if (replay && !recording) return res.status(404).json({ error: 'Recording not found.' });
    simBusy = true;
    try { res.json(await sweep(MoveRoom, { levels, rounds, recording })); } catch (e) { console.error(e); res.status(500).json({ error: 'Simulation failed; see the server log.' }); } finally { simBusy = false; }
  });
  app.post('/api/sim/shot', express.json({ limit: '12mb' }), (req, res) => {
    const file = saveShot(req.body?.png);
    return file ? res.json({ file }) : res.status(400).json({ error: 'Not a PNG.' });
  });
  app.post('/api/testlog', express.json({ limit: '256kb' }), (req, res) => {
    const events = req.body?.events;
    if (!Array.isArray(events)) return res.status(400).json({ error: 'events array required' });
    const clean = [];
    for (const e of events.slice(0, 2000)) {
      if (!e || typeof e !== 'object' || !VALID_KINDS.has(e.kind)) continue;
      const row = {
        t: Number.isFinite(e.t) ? Math.round(e.t) : 0,
        p: Math.max(1, Math.min(4, Math.round(Number(e.p) || 1))),
        kind: e.kind,
        key: String(e.key || '').slice(0, 32),
        v: typeof e.v === 'number' ? +e.v.toFixed(3) : typeof e.v === 'boolean' ? e.v : String(e.v ?? '').slice(0, 32),
      };
      if (e.mode) row.mode = String(e.mode).slice(0, 24);
      if (e.wall && Number.isFinite(e.wall)) row.wall = Math.round(e.wall);
      clean.push(row);
    }
    testLog(clean);
    res.status(204).end();
  });
}

const dist = path.resolve('dist');
menuNoteRoutes(app, dist);
if (fs.existsSync(dist)) {
  for (const m of ['flowmap', 'map']) app.get(`/${m}/`, (_req, res) => res.sendFile(path.join(dist, m, 'index.html')));
  app.get('/privacy.html', (_req, res) => res.redirect(301, '/privacy'));
  app.get('/terms.html', (_req, res) => res.redirect(301, '/terms'));
  gzipModels(app, dist);
  app.use(express.static(dist, { maxAge: '1h', index: false, dotfiles: 'ignore', setHeaders: (res, p) => {
    if (p.endsWith('sw.js') || p.endsWith('.webmanifest')) res.setHeader('Cache-Control', 'no-cache');
    else if (/[\\/]assets[\\/].+-[\w-]{8}\.(js|css)$/.test(p)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); // fingerprinted: never changes
    else if (/[\\/](models|chars)[\\/]/.test(p)) res.setHeader('Cache-Control', 'public, max-age=604800'); // models + portraits: a week
  } }));
  const esc = (t) => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  for (const page of ['privacy', 'terms']) app.get(`/${page}`, (_req, res) => {
    const email = esc(process.env.CONTACT_EMAIL || 'info@starsidemovers.com');
    const contact = `email <a href="mailto:${email}">${email}</a> and we’ll remove it`;
    res.type('html').send(fs.readFileSync(path.join(dist, `${page}.html`), 'utf8').replaceAll('{{CONTACT}}', contact));
  });
  app.get('/', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  // the voxel look used to live at /voxel: old links and shared invites (…/voxel?room=XYZ) still work
  app.get('/voxel', (req, res) => res.redirect(301, '/' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '')));
}

// anything else: a plain 404, and errors without stack traces or framework details
app.use((_req, res) => res.status(404).type('text').send('Not found'));
app.use((err, req, res, _next) => {
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) { console.error(err); store.logError({ where: 'http', message: String(err.message).slice(0, 500), stack: String(err.stack || '').slice(0, 2000), ua: req.get('user-agent') || '' }).catch(() => {}); }
  res.status(status).type('text').send(status === 500 ? 'Something went wrong.' : 'Bad request.');
});

const httpServer = http.createServer(app);
const gameServer = new Server({ greet: false, transport: new WebSocketTransport({ server: httpServer }) });
gameServer.onShutdown(() => store.flush()); // a deploy stops the server: write what the last save hasn't yet
gameServer.define('move', MoveRoom).filterBy(['quick']);
gameServer.define('demo', DemoRoom);

await gameServer.listen(PORT, process.env.LISTEN_HOST); // unset: every interface (hosting needs that)
console.log(`🚚 Starside Movers listening on http://localhost:${PORT}`);
