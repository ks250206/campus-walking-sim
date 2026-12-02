import { signedDistanceToPolygon } from './heightfield';
import type { CampusJson } from './types';

/** 舗装されている区画 (この上には草木を生やさない) */
const PAVED_AREAS = new Set(['plaza', 'asphalt', 'parking', 'parking_space', 'platform', 'bicycle_parking']);

interface Strip {
  /** 中心線 [x, z, ...] */
  p: number[];
  half: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface Paving {
  /** いちばん近い舗装面 (道路・歩道・広場・駐車場) の縁までの距離。舗装の上なら 0 */
  distance(x: number, z: number): number;
  /** 道路・歩道の幅の中にあるか (広場などの区画は含めない) */
  onRoad(x: number, z: number): boolean;
}

/** 植え込みや木が道にはみ出さないようにするための、舗装面の判定を作る */
export function createPaving(json: CampusJson): Paving {
  const strips: Strip[] = [];
  for (const road of json.roads) {
    // 橋とトンネルは地面の高さに無い
    if (road.br || road.tn || road.k === 'rail') continue;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < road.p.length; i += 2) {
      minX = Math.min(minX, road.p[i]);
      maxX = Math.max(maxX, road.p[i]);
      minZ = Math.min(minZ, road.p[i + 1]);
      maxZ = Math.max(maxZ, road.p[i + 1]);
    }
    strips.push({ p: road.p, half: road.w / 2, minX, maxX, minZ, maxZ });
  }
  const areas = json.areas.filter((a) => PAVED_AREAS.has(a.k));
  const REACH = 12; // これより遠い舗装は調べない

  const roadDistance = (x: number, z: number, limit: number): number => {
    let best = limit;
    for (const s of strips) {
      const pad = s.half + best;
      if (x < s.minX - pad || x > s.maxX + pad || z < s.minZ - pad || z > s.maxZ + pad) continue;
      const p = s.p;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const dx = p[i + 2] - p[i];
        const dz = p[i + 3] - p[i + 1];
        const l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / l2));
        const d = Math.hypot(x - (p[i] + dx * t), z - (p[i + 1] + dz * t)) - s.half;
        if (d < best) best = d;
      }
      if (best <= 0) return 0;
    }
    return best;
  };

  const distance = (x: number, z: number): number => {
    let best = roadDistance(x, z, REACH);
    if (best <= 0) return 0;
    for (const a of areas) {
      const d = signedDistanceToPolygon(x, z, a.r);
      if (d >= best) continue;
      if (d > 0) {
        best = d;
        continue;
      }
      // 区画の中: 植え込みの島 (穴) の中なら、その縁までの距離
      let inHole = false;
      for (const hole of a.h ?? []) {
        const hd = signedDistanceToPolygon(x, z, hole);
        if (hd < 0) {
          inHole = true;
          best = Math.min(best, -hd);
        }
      }
      if (!inHole) return 0;
    }
    return Math.max(0, best);
  };

  return { distance, onRoad: (x, z) => roadDistance(x, z, 0.5) <= 0 };
}
