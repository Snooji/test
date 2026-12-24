// Shared helpers for the qa/ checks: start a throwaway game server, sign in, open rooms, measure.
// No browser and no screenshots: everything here talks to the server over HTTP/WebSocket or reads code.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const wait = (ms) => new Promise(r => setTimeout(r, ms));
export const pct = (arr, q) => { if (!arr.length) return NaN; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };
export const avg = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : NaN;

let failures = 0, warnings = 0;
export const pass = (m) => console.log('  ok    ' + m);
export const fail = (m) => { failures++; console.log('  FAIL  ' + m); };
export const warn = (m) => { warnings++; console.log('  warn  ' + m); };
export const check = (cond, m) => (cond ? pass(m) : fail(m));
export function finish(name) {
  console.log(`\n${name}: ${failures ? `FAIL (${failures} failed, ${warnings} warnings)` : `PASS (${warnings} warnings)`}`);
  process.exit(failures ? 1 : 0);
}

export function freePort() {
  return new Promise((res, rej) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); });
}

/**
 * Start the real server (server/index.js) on a free port with its own empty data folder.
 * ramMB: caps the JS heap like a small cloud box. slowCpu: on a Mac, pins the server to the
 * efficiency cores (taskpolicy background), roughly a weak shared cloud vCPU.
 */
export async function startServer({ ramMB = 0, slowCpu = false, env = {} } = {}) {
  const port = await freePort();
  const dataDir = mkdtempSync(path.join(tmpdir(), 'jmi-qa-'));
  const nodeArgs = [...(ramMB ? [`--max-old-space-size=${ramMB}`] : []), 'server/index.js'];
  let cmd = process.execPath, args = nodeArgs;
  if (slowCpu && process.platform === 'darwin') { cmd = '/usr/sbin/taskpolicy'; args = ['-c', 'background', process.execPath, ...nodeArgs]; }
  const cleanEnv = { ...process.env };
  for (const k of ['DEBUG_HOOKS', 'DATABASE_URL', 'RESEND_API_KEY', 'OPS_WEBHOOK_URL', 'WIX_WEBHOOK_URL', 'ADMIN_KEY', 'RENDER', 'NODE_ENV']) delete cleanEnv[k];
  const child = spawn(cmd, args, { cwd: ROOT, env: { ...cleanEnv, PORT: String(port), DATA_DIR: dataDir, EMAIL_MX_CHECK: 'off', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
  let exited = null;
  child.on('exit', (code, sig) => { exited = { code, sig }; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 150; i++) {
    if (exited) throw new Error('server exited on start:\n' + log.slice(-2000));
    try { const r = await fetch(base + '/health'); if (r.ok) break; } catch { /* not up yet */ }
    await wait(100);
    if (i === 149) throw new Error('server did not answer /health in 15 s:\n' + log.slice(-2000));
  }
  return {
    base, port, ws: base.replace(/^http/, 'ws'), pid: child.pid, child,
    log: () => log, alive: () => !exited, exited: () => exited,
    async stop() { if (!exited) { child.kill('SIGTERM'); for (let i = 0; i < 30 && !exited; i++) await wait(100); if (!exited) child.kill('SIGKILL'); } rmSync(dataDir, { recursive: true, force: true }); },
  };
}

// Windows has no ps. One background PowerShell loop keeps the latest reading, so sampling never blocks the test.
const winReadings = new Map();
function winStats(pid) {
  const script = `while($p=Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue){[Console]::WriteLine("$([long]($p.CPU*1000)) $($p.WorkingSet64) $([long]((Get-Date)-$p.StartTime).TotalMilliseconds)");Start-Sleep -Milliseconds 500}`;
  const parse = (line) => { const [cpuMs, bytes, aliveMs] = line.trim().split(' ').map(Number); return { cpu: 100 * cpuMs / aliveMs, rssMB: bytes / 1048576 }; };
  if (!winReadings.has(pid)) {
    // the first reading is taken now; the loop takes over from there
    winReadings.set(pid, parse(execFileSync('powershell', ['-NoProfile', '-Command', script.replace('while(', 'if(')], { encoding: 'utf8' })));
    const loop = spawn('powershell', ['-NoProfile', '-Command', script], { stdio: ['ignore', 'pipe', 'ignore'] });
    loop.stdout.on('data', d => { const line = String(d).trim().split('\n').pop(); winReadings.set(pid, parse(line)); });
    loop.unref(); loop.stdout.unref();
  }
  return winReadings.get(pid);
}

/** CPU % (100 = one full core) and resident memory (MB) of a process and its children, from ps (Windows: the process itself). */
export function procStats(pid) {
  try {
    if (process.platform === 'win32') return winStats(pid);
    const out = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,%cpu=,rss='], { encoding: 'utf8' });
    const rows = out.trim().split('\n').map(l => l.trim().split(/\s+/).map(Number));
    const ids = new Set([pid]); let grew = true;
    while (grew) { grew = false; for (const [p, pp] of rows) if (ids.has(pp) && !ids.has(p)) { ids.add(p); grew = true; } }
    let cpu = 0, rss = 0;
    for (const [p, , c, r] of rows) if (ids.has(p)) { cpu += c; rss += r; }
    return { cpu, rssMB: rss / 1024 };
  } catch { return { cpu: NaN, rssMB: NaN }; }
}

export async function signup(base, name = 'QA', email = `qa-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`) {
  const r = await fetch(base + '/api/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, email }) });
  if (!r.ok) throw new Error(`signup ${r.status}: ${await r.text()}`);
  return r.json();
}

/** Track snapshots on a joined room: rate, gaps, latest state. */
export function track(room) {
  const t = { room, snaps: 0, gaps: [], last: 0, snap: null, evts: [], chats: 0 };
  room.onMessage('snap', s => {
    const now = performance.now(); if (t.last) t.gaps.push(now - t.last); t.last = now; t.snaps++;
    t.snap = t.snap && s.itemsDelta ? { ...s, items: t.snap.items } : s;
  });
  room.onMessage('evt', e => t.evts.push(e));
  room.onMessage('chat', () => { t.chats++; });
  room.onMessage('*', () => {});
  return t;
}

export const me = (t) => t.snap?.players?.find(p => p.id === t.room.sessionId);
export async function until(fn, ms = 10000, step = 50) { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await wait(step); } return false; }
