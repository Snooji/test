// Starside Movers, desktop build: a window around the game that runs the game server on this computer, so it plays
// with no internet (solo, couch co-op, and rooms on this machine). Nothing leaves localhost: every other request is blocked.
import { app, BrowserWindow, session, shell, Menu } from 'electron';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const freePort = () => new Promise((ok, no) => { const s = net.createServer(); s.once('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

async function startServer() {
  const port = await freePort();
  process.env.PORT = String(port);
  process.env.LISTEN_HOST = '127.0.0.1'; // not reachable from the local network
  process.env.DATA_DIR = path.join(app.getPath('userData'), 'data'); // saves, locker and names live here
  delete process.env.NODE_ENV;       // not "production": no HSTS / https-only rules on http://127.0.0.1
  delete process.env.DATABASE_URL;   // local JSON store only
  process.chdir(root);               // the server serves ./dist relative to the working directory
  await import('../server/index.js');
  return port;
}

const local = /^(https?|wss?):\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/;
function lockDownNetwork() {
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !(local.test(d.url) || /^(data|blob|devtools|file|chrome-extension):/.test(d.url)) }));
}

async function main() {
  if (!app.requestSingleInstanceLock()) return app.quit();
  await app.whenReady();
  lockDownNetwork();
  const port = await startServer();
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 640, minHeight: 360, backgroundColor: '#0b0b12', autoHideMenuBar: true, title: 'Just Move It!',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => (local.test(url) ? { action: 'allow' } : { action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!local.test(url)) { e.preventDefault(); } });
  win.webContents.on('before-input-event', (_e, i) => {
    if (i.type !== 'keyDown') return;
    if (i.key === 'F11') win.setFullScreen(!win.isFullScreen());
    if (i.key === 'F12' && i.control) win.webContents.toggleDevTools();
  });
  await win.loadURL(`http://127.0.0.1:${port}/`);
  void shell;
}

app.on('window-all-closed', () => app.quit());
main().catch((e) => { console.error(e); app.exit(1); });
