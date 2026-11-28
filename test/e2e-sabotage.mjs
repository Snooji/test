// Sabotage (pack the house) e2e, server with DEBUG_HOOKS=1: node test/e2e-sabotage.mjs [base] [outDir]
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], wait = (ms) => new Promise(r => setTimeout(r, ms)), log = (...a) => console.log(...a);
const p = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
p.on('pageerror', e => errors.push(e.message));
await p.goto(base); await p.waitForFunction(() => window.__sm);
await p.fill('#gate-name', 'Sab'); await p.fill('#gate-email', `qa-sab-${Date.now()}@example.com`); await p.click('#gate-submit');
await p.waitForSelector('#home:not(.hidden)');
await p.click('#btn-solo'); await p.waitForFunction(() => window.__sm.snap?.players?.length >= 2);
await p.$eval('#games button[data-game="sabotage"]', b => b.click());
await p.waitForFunction(() => window.__sm.snap?.game === 'sabotage');
await p.$eval('#crew button[data-crew="6"]', b => b.click());
await p.waitForFunction(() => window.__sm.snap.players.filter(x => !x.spectator).length === 6, null, { timeout: 6000 }).catch(() => errors.push('crew of 6 did not fill'));
await p.click('#btn-start');
await p.waitForFunction(() => window.__sm.snap?.phase === 'playing', null, { timeout: 10000 });
const snap = () => p.evaluate(() => window.__sm.snap);
let s = await snap();
if (!s.sab) errors.push('no sabotage state in the snapshot');
for (const t of ['flatstack', 'padcrate', 'breaker']) if (!s.items.some(i => i.type === t)) errors.push(`no ${t}`);
if (s.items.some(i => ['standard', 'heavy', 'fragile'].includes(i.type))) errors.push('the house should start unpacked');
log('rooms with boxes:', s.sab?.total?.length, 'house value', s.sab?.houseValue);
// the flat-box stack
await p.evaluate(() => window.__sm.send('debug_sab', { pack: true })); await wait(1500);
await p.screenshot({ path: `${out}/sab01-stack.png` });
// a room meter, then the same room in the dark
const ri = s.sab.total[0][0];
const room = await p.evaluate((ri) => { const r = window.__sm.scene.level.rooms[ri]; return { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 + 40 * (r.storey || 0) }; }, ri);
await p.evaluate((r) => window.__sm.send('debug_tp', { x: r.x, z: r.z - 1.5 }), room); await wait(2000);
await p.screenshot({ path: `${out}/sab02-meter.png` });
await p.evaluate(() => window.__sm.send('debug_sab', { dark: true }));
await p.waitForFunction(() => (window.__sm.snap.sab?.dark || []).length > 0, null, { timeout: 4000 }).catch(() => errors.push('room did not go dark'));
await wait(800);
await p.screenshot({ path: `${out}/sab03-dark.png` });
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'SABOTAGE E2E PASS');
await browser.close(); process.exit(errors.length ? 1 : 0);
