import { suzukakeWalk } from './suzukakeWalk';

/**
 * すずかけ門から G1 棟までの歩行経路 (ヒーロー動画の通過順) に沿った座標系。
 * 経路の起点からの道のり s (m) と、進行方向の右へのずれ right (m) で位置を表す。
 */
const cumulative: number[] = [0];
for (let i = 1; i < suzukakeWalk.length; i++) {
  const [ax, az] = suzukakeWalk[i - 1];
  const [bx, bz] = suzukakeWalk[i];
  cumulative.push(cumulative[i - 1] + Math.hypot(bx - ax, bz - az));
}

export const routeLength = cumulative[cumulative.length - 1];

export interface RouteFrame {
  x: number;
  z: number;
  /** 進行方向 (単位ベクトル) */
  dx: number;
  dz: number;
}

export function routeFrame(s: number): RouteFrame {
  const clamped = Math.max(0, Math.min(routeLength, s));
  let i = 1;
  while (i < cumulative.length - 1 && cumulative[i] < clamped) i++;
  const [ax, az] = suzukakeWalk[i - 1];
  const [bx, bz] = suzukakeWalk[i];
  const len = cumulative[i] - cumulative[i - 1] || 1;
  const t = (clamped - cumulative[i - 1]) / len;
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: (bx - ax) / len, dz: (bz - az) / len };
}

/** 経路上の道のり s の位置から、進行方向の右へ right だけ離れた点 */
export function routePoint(s: number, right = 0): [number, number] {
  const f = routeFrame(s);
  return [f.x - f.dz * right, f.z + f.dx * right];
}

/** 点 (x, z) から経路までの距離と、いちばん近い位置の道のり */
export function nearestOnRoute(x: number, z: number): { s: number; distance: number; right: number } {
  let best = { s: 0, distance: Infinity, right: 0 };
  for (let i = 1; i < suzukakeWalk.length; i++) {
    const [ax, az] = suzukakeWalk[i - 1];
    const [bx, bz] = suzukakeWalk[i];
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const px = ax + dx * t;
    const pz = az + dz * t;
    const distance = Math.hypot(x - px, z - pz);
    if (distance < best.distance) {
      const len = Math.sqrt(l2);
      best = { s: cumulative[i - 1] + len * t, distance, right: ((x - px) * -dz + (z - pz) * dx) / len };
    }
  }
  return best;
}
