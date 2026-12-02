import type { StairSpec } from './extras';
import type { Heightfield } from './heightfield';
import type { CampusJson } from './types';

/**
 * 地図データに無い、建物わきの屋外階段。位置と形は空中写真から読み取り、高低差は標高データに合わせる。
 *
 *   - H2 棟の南西面に沿う直線の階段: 広場・駐車場の高さ (1 階) から、R3 棟・J1 棟側の
 *     高い地盤 (H2 棟の 3 階の高さ) へ上る
 *   - G5 棟わきの階段: 外周道路の歩道から左右 2 本の階段が踊り場に下り、そこから斜めの階段で
 *     G5 棟わきの通路へ下りる
 */

/** 道路の歩道と、一段低い階段との間の擁壁 (上端は歩道より高い手すり壁) */
export interface RetainingWall {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  lowA: number;
  lowB: number;
  topA: number;
  topB: number;
}

export interface SideStairs {
  stairs: StairSpec[];
  walls: RetainingWall[];
  clearings: { p: number[]; radius: number }[];
  /** 階段の掘り込みで沈んだ道路を、元の高さに戻す (階段の地形を作ったあとに呼ぶ) */
  restoreRoads(hf: Heightfield): void;
}

type Point = [number, number];

/** top から bottom への直線を、踊り場をはさんで count 本の階段に分ける */
export function stairFlights(
  top: Point,
  bottom: Point,
  topY: number,
  bottomY: number,
  count: number,
  landing: number,
  width: number,
): StairSpec[] {
  const length = Math.hypot(bottom[0] - top[0], bottom[1] - top[1]);
  const dx = (bottom[0] - top[0]) / length;
  const dz = (bottom[1] - top[1]) / length;
  const run = (length - 2 * landing * (count - 1)) / count;
  const out: StairSpec[] = [];
  for (let i = 0; i < count; i++) {
    const from = i * (run + 2 * landing);
    const ay = topY + ((bottomY - topY) * i) / count;
    const by = topY + ((bottomY - topY) * (i + 1)) / count;
    out.push({
      ax: top[0] + dx * from,
      az: top[1] + dz * from,
      bx: top[0] + dx * (from + run),
      bz: top[1] + dz * (from + run),
      ay,
      by,
      width,
      landing,
      steps: Math.max(2, Math.round((ay - by) / 0.158)),
      handrails: 'sides',
      treadColor: 0xa9a69c,
    });
  }
  return out;
}

export function addSideStairs(json: CampusJson, hf: Heightfield): SideStairs {
  const stairs: StairSpec[] = [];
  const walls: RetainingWall[] = [];
  const clearings: { p: number[]; radius: number }[] = [];
  const restore: { ax: number; az: number; ay: number; bx: number; bz: number; by: number }[] = [];

  // ---- H2 棟: 南西面 (西の角 → 南の角) の外側 3.4 m を、面に沿って上る
  if (json.buildings.some((b) => b.n === 'H2棟')) {
    const corner: Point = [-17.7, 52.2];
    const along: Point = [0.626, 0.78];
    const out: Point = [-0.78, 0.626];
    const at = (d: number, off: number): Point => [corner[0] + along[0] * d + out[0] * off, corner[1] + along[1] * d + out[1] * off];
    const top = at(-1.4, 3.4);
    const bottom = at(18.3, 3.4);
    const topY = hf.heightAt(...at(-3.2, 3.6));
    const bottomY = hf.heightAt(...at(20.2, 3.2));
    stairs.push(...stairFlights(top, bottom, topY, bottomY, 3, 0.8, 1.8));
    const upper = at(-7, 6.5);
    const terrace = at(-12, 13);
    const plaza: Point = [-3.6, 72.2];
    json.roads.push(
      { k: 'steps', n: 'H2棟わきの階段', c: 1, w: 1.8, noLamps: true, p: [...top, ...bottom] },
      { k: 'footway', c: 1, w: 2, noLamps: true, sf: 'paving_stones', p: [...terrace, ...upper, ...top] },
      { k: 'footway', c: 1, w: 2, noLamps: true, sf: 'paving_stones', p: [...bottom, ...plaza, 1.2, 70.6] },
    );
    clearings.push({ p: [...terrace, ...upper, ...top, ...bottom, ...plaza], radius: 2.6 });
  }

  // ---- G5 棟: 外周道路の歩道 → 踊り場 → G5 棟わきの通路
  const g5 = json.buildings.find((b) => b.n === 'G5高層棟');
  const ring = json.roads.find(
    (r) => r.k === 'service' && r.p.some((v, i) => i % 2 === 0 && Math.abs(v - 76.7) < 0.2 && Math.abs(r.p[i + 1] - 241.1) < 0.2),
  );
  if (g5 && ring) {
    // 空中写真では、道路はここで東西にほぼまっすぐ。OSM の折れ点が少なく北へ寄っているので 1 点足す
    const i = ring.p.findIndex((v, k) => k % 2 === 0 && Math.abs(v - 76.7) < 0.2 && Math.abs(ring.p[k + 1] - 241.1) < 0.2);
    const next = ring.p[i + 2] < ring.p[i] ? i + 2 : i;
    ring.p.splice(next, 0, 62, 240.6);
    const roadZ = (x: number): number => (x >= 62 ? 240.6 + ((x - 62) * 0.5) / 14.7 : 240.6 - (62 - x) * 0.198);
    const roadY = (x: number): number => hf.heightAt(x, roadZ(x));
    // 掘り込む前の道路の高さを覚えておく
    for (let x = 44; x < 84; x += 4) {
      restore.push({ ax: x, az: roadZ(x), ay: roadY(x), bx: x + 4, bz: roadZ(x + 4), by: roadY(x + 4) });
    }

    // G5 棟の南西面に沿う通路 (駐車・搬入の舗装)。棟の地盤の高さにならす
    const lane = [74.5, 222.9, 88.6, 239.7, 82.6, 244.6, 66.9, 229.3];
    const laneY = g5.b + 0.06;
    hf.flatten(lane, laneY, 2.4);
    json.areas.push({ k: 'asphalt', r: lane, noLamps: true });

    const centre: Point = [65.1, 235.8];
    const leftTop: Point = [53.6, 234.6];
    const rightTop: Point = [73.4, 236.8];
    const foot: Point = [71.3, 230.6];
    const landingY = Math.min(roadY(leftTop[0]), roadY(rightTop[0]), roadY(centre[0])) - 2.3;
    const toward = (from: Point, to: Point, d: number): Point => {
      const l = Math.hypot(to[0] - from[0], to[1] - from[1]);
      return [from[0] + ((to[0] - from[0]) * d) / l, from[1] + ((to[1] - from[1]) * d) / l];
    };
    // 左右の階段は、踊り場の中央で床どうしが接する
    const left = stairFlights(leftTop, toward(centre, leftTop, 1.2), roadY(leftTop[0]) - 0.02, landingY, 2, 0.7, 1.6);
    const right = stairFlights(rightTop, toward(centre, rightTop, 1.2), roadY(rightTop[0]) - 0.02, landingY, 1, 1.2, 1.6);
    left[left.length - 1].landing = 1.2;
    // 斜めの階段の手すりが左右の階段の出入りをふさがないよう、踊り場を北へ張り出してから下りる
    const diagonalTop = toward(centre, foot, 1.95);
    const diagonal = stairFlights(diagonalTop, foot, landingY - 0.012, laneY, 1, 1.1, 2.0);
    stairs.push(...left, ...right, ...diagonal);

    // 歩道 (階段の南、道路の北の縁) と、階段との間の擁壁
    const walk: number[] = [];
    for (let x = 48; x <= 78; x += 6) walk.push(x, roadZ(x) - 3.05);
    json.roads.push(
      { k: 'footway', c: 1, w: 1.9, noLamps: true, sf: 'paving_stones', p: walk },
      { k: 'steps', n: 'G5棟わきの階段', c: 1, w: 1.6, noLamps: true, p: [...leftTop, ...centre, ...rightTop] },
      { k: 'steps', c: 1, w: 2, noLamps: true, p: [...centre, ...foot] },
    );
    const wallAt = (p: Point, y: number): [number, number, number, number] => [p[0], p[1] + 0.98, y - 0.6, roadY(p[0]) + 0.95];
    const wall = (a: Point, ay: number, b: Point, by: number): void => {
      const [ax, az, lowA, topA] = wallAt(a, ay);
      const [bx, bz, lowB, topB] = wallAt(b, by);
      walls.push({ ax, az, bx, bz, lowA, lowB, topA, topB });
    };
    wall(toward(leftTop, centre, 1.0), roadY(leftTop[0]) - 0.4, centre, landingY);
    wall(centre, landingY, toward(rightTop, centre, 1.0), roadY(rightTop[0]) - 0.4);
    clearings.push(
      { p: [...leftTop, ...centre, ...rightTop], radius: 3 },
      { p: [...centre, ...foot], radius: 2.8 },
      { p: [74.5, 226, 84, 240], radius: 5 },
    );
  }

  return {
    stairs,
    walls,
    clearings,
    restoreRoads(field) {
      for (const s of restore) field.shapeCorridor({ ...s, halfWidth: 2.2, feather: 0.9, mode: 'set' });
    },
  };
}
