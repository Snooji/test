// Record sheet: Daily/Weekly tabs, Friends needs sign-in, and the weekly contract card is on the job board.
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const wait = (ms) => new Promise(r => setTimeout(r, ms)), errors = [];
const p = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
p.on('pageerror', e => errors.push(e.message));
await p.goto(base); await p.waitForFunction(() => window.__sm); await wait(600);
await p.click('.sl-nav [data-sheet="jobs"]'); await wait(300);
const jobs = await p.evaluate(() => document.querySelector('#contracts').innerText);
if (!/Weekly Contract/i.test(jobs) || !/\d{4}-W\d{2}/.test(jobs)) errors.push('weekly contract card missing');
await p.click('.sl-nav [data-sheet="record"]'); await wait(500);
let lab = await p.textContent('#daily-label'); if (!/\d{4}-\d{2}-\d{2}/.test(lab)) errors.push('daily label ' + lab);
await p.click('[data-board-kind="weekly"]'); await wait(400);
lab = await p.textContent('#daily-label'); if (!/W\d{2}/.test(lab)) errors.push('weekly label ' + lab);
await p.click('[data-board-who="friends"]'); await wait(300);
if (await p.$('[data-board-who="friends"].on')) errors.push('friends tab should need a sign-in');
await browser.close();
if (errors.length) { console.log('ERRORS', errors); process.exit(1); }
console.log('BOARDS E2E PASS');
