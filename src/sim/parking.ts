import type { AreaData } from './types';
import { signedDistanceToPolygon } from './heightfield';
import { mulberry32 } from './rng';

export interface ParkedCar {
  x: number;
  z: number;
  dx: number;
  dz: number;
  length: number;
  width: number;
}
// タイヤの外縁も含めて各車の長手・幅方向に射影する。異なる向きの隣接区画にも適用する。
function clearOf(a: ParkedCar, b: ParkedCar): boolean {
  const x = b.x - a.x,
    z = b.z - a.z;
  // 配置する最大車の余白込みの対角線は5.3m未満。
  if (x * x + z * z > 5.3 ** 2) return true;
  const radius = (car: ParkedCar, u: number, v: number) =>
    Math.abs(u * car.dx + v * car.dz) * (car.length / 2 + 0.08) + Math.abs(v * car.dx - u * car.dz) * (car.width / 2 + 0.1);
  for (const car of [a, b]) {
    for (const [u, v] of [
      [car.dx, car.dz],
      [-car.dz, car.dx],
    ]) {
      if (Math.abs(x * u + z * v) > radius(a, u, v) + radius(b, u, v)) return true;
    }
  }
  return false;
}

export function parkedCars(areas: AreaData[]): ParkedCar[] {
  const rand = mulberry32(2026);
  const placed: ParkedCar[] = [];
  for (const a of areas) {
    if (a.k !== 'parking' && a.k !== 'parking_space') continue;
    const { ax, az, cx, cz, halfLen, halfWid, area } = boundsBox(a);
    if (area < 60) continue;
    const rows = halfWid > 7.5 ? [-(halfWid - 2.7), halfWid - 2.7] : [0];
    for (const row of rows) {
      const dir = row < 0 ? 1 : -1;
      for (let along = -halfLen + 1.6; along <= halfLen - 1.6; along += 2.6) {
        if (rand() > (a.k === 'parking' ? 0.52 : 0.4)) continue;
        const x = cx + ax * along - az * row,
          z = cz + az * along + ax * row;
        const car = { x, z, dx: -az * dir, dz: ax * dir, length: 3.9 + rand() * 0.8, width: 1.68 + rand() * 0.14 };
        const radius = Math.hypot(car.length / 2, car.width / 2 + 0.02);
        if (signedDistanceToPolygon(x, z, a.r) > -radius || a.h?.some((h) => signedDistanceToPolygon(x, z, h) < radius)) continue;
        if (placed.every((other) => clearOf(car, other))) placed.push(car);
      }
    }
  }
  return placed;
}

function boundsBox(a: AreaData): { ax: number; az: number; cx: number; cz: number; halfLen: number; halfWid: number; area: number } {
  const r = a.r;
  const n = r.length / 2;
  let best = 0;
  let ax = 1;
  let az = 0;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = r[j * 2] - r[i * 2];
    const dz = r[j * 2 + 1] - r[i * 2 + 1];
    area += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1];
    const l = Math.hypot(dx, dz);
    if (l > best) {
      best = l;
      ax = dx / l;
      az = dz / l;
    }
  }
  let minA = Infinity;
  let maxA = -Infinity;
  let minB = Infinity;
  let maxB = -Infinity;
  for (let i = 0; i < n; i++) {
    const pa = r[i * 2] * ax + r[i * 2 + 1] * az;
    const pb = -r[i * 2] * az + r[i * 2 + 1] * ax;
    minA = Math.min(minA, pa);
    maxA = Math.max(maxA, pa);
    minB = Math.min(minB, pb);
    maxB = Math.max(maxB, pb);
  }
  const ca = (minA + maxA) / 2;
  const cb = (minB + maxB) / 2;
  return {
    ax,
    az,
    cx: ca * ax - cb * az,
    cz: ca * az + cb * ax,
    halfLen: (maxA - minA) / 2,
    halfWid: (maxB - minB) / 2,
    area: Math.abs(area / 2),
  };
}
