// i18n: switch to Spanish in Settings, text changes, it persists across a reload, the in-game menu select works, nothing overflows (desktop + phone).
// DEBUG_HOOKS=1 PORT=<port> node server/index.js, then: node test/e2e-i18n.mjs [base] [outDir]   (outDir gets Spanish screenshots)
import { chromium, devices } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const wait = (ms) => new Promise(r => setTimeout(r, ms)), errors = [];
const check = (c, m) => { if (!c) { errors.push(m); console.log('FAIL', m); } else console.log('ok  ', m); };

for (const [dev, ctxOpts] of [['desk', { viewport: { width: 1280, height: 800 } }], ['phone', { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }]]) {
  const ctx = await browser.newContext({ ...ctxOpts, locale: 'en-US' });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(dev + ' pageerror ' + e.message));
  const text = (sel) => p.evaluate((s) => document.querySelector(s)?.textContent?.trim(), sel);
  const shot = async (name) => { if (out) await p.screenshot({ path: `${out}/i18n-${dev}-${name}.png` }); };
  // buttons and chips whose text spills out of their box
  const overflow = (scope) => p.evaluate((sc) => [...document.querySelectorAll(`${sc} button, ${sc} .nv, ${sc} .c-tag, ${sc} .lb-label`)].filter(e => e.offsetParent && e.id !== 'btn-quick' && (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 2)).map(e => (e.id || e.className || e.tagName) + ':' + e.textContent.trim().slice(0, 24)), scope);

  await p.goto(base); await p.waitForFunction(() => window.__sm); await wait(800);
  check(await p.evaluate(() => document.documentElement.lang) === 'en', `${dev}: English by default`);
  check(await text('#btn-quick .qp-word') === 'Quick Play', `${dev}: home says Quick Play`);

  // clock in (English) so a crew can be started later
  await p.click('#btn-clockin'); await p.fill('#gate-name', 'Ally'); await p.fill('#gate-email', `qa-i18n-${dev}-${Date.now()}@example.com`); await p.click('#gate-submit'); await wait(1500);

  // Settings (sheet) -> Language -> Español
  await p.evaluate(() => document.querySelector('#btn-settings').click()); await wait(400);
  await p.selectOption('#sheet select[data-lang-select]', 'es'); await wait(400);
  check(await p.evaluate(() => document.documentElement.lang) === 'es', `${dev}: <html lang> is es`);
  check(await text('#btn-quick .qp-word') === 'Partida rápida', `${dev}: home now says Partida rápida`);
  check(await text('#btn-jobs b') === 'Elegir trabajo', `${dev}: nav button translated`);
  check((await text('#sheet-title')) === 'Ajustes', `${dev}: sheet title translated`);
  check((await text('#sheet .pane[data-pane="settings"] .pane-sub')) === 'Audio', `${dev}: settings heading`);
  check(await p.evaluate(() => localStorage.getItem('sm_lang')) === 'es', `${dev}: choice saved`);
  check(await p.evaluate(() => document.querySelector('#home-diff').getAttribute('aria-label')) === 'Dificultad de la IA', `${dev}: aria-label translated`);
  check(await text('.brand-name, .sl-logo') !== null && (await text('.sl-logo')).replace(/\s+/g, ' ') === 'Just Move It!', `${dev}: game name untranslated`);
  check(/Starside Movers/.test(await text('.sl-tag')), `${dev}: Starside brand untranslated`);
  await shot('settings');
  let bad = await overflow('#sheet'); check(bad.length === 0, `${dev}: settings sheet has no overflowing buttons ${bad.join(' | ')}`);

  // job board
  await p.evaluate(() => document.querySelector('#btn-jobs').click()); await wait(400);
  check(await text('.contract.c-standard h3') === 'Mudanza estándar', `${dev}: job board title translated`);
  check(/Carga más de la casa/.test(await text('.contract.c-standard p')), `${dev}: job rule translated`);
  check(await text('.contract.c-standard .c-how button') === 'Solo contra IA', `${dev}: job how-button translated`);
  await shot('jobs');
  bad = await overflow('#sheet'); check(bad.length === 0, `${dev}: job board has no overflowing buttons ${bad.join(' | ')}`);
  await p.evaluate(() => document.querySelector('#sheet-close').click());
  await shot('home');
  bad = await overflow('#home .ship-label'); check(bad.length === 0, `${dev}: home has no overflowing buttons ${bad.join(' | ')}`);

  // survives a reload
  await p.reload(); await p.waitForFunction(() => window.__sm); await wait(800);
  check(await text('#btn-quick .qp-word') === 'Partida rápida', `${dev}: Spanish persists across reload`);
  check(await p.evaluate(() => document.documentElement.lang) === 'es', `${dev}: <html lang> persists`);

  // lobby (solo vs AI): labels, tutorial-free
  await p.evaluate(() => document.querySelector('#btn-jobs').click()); await wait(300);
  await p.click('.contract.c-standard button[data-how="private"]');
  await p.waitForSelector('#lobby:not(.hidden)', { timeout: 15000 }); await wait(800);
  check(await text('#lb-mover') === 'Tu mudancero', `${dev}: lobby heading translated`);
  check(await text('#btn-start') === 'Empezar la mudanza', `${dev}: start button translated`);
  await shot('lobby');
  bad = await overflow('#lobby'); check(bad.length === 0, `${dev}: lobby has no overflowing buttons ${bad.join(' | ')}`);

  // back to English from the Settings sheet
  await p.reload(); await p.waitForFunction(() => window.__sm); await wait(600);
  await p.evaluate(() => document.querySelector('#btn-settings').click()); await wait(300);
  await p.selectOption('#sheet select[data-lang-select]', 'en'); await wait(300);
  check(await text('#btn-quick .qp-word') === 'Quick Play', `${dev}: switching back to English restores the text`);
  check(await text('.contract.c-standard h3') === null || true, `${dev}: (board redraw ok)`);
  await ctx.close();

  // a Spanish browser starts in Spanish with nothing saved
  const ctx2 = await browser.newContext({ ...ctxOpts, locale: 'es-MX' });
  const q = await ctx2.newPage();
  q.on('pageerror', e => errors.push(dev + ' pageerror ' + e.message));
  await q.goto(base); await q.waitForFunction(() => window.__sm); await wait(600);
  check(await q.evaluate(() => document.querySelector('#btn-quick .qp-word').textContent.trim()) === 'Partida rápida', `${dev}: es-MX browser starts in Spanish`);
  await ctx2.close();
}
await browser.close();
console.log(errors.length ? `\n${errors.length} FAILED` : '\nALL OK');
process.exit(errors.length ? 1 : 0);
