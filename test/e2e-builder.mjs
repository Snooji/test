// The Locker's custom mover builder in a browser: open the editor, change a part and a colour (the live preview must change),
// save a slot and find it again after a reload; screenshots at desktop and phone size.
// node test/e2e-builder.mjs [base] [outDir]   (server with DEBUG_HOOKS=1, client built)
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], wait = (ms) => new Promise(r => setTimeout(r, ms));
const email = `qa-builder-${Date.now()}@example.com`;
const check = (ok, what) => { if (!ok) errors.push(what); console.log(ok ? 'ok  ' : 'FAIL', what); };

async function session(viewport, shot) {
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce' }); // reduced motion: the preview holds still, so pixel diffs mean a real change
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push('pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  await p.goto(base); await p.waitForFunction(() => window.__sm); await wait(500);
  await p.click('#btn-clockin'); await p.fill('#gate-name', 'Builder'); await p.fill('#gate-email', email); await p.click('#gate-submit');
  await p.waitForSelector('#home:not(.hidden)');
  return { ctx, p };
}
const pixels = (p) => p.evaluate(() => document.getElementById('cb-canvas').toDataURL());
const tabTo = async (p, k) => { await p.click(`[data-tab="${k}"]`); await wait(80); };
const settle = async (p) => { await wait(350); return pixels(p); };
const openEditor = async (p) => {
  await p.evaluate(() => { if (document.getElementById('sheet').classList.contains('hidden')) document.querySelector('#btn-locker').click(); }); await p.waitForSelector('#locker-chars [data-char="custom"]');
  await p.click('#locker-chars [data-char="custom"]'); await p.waitForSelector('#cb #cb-canvas'); await wait(400);
};

// ---- desktop ----
let { ctx, p } = await session({ width: 1280, height: 800 });
await openEditor(p);
check(await p.evaluate(() => document.querySelector('#locker-chars .lk-char').dataset.char) === 'custom', 'the custom mover card is first in the Locker');
check(await p.evaluate(() => localStorage.getItem('sm_char')) === 'custom', 'selecting it sets the preferred mover');
const a = await settle(p);
check(a.length > 1500, 'the preview canvas draws something');
await tabTo(p, 'hat'); await p.click('[data-k="hat.antenna"]'); const b = await settle(p);
check(a !== b, 'changing the hat changes the preview');
await tabTo(p, 'colours'); await p.click('[data-k="c.suit.' + 0x3a86ff + '"]'); const c = await settle(p);
check(b !== c, 'changing the suit colour changes the preview');
await p.click('[data-reg="skin"]'); await p.evaluate(() => { const i = document.querySelector('#cb input[type=color][data-region="skin"]'); i.value = '#8d5bff'; i.dispatchEvent(new Event('input', { bubbles: true })); });
const d = await settle(p);
check(c !== d, 'the custom colour input changes the preview');
await tabTo(p, 'face'); await p.click('[data-k="face.shades"]'); // locked for a new hire: toast, no change
check(await p.evaluate(() => document.querySelector('[data-k="face.shades"]').classList.contains('locked')) && (await settle(p)) === d, 'a locked part shows a lock and does not change the mover');
check(await p.evaluate(() => { const b = document.querySelector('#cb .cb-body'); return b.scrollHeight <= b.clientHeight + 1 && !document.querySelector('#cb .cb-panel').scrollTop; }), 'one screen: the editor does not scroll');
check(/of \d+ parts unlocked/.test(await p.textContent('#cb .cb-prog')), 'the unlocked-parts line is shown');
await tabTo(p, 'saves'); await p.fill('#cb .cb-name input', 'Rusty');
await p.click('[data-k="save.0"]');
await p.click('[data-k="rnd"]'); const e = await settle(p);
check(e !== d, 'randomize changes the mover');
const slots = await p.evaluate(() => JSON.parse(localStorage.getItem('sm_custom_slots')));
check(slots[0]?.hat === 'antenna' && slots[0].name === 'Rusty' && slots[0].colors.suit === 0x3a86ff, 'slot 1 holds the saved loadout');
await p.screenshot({ path: `${out}/builder-desktop.png` });
check((await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)), 'no horizontal page scroll (desktop)');

// ---- reload: the slot persists, Load brings it back; phone size ----
await p.keyboard.press('Escape'); await p.setViewportSize({ width: 390, height: 844 });
const reset = (await (async () => { await p.reload(); await p.waitForFunction(() => window.__sm); await wait(600); await openEditor(p); await tabTo(p, 'saves'); await p.click('[data-k="rst"]'); return settle(p); })());
await p.keyboard.press('Escape'); await p.reload(); await p.waitForFunction(() => window.__sm); await wait(600);
await openEditor(p); await tabTo(p, 'saves');
check(await p.evaluate(() => document.querySelector('[data-k="load.0"]').disabled === false && /Rusty/.test(document.querySelector('.cb-slot').textContent)), 'the saved slot is still there after a reload');
await p.click('[data-k="load.0"]'); const loaded = await settle(p);
check(loaded !== reset, 'loading the slot changes the preview');
await tabTo(p, 'hat');
check(await p.evaluate(() => document.querySelector('[data-k="hat.antenna"]').getAttribute('aria-pressed')) === 'true', 'loading restores the parts');
// slide a finger across the preview: it turns by hand, and holds still when left alone
const still0 = await settle(p), still1 = await settle(p);
check(still0 === still1, 'the preview does not spin on its own');
const bx = await p.locator('#cb .cb-stage').boundingBox();
await p.mouse.move(bx.x + bx.width * 0.3, bx.y + bx.height / 2); await p.mouse.down(); await p.mouse.move(bx.x + bx.width * 0.7, bx.y + bx.height / 2, { steps: 6 }); await p.mouse.up();
check((await settle(p)) !== still1, 'sliding across the preview turns the mover');
await p.screenshot({ path: `${out}/builder-phone.png` });
check((await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)), 'no horizontal page scroll (phone)');
// keyboard: Escape closes and disposes the preview; the card thumbnail and badge follow
await p.keyboard.press('Escape'); await wait(300);
check(await p.evaluate(() => !document.getElementById('cb')), 'Escape closes the editor');
check(await p.evaluate(() => !!document.querySelector('#locker-chars [data-char="custom"] img')), 'the Locker card shows a rendered thumbnail');
// leaving: Done goes back to the Locker; the editor's ✕ leaves the Locker too; tapping outside goes back; also on a short landscape phone
await p.click('#locker-chars [data-char="custom"]'); await p.waitForSelector('#cb'); await wait(300); await p.click('[data-act="close"]');
check(await p.evaluate(() => !document.getElementById('cb') && !document.getElementById('sheet').classList.contains('hidden')), 'Done returns to the Locker');
await p.click('#locker-chars [data-char="custom"]'); await p.waitForSelector('#cb'); await p.click('[data-act="exit"]'); await wait(200);
check(await p.evaluate(() => !document.getElementById('cb') && document.getElementById('sheet').classList.contains('hidden')), 'the ✕ in the editor leaves the Locker too');
await p.setViewportSize({ width: 844, height: 390 }); await openEditor(p);
check(await p.evaluate(() => { const r = document.querySelector('#cb [data-act="close"]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'Done stays on screen on a short landscape phone');
await p.screenshot({ path: `${out}/builder-landscape.png` });
await p.mouse.click(4, 4); await wait(200);
for (const [w, h] of [[390, 844], [393, 660], [430, 932]]) { // tall and short portrait phones (Safari's toolbars eat height): the header with Done and ✕ must be fully on screen
  await p.setViewportSize({ width: w, height: h }); await openEditor(p);
  check(await p.evaluate(() => { const r = document.querySelector('#cb .cb-box header').getBoundingClientRect(), b = document.querySelector('#cb .cb-box').getBoundingClientRect(); return r.top >= 0 && b.bottom <= innerHeight + 1 && b.height <= innerHeight; }), `the editor fits a ${w}x${h} phone with its header on screen`);
  await p.click('[data-act="close"]'); await wait(200);
}
await p.setViewportSize({ width: 844, height: 390 }); await openEditor(p);
await p.mouse.click(4, 4); await wait(200);
check(await p.evaluate(() => !document.getElementById('cb')), 'tapping outside the editor goes back');
await ctx.close();

await browser.close();
if (errors.length) { console.log('\nFAILED:\n' + errors.join('\n')); process.exit(1); }
console.log('\nbuilder e2e passed');
