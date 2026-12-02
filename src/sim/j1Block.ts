import { Material3D, Mesh3D } from '@pixi/3d';
import { CanvasSource, Texture } from 'pixi.js';
import { BlockFrame, type BlockKit } from './blockFrame';
import type { StairSpec } from './extras';
import type { Heightfield } from './heightfield';
import { pointInPolygon } from './heightfield';
import { MeshBuilder } from './meshBuilder';
import { TWIN_END, TWIN_SIDE } from './nameTowers';
import { addSignQuad, pavingBand, setHex } from './propKit';
import { DEEP, IVY, type PlantingApi } from './routePlanting';
import { stairFlights } from './sideStairs';
import type { CampusJson } from './types';

/**
 * J1 棟 (合同棟 1 号館) のまわり。大学のアクセシビリティマップの玄関の写真と、航空写真・
 * Google Earth の立体表示から読み取って起こす。
 *
 *   - 棟: 両端に 2 本ずつ塔が立ち、そのあいだに階段の踊り場が各階に張り出す。屋上は暗い防水に
 *     白いダクトと空調機
 *   - 南東の面: 玄関 1 (庇と縦の銘板、赤茶のタイルの前庭)。芝の帯の先に赤茶の敷石の通路が
 *     棟に沿って延び、北東の端で R3 棟の小道へ階段で下りる
 *   - 北西の面: 玄関 2 (ガラスの扉と低いコンクリートの壁)。棟ぎわの通路と生垣、車路をはさんで
 *     駐車場 (丸く刈った低木の列と大きな木、オレンジの枠、白い区画線)
 *   - 北東の端: 1 層低い道に面した鋼製の扉 (玄関 3)
 *
 * 平面の寸法は写真からの読み取りで、1〜2 m のずれはあり得る。北東の端の踊り場の形と、
 * R3 棟の小道へ下りる階段の段数は推定。
 */

/** 棟の外形の頂点の平均を原点に、長手 (北東) が u、南東が v */
const J = new BlockFrame(-65.06, 68.95, 0.768, -0.641);
const BODY = { u0: -16.8, u1: 16.75, v0: -8.6, v1: 8.6 };
/** 北東・南西の塔の外壁 */
const NE_FACE = 22.95 + TWIN_END;
const SW_FACE = -22.8 - TWIN_END;
/** 玄関 1・2 のある柱間の中心 (南西から 2 つ目) */
const DOOR_U = -4.2;
/** 南東の通路 */
const WALK = { v0: 10.9, v1: 13.3 };
const WALK_V = (WALK.v0 + WALK.v1) / 2;
/** 駐車場、その中の低木の列の植え込みと、芝の島 */
const LOT = { u0: -22.4, u1: 19, v0: -43.6, v1: -22.4 };
const BED = { u0: -8.6, u1: 16.6, v0: -27, v1: -25 };
const ISLAND = { u0: -21.7, u1: -18.7, v0: -31, v1: -25.2 };
/** 南の角の舗装 (移動販売車の停止位置) */
const PAD = { u0: -23.4, u1: -18.8, v0: 8.6, v1: 18.6 };
/**
 * R3 棟の小道へ下りる階段の上端と下端 (u)。下りた先には白い小屋 (u 21.6〜23.8、v 10.9〜17.8) が
 * あるので、小屋と棟の間 (v = LINK.pass) を抜けて R3 棟との間の道へ出る
 */
const LINK = { top: 13.8, bottom: 20.2, pass: 9.1 };

const WHITE = 0xdddcd5;
const TILE = 0x8e4d3c;
const BRICK = 0x7d5546;

export interface J1Site {
  /** 1 階の床 = 駐車場の高さ */
  ground: number;
  /** 塔を除く棟の上端と、屋上の床 */
  top: number;
  roof: number;
  /** 北東の端の道の高さ */
  lane: number;
}

/** 地形・道路・区画を整える (階段の地形を作る前に呼ぶ) */
export function prepareJ1(
  json: CampusJson,
  hf: Heightfield,
  stairs: StairSpec[],
  clearings: { p: number[]; radius: number }[],
): J1Site | null {
  const tower = json.buildings.find((b) => b.c && b.n === 'J1高層棟');
  if (!tower) return null;
  const ground = hf.heightAt(...J.at(0, -17));
  // 窓の階割りは 1 階の床から始める。北東の端で見える地階は、窓の無い基礎になる
  tower.g = [Math.min(tower.g[0], tower.b), tower.g[1]];
  tower.b = ground;
  tower.roofColor = 0x6c6963;

  // ---- 南東: 芝と通路の帯を 1 階の高さにそろえ、北東の端から階段で下りる
  {
    const [ax, az] = J.at(-23, 12);
    const [bx, bz] = J.at(LINK.top, 12);
    hf.shapeCorridor({ ax, az, ay: ground, bx, bz, by: ground, halfWidth: 3.6, feather: 1.5, mode: 'set' });
  }
  const top = J.at(LINK.top, WALK_V);
  const bottom = J.at(LINK.bottom, WALK_V);
  const foot = hf.heightAt(...J.at(25.2, LINK.pass));
  hf.flatten(J.ring(LINK.bottom, 26, 7.4, 10.8), foot, 1);
  stairs.push(...stairFlights(top, bottom, ground, foot, 1, 0.9, 2));
  const pass = J.line([
    [LINK.bottom + 0.6, WALK_V],
    [21, LINK.pass + 0.4],
    [24.6, LINK.pass],
    [25.2, 12.7],
  ]);
  clearings.push({ p: [...top, ...bottom, ...pass], radius: 2.2 });
  // ---- 北東の端: 扉の前は道の高さ
  const lane = hf.heightAt(...J.at(NE_FACE + 2.4, 0));
  hf.flatten(J.ring(NE_FACE - 0.4, NE_FACE + 2.2, -3, 3), lane, 1);

  // ---- 駐車場: OSM の外形は 1 列ぶん狭い。航空写真の範囲に広げ、棟との間の車路も舗装にする
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.6;
  const lot = json.areas.find((a) => a.k === 'parking' && near(a.r[0], -106.7) && near(a.r[1], 53));
  const bed = J.ring(BED.u0, BED.u1, BED.v0, BED.v1);
  const island = J.ring(ISLAND.u0, ISLAND.u1, ISLAND.v0, ISLAND.v1);
  if (lot) {
    // 車と区画線は写真のとおりに個別に置く
    lot.k = 'asphalt';
    lot.r = J.ring(LOT.u0, LOT.u1, LOT.v0, LOT.v1);
    lot.h = [bed, island];
    delete lot.cap;
  }
  json.areas.push(
    { k: 'asphalt', r: J.ring(LOT.u0, 27.5, LOT.v1, -13.7) },
    { k: 'asphalt', noLamps: true, r: J.ring(NE_FACE, 26.6, -2.6, 2.6) },
    { k: 'grass', r: bed },
    { k: 'grass', r: island },
    // 玄関前のタイルと、棟ぎわの通路
    { k: 'plaza', noLamps: true, r: J.ring(-7.6, -0.8, -12.6, BODY.v0) },
    { k: 'plaza', noLamps: true, r: J.ring(-0.8, 16.5, -12.3, -10.3) },
    { k: 'plaza', noLamps: true, r: J.ring(-8, -0.4, BODY.v1, WALK.v0) },
    { k: 'plaza', noLamps: true, r: J.ring(PAD.u0, PAD.u1, PAD.v0, PAD.v1) },
    { k: 'grass', r: J.ring(BODY.u0, BODY.u1, BODY.v1, WALK.v0) },
  );
  json.roads.push(
    {
      k: 'footway',
      c: 1,
      w: WALK.v1 - WALK.v0,
      sf: 'paving_stones',
      n: 'J1棟わきの通路',
      p: J.line([
        [PAD.u1, WALK_V],
        [LINK.top, WALK_V],
      ]),
    },
    { k: 'steps', c: 1, w: 2, noLamps: true, n: 'J1棟わきの階段', p: [...top, ...bottom] },
    { k: 'footway', c: 1, w: 2, noLamps: true, sf: 'paving_stones', p: pass },
  );
  const zones = [J.ring(-23.6, 27.5, -44.2, BODY.v0), J.ring(-24, 26, BODY.v1, 16), J.ring(PAD.u0, PAD.u1, PAD.v0, PAD.v1)];
  const kept: number[] = [];
  for (let t = 0; t < json.trees.length; t += 4) {
    if (!zones.some((zone) => pointInPolygon(json.trees[t], json.trees[t + 1], zone))) kept.push(...json.trees.slice(t, t + 4));
  }
  json.trees = kept;

  return { ground, top: tower.t, roof: tower.t - 1.1, lane };
}

// ================================================================ 造作

const ground3 = (p: [number, number], y: number): [number, number, number] => [p[0], y, p[1]];

function wall(kit: BlockKit, u0: number, v0: number, u1: number, v1: number, top = Infinity, bottom = -Infinity): void {
  kit.collision.addSegment(...J.at(u0, v0), ...J.at(u1, v1), top, bottom);
}

/** 塔のあいだに張り出す踊り場 (腰壁付き) を各階に並べる。dir は妻面の外向き */
function addLandings(kit: BlockKit, face: number, dir: number, depth: number, levels: number[]): void {
  const { mb } = kit;
  const out = face + dir * depth;
  for (const y of levels) {
    J.block(mb, face - dir * TWIN_END, out, -1.45, 1.45, y - 0.18, y, 0xc9c7c0);
    J.block(mb, out - dir * 0.15, out, -1.45, 1.45, y, y + 1.1, 0xd4d2cb);
    for (const v of [-1.45, 1.3]) J.block(mb, face, out, v, v + 0.15, y, y + 1.1, 0xd4d2cb);
    // 奥の出入口
    J.block(mb, face - dir * 0.36, face - dir * 0.33, -0.6, 0.6, y, y + 2.05, 0x3b4043);
  }
}

/** 棟の両端: 踊り場、塔の小さな開口、北東の端の鋼製の扉 */
function addEnds(kit: BlockKit, site: J1Site): void {
  const { mb } = kit;
  const { ground, top, lane } = site;
  const pitch = (top - 1.1 - ground - 2.9) / 9;
  const levels = Array.from({ length: 9 }, (_, k) => ground + 2.9 + pitch * k);
  addLandings(kit, SW_FACE, -1, 1.7, levels);
  // 北東の端は地階の扉の上から踊り場が始まる
  addLandings(kit, NE_FACE, 1, 1.2, [ground - 0.1, ...levels]);

  // 玄関 3: 青灰色の鋼製の両開き戸と、非常口の灯
  const back = NE_FACE - TWIN_END;
  J.block(mb, back, back + 0.08, -1, 1, lane, lane + 2.15, 0x8f979a);
  for (const v of [-0.92, 0.02]) {
    J.block(mb, back + 0.08, back + 0.1, v, v + 0.9, lane + 0.04, lane + 2.08, 0x5f7388);
    J.block(mb, back + 0.1, back + 0.11, v + 0.22, v + 0.68, lane + 1.2, lane + 1.85, 0x2b3a44);
  }
  J.block(mb, back + 0.02, back + 0.1, -0.28, 0.28, lane + 2.24, lane + 2.42, 0x2fa55a);

  // 塔の北西の面: 各階に小さな四角い開口が縦に並ぶ
  for (const u of [(BODY.u1 + NE_FACE) / 2, (BODY.u0 + SW_FACE) / 2]) {
    for (let k = 0; k < 9; k++) {
      const y = ground + (k === 0 ? 1.9 : 3.74 + (k - 1) * 3.17 + 1.6);
      J.block(mb, u - 0.17, u + 0.17, -7.1 - TWIN_SIDE - 0.03, -7.1 - TWIN_SIDE, y, y + 0.34, 0x33373a);
    }
  }
  // 南東の面の塔: 白い立て樋と、足元の赤い弁
  setHex(mb, 0xe6e6e1);
  mb.cylinder(...ground3(J.at(BODY.u0 - 1.2, 7.1 + TWIN_SIDE + 0.09), ground), 0.07, 0.07, top - ground - 1.5, 8);
  setHex(mb, 0xb23a2e);
  mb.cylinder(...ground3(J.at(BODY.u0 - 1.2, 7.1 + TWIN_SIDE + 0.09), ground + 0.3), 0.12, 0.12, 0.25, 8, true);
}

/** 屋上: 白いダクトと空調機 */
function addRoof(kit: BlockKit, site: J1Site): void {
  const { mb } = kit;
  const y = site.roof;
  const DUCT = 0xdadbd6;
  J.block(mb, -13, 13.5, -3.6, -2.9, y + 0.5, y + 1.15, DUCT);
  J.block(mb, -9, 14, 2.2, 2.9, y + 0.5, y + 1.15, DUCT);
  for (const u of [-13, -3.5, 5, 13.2]) J.block(mb, u - 0.35, u + 0.35, -3.6, 2.9, y + 0.5, y + 1.1, DUCT, 0.96);
  // ダクトの架台
  for (let u = -12; u < 14; u += 3.2) {
    for (const v of [-3.25, 2.55]) J.block(mb, u - 0.06, u + 0.06, v - 0.4, v + 0.4, y, y + 0.5, 0x8d9192);
  }
  for (const [u, v, w, d, h] of [
    [-10.5, 3.6, 3.6, 2.6, 2.3],
    [-6.4, 3.8, 3, 2.4, 2.3],
    [1.2, -1.2, 2.6, 2.6, 2.6],
    [4.8, -0.4, 2.4, 2.2, 2.2],
    [8.6, 0.6, 2.8, 2.4, 2.4],
    [12, 4.4, 2.2, 3, 1.6],
  ]) {
    J.block(mb, u - w / 2, u + w / 2, v - d / 2, v + d / 2, y, y + h, 0xe9e9e5);
    J.block(mb, u - w / 2 - 0.05, u + w / 2 + 0.05, v - d / 2 - 0.05, v + d / 2 + 0.05, y + h * 0.48, y + h * 0.52, 0xc9cbc8);
  }
  setHex(mb, 0x8a4f3a);
  mb.cylinder(...ground3(J.at(-2.6, 4.9), y), 0.8, 0.8, 1.5, 12, true);
}

/** 南東の面: 玄関 1、赤茶のタイルと通路、南の角の舗装、ガラス屋根の上屋 */
function addGarden(kit: BlockKit, site: J1Site): void {
  const { mb, hf, collision, signs, signMesh } = kit;
  const G = site.ground;

  // ---- 玄関 1: 柱型の袖壁のあいだに自動ドア。上にコンクリートの庇、左の袖壁に縦の銘板
  for (const side of [-1, 1]) {
    const u = DOOR_U + side * 2.3;
    J.block(mb, u - 0.25, u + 0.25, BODY.v1, 10, G, G + 3.1, 0xd2d0c9);
    collision.addRing(J.ring(u - 0.25, u + 0.25, BODY.v1, 10), G + 3.1);
  }
  J.block(mb, DOOR_U - 2.9, DOOR_U + 2.9, BODY.v1, 10.4, G + 3.1, G + 3.32, 0xcfcdc6);
  J.block(mb, DOOR_U - 2.05, DOOR_U + 2.05, BODY.v1, BODY.v1 + 0.1, G, G + 2.6, 0x9da3a2);
  for (let i = 0; i < 4; i++) {
    const u = DOOR_U - 1.95 + i * 0.99;
    J.block(mb, u, u + 0.93, BODY.v1 + 0.1, BODY.v1 + 0.12, G + 0.08, G + 2.5, 0x33434a);
  }
  const plate = signs.add(96, 400, (ctx, w, h) => {
    ctx.fillStyle = '#e9e7df';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1d1e1f';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 60px "Noto Serif JP", "Hiragino Mincho ProN", serif';
    ['合', '同', '一', '号', '館'].forEach((c, i) => ctx.fillText(c, w / 2, 52 + i * 74));
  });
  addSignQuad(signMesh, ...ground3(J.at(DOOR_U - 2.3, 10.02), G + 1.75), 0.3, 1.25, J.vx, J.vz, plate);

  // ---- 前庭の赤茶のタイルと、それを囲む低い白い壁
  pavingBand(mb, hf, [J.at(-4.2, BODY.v1), J.at(-4.2, WALK.v0)], 0, 7.6, TILE, 0.035, 0.012);
  J.block(mb, -0.6, -0.4, 10.2, WALK.v0, G - 0.3, G + 0.85, WHITE);
  wall(kit, -0.5, 10.2, -0.5, WALK.v0, G + 0.85);
  J.block(mb, -3.4, -0.4, WALK.v0 - 0.2, WALK.v0, G - 0.3, G + 0.85, WHITE);
  wall(kit, -3.4, WALK.v0 - 0.1, -0.4, WALK.v0 - 0.1, G + 0.85);

  // ---- 棟に沿う赤茶の敷石の通路と、南の角の舗装
  pavingBand(mb, hf, [J.at(PAD.u1, WALK_V), J.at(LINK.top, WALK_V)], 0, WALK.v1 - WALK.v0, BRICK, 0.035, 0.012);
  // 移動販売車の停止位置: オレンジの枠
  const ORANGE = 0xd9902e;
  const box: [number, number][] = [
    [-22.6, 10.2],
    [-19.4, 10.2],
    [-19.4, 18.2],
    [-22.6, 18.2],
  ];
  for (let i = 0; i < 4; i++) J.stripe(mb, hf, box[i], box[(i + 1) % 4], 0.15, ORANGE);

  // ---- 白い小屋のとなりの、ガラス屋根の上屋
  const SHELTER = { u0: -10.2, u1: -6.6, v0: 14.2, v1: 17.2 };
  for (const u of [SHELTER.u0, SHELTER.u1]) {
    for (const v of [SHELTER.v0, SHELTER.v1]) {
      const [x, z] = J.at(u, v);
      setHex(mb, 0x8d9596);
      mb.box(x, hf.heightAt(x, z) - 0.1, z, 0.09, 2.45, 0.09, J.rot);
      collision.addCircle(x, z, 0.08, G + 2.4);
    }
  }
  J.block(mb, SHELTER.u0 - 0.2, SHELTER.u1 + 0.2, SHELTER.v0 - 0.2, SHELTER.v1 + 0.2, G + 2.3, G + 2.36, 0xa9c1c6);
  for (const v of [SHELTER.v0 - 0.2, (SHELTER.v0 + SHELTER.v1) / 2, SHELTER.v1 + 0.14]) {
    J.block(mb, SHELTER.u0 - 0.2, SHELTER.u1 + 0.2, v, v + 0.06, G + 2.24, G + 2.38, 0x8d9596);
  }
}

/** 北西の面: 玄関 2、棟ぎわの通路、駐車場の区画線と車 */
function addParking(kit: BlockKit, site: J1Site): void {
  const { mb, hf, collision } = kit;
  const G = site.ground;

  // ---- 玄関 2: ガラスの扉。手前に低いコンクリートの壁が 2 枚立ち、足元は赤茶のタイル
  J.block(mb, DOOR_U - 1.5, DOOR_U + 1.5, BODY.v0 - 0.1, BODY.v0, G, G + 2.5, 0x9da3a2);
  for (const u of [-1.42, 0.02]) J.block(mb, DOOR_U + u, DOOR_U + u + 1.4, BODY.v0 - 0.12, BODY.v0 - 0.1, G + 0.08, G + 2.4, 0x33434a);
  J.block(mb, DOOR_U - 1.7, DOOR_U + 1.7, BODY.v0 - 1.1, BODY.v0, G + 2.62, G + 2.78, 0xcfcdc6);
  pavingBand(mb, hf, [J.at(DOOR_U, -12.6), J.at(DOOR_U, BODY.v0)], 0, 6.8, TILE, 0.035, 0.012);
  J.block(mb, DOOR_U - 2.1, DOOR_U - 1.9, -11, -8.9, G - 0.3, G + 1.3, 0xcfcdc6);
  collision.addRing(J.ring(DOOR_U - 2.1, DOOR_U - 1.9, -11, -8.9), G + 1.3);
  J.block(mb, DOOR_U + 0.3, DOOR_U + 2.4, -11.2, -11, G - 0.3, G + 1.3, 0xcfcdc6);
  collision.addRing(J.ring(DOOR_U + 0.3, DOOR_U + 2.4, -11.2, -11), G + 1.3);
  // 溝のグレーチング
  J.block(mb, DOOR_U + 0.5, DOOR_U + 2.6, -12.5, -11.5, G - 0.2, G + 0.045, 0x4b5052);
  for (let u = DOOR_U + 0.62; u < DOOR_U + 2.55; u += 0.16) J.block(mb, u, u + 0.05, -12.48, -11.52, G + 0.045, G + 0.055, 0x7d8386);

  // ---- 棟ぎわ: 白い立ち上がりの壁と、赤茶の敷石の通路
  J.block(mb, -0.6, BODY.u1, -10, -9.8, G - 0.3, G + 0.55, WHITE);
  wall(kit, -0.6, -10, BODY.u1, -10, G + 0.55);
  pavingBand(mb, hf, [J.at(-0.8, -11.3), J.at(16.5, -11.3)], 0, 2, BRICK, 0.035, 0.012);

  // ---- 駐車場: 白い区画線 (南東の列は低木の列に頭を向け、北西の列は林に頭を向ける)
  const LINE = 0xe9e9e3;
  for (let u = -3.2; u <= 16.9; u += 2.5) J.stripe(mb, hf, [u, -32.4], [u, -27.4], 0.12, LINE);
  for (let u = -21.9; u <= 16.9; u += 2.58) J.stripe(mb, hf, [u, -41.4], [u, -36.4], 0.12, LINE);
  // 車路の縁のオレンジの枠 (2 つに仕切る)
  const ORANGE = 0xd9902e;
  const frame: [number, number][] = [
    [-3, -24.7],
    [16.2, -24.7],
    [16.2, -22.5],
    [-3, -22.5],
  ];
  for (let i = 0; i < 4; i++) J.stripe(mb, hf, frame[i], frame[(i + 1) % 4], 0.14, ORANGE);
  J.stripe(mb, hf, [5.6, -24.7], [5.6, -22.5], 0.14, ORANGE);
  // 植え込みの縁石
  for (const r of [BED, ISLAND]) {
    for (const [u0, u1, v0, v1] of [
      [r.u0, r.u1, r.v0, r.v0 + 0.14],
      [r.u0, r.u1, r.v1 - 0.14, r.v1],
      [r.u0, r.u0 + 0.14, r.v0, r.v1],
      [r.u1 - 0.14, r.u1, r.v0, r.v1],
    ]) {
      J.block(mb, u0, u1, v0, v1, G - 0.3, G + 0.14, 0xa7a59c);
    }
    collision.addRing(J.ring(r.u0, r.u1, r.v0, r.v1), G + 0.3);
  }
  // 車
  for (const [u, color, tall] of [
    [13.05, 0xb5392f, false],
    [8.05, 0x2d3f7e, false],
    [-1.95, 0xe9e9e5, true],
  ] as const) {
    kit.car(...J.at(u, -29.8), J.vx, J.vz, color, tall);
  }
  for (const [u, color, tall] of [
    [-20.6, 0xb5392f, false],
    [-15.45, 0xf0f0ed, false],
    [-12.87, 0xe6e6e2, true],
    [-10.29, 0x25282d, false],
    [0.03, 0xf0f0ed, false],
  ] as const) {
    kit.car(...J.at(u, -39), -J.vx, -J.vz, color, tall);
  }
}

/** 路面の文字 (地面に貼る、文字だけが残る板) */
function addMarks(kit: BlockKit): Mesh3D | null {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.font = '700 96px "Noto Sans JP", "Hiragino Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#d9902e';
  ctx.fillText('停止位置', 256, 68);
  const marks = new MeshBuilder({ uvs: true });
  // 文字は南東へ読む向き。上は棟の長手 (北東) の側
  const corner = (u: number, v: number, s: number, t: number): number => {
    const [x, z] = J.at(u, v);
    return marks.vertex(x, kit.hf.heightAt(x, z) + 0.04, z, 0, 1, 0, s, t);
  };
  const a = corner(-21.7, 11.4, 0, 1);
  const b = corner(-21.7, 17, 1, 1);
  const c = corner(-20.3, 17, 1, 0);
  const d = corner(-20.3, 11.4, 0, 0);
  marks.quad(a, b, c, d);
  marks.quad(d, c, b, a);
  const geometry = marks.build();
  if (!geometry) return null;
  const texture = new Texture({
    source: new CanvasSource({
      resource: canvas,
      autoGenerateMipmaps: true,
      scaleMode: 'linear',
      mipmapFilter: 'linear',
      maxAnisotropy: 8,
    }),
  });
  return new Mesh3D({
    label: 'road-marks',
    geometry,
    material: new Material3D({
      baseColor: 0xffffff,
      baseColorTexture: texture,
      alphaMode: 'mask',
      alphaCutoff: 0.3,
      roughness: 0.8,
      metallic: 0,
    }),
    castShadow: false,
  });
}

export function addJ1(kit: BlockKit, site: J1Site): Mesh3D[] {
  addEnds(kit, site);
  addRoof(kit, site);
  addGarden(kit, site);
  addParking(kit, site);
  const marks = addMarks(kit);
  return marks ? [marks] : [];
}

// ================================================================ 植栽

export function plantJ1(api: PlantingApi): void {
  const { rand } = api;
  // ---- 駐車場: 丸く刈った低木の列と、その南西の端の大きな木
  for (let u = BED.u0 + 3.6; u < BED.u1 - 0.6; u += 2.6) api.clump(...J.at(u, -26), 1.3 + rand() * 0.2, DEEP);
  api.tree(...J.at(-7.2, -26.2), 9.5, 0);
  // 芝の島の植え込み
  for (let v = ISLAND.v0 + 1; v < ISLAND.v1 - 0.6; v += 1.3) api.clump(...J.at(-20.2, v), 0.9 + rand() * 0.2, DEEP);
  // 北東の縁の背の高い生垣と、南西の縁 (道との間) の低い生垣
  api.hedge([J.at(19.8, -43), J.at(19.8, -24.5)], 2, 0.7, false);
  api.hedge([J.at(-22.95, -42), J.at(-22.95, -33)], 0.9, 0.42, false);

  // ---- 北西の面の足元: 通路の外の生垣。玄関の南西は背の高い植え込み
  api.hedge([J.at(0, -13), J.at(15.5, -13)], 1, 0.55, false);
  api.hedge([J.at(-16.5, -12.9), J.at(-8.2, -12.9)], 0.9, 0.5, false);
  for (let u = -16.2; u < -8.4; u += 1 + rand() * 0.4) {
    for (const v of [-9.6, -10.8]) api.clump(...J.at(u + rand() * 0.3, v + rand() * 0.3), 1.8 + rand() * 0.6, rand() < 0.6 ? DEEP : IVY);
  }
  api.tree(...J.at(-18.6, -11), 5, 2);

  // ---- 南東の面: 玄関のわきの植え込み
  for (const u of [-9.6, 1.2, 2.4]) api.clump(...J.at(u, 9.9), 1.3 + rand() * 0.3, DEEP);
}
