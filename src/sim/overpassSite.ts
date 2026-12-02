import { BlockFrame, type BlockKit } from './blockFrame';
import type { Heightfield } from './heightfield';
import { pointInPolygon } from './heightfield';
import type { MeshBuilder } from './meshBuilder';
import { addRail, setHex } from './propKit';
import type { CampusJson } from './types';

/**
 * すずかけ門の上を通る国道 246 号の桁橋のまわり。
 *
 * 橋の床は両端の地面の高さをつないで作るが、標高データは橋の下の谷へ向かって橋のたもとから
 * 下がり始めているので、そのままでは橋が 1〜2 m 低く架かり、門の側の地面より低く見えていた。
 * たもとの路面を、橋の外で測った道路の高さにそろえてから橋を架ける。
 *
 * 橋の北西 (門の側) は、空中写真と Google Earth のとおり、旧道と橋にはさまれた舗装の駐車場
 * (観光バスや乗用車が停まる) にする。台数と位置は写真からの読み取りで、目安。
 */

/** 上り線の北東の端を原点に、u は橋に沿って南西へ、v は北西 (門・駐車場の側) へ */
const B = new BlockFrame(-166.8, -173.2, -0.538, 0.843);
const LENGTH = 59.67;
/** 上下線と南東の歩道を合わせた幅の中心 (v) と、その半分 */
const ROAD_V = -3.45;
const ROAD_HALF = 8.6;
/** たもとの盛土を橋の端からどこまで内側へ入れるか。橋台はさらに HIDE だけ内側 */
const RAISED = 2.3;
const HIDE = 2.9;
/** 駐車場: 橋に沿う範囲 (u) と、橋から旧道までの奥行き (v) */
const LOT = { u0: 7, u1: 43.5, v0: 4.6, v1: 31 };

export interface OverpassSite {
  /** 橋の両端の路面 (北東、南西) */
  ends: [number, number];
  /** 駐車場の高さ (北東の縁、南西の縁) */
  lot: [number, number];
}

/** たもとの路面と駐車場の地形を整える (橋の床を作る前に呼ぶ) */
export function prepareOverpass(json: CampusJson, hf: Heightfield): OverpassSite {
  const ends: [number, number] = [hf.heightAt(...B.at(-12, ROAD_V)), hf.heightAt(...B.at(LENGTH + 12, ROAD_V))];
  // 橋の端の点を含む格子がすべて路面の高さになるよう、端より少し内側まで盛る
  const approach = (from: number, to: number, y: number): void => {
    const [ax, az] = B.at(from, ROAD_V);
    const [bx, bz] = B.at(to, ROAD_V);
    hf.shapeCorridor({ ax, az, ay: y, bx, bz, by: y, halfWidth: ROAD_HALF, feather: 2.5, mode: 'set', flatEnds: true });
  };
  approach(-14, RAISED, ends[0]);
  approach(LENGTH + 14, LENGTH - RAISED, ends[1]);

  // 駐車場: 北東から南西 (門の小道の側) へ、ゆるく下る
  const lot: [number, number] = [30.4, 28.7];
  const mid = (LOT.v0 + LOT.v1) / 2;
  const [ax, az] = B.at(LOT.u0, mid);
  const [bx, bz] = B.at(LOT.u1, mid);
  hf.shapeCorridor({ ax, az, ay: lot[0], bx, bz, by: lot[1], halfWidth: (LOT.v1 - LOT.v0) / 2, feather: 3, mode: 'set', flatEnds: true });
  const ring = B.ring(LOT.u0, LOT.u1, LOT.v0, LOT.v1);
  json.areas.push({ k: 'asphalt', r: ring, noLamps: true });
  const clear = B.ring(LOT.u0 - 2, LOT.u1 + 1, LOT.v0 - 2, LOT.v1 + 2);
  const kept: number[] = [];
  for (let t = 0; t < json.trees.length; t += 4) {
    if (!pointInPolygon(json.trees[t], json.trees[t + 1], clear)) kept.push(...json.trees.slice(t, t + 4));
  }
  json.trees = kept;
  return { ends, lot };
}

/** 観光バス (白い車体に窓の帯)。(u, v) は中心、turn は橋の向きからの回転 */
function addBus(kit: BlockKit, u: number, v: number, turn: number, stripe: number): void {
  const { mb, hf, collision } = kit;
  const [x, z] = B.at(u, v);
  const y = hf.heightAt(x, z);
  const rot = B.rot + turn;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const box = (lx: number, lz: number, y0: number, sx: number, sy: number, sz: number, color: number): void => {
    const [px, pz] = at(lx, lz);
    setHex(mb, color);
    mb.box(px, y + y0, pz, sx, sy, sz, rot, true, true);
  };
  box(0, 0, 0.42, 11.6, 2.95, 2.5, 0xf2f2ee);
  // 窓の帯と前後の窓
  box(0, 0, 1.75, 11.64, 0.95, 2.54, 0x2b3238);
  box(0, 0, 2.72, 11.66, 0.64, 2.56, 0xf2f2ee);
  // 腰の色帯
  box(0, 0, 1.2, 11.63, 0.16, 2.53, stripe);
  box(-1.5, 0, 3.37, 3.2, 0.24, 1.7, 0xdadbd7);
  for (const lx of [-3.9, 3.6]) {
    for (const lz of [-1.13, 1.13]) box(lx, lz, 0, 1.0, 0.96, 0.3, 0x1c1d1f);
  }
  collision.addRing(
    [
      [-5.8, -1.25],
      [5.8, -1.25],
      [5.8, 1.25],
      [-5.8, 1.25],
    ].flatMap(([lx, lz]) => at(lx, lz)),
    y + 3.4,
  );
}

/** 橋台: 桁の下で盛土を留めるコンクリートの壁 */
function addAbutment(mb: MeshBuilder, u0: number, u1: number, top: number, foot: number): void {
  B.block(mb, u0, u1, ROAD_V - ROAD_HALF - 0.4, ROAD_V + ROAD_HALF + 0.4, foot, top, 0xb9b7ae);
}

export function addOverpassSite(kit: BlockKit, site: OverpassSite): void {
  const { mb, hf, collision } = kit;
  // ---- 橋台 (桁の下端まで)
  // 標高メッシュは 2 m 刻みなので、盛土の端の斜めの面が隠れる位置 (盛った範囲の少し内側) に立てる
  addAbutment(mb, RAISED + HIDE, RAISED + HIDE + 0.6, site.ends[0] - 1.5, hf.heightAt(...B.at(RAISED + HIDE + 3, ROAD_V)) - 1.5);
  addAbutment(
    mb,
    LENGTH - RAISED - HIDE - 0.6,
    LENGTH - RAISED - HIDE,
    site.ends[1] - 1.5,
    hf.heightAt(...B.at(LENGTH - RAISED - HIDE - 3, ROAD_V)) - 2.5,
  );

  // ---- 駐車場と橋の下を仕切る柵
  const fence = (u0: number, u1: number): void => {
    const p = B.point(u0, LOT.v0 - 0.3, hf.heightAt(...B.at(u0, LOT.v0 - 0.3)));
    const q = B.point(u1, LOT.v0 - 0.3, hf.heightAt(...B.at(u1, LOT.v0 - 0.3)));
    addRail(mb, p, q, 1.5, 0x6f7f76, [1.5, 1.15, 0.8, 0.45, 0.1]);
    collision.addSegment(p[0], p[2], q[0], q[2], Math.max(p[1], q[1]) + 1.5);
  };
  for (let u = LOT.u0 + 1; u < LOT.u1 - 4; u += 6) fence(u, Math.min(LOT.u1 - 4, u + 6));
  // 小道の側の入口に立つ、高さ制限の白い門形の枠
  {
    const u = LOT.u1 - 1.2;
    const y = hf.heightAt(...B.at(u, 8));
    for (const v of [5.4, 10.6]) {
      const [x, z] = B.at(u, v);
      setHex(mb, 0xe8e8e4);
      mb.box(x, y - 0.1, z, 0.14, 3.3, 0.14, B.rot);
      collision.addCircle(x, z, 0.1, y + 3.2);
    }
    B.block(mb, u - 0.07, u + 0.07, 5.4, 10.6, y + 3.05, y + 3.2, 0xe8e8e4);
  }

  // ---- 停まっている車: 観光バス 3 台と乗用車
  addBus(kit, 41.9, 17, Math.PI / 2, 0xc9442f);
  addBus(kit, 24.5, 21.5, 0.45, 0x2f6fb5);
  addBus(kit, 28, 27, 0.45, 0xc9442f);
  const cars: [number, number, number, boolean][] = [
    [11, 8.2, 0xf0f0ed, false],
    [13.8, 8.2, 0x2c3037, false],
    [16.6, 8.2, 0xe8e8e4, true],
    [22.2, 8.2, 0xb5392f, false],
    [25, 8.2, 0xf0f0ed, false],
    [33.4, 8.2, 0x3b4047, false],
    [10.5, 16.5, 0xe6e6e2, true],
    [13.3, 16.5, 0x9da3a8, false],
  ];
  for (const [u, v, color, tall] of cars) kit.car(...B.at(u, v), B.vx, B.vz, color, tall);
}
