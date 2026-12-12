// Visit every menu screen at three window sizes, measure layout faults, save pictures. Run through run.sh.
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
const OUT = path.join(__dirname, 'out');
app.setPath('userData', path.join(require('os').tmpdir(), 'jmi-design-scan'));

const SIZES = { desktop: [1280, 800], small: [900, 600], phone: [390, 844] };
const click = id => `document.getElementById('${id}')?.click()`;
const tab = t => `${click('btn-locker')}; setTimeout(() => document.querySelector('[data-ui-tab=${t}]')?.click(), 600)`;
const SCREENS = {
  home: '', jobs: click('btn-jobs'), friends: click('btn-friends'), couch: click('btn-couch'), training: click('btn-train'),
  record: click('btn-record'), rewards: click('btn-rewards'), settings: click('btn-settings'), clockin: click('btn-clockin'),
  locker: click('btn-locker'), suits: tab('suits'), colors: tab('colors'), gear: tab('gear'),
};

// runs inside the page
const PROBE = `(() => {
  const found = [], add = (rule, el, note) => found.push({ rule, el: (el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + [...el.classList].slice(0, 2).join('.')), text: (el.textContent || '').trim().slice(0, 30), note });
  const shown = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 3 && r.height > 3 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && s.visibility !== 'hidden' && s.opacity !== '0' && !el.closest('.hidden,[hidden]'); };
  const onTop = el => { const r = el.getBoundingClientRect(); const t = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.x + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.y + r.height / 2))); return t && (t === el || el.contains(t) || t.contains(el)); };
  if (document.documentElement.scrollWidth > innerWidth + 1) add('page scrolls sideways', document.body, document.documentElement.scrollWidth + 'px wide');
  for (const el of document.querySelectorAll('body *')) {
    if (!shown(el) || !onTop(el)) continue;
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    const control = el.matches('button, a[href], select, input:not([type=hidden]), summary');
    if (own && s.overflow !== 'visible' && (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2) && !/(auto|scroll)/.test(s.overflow)) add('text cut off', el);
    if (control && (r.right > innerWidth + 2 || r.left < -2)) add('button off the screen', el);
    if (control && el.tagName !== 'A' && (r.width < 43.5 || r.height < 43.5)) add('tap target under 44px', el, Math.round(r.width) + 'x' + Math.round(r.height));
    const rad = parseFloat(s.borderTopLeftRadius);
    if (control && rad >= r.height / 2 - 1 && r.width > r.height * 1.4) add('pill shape', el, s.borderTopLeftRadius);
    if (own) {
      const size = parseFloat(s.fontSize);
      if (size < 13.9 && size > 0) add('text under 14px', el, size + 'px');
      const node = [...el.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
      const words = node.textContent.trim().split(/ +/);
      if (words.length > 2) {
        const range = document.createRange(), at = node.textContent.lastIndexOf(words.at(-1));
        range.setStart(node, at); range.setEnd(node, at + words.at(-1).length);
        const last = range.getBoundingClientRect(); range.setStart(node, 0); range.setEnd(node, at);
        const before = [...range.getClientRects()].at(-1);
        if (before && last.top > before.top + 4) add('one word alone on the last line', el);
      }
    }
  }
  return found;
})()`;

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const results = [];
  for (const [size, [width, height]] of Object.entries(SIZES)) {
    const w = new BrowserWindow({ width, height, useContentSize: true, show: false, webPreferences: { offscreen: true } });
    for (const [screen, open] of Object.entries(SCREENS)) {
      await w.loadURL(process.env.URL); await wait(3000);
      if (open) { await w.webContents.executeJavaScript(open + '; 0'); await wait(1800); }
      results.push({ size, screen, found: await w.webContents.executeJavaScript(PROBE) });
      fs.writeFileSync(path.join(OUT, `${screen}-${size}.png`), (await w.webContents.capturePage()).toPNG());
      console.log('SCANNED', size, screen);
    }
    w.destroy();
  }
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  app.quit();
});
app.on('window-all-closed', () => {});
