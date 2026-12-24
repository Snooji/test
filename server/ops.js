// Operations: the /health endpoint uptime monitors poll, and the admin error dashboard (/admin/errors).
// Nothing here prints a secret, an email or an environment value other than the deployed version.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { privatePage, adminSession, adminEnabled } from './security.js';

const startedAt = Date.now();
let pkgVersion = null;
try { pkgVersion = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || null; } catch { /* unknown */ }

/** the deployed version: Render's git commit (short) when set, else package.json's version */
export function appVersion(env = process.env) {
  const sha = String(env.RENDER_GIT_COMMIT || env.GIT_COMMIT || '');
  return /^[0-9a-f]{7,64}$/i.test(sha) ? sha.slice(0, 12) : pkgVersion || 'unknown';
}

/** the /health body: cheap numbers only (no secrets, no emails, no room codes) */
export function healthInfo(rooms = [], { now = Date.now(), mem = process.memoryUsage.rss?.() ?? process.memoryUsage().rss, env = process.env } = {}) {
  return {
    ok: true,
    uptime: Math.round((now - startedAt) / 1000),
    version: appVersion(env),
    rooms: rooms.length,
    players: rooms.reduce((a, r) => a + (Number(r.clients) || 0), 0),
    rssMB: Math.round(mem / 1048576),
  };
}

/** GET /health: for Render's health check and uptime monitors (UptimeRobot etc.). Never cached. */
export function healthRoute(app, queryRooms) {
  app.get('/health', async (_req, res) => {
    const rooms = await Promise.resolve().then(queryRooms).catch(() => []);
    res.set('Cache-Control', 'no-store').json(healthInfo(Array.isArray(rooms) ? rooms : []));
  });
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** errors grouped by where + message: count, first/last seen, the latest user agent and stack. Newest group first. */
export function groupErrors(errors) {
  const groups = new Map();
  for (const e of errors || []) {
    const message = String(e?.message ?? '').trim() || '(no message)';
    const where = String(e?.where ?? '') || 'unknown';
    const key = where + '\u0000' + message;
    const at = String(e?.at ?? '');
    let g = groups.get(key);
    if (!g) { g = { where, message, count: 0, first: at, last: at, ua: '', stack: '', uas: new Set() }; groups.set(key, g); }
    g.count++;
    if (at && (!g.first || at < g.first)) g.first = at;
    if (at >= g.last) { g.last = at; if (e?.stack) g.stack = String(e.stack); if (e?.ua) g.ua = String(e.ua); }
    if (!g.stack && e?.stack) g.stack = String(e.stack);
    if (!g.ua && e?.ua) g.ua = String(e.ua);
    if (e?.ua) g.uas.add(String(e.ua));
  }
  return [...groups.values()].map(({ uas, ...g }) => ({ ...g, devices: uas.size }))
    .sort((a, b) => b.last.localeCompare(a.last)); // stable: ties keep the store's newest-first order
}

export function errorsPage(groups, { total = 0, where = '' } = {}) {
  const kinds = ['client', 'server', 'http'];
  const filter = `<p class="f">Show: <a href="/admin/errors"${where ? '' : ' class="on"'}>all</a>${kinds.map(k => ` · <a href="/admin/errors?where=${k}"${where === k ? ' class="on"' : ''}>${k}</a>`).join('')}</p>`;
  const rows = groups.map(g => `<tr><td class="n">${g.count}</td><td><span class="w w-${esc(g.where)}">${esc(g.where)}</span></td>
<td><details><summary>${esc(g.message)}</summary>${g.stack ? `<pre>${esc(g.stack)}</pre>` : '<p class="m">No stack trace.</p>'}${g.ua ? `<p class="m">Latest user agent: ${esc(g.ua)}${g.devices > 1 ? ` (${g.devices} different)` : ''}</p>` : ''}</details></td>
<td class="t">${esc(g.last.slice(0, 19).replace('T', ' '))}</td><td class="t">${esc(g.first.slice(0, 19).replace('T', ' '))}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Error log</title>
<style>body{margin:0;font-family:system-ui,sans-serif;background:#0b0820;color:#f4f1ff;padding:16px}main{max-width:1000px;margin:auto}a{color:#55ffcc}
table{border-collapse:collapse;width:100%;font-size:14px}td,th{border-bottom:1px solid #3a3170;padding:6px;text-align:left;vertical-align:top}
.n{text-align:right;font-variant-numeric:tabular-nums;font-weight:700}.t{white-space:nowrap;font-variant-numeric:tabular-nums}
summary{cursor:pointer;overflow-wrap:anywhere}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;background:#1a1440;padding:8px;border-radius:8px}
.m{font-size:12px;opacity:.8;overflow-wrap:anywhere}.w{font-size:12px;padding:2px 6px;border-radius:6px;background:#3a3170}.w-client{background:#4d3a8a}.w-server,.w-http{background:#8a3a4d}
.f a.on{font-weight:700;text-decoration:none}.wrap{overflow-x:auto}</style></head><body><main>
<p><a href="/admin">← Admin</a></p><h1>Error log</h1>
<p>${total} recent error report${total === 1 ? '' : 's'}, grouped into ${groups.length} distinct error${groups.length === 1 ? '' : 's'}. Newest first; open one for its stack trace.</p>
${filter}
<div class="wrap"><table><tr><th class="n">Count</th><th>Where</th><th>Message</th><th>Last seen (UTC)</th><th>First seen</th></tr>
${rows || '<tr><td colspan="5">No errors 🎉</td></tr>'}</table></div></main></body></html>`;
}

/** /admin/errors: a signed-in admin only (same session as /admin); anyone else is sent to the sign-in page */
export function errorRoutes(app, store) {
  app.get('/admin/errors', privatePage, async (req, res) => {
    if (!adminEnabled() || !adminSession(req)) return res.redirect(303, '/admin');
    const where = ['client', 'server', 'http'].includes(req.query.where) ? req.query.where : '';
    const all = await store.recentErrors(1000);
    const list = where ? all.filter(e => e.where === where) : all;
    res.type('html').send(errorsPage(groupErrors(list), { total: list.length, where }));
  });
}

const gzip = promisify(zlib.gzip);
/** 3D models go out gzipped (the host only compresses text). Squeezed once per file, then kept in memory (~11 MB for them all). */
export function gzipModels(app, dist) {
  const done = new Map();
  app.get(/^\/models\/(?:[\w-]+\/)+[\w-]+\.glb$/, async (req, res, next) => {
    res.vary('Accept-Encoding');
    if (req.headers.range || !req.acceptsEncodings('gzip')) return next();
    const file = path.join(dist, req.path);
    if (!done.has(file) && !fs.existsSync(file)) return next();
    if (!done.has(file)) done.set(file, fs.promises.readFile(file).then(b => gzip(b)));
    try {
      const body = await done.get(file);
      res.set({ 'Content-Encoding': 'gzip', 'Cache-Control': 'public, max-age=604800' }).type('model/gltf-binary').send(body);
    } catch { done.delete(file); next(); } // the plain file still works
  });
}
