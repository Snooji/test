import test from 'node:test';
import assert from 'node:assert/strict';
import { TRUCK } from '../shared/world.js';
import { truckDeparture } from '../client/src/truck-departure.js';

test('truck and cargo stay within the paved street throughout the turn and drive', () => {
  for (let step = 0; step <= 800; step++) {
    const path = truckDeparture(step / 100);
    for (const x of [TRUCK.bayX0 - 0.05, TRUCK.cabX1]) {
      for (const z of [TRUCK.z0 - 0.4, TRUCK.z1 + 0.4]) {
        const wx = path.x + x * path.cos - z * path.sin;
        const wz = path.z + x * path.sin + z * path.cos;
        assert.ok(wx >= 9.4 && wx <= 24.4 && Math.abs(wz) <= 110);
      }
    }
  }
  assert.equal(truckDeparture(2).yaw, -0);
  assert.equal(truckDeparture(5).yaw, -Math.PI / 2);
  assert.ok(truckDeparture(6).laneZ > truckDeparture(5).laneZ);
});
