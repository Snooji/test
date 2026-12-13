// Client-side test-mode input and rating logger. Buffers locally and flushes to /api/testlog.
let enabled = false;
let baseUrl = '';
let mode = '';
let buf = [];
let timer = null;

export function initTestLog(on, httpBase = '') {
  enabled = !!on;
  baseUrl = httpBase;
  if (!enabled) {
    clearInterval(timer);
    timer = null;
    buf = [];
    return;
  }
  if (!timer) {
    timer = setInterval(flushTestLog, 2000);
    addEventListener('pagehide', () => flushTestLog(true));
  }
}

export function setTestLogMode(m) { mode = String(m || ''); }

export function logInput(p, kind, key, v) {
  if (!enabled) return;
  buf.push({
    t: performance.now() | 0,
    wall: Date.now(),
    p: Math.max(1, Math.min(4, Number(p) || 1)),
    kind,
    key: String(key || ''),
    v,
    ...(mode ? { mode } : {}),
  });
  if (buf.length >= 250) flushTestLog();
}

export function flushTestLog(beacon = false) {
  if (!enabled || !buf.length) return;
  const events = buf.splice(0, 500);
  const body = JSON.stringify({ events });
  const url = baseUrl + '/api/testlog';
  try {
    if (beacon && navigator.sendBeacon) {
      navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }));
      return;
    }
    fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: beacon }).catch(() => {});
  } catch {}
}
