// Test-build mode (JMI_TEST=1): offline auth, Player 1-4 names, 5-minute cap across modes, and testlog writing.
import { once } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { MoveRoom } from '../server/MoveRoom.js';
import { FileStore } from '../server/store.js';
import { signupRoutes } from '../server/signups.js';
import { testLog } from '../server/testlog.js';

const auth = (opts) => new MoveRoom().onAuth({}, opts, { ip: '10.4.' + Math.floor(Math.random() * 250) + '.1' });

function makeRoom(opts = {}) {
  const r = new MoveRoom(), handlers = {};
  r.onMessage = (t, fn) => { handlers[t] = fn; };
  r.setSimulationInterval = () => {};
  r.clients = [];
  r.broadcast = () => {};
  r.onCreate(opts);
  const join = (id, joinOpts, a) => {
    r.clients.push({ sessionId: id, send() {}, leave() {} });
    r.onJoin({ sessionId: id }, joinOpts || {}, a);
  };
  return { r, join, send: (id, t, m) => handlers[t]({ sessionId: id }, m) };
}

test('test-mode auth is refused without JMI_TEST=1 and assigns Player 1-4 when JMI_TEST=1', () => {
  const prev = process.env.JMI_TEST;
  try {
    delete process.env.JMI_TEST;
    assert.throws(() => auth({ test: true, name: 'Hacker' }), /Sign in/i);

    process.env.JMI_TEST = '1';
    const p1 = auth({ test: true, name: 'CustomName' });
    assert.equal(p1.email, '');
    assert.equal(p1.test, true);
    assert.equal(p1.name, 'Player 1');

    const p2 = auth({ test: true, local: 1, name: 'Ignored' });
    assert.equal(p2.local, true);
    assert.equal(p2.name, 'Player 2');

    const p4 = auth({ test: true, local: 3 });
    assert.equal(p4.name, 'Player 4');

    assert.throws(() => auth({ test: true, local: 4 }), /Bad local/i);
  } finally {
    if (prev === undefined) delete process.env.JMI_TEST;
    else process.env.JMI_TEST = prev;
  }
});

test('JMI_TEST=1 ignores renames, fills bots, caps timeLeft <= 300, and ends round at 300 s', () => {
  const prev = process.env.JMI_TEST;
  try {
    process.env.JMI_TEST = '1';
    const { r, join, send } = makeRoom({ mode: 'load', floors: 3 });
    const a1 = auth({ test: true });
    const a2 = auth({ test: true, local: 1 });
    join('A', {}, a1);
    join('B', {}, a2);
    send('B', 'name', { name: 'Custom' });
    assert.equal(r.players.get('B').name, 'Player 2', 'rename ignored in test mode');

    r.startRound();
    assert.ok(r.timeLeft <= 300, `timeLeft ${r.timeLeft} capped at 300`);
    assert.equal(r.movers().length, 4, 'empty seats filled with bots');
    assert.equal(r.snapshot().testLeft, 300);

    r.phase = 'playing';
    r.testT = 299.95;
    r.tick(0.1);
    assert.notEqual(r.phase, 'playing', 'round ends at 300 s');
    if (r.results) assert.match(r.results.reason, /5-minute limit/);
    else assert.equal(r.pendingEnd?.[0], 'Test build: 5-minute limit');
  } finally {
    if (prev === undefined) delete process.env.JMI_TEST;
    else process.env.JMI_TEST = prev;
  }
});

test('JMI_TEST=1 exposes test:true on /api/config and testLog writes JSONL', async () => {
  const prevTest = process.env.JMI_TEST;
  const prevData = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jmi-tlog-'));
  let srv;
  try {
    process.env.JMI_TEST = '1';
    process.env.DATA_DIR = dir;
    const store = new FileStore(dir);
    const app = express();
    signupRoutes(app, express, store);
    srv = app.listen(0, '127.0.0.1'); await once(srv, 'listening');
    const cfg = await (await fetch(`http://127.0.0.1:${srv.address().port}/api/config`)).json();
    assert.equal(cfg.test, true);

    testLog([{ kind: 'btn', p: 1, key: '0', v: 1 }]);
    await new Promise(r => setTimeout(r, 80));
    const files = fs.readdirSync(path.join(dir, 'testlogs')).filter(f => f.endsWith('.jsonl'));
    assert.equal(files.length, 1);
    const row = JSON.parse(fs.readFileSync(path.join(dir, 'testlogs', files[0]), 'utf8').trim());
    assert.equal(row.kind, 'btn');
    assert.equal(row.p, 1);
  } finally {
    srv?.close();
    if (prevTest === undefined) delete process.env.JMI_TEST;
    else process.env.JMI_TEST = prevTest;
    if (prevData === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevData;
  }
});
