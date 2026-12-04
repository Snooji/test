// Lobby Simple / Advanced setup: Simple hides the house code, crew size, floors, twists, teams and AI add/remove; Advanced shows them
// (and the choice sticks). node test/e2e-setup.mjs [base] [outDir]   (server with DEBUG_HOOKS=1)
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
page.on('pageerror', e => errors.push(e.message));
await page.goto(base); await page.click('#btn-clockin').catch(() => {}); await page.fill('#gate-name', 'Setup'); await page.fill('#gate-email', `qa-setup-${Date.now()}@example.com`); await page.click('#gate-submit');
await page.waitForSelector('#home:not(.hidden)');
await page.click('#btn-jobs'); await page.waitForSelector('[data-job="standard"][data-how="solo"]');
await page.click('[data-job="standard"][data-how="solo"]');
await page.waitForFunction(() => window.__sm.snap?.players?.length >= 2); await page.waitForSelector('#lobby:not(.hidden)'); await page.waitForTimeout(500);
const vis = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && e.offsetParent !== null; }, sel);
const adv = ['#code-form', '#floor-controls', '#twist-controls', '#crew-controls', '.botrow'];
for (const s of adv) if (await vis(s)) errors.push(`Simple view should hide ${s}`);
for (const s of ['.lobby-card .stepper', '#btn-reroll', '#setup-level']) if (!(await vis(s))) errors.push(`Simple view should show ${s}`);
await page.screenshot({ path: `${out}/setup-simple.png` });
await page.click('#setup-level [data-setup="adv"]');
for (const s of ['#code-form', '#floor-controls', '#twist-controls', '.botrow']) if (!(await vis(s))) errors.push(`Advanced view should show ${s}`);
await page.screenshot({ path: `${out}/setup-adv.png` });
if ((await page.evaluate(() => localStorage.getItem('sm_setup'))) !== 'adv') errors.push('the choice was not remembered');
await page.click('#setup-level [data-setup="simple"]');
if (await vis('#code-form')) errors.push('back to Simple should hide the house code again');
await browser.close();
if (errors.length) { console.log('ERRORS', errors); process.exit(1); }
console.log('SETUP E2E PASS');
