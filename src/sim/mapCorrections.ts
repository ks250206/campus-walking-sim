import { reshapeHall } from './hallRoof';
import { pointInPolygon, signedDistanceToPolygon } from './heightfield';
import { mulberry32 } from './rng';
import type { CampusJson } from './types';

/**
 * 地図データ (OpenStreetMap) の、現地と合わない所を直す。地形や建物を作る前に呼ぶ。
 *
 * すずかけ池: OSM の外形は、西と南の斜面まで含んでいて実際の水面よりずっと広い。
 * 水面は一様な高さなので、外形を水面の高さにならすと斜面に深い穴があき、ウッドデッキから
 * 図書館へ向かう歩道がその上を「橋」で渡ることになっていた (OSM でもこの区間が橋になっている)。
 * 実際には橋は無く、歩道は池の西の斜面を通る。水面の範囲は、航空レーザ測量の標高
 * (平らな 2.2〜2.9 m の範囲) と空中写真の水面に合わせる。
 */
const POND_NAME = 'すずかけ池';
const POND_WATER = [
  127, -50, 136, -50, 143, -43, 150, -37, 156, -31, 160, -23, 161, -13, 159, -4, 151, -4, 147, -9, 121, -9, 117, -3, 108, -2, 109, -12, 112,
  -18, 114, -24, 116, -30, 119, -36, 122.5, -42,
];
/** 橋として登録されている歩道の区間 */
const FALSE_BRIDGE = [74.4, 1.9, 80.7, -20];

export function correctMapData(json: CampusJson): void {
  reshapeHall(json);
  const pond = json.areas.find((a) => a.k === 'water' && a.n === POND_NAME);
  if (pond) {
    const former = pond.r;
    pond.r = POND_WATER;
    delete pond.h;
    plantFormerPond(json, former);
  }
  for (const road of json.roads) {
    if (!road.br || road.p.length !== 4) continue;
    if (road.p.every((v, i) => Math.abs(v - FALSE_BRIDGE[i]) < 0.6)) {
      delete road.br;
      delete road.ly;
    }
  }
}

/**
 * 池の外形から外した斜面に木を足す (木のデータは、池の外形の中を空けて作ってある)。
 * 空中写真では、南西と南の岸は樹冠に覆われ、西の斜面は草地に低い木がまばらに立つ。
 */
function plantFormerPond(json: CampusJson, former: number[]): void {
  const rand = mulberry32(3107);
  const [ax, az, bx, bz] = FALSE_BRIDGE;
  const pathDistance = (x: number, z: number): number => {
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(-0.3, Math.min(1.3, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
  };
  const STEP = 5.4;
  for (let gx = 60; gx < 170; gx += STEP) {
    for (let gz = -72; gz < 12; gz += STEP) {
      const x = gx + (rand() - 0.5) * STEP * 0.8;
      const z = gz + (rand() - 0.5) * STEP * 0.8;
      const sparse = rand();
      const height = rand();
      if (!pointInPolygon(x, z, former) || signedDistanceToPolygon(x, z, POND_WATER) < 3) continue;
      if (pathDistance(x, z) < 2.6) continue;
      const canopy = (x < 100 && z > -22) || z > -12;
      if (canopy) json.trees.push(x, z, 8 + height * 4.5, 0);
      else if (sparse < 0.22) json.trees.push(x, z, 4 + height * 2.5, 2);
    }
  }
}
