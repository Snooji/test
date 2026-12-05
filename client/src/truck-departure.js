import { TRUCK } from '../../shared/world.js';

const centerX = (TRUCK.bayX0 + TRUCK.cabX1) / 2;

export function truckDeparture(seconds) {
  const turn = Math.min(1, Math.max(0, (seconds - 2.7) / 1.2));
  const angle = turn * Math.PI / 2;
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const straight = Math.max(0, seconds - 3.9);
  const laneZ = 3 * (1 - cos) + 4 * straight + 1.5 * straight ** 2;
  return { x: centerX * (1 - cos), z: laneZ - centerX * sin, yaw: -angle, centerX, laneZ, sin, cos };
}
