// pictures with high contrast off / on, and proof that an outside link asks for a grown-up first
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
app.setPath('userData', require('os').tmpdir() + '/jmi-all-ages');
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const out = path.join(__dirname, 'out'), wait = ms => new Promise(r => setTimeout(r, ms));
  const w = new BrowserWindow({ width: 1280, height: 800, show: false, webPreferences: { offscreen: true } });
  let opened = 0; w.webContents.setWindowOpenHandler(() => { opened++; return { action: 'deny' }; });
  const js = c => w.webContents.executeJavaScript(c);
  for (const mode of ['off', 'on']) {
    await w.loadURL(process.env.URL); await js(`localStorage.setItem('sm_contrast','${mode}')`); w.reload(); await wait(5000);
    await js("document.getElementById('btn-settings').click()"); await wait(1500);
    fs.writeFileSync(path.join(out, `settings-contrast-${mode}.png`), (await w.webContents.capturePage()).toPNG());
  }
  await w.loadURL(process.env.URL); await js("localStorage.removeItem('sm_contrast')"); await wait(3000);
  const asked = await js("(()=>{const a=document.createElement('a');a.href='https://www.starsidemovers.com';document.body.append(a);a.click();return !!document.querySelector('#grownup[open]')})()");
  console.log(asked && !opened ? 'PASS outside link asks a grown-up' : 'FAIL outside link opened without asking');
  fs.writeFileSync(path.join(out, 'grownup.png'), (await w.webContents.capturePage()).toPNG());
  app.quit();
});
