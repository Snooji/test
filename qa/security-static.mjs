// Code-read security scan (nothing runs): risky patterns in server/, shared/ and client/src/, plus npm audit.
// node qa/security-static.mjs            report, fail on new findings
// node qa/security-static.mjs --update   accept today's counts as the baseline (qa/security-baseline.json)
// Like the toolkit's lint ratchet: findings already in the baseline are reported, and the check fails only when a
// rule finds MORE than before, or on any high or critical npm advisory in the shipped dependencies.
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { ROOT, check, warn, finish } from './lib.mjs';

const BASE = path.join(ROOT, 'qa/security-baseline.json');
const update = process.argv.includes('--update');
const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(m?js)$/.test(f)) files.push(p); } };
for (const d of ['server', 'shared', 'client/src']) if (existsSync(path.join(ROOT, d))) walk(path.join(ROOT, d));

// rule: [id, severity, why, test(line, file, text)]
const RULES = [
  ['eval', 'high', 'eval/new Function runs strings as code', (l) => /\beval\s*\(|new\s+Function\s*\(/.test(l)],
  ['child-process', 'high', 'shell commands from the game server', (l) => /child_process|\bexecSync\b|\bspawn\(/.test(l)],
  ['sql-concat', 'high', 'SQL built with ${…} or + instead of $1 parameters', (l) => /\.query\(\s*`[^`]*\$\{/.test(l) || /\.query\(\s*['"][^'"]*['"]\s*\+/.test(l)],
  ['weak-random-secret', 'medium', 'Math.random() used for a code, token or secret (use crypto)', (l) => /Math\.random\(\)/.test(l) && /(token|secret|code|password|nonce|salt|reward|invite|key\b)/i.test(l)],
  ['plain-compare-secret', 'medium', 'secret compared with ===/!== (use a timing-safe compare)', (l) => /(secret|token|apiKey|ADMIN_KEY|signature|sig)\w*\s*[!=]==\s*\w/.test(l) && !/typeof|===\s*(undefined|null|''|""|0)/.test(l)],
  ['innerhtml-var', 'medium', 'innerHTML/insertAdjacentHTML with a variable (XSS if it holds player text)', (l, f) => f.includes('client') && /(innerHTML\s*[+]?=|insertAdjacentHTML\()/.test(l) && /\$\{|\+\s*\w/.test(l) && !/esc\(|escape|t\(['"]/.test(l)],
  ['reflect-input', 'high', 'request data sent straight back in a response', (l) => /res\.(send|write)\(\s*req\.(query|body|params)/.test(l)],
  ['cors-any', 'medium', 'CORS open to every site', (l) => /Access-Control-Allow-Origin['"]?\s*[,:]\s*['"]\*/.test(l) || /cors\(\s*\)/.test(l)],
  ['json-no-limit', 'low', 'express.json() without a size limit', (l) => /express\.json\(\s*\)/.test(l)],
  ['hardcoded-secret', 'high', 'something that looks like a real key in the source', (l) => /(sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|ghp_[A-Za-z0-9]{30,}|re_[A-Za-z0-9]{20,})/.test(l)],
  ['tls-off', 'high', 'TLS certificate checks switched off', (l) => /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED/.test(l)],
  ['proto-merge', 'medium', 'merging client data into an object (prototype pollution)', (l) => /Object\.assign\(\s*\w+\s*,\s*(m|msg|data|body|req\.body|options)\b/.test(l) || /\.\.\.\s*(m|msg|req\.body)\s*[,}]/.test(l) && /onMessage|req\.body/.test(l)],
];

const found = {};
const examples = {};
for (const f of files) {
  const rel = path.relative(ROOT, f);
  readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    if (line.length > 2000) return; // minified or data
    for (const [id, , , test] of RULES) if (test(line, rel)) { found[id] = (found[id] || 0) + 1; (examples[id] ||= []).push(`${rel}:${i + 1}`); }
  });
}

// debug hooks: every debug_* handler must sit inside an `if (debugHooksOn())` block
const room = readFileSync(path.join(ROOT, 'server/MoveRoom.js'), 'utf8').split('\n');
let depth = 0, guardDepth = -1, unguarded = [];
room.forEach((l, i) => {
  if (guardDepth < 0 && /if\s*\(\s*debugHooksOn\(\)/.test(l)) guardDepth = depth;
  if (/onMessage\('debug_/.test(l) && guardDepth < 0) unguarded.push(`server/MoveRoom.js:${i + 1}`);
  for (const ch of l.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '')) { if (ch === '{') depth++; else if (ch === '}') { depth--; if (guardDepth >= 0 && depth <= guardDepth) guardDepth = -1; } }
});
check(unguarded.length === 0, `every debug_* message handler is behind debugHooksOn()${unguarded.length ? ': ' + unguarded.join(', ') : ''}`);
const idx = readFileSync(path.join(ROOT, 'server/index.js'), 'utf8');
check(/securityHeaders/.test(idx) && /rateLimit\(/.test(idx), 'server/index.js applies security headers and rate limits');

const baseline = existsSync(BASE) ? JSON.parse(readFileSync(BASE, 'utf8')) : null;
console.log(`security-static: scanned ${files.length} files with ${RULES.length} rules`);
for (const [id, sev, why] of RULES) {
  const n = found[id] || 0, was = baseline?.[id] ?? (baseline ? 0 : n);
  const where = (examples[id] || []).slice(0, 4).join(', ') + ((examples[id]?.length || 0) > 4 ? ', …' : '');
  if (n > was) check(false, `[${sev}] ${id}: ${n} (baseline ${was}). ${why}. ${where}`);
  else if (n) warn(`[${sev}] ${id}: ${n} known (baseline ${was}). ${why}. ${where}`);
}
if (!baseline || update) { writeFileSync(BASE, JSON.stringify(Object.fromEntries(RULES.map(([id]) => [id, found[id] || 0])), null, 2) + '\n'); console.log('  info  wrote baseline qa/security-baseline.json'); }

// npm audit of the shipped (non-dev) dependencies
try {
  let out;
  try { out = execFileSync('npm', ['audit', '--omit=dev', '--json'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60_000 }); }
  catch (e) { out = e.stdout; } // npm audit exits 1 when it finds anything
  const v = JSON.parse(out || '{}').metadata?.vulnerabilities || {};
  check(!(v.high || v.critical), `npm audit (shipped deps): ${v.critical || 0} critical, ${v.high || 0} high, ${v.moderate || 0} moderate, ${v.low || 0} low`);
} catch (e) { warn('npm audit could not run (offline?): ' + e.message.split('\n')[0]); }

finish('security-static');
