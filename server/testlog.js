// Test-build JSONL logger (active only when JMI_TEST=1). Writes input events and round events locally.
import fs from 'node:fs';
import path from 'node:path';

export const isTestMode = () => process.env.JMI_TEST === '1';

let logFile = null;
let logDir = null;

function ensureFile() {
  const dir = path.join(process.env.DATA_DIR || path.resolve('data'), 'testlogs');
  if (logFile && logDir === dir) return logFile;
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  logDir = dir;
  logFile = path.join(dir, `session-${stamp}.jsonl`);
  return logFile;
}

export function testLog(entry) {
  if (!isTestMode() || !entry) return;
  const list = Array.isArray(entry) ? entry : [entry];
  if (!list.length) return;
  const now = Date.now();
  const lines = list.map((e) => JSON.stringify({ ts: now, ...e })).join('\n') + '\n';
  fs.appendFile(ensureFile(), lines, () => {});
}
