// Sabotage (pack the house) e2e, server with DEBUG_HOOKS=1: node test/e2e-sabotage.mjs [base] [outDir]
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], wait = (ms) => new Promise(r => setTimeout(r, ms)), log = (...a) => console.log(...a);
const p = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
p.on('pageerror', e => errors.push(e.message));
await p.goto(base); await p.waitForFunction(() => window.__sm);
await p.click('#btn-clockin').catch(() => {}); await p.fill('#gate-name', 'Sab'); await p.fill('#gate-email', `qa-sab-${Date.now()}@example.com`); await p.click('#gate-submit');
await p.waitForSelector('#home:not(.hidden)');
await p.evaluate(() => { if (document.querySelector('#sheet').classList.contains('hidden') || document.querySelector('[data-pane="jobs"]').classList.contains('hidden')) document.querySelector('#btn-jobs').click(); }); await p.click('[data-job="standard"][data-how="solo"]'); await p.waitForFunction(() => window.__sm.snap?.players?.length >= 2);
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
// ---- packing by hand: 3 flat boxes off the stack, into a room, set down, hold at a pile of belongings ----
const me = () => p.evaluate(() => { const s = window.__sm.snap, m = s.players.find(x => x.id === window.__sm.myId); return { m, carry: s.items.find(i => i.id === m?.carry) }; });
for (let k = 0; k < 3; k++) { await p.keyboard.press('KeyE'); await wait(450); }
await p.waitForFunction(() => { const s = window.__sm.snap, m = s.players.find(x => x.id === window.__sm.myId); return s.items.find(i => i.id === m?.carry)?.count === 3; }, null, { timeout: 3000 }).catch(() => {});
let c = await me();
log('carrying:', c.carry?.type, c.carry?.count);
if (c.carry?.type !== 'flatbox' || c.carry?.count !== 3) errors.push('three taps at the stack: a bundle of 3 flat boxes');
const prompt1 = (await p.textContent('#prompt').catch(() => '')) || '';
if (/LOAD ZONE/i.test(prompt1)) errors.push('flat boxes are not sent to the load zone: ' + prompt1);
const pileAt = await p.evaluate(() => { const s = window.__sm.snap; const st = s.items.find(i => i.type === 'stuff' && !(window.__sm.scene.level.rooms[i.room]?.storey)); return st && { id: st.id, x: st.x, z: st.z, room: st.room }; });
await p.evaluate((q) => window.__sm.send('debug_tp', { x: q.x + 0.6, z: q.z }), pileAt); await wait(800);
const prompt2 = (await p.textContent('#prompt').catch(() => '')) || '';
log('by a pile:', prompt2.slice(0, 70));
if (!/pack/i.test(prompt2)) errors.push('by a pile with flat boxes: the prompt says how to pack');
await p.keyboard.press('KeyE'); await wait(600); // set them down here
const flats = await p.evaluate((ri) => window.__sm.snap.items.find(i => i.type === 'roomflats' && i.room === ri)?.count, pileAt.room);
log('flat boxes set down in the room:', flats);
if (!(flats >= 3)) errors.push('tap in the room: the 3 flat boxes are set down there');
await p.screenshot({ path: `${out}/sab01b-room.png` });
await p.keyboard.down('KeyE'); await wait((7 + 1) * 1000); await p.keyboard.up('KeyE');
await wait(1200); // (an AI mover may carry the new box off at once: the pile being gone is the proof)
const packedHere = await p.evaluate((q) => !window.__sm.snap.items.some(i => i.id === q.id), pileAt);
log('packed the pile:', packedHere);
if (!packedHere) errors.push('holding at the pile packs it into a box on the spot');
await p.screenshot({ path: `${out}/sab01c-packed.png` });
// a room meter, then the same room in the dark
const ri = s.sab.total[0][0];
const room = await p.evaluate((ri) => { const r = window.__sm.scene.level.rooms[ri]; return { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 + 40 * (r.storey || 0) }; }, ri);
await p.evaluate((r) => window.__sm.send('debug_tp', { x: r.x, z: r.z - 1.5 }), room); await wait(2000);
await p.screenshot({ path: `${out}/sab02-meter.png` });
await p.evaluate(() => window.__sm.send('debug_sab', { dark: true }));
await p.waitForFunction(() => (window.__sm.snap.sab?.dark || []).length > 0, null, { timeout: 4000 }).catch(() => errors.push('room did not go dark'));
await wait(800);
await p.screenshot({ path: `${out}/sab03-dark.png` });
// ---- UI: role card, role button, jobs, partner, driver chip, no clock ----
const role = (r) => p.evaluate((r) => window.__sm.send('debug_sab', { role: r }), r);
const vis = (sel) => p.isVisible(sel);
if (await vis('#hud-timer')) errors.push('no clock in Sabotage');
await role('saboteur'); await wait(700);
const card = (await p.textContent('#role').catch(() => '')) || '';
log('role card:', card.trim().slice(0, 60));
if (!/saboteur/i.test(card)) errors.push('role card should say saboteur');
if (!(await vis('#hud-sab'))) errors.push('saboteurs get a Sabotage button');
if (!/sabotage/i.test(await p.textContent('#hud-sab', { timeout: 2000 }).catch(() => ''))) errors.push('the button says Sabotage');
const partners = await p.locator('#scoreboard .sb.partner').count();
log('partners marked:', partners);
if (partners !== 1) errors.push('a saboteur sees exactly one partner marked');
await role('inspector'); await wait(700);
if (!/inspect/i.test(await p.textContent('#hud-sab').catch(() => ''))) errors.push('the Inspector gets an Inspect button');
if (await p.locator('#scoreboard .sb.partner').count()) errors.push('the crew sees no partners');
await role('driver'); await wait(700);
if (!(await vis('#sab-safety'))) errors.push('the Driver sees the live safety');
if (await vis('#hud-sab')) errors.push('a Driver has no role button');
const jobs = await p.locator('#sab-jobs li').count();
log('jobs shown:', jobs);
if (jobs !== 3) errors.push('three jobs in the job list');
await p.screenshot({ path: `${out}/sab04-hud.png` });
// ---- meeting: proof card + work log ----
await p.evaluate(() => window.__sm.send('debug_sab', { proof: true }));
await wait(300);
await p.evaluate(() => window.__sm.send('callout'));
await p.waitForSelector('#meeting:not(.hidden)', { timeout: 5000 }).catch(() => errors.push('no meeting'));
await wait(500);
const ev = (await p.textContent('#meeting-evidence').catch(() => '')) || '';
log('meeting evidence:', ev.trim().slice(0, 80));
if (!/📸/.test(ev)) errors.push('the proof card shows at the meeting');
await p.screenshot({ path: `${out}/sab05-meeting.png` });
await p.click('#btn-skip').catch(() => {}); await p.click('#btn-vote').catch(() => {});
await p.waitForFunction(() => window.__sm.snap?.phase === 'playing', null, { timeout: 30000 }).catch(() => {});
// ---- results: the two lines and the saboteurs ----
await p.evaluate(() => window.__sm.send('debug_sab', { lose: true }));
await p.waitForFunction(() => window.__sm.snap?.phase === 'results', null, { timeout: 20000 }).catch(() => errors.push('no results'));
await wait(1200);
const res = (await p.textContent('#res-sab').catch(() => '')) || '';
log('results:', res.trim().replace(/\s+/g, ' ').slice(0, 120));
if (!/35%/.test(res) || !/70%/.test(res)) errors.push('results show the 35% and 70% lines');
if (!/saboteur/i.test(res)) errors.push('results name the saboteurs');
await p.screenshot({ path: `${out}/sab06-results.png` });
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'SABOTAGE E2E PASS');
await browser.close(); process.exit(errors.length ? 1 : 0);
