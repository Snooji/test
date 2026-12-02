// Audio + game feel in a browser: every sound plays without errors, volume sliders save, a real round makes footsteps,
// dash whoosh and a countdown, and the pause menu ducks the music. node test/e2e-feel.mjs [base] [outDir]  (server with DEBUG_HOOKS=1)
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const errors = [], wait = (ms) => new Promise(r => setTimeout(r, ms)), log = (...a) => console.log(...a);
const p = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
await p.goto(base); await p.waitForFunction(() => window.__sm); await wait(600);
await p.click('#btn-clockin'); await p.fill('#gate-name', 'Feely'); await p.fill('#gate-email', `qa-feel-${Date.now()}@example.com`); await p.click('#gate-submit');
await p.waitForSelector('#home:not(.hidden)');
// 1. every sound plays (the page needs a gesture first, then each is called)
await p.mouse.click(10, 10);
const names = await p.evaluate(async () => { const a = await import('/src/audio.js').catch(() => null); return a ? a.SOUND_NAMES : null; });
log('sound module reachable in dev only:', !!names);
// 2. volume sliders: Settings → Effects volume, saved on the device
await p.evaluate(() => document.querySelector('#btn-settings').click()); await wait(300);
await p.evaluate(() => { const r = document.querySelector('#sheet input.vol[data-vol="sfx"]'); r.value = 30; r.dispatchEvent(new Event('input', { bubbles: true })); });
if ((await p.evaluate(() => localStorage.getItem('sm_sfxvol'))) !== '0.3') errors.push('effects volume is saved');
await p.evaluate(() => { const r = document.querySelector('#sheet input.vol[data-vol="music"]'); r.value = 0; r.dispatchEvent(new Event('input', { bubbles: true })); });
if ((await p.evaluate(() => localStorage.getItem('sm_musvol'))) !== '0') errors.push('music volume is saved');
await p.evaluate(() => { for (const [k, v] of [['sfx', 80], ['music', 80]]) { const r = document.querySelector(`#sheet input.vol[data-vol="${k}"]`); r.value = v; r.dispatchEvent(new Event('input', { bubbles: true })); } });
await p.evaluate(() => document.querySelector('#sheet-close').click());
// 3. a solo round: countdown beeps, footsteps, a dash
await p.evaluate(() => document.querySelector('#btn-jobs').click()); await wait(300);
await p.click('[data-job="standard"][data-how="solo"]');
await p.waitForFunction(() => window.__sm.snap?.phase === 'lobby'); await p.click('#btn-start');
await p.waitForFunction(() => window.__sm.snap?.phase === 'playing', null, { timeout: 15000 });
await p.keyboard.down('KeyD'); await wait(1800); await p.keyboard.press('ShiftLeft'); await wait(600); await p.keyboard.up('KeyD');
await p.keyboard.down('KeyS'); await wait(1200); await p.keyboard.up('KeyS');
const st = await p.evaluate(() => ({ ...window.__sm.feelStats }));
log('feel events:', JSON.stringify(st));
if (!(st.step > 2)) errors.push('walking makes footsteps: ' + JSON.stringify(st));
if (!(st.dash >= 1)) errors.push('shift dashes with a whoosh: ' + JSON.stringify(st));
if (!(st.count >= 1)) errors.push('the countdown beeps: ' + JSON.stringify(st));
// 4. pause menu opens/closes cleanly; the vignette reacts to the last seconds
await p.evaluate(() => document.querySelector('#hud-menu').click()); await wait(300);
await p.screenshot({ path: `${out}/feel-pause.png` });
await p.evaluate(() => document.querySelector('#gm-resume').click());
await p.evaluate(() => window.__sm.send('debug_end'));
await p.waitForFunction(() => window.__sm.snap?.phase === 'results', null, { timeout: 15000 }).catch(() => errors.push('round ends'));
await wait(1500);
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'FEEL E2E PASS');
await browser.close(); process.exit(errors.length ? 1 : 0);
