// Pop-up layout e2e (server with DEBUG_HOOKS=1): node test/e2e-popups.mjs [base] [outDir]
// An Inspector starts inspecting (the progress line in #prompt) and, while it runs, a call-out, a crunch and a verdict fire.
// Checks that the centre messages never overlap each other, the toasts stay in their own lane, and the progress line is
// never covered; also that the lobby's House card is not hidden under the chat bar on a phone. Saves screenshots.
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], wait = (ms) => new Promise(r => setTimeout(r, ms)), log = (...a) => console.log(...a);

async function run(tag, ctxOpts, lobbyOnly = false) {
  const ctx = await browser.newContext(ctxOpts), p = await ctx.newPage();
  p.on('pageerror', e => errors.push(`${tag}: ${e.message}`));
  await p.goto(base); await p.waitForFunction(() => window.__sm);
  await p.click('#btn-clockin').catch(() => {}); await p.fill('#gate-name', 'Pop'); await p.fill('#gate-email', `qa-pop-${tag}-${Date.now()}@example.com`); await p.click('#gate-submit');
  await p.waitForSelector('#home:not(.hidden)');
  await p.evaluate(() => { if (document.querySelector('#sheet').classList.contains('hidden') || document.querySelector('[data-pane="jobs"]').classList.contains('hidden')) document.querySelector('#btn-jobs').click(); });
  await p.click('[data-job="standard"][data-how="solo"]'); await p.waitForFunction(() => window.__sm.snap?.players?.length >= 2);
  await p.$eval('#games button[data-game="sabotage"]', b => b.click());
  await p.waitForFunction(() => window.__sm.snap?.game === 'sabotage');
  await p.$eval('#crew button[data-crew="6"]', b => b.click());
  await p.waitForFunction(() => window.__sm.snap.players.filter(x => !x.spectator).length === 6, null, { timeout: 6000 }).catch(() => {});
  await wait(500);
  await p.screenshot({ path: `${out}/pop-${tag}-lobby.png` });
  // the lobby: scrolled all the way down, nothing in the lobby card may sit under the fixed chat bar / chat button
  const lobbyHit = await p.evaluate(async () => {
    const card = document.querySelector('#lobby .lobby-card');
    for (let e = card; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollTop = e.scrollHeight;
    await new Promise(r => setTimeout(r, 300));
    const shown = (e) => e && e.getClientRects().length && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden';
    const bars = ['#chat-input', '#chat-log', '#chat-toggle'].map(s => document.querySelector(s)).filter(shown).map(e => e.getBoundingClientRect()).filter(r => r.height > 0);
    const hits = [];
    for (const el of card.querySelectorAll('.house-row, #lobby-house, #btn-start, .lb-sec h2, .lrow, .lobby-pref')) {
      if (!shown(el)) continue;
      const c = el.getBoundingClientRect();
      if (c.bottom < 0 || c.top > innerHeight) continue;
      if (bars.some(r => r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top)) hits.push(el.id || el.className);
    }
    return hits;
  });
  await p.screenshot({ path: `${out}/pop-${tag}-lobby-scrolled.png` });
  if (lobbyHit.length) errors.push(`${tag}: lobby content under the chat bar: ${lobbyHit.join(', ')}`);
  if (lobbyOnly) { await ctx.close(); return; }
  await p.click('#btn-start');
  await p.waitForFunction(() => window.__sm.snap?.phase === 'playing', null, { timeout: 10000 });
  await p.evaluate(() => window.__sm.send('debug_sab', { role: 'inspector' }));
  await wait(7600); // the role card goes
  // stand by a piece of furniture and inspect it
  const piece = await p.evaluate(() => { const s = window.__sm.snap; const f = s.items.find(i => ['couch', 'bed', 'dresser', 'armchair', 'lamp'].includes(i.type) && i.state === 'floor'); return f && { x: f.x, z: f.z }; });
  await p.evaluate((q) => window.__sm.send('debug_tp', { x: q.x + 0.7, z: q.z }), piece); await wait(700);
  const fire = async () => { // the call-out, a crunch and a verdict land, and the Inspector starts inspecting right then
    await p.evaluate(() => {
      window.__sm.send('debug_evt', { kind: 'crunch', text: '💥 CRUNCH! A fragile box burst open. Who did it? Hit CALL OUT!' });
      window.__sm.send('debug_evt', { kind: 'toast', text: '📣 Nova called a crew meeting! (test call-out banner text that is fairly long)' });
      window.__sm.send('debug_evt', { kind: 'verdict', text: '😬 Kai was NOT a saboteur. They keep working as a ghost (no votes, no meetings).', guilty: false, votes: {} });
    });
    await p.waitForFunction(() => document.querySelectorAll('#toasts .toast').length >= 2 && !document.querySelector('#verdict').classList.contains('hidden'), null, { timeout: 3000 }).catch(() => errors.push(`${tag}: the toasts / verdict did not show`));
    await p.evaluate(() => window.__sm.send('sab'));
    await p.waitForFunction(() => /Inspecting/.test(document.querySelector('#prompt').textContent), null, { timeout: 1500 }).catch(() => {});
    await wait(150);
  };
  await fire();
  const boxes = await p.evaluate(() => {
    const vis = (e) => e && !e.classList.contains('hidden') && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).opacity !== '0';
    const r = (sel) => { const e = document.querySelector(sel); if (!vis(e)) return null; const b = e.getBoundingClientRect(); return { sel, l: b.left, t: b.top, r: b.right, b: b.bottom }; };
    const toasts = [...document.querySelectorAll('#toasts .toast')].filter(vis).map(e => { const b = e.getBoundingClientRect(); return { sel: '.toast', l: b.left, t: b.top, r: b.right, b: b.bottom }; });
    return { prompt: r('#prompt'), verdict: r('#verdict'), coach: r('#coach'), jobs: r('#sab-jobs-box'), toasts, promptText: document.querySelector('#prompt').textContent, vw: innerWidth, vh: innerHeight };
  });
  await p.screenshot({ path: `${out}/pop-${tag}-inspect.png` });
  const over = (a, b) => a && b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
  log(tag, 'prompt:', boxes.promptText.slice(0, 50), '| verdict shown:', !!boxes.verdict, '| toasts:', boxes.toasts.length);
  if (!boxes.prompt || !/Inspecting/.test(boxes.promptText)) errors.push(`${tag}: the inspect progress line should show (got "${boxes.promptText}")`);
  const all = [boxes.verdict, boxes.coach, boxes.jobs, ...boxes.toasts].filter(Boolean);
  for (const b of all) if (over(boxes.prompt, b)) errors.push(`${tag}: ${b.sel} covers the task progress`);
  for (const t of boxes.toasts) if (over(t, boxes.verdict)) errors.push(`${tag}: a toast overlaps the centre message`);
  for (const b of [boxes.prompt, ...all]) if (b && (b.l < 0 || b.r > boxes.vw + 1)) errors.push(`${tag}: ${b.sel} runs off the screen`);
  await ctx.close();
}

await run('desktop', { viewport: { width: 1280, height: 800 } });
await run('phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await run('narrow', { viewport: { width: 390, height: 844 } }, true); // a narrow desktop window: the chat bar is always open
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'POPUPS E2E PASS');
await browser.close(); process.exit(errors.length ? 1 : 0);
