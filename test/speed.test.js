import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { once } from 'node:events';
import express from 'express';
import { gzipModels } from '../server/ops.js';
import { GameScene } from '../client/src/scene.js';

test('models are sent gzipped, and plain to a client that cannot unpack them', async () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'jmi-'));
  fs.mkdirSync(path.join(dist, 'models/movers'), { recursive: true });
  const raw = Buffer.alloc(50000, 'glb');
  fs.writeFileSync(path.join(dist, 'models/movers/a.glb'), raw);
  const app = express();
  gzipModels(app, dist);
  app.use(express.static(dist));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const get = async (url, headers) => {
    const [res] = await once(http.get({ port: server.address().port, host: '127.0.0.1', path: url, headers }), 'response');
    return { res, body: Buffer.concat(await res.toArray()) };
  };
  try {
    const zip = await get('/models/movers/a.glb', { 'accept-encoding': 'gzip, br' });
    assert.equal(zip.res.headers['content-encoding'], 'gzip');
    assert.equal(zip.res.headers['content-type'], 'model/gltf-binary');
    assert.match(zip.res.headers.vary, /Accept-Encoding/);
    assert.deepEqual(zlib.gunzipSync(zip.body), raw);
    const plain = await get('/models/movers/a.glb', {});
    assert.equal(plain.res.headers['content-encoding'], undefined);
    assert.deepEqual(plain.body, raw);
    assert.equal((await get('/models/movers/none.glb', { 'accept-encoding': 'gzip' })).res.statusCode, 404);
  } finally { server.close(); fs.rmSync(dist, { recursive: true }); }
});

test('auto quality drops when slow, recovers, and does not keep bouncing', () => {
  let pr = 2;
  const s = { minPR: 1, maxPR: 2, renderer: { getPixelRatio: () => pr }, setPR(v) { pr = Math.max(1, Math.min(2, v)); } };
  const play = (seconds, fpsAt) => { let changes = 0; for (let t = 0; t < seconds;) { const dt = 1 / fpsAt(pr), was = pr; GameScene.prototype.adapt.call(s, dt); if (pr !== was) changes++; t += dt; } return changes; };
  play(20, () => 45);
  assert.equal(pr, 1, 'a steady 45 fps steps down');
  play(60, () => 60);
  assert.equal(pr, 2, 'and comes back when there is room');
  assert.ok(play(600, p => (p > 1.5 ? 45 : 60)) <= 26, 'a computer on the edge settles instead of switching every few seconds');
});
