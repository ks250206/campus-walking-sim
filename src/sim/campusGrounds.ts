import { Material3D, Mesh3D } from '@pixi/3d';
import { CanvasSource, Texture } from 'pixi.js';
import type { CollisionWorld } from './collision';
import type { StairSpec } from './extras';
import type { Heightfield } from './heightfield';
import { pointInPolygon, signedDistanceToPolygon } from './heightfield';
import { MeshBuilder } from './meshBuilder';
import { doubleQuad, setHex } from './propKit';
import { mulberry32 } from './rng';
import { stairFlights } from './sideStairs';
import type { CampusJson } from './types';

/**
 * 地図データに形の無い屋外の場所を、大学の公開している空撮と空中写真から起こす。
 *
 *   - G 地区の中庭: G2〜G5 棟に囲まれた車路の内側に、石敷きの広場と芝の島がある
 *   - グラウンド: 国道沿いの芝のグラウンド。周回路、土のコートと防球フェンス、国道側の高いネット
 *   - すずかけホール: 芝生側の 1 階テラス (丸テーブルが並ぶ) と、芝へ下りる段。北側の平屋と
 *     その屋上のテラス席。広場の東の縁には、芝の斜面へ下りる段々の広い階段
 *
 * 位置と寸法は写真からの読み取りで、1〜2 m ほどのずれはあり得る。
 */

type Point = [number, number];

/** 地形とは別に立てる、水平な床 (段やデッキ) */
export interface Platform {
  ring: number[];
  y: number;
}

interface YardSpec {
  /** 駐車枠 (オレンジの線)。4 隅 */
  bays: Point[][];
  monument: Point;
  cars: { x: number; z: number; dx: number; dz: number; color: number; tall: boolean }[];
}

interface FieldSpec {
  level: number;
  /** コートの中心・長手方向・幅方向・半分の長さと幅 */
  court: { c: Point; l: Point; w: Point; halfLength: number; halfWidth: number };
  /** 国道側の高いネット (線分ごと) */
  nets: [Point, Point][];
  hut: Point;
}

export interface Grounds {
  platforms: Platform[];
  stairs: StairSpec[];
  clearings: { p: number[]; radius: number }[];
  yard: YardSpec | null;
  field: FieldSpec | null;
  hall: HallTerrace | null;
}

const rad = (deg: number): number => (deg * Math.PI) / 180;
const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.6;

/** 中心 (cx, cz) の扇形の帯 (半径 r0〜r1、角度 a0〜a1。東が 0°、南が 90°) の外周 */
function sectorRing(cx: number, cz: number, r0: number, r1: number, a0: number, a1: number): number[] {
  const steps = Math.max(2, Math.round(Math.abs(a1 - a0) / 6));
  const out: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = rad(a0 + ((a1 - a0) * i) / steps);
    out.push(cx + r1 * Math.cos(a), cz + r1 * Math.sin(a));
  }
  if (r0 <= 0.01) out.push(cx, cz);
  else {
    for (let i = steps; i >= 0; i--) {
      const a = rad(a0 + ((a1 - a0) * i) / steps);
      out.push(cx + r0 * Math.cos(a), cz + r0 * Math.sin(a));
    }
  }
  return out;
}

// ================================================================ G 地区の中庭

/** G4 棟の西の角を原点に、南西面に沿う向き (along) と、面から中庭へ離れる向き (off) で位置を表す */
const YARD_ORIGIN: Point = [105.9, 166.4];
const yard = (along: number, off: number): Point => [
  YARD_ORIGIN[0] + 0.645 * along - 0.762 * off,
  YARD_ORIGIN[1] + 0.762 * along + 0.645 * off,
];
/** 4 棟の外壁の線で囲まれる範囲 */
const YARD_QUAD = [117.1, 179.7, 146.9, 214.8, 117.3, 239.2, 87.4, 203.6];

function prepareYard(json: CampusJson): YardSpec | null {
  if (!['G2高層棟', 'G3高層棟', 'G4棟', 'G5高層棟'].every((name) => json.buildings.some((b) => b.n === name))) return null;
  // 石敷きの広場: G4 棟に沿う帯が南東の端で折れ、中央の芝を「L」の形に囲む。西側は斜めの小道
  const a = yard(25.5, 11.2);
  const b = yard(48, 11.2);
  const c = yard(48.7, 13.8);
  const d = yard(46.3, 20.6);
  const e = yard(42, 28.2);
  const f = yard(39.4, 29.8);
  const g = yard(30.4, 28.7);
  const h = yard(26.5, 20.6);
  const i = yard(26.2, 16.2);
  const plaza = [a, b, c, d, e, f, g, h, i].flat();
  const centreLawn = [yard(30, 16.8), yard(43.3, 16.9), yard(44, 19.7), yard(38.8, 28.2), yard(32.8, 26.9)].flat();
  // G4 棟に沿う芝の帯と、その両端の駐車枠
  const strip = [yard(27.5, 5.2), yard(45.5, 5.2), yard(45.5, 11.2), yard(27.5, 11.2)].flat();
  const southLawn: Point[] = [e, d, [118.6, 219.1], [113.3, 220.1]];
  const westLawn: Point[] = [h, g, yard(25.9, 26.9)];
  // 車路 (アスファルト) は、広場と芝を除く中庭の全体
  const island = [
    yard(27.5, 5.2),
    yard(45.5, 5.2),
    yard(45.5, 11.2),
    b,
    c,
    d,
    southLawn[2],
    southLawn[3],
    e,
    f,
    g,
    westLawn[2],
    h,
    i,
    a,
    yard(27.5, 11.2),
  ].flat();
  json.areas.push(
    { k: 'asphalt', r: YARD_QUAD, h: [island] },
    { k: 'plaza', r: plaza, h: [centreLawn], noLamps: true },
    { k: 'grass', r: strip },
    { k: 'grass', r: centreLawn },
    { k: 'grass', r: southLawn.flat() },
    { k: 'grass', r: westLawn.flat() },
  );
  const kept: number[] = [];
  for (let t = 0; t < json.trees.length; t += 4) {
    if (!pointInPolygon(json.trees[t], json.trees[t + 1], YARD_QUAD)) kept.push(...json.trees.slice(t, t + 4));
  }
  json.trees = kept;
  // G4 棟の通り抜けから G2 棟の前へ出る車路は、OSM では広場の縁 (駐車枠の位置) を通っている。
  // 空中写真のとおり、G2 棟寄りへ寄せる
  const lane = json.roads.find((r) => r.k === 'service' && r.p.length === 8 && near(r.p[0], 96) && near(r.p[1], 205.6));
  if (lane) lane.p = [96, 205.6, ...yard(20.5, 27), ...yard(19.9, 8), 115, 185.2];

  const bay = (from: number): Point[] => [yard(from, 5.6), yard(from + 5, 5.6), yard(from + 5, 10.6), yard(from, 10.6)];
  const [carX, carZ] = yard(24.8, 9.3);
  // 白いバン: 南の芝の横 (車路の中心からは外す)
  const [vanX, vanZ]: Point = [121.5, 220.4];
  return {
    bays: [bay(22.3), bay(45.7)],
    monument: yard(36.6, 22.2),
    cars: [
      { x: carX, z: carZ, dx: 0.645, dz: 0.762, color: 0xf2f2f0, tall: false },
      { x: vanX, z: vanZ, dx: 0.771, dz: -0.636, color: 0xe6e6e2, tall: true },
    ],
  };
}

// ================================================================ グラウンド

function prepareField(json: CampusJson, hf: Heightfield, stairs: StairSpec[], clearings: Grounds['clearings']): FieldSpec | null {
  const lawn = json.areas.find((a) => a.k === 'grass' && near(a.r[0], -80.2) && near(a.r[1], -246.8));
  const track = json.roads.find((r) => r.k === 'footway' && near(r.p[0], -91.8) && near(r.p[1], -232.4));
  if (!lawn || !track) return null;
  let level = 0;
  for (let i = 0; i < lawn.r.length; i += 2) level += hf.heightAt(lawn.r[i], lawn.r[i + 1]) / (lawn.r.length / 2);
  hf.flatten(lawn.r, level, 4);
  // 周回路は濃い色の舗装。照明はコートのまわりに個別に立てる
  track.w = 3;
  track.sf = 'asphalt';
  track.noLamps = true;
  const kept: number[] = [];
  for (let t = 0; t < json.trees.length; t += 4) {
    if (signedDistanceToPolygon(json.trees[t], json.trees[t + 1], lawn.r) > 4.5) kept.push(...json.trees.slice(t, t + 4));
  }
  json.trees = kept;

  // 土のコート (空中写真で読み取った四隅から)
  const c: Point = [-33.5, -254.75];
  const l: Point = [-0.541, 0.841];
  const w: Point = [0.841, 0.541];
  const rect = (centre: Point, halfLength: number, halfWidth: number): number[] =>
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].flatMap(([sl, sw]) => [
      centre[0] + l[0] * halfLength * sl + w[0] * halfWidth * sw,
      centre[1] + l[1] * halfLength * sl + w[1] * halfWidth * sw,
    ]);
  json.areas.push(
    { k: 'dirt', r: rect(c, 17.6, 9.1) },
    // 芝のすり切れた跡
    { k: 'worn', r: rect([-40.5, -279.5], 8.5, 4.6) },
    { k: 'worn', r: rect([-61, -252], 8, 5.5) },
  );

  // 駐車場へ下りる階段 (OSM の steps)。踊り場をはさんで 5 本に分ける
  const top: Point = [-69.7, -213.9];
  const bottom: Point = [-60.4, -175.2];
  stairs.push(...stairFlights(top, bottom, hf.heightAt(-70.3, -216.5), hf.heightAt(-60.1, -173.7), 5, 0.9, 2.2));
  clearings.push({ p: [...top, ...bottom], radius: 2.6 });

  // 国道側の高いネット: 周回路の北西の直線の外側。途中に切れ目がある
  const start: Point = [-90.5, -231.4];
  const along = (s: number): Point => [start[0] + 0.556 * s - 0.831 * 3.5, start[1] - 0.831 * s - 0.556 * 3.5];
  clearings.push({ p: [...along(0), ...along(84)], radius: 3 });
  return {
    level,
    court: { c, l, w, halfLength: 17.6, halfWidth: 9.1 },
    nets: [
      [along(2), along(34)],
      [along(39), along(82)],
    ],
    hut: [start[0] - 0.831 * 5.2 - 0.556 * 1.5, start[1] - 0.556 * 5.2 + 0.831 * 1.5],
  };
}

/** 地形・階段を作る前に呼ぶ: G 地区の中庭とグラウンド */
export function prepareGrounds(json: CampusJson, hf: Heightfield): Grounds {
  const stairs: StairSpec[] = [];
  const clearings: Grounds['clearings'] = [];
  const yardSpec = prepareYard(json);
  const field = prepareField(json, hf, stairs, clearings);
  return { platforms: [], stairs, clearings, yard: yardSpec, field, hall: null };
}

// ================================================================ すずかけホールのテラス

/** 丸い棟の中心と外壁の半径 (hallRoof.ts と同じ) */
const HALL: Point = [27.75, 21.25];
const HALL_RADIUS = 15.15;
/** 1 階のテラス: 外壁から TERRACE_RADIUS まで。芝へ下りる段は STEPS 段 */
const TERRACE_RADIUS = 19.4;
const TERRACE_SPAN: Point = [-60, 45];
const STEP_SPAN: Point = [-20, 45];
const STEPS = 4;
const STEP_DEPTH = 0.4;
const STEP_RISE = 0.15;
/** 北側の平屋 (屋上がテラス席) */
const ANNEX_SPAN: Point = [-96, -62];
const ANNEX_RADIUS = 20.8;
const ANNEX_HEIGHT = 4.2;
/** 広場の東の縁の段々: 中心、いちばん上の段の半径、段の奥行きと高さ */
const TIERS_CENTRE: Point = [36, 50];
const TIERS_RADIUS = 7.5;
const TIERS_SPAN: Point = [-30, 45];
const TIER_COUNT = 5;
const TIER_DEPTH = 0.95;
const TIER_RISE = 0.34;

export interface HallTerrace {
  floor: number;
  plaza: number;
}

/** 広場をならしたあとに呼ぶ: ホールのテラスと段々の地形を作り、歩ける段を platforms に足す */
export function prepareHallTerrace(json: CampusJson, hf: Heightfield, plaza: number, grounds: Grounds): void {
  const hall = json.buildings.find((b) => b.n === 'H1棟' && b.bareRoof && b.r.length / 2 > 20);
  if (!hall) return;
  const floor = hall.b;
  const [hx, hz] = HALL;
  // 段の先の芝は、テラスより 1 段ぶん + 段数ぶん低い。先に下げてから、テラスを床の高さに戻す
  const foot = floor - STEP_RISE * (STEPS + 1);
  hf.flatten(sectorRing(hx, hz, TERRACE_RADIUS + 0.6, TERRACE_RADIUS + 5, STEP_SPAN[0], STEP_SPAN[1]), foot, 2.5);
  hf.flatten(sectorRing(hx, hz, HALL_RADIUS - 1.5, TERRACE_RADIUS - 0.2, ANNEX_SPAN[0] - 2, TERRACE_SPAN[1] + 1), floor, 0.3);
  for (let k = 1; k <= STEPS; k++) {
    const r0 = TERRACE_RADIUS + STEP_DEPTH * (k - 1);
    grounds.platforms.push({ ring: sectorRing(hx, hz, r0, r0 + STEP_DEPTH, STEP_SPAN[0], STEP_SPAN[1]), y: floor - STEP_RISE * k });
  }
  json.areas.push({
    k: 'plaza',
    r: sectorRing(hx, hz, HALL_RADIUS - 0.5, TERRACE_RADIUS, TERRACE_SPAN[0], TERRACE_SPAN[1]),
    noLamps: true,
  });

  // 広場の東の縁の段々: 斜面を段のいちばん下の高さまで掘り、広場の側は元の高さに戻す
  const [tx, tz] = TIERS_CENTRE;
  const outer = TIERS_RADIUS + TIER_DEPTH * TIER_COUNT;
  const base = plaza - TIER_RISE * (TIER_COUNT + 1);
  hf.flatten(sectorRing(tx, tz, TIERS_RADIUS - 0.4, outer + 1.2, TIERS_SPAN[0] - 3, TIERS_SPAN[1] + 3), base, 5);
  hf.flatten(sectorRing(tx, tz, 0, TIERS_RADIUS - 1.3, TIERS_SPAN[0] - 40, TIERS_SPAN[1] + 40), plaza, 0.5);
  grounds.platforms.push({ ring: sectorRing(tx, tz, TIERS_RADIUS - 1.6, TIERS_RADIUS, TIERS_SPAN[0], TIERS_SPAN[1]), y: plaza + 0.02 });
  for (let k = 1; k <= TIER_COUNT; k++) {
    const r0 = TIERS_RADIUS + TIER_DEPTH * (k - 1);
    grounds.platforms.push({ ring: sectorRing(tx, tz, r0, r0 + TIER_DEPTH, TIERS_SPAN[0], TIERS_SPAN[1]), y: plaza - TIER_RISE * k });
  }
  const clear = sectorRing(tx, tz, 0, outer + 4, TIERS_SPAN[0] - 12, TIERS_SPAN[1] + 8);
  const kept: number[] = [];
  for (let t = 0; t < json.trees.length; t += 4) {
    const x = json.trees[t];
    const z = json.trees[t + 1];
    const onTiers = Math.hypot(x - tx, z - tz) > TIERS_RADIUS - 1.5 && pointInPolygon(x, z, clear);
    const onTerrace = Math.hypot(x - hx, z - hz) < ANNEX_RADIUS + 3;
    if (!onTiers && !onTerrace) kept.push(...json.trees.slice(t, t + 4));
  }
  json.trees = kept;
  grounds.hall = { floor, plaza };
}

// ================================================================ 造作

export interface GroundsKit {
  mb: MeshBuilder;
  /** 照明の灯具 (夜に光る) */
  lamps: MeshBuilder;
  hf: Heightfield;
  collision: CollisionWorld;
  /** 駐車している車を 1 台置く */
  car(x: number, z: number, dx: number, dz: number, color: number, tall: boolean): void;
}

/** 扇形の水平な面 */
function sectorTop(mb: MeshBuilder, cx: number, cz: number, r0: number, r1: number, a0: number, a1: number, y: number): void {
  const steps = Math.max(1, Math.round(Math.abs(a1 - a0) / 6));
  for (let i = 0; i < steps; i++) {
    const p = rad(a0 + ((a1 - a0) * i) / steps);
    const q = rad(a0 + ((a1 - a0) * (i + 1)) / steps);
    doubleQuad(
      mb,
      [cx + r0 * Math.cos(q), y, cz + r0 * Math.sin(q)],
      [cx + r1 * Math.cos(q), y, cz + r1 * Math.sin(q)],
      [cx + r1 * Math.cos(p), y, cz + r1 * Math.sin(p)],
      [cx + r0 * Math.cos(p), y, cz + r0 * Math.sin(p)],
    );
  }
}

/** 円弧に沿う縦の壁 */
function arcWall(mb: MeshBuilder, cx: number, cz: number, r: number, a0: number, a1: number, y0: number, y1: number): void {
  const steps = Math.max(1, Math.round(Math.abs(a1 - a0) / 6));
  for (let i = 0; i < steps; i++) {
    const p = rad(a0 + ((a1 - a0) * i) / steps);
    const q = rad(a0 + ((a1 - a0) * (i + 1)) / steps);
    doubleQuad(
      mb,
      [cx + r * Math.cos(p), y0, cz + r * Math.sin(p)],
      [cx + r * Math.cos(q), y0, cz + r * Math.sin(q)],
      [cx + r * Math.cos(q), y1, cz + r * Math.sin(q)],
      [cx + r * Math.cos(p), y1, cz + r * Math.sin(p)],
    );
  }
}

/** 半径方向の縦の壁 */
function radialWall(mb: MeshBuilder, cx: number, cz: number, deg: number, r0: number, r1: number, y0: number, y1: number): void {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  doubleQuad(
    mb,
    [cx + r0 * c, y0, cz + r0 * s],
    [cx + r1 * c, y0, cz + r1 * s],
    [cx + r1 * c, y1, cz + r1 * s],
    [cx + r0 * c, y1, cz + r0 * s],
  );
}

/** 丸テーブルと椅子 */
function addTable(kit: GroundsKit, x: number, z: number, y: number, turn: number, top: number, seat: number, chairs: number): void {
  const { mb, collision } = kit;
  setHex(mb, top);
  mb.cylinder(x, y + 0.7, z, 0.44, 0.44, 0.035, 12, true);
  mb.cylinder(x, y, z, 0.035, 0.035, 0.7, 6);
  mb.cylinder(x, y, z, 0.24, 0.2, 0.03, 10, true);
  for (let i = 0; i < chairs; i++) {
    const a = turn + (i * Math.PI * 2) / chairs;
    const px = x + Math.cos(a) * 0.78;
    const pz = z + Math.sin(a) * 0.78;
    setHex(mb, seat);
    mb.box(px, y + 0.4, pz, 0.4, 0.035, 0.4, -a);
    mb.box(px + Math.cos(a) * 0.19, y + 0.42, pz + Math.sin(a) * 0.19, 0.03, 0.38, 0.38, -a);
    for (const [du, dv] of [
      [-0.17, -0.17],
      [0.17, -0.17],
      [0.17, 0.17],
      [-0.17, 0.17],
    ]) {
      mb.box(px + Math.cos(a) * du - Math.sin(a) * dv, y, pz + Math.sin(a) * du + Math.cos(a) * dv, 0.025, 0.4, 0.025, -a);
    }
  }
  collision.addCircle(x, z, 0.5, y + 0.75);
}

function addHallTerrace(kit: GroundsKit, spec: HallTerrace): void {
  const { mb, collision } = kit;
  const [hx, hz] = HALL;
  const { floor, plaza } = spec;
  const polar = (r: number, deg: number): Point => [hx + r * Math.cos(rad(deg)), hz + r * Math.sin(rad(deg))];

  // ---- 1 階のテラス: コンクリートの床に丸テーブルが並ぶ
  setHex(mb, 0xb9b6ad);
  sectorTop(mb, hx, hz, HALL_RADIUS - 0.2, TERRACE_RADIUS, TERRACE_SPAN[0], TERRACE_SPAN[1], floor + 0.03);
  setHex(mb, 0xa5a299);
  arcWall(mb, hx, hz, TERRACE_RADIUS, TERRACE_SPAN[0], TERRACE_SPAN[1], floor - 0.9, floor + 0.03);
  radialWall(mb, hx, hz, TERRACE_SPAN[1], HALL_RADIUS - 0.2, TERRACE_RADIUS + STEP_DEPTH * STEPS, floor - 0.9, floor + 0.03);
  // 芝へ下りる段
  for (let k = 1; k <= STEPS; k++) {
    const r0 = TERRACE_RADIUS + STEP_DEPTH * (k - 1);
    const y = floor - STEP_RISE * k;
    setHex(mb, k % 2 ? 0xb1aea5 : 0xaaa79e);
    sectorTop(mb, hx, hz, r0, r0 + STEP_DEPTH, STEP_SPAN[0], STEP_SPAN[1], y);
    setHex(mb, 0x99968d);
    arcWall(mb, hx, hz, r0 + STEP_DEPTH, STEP_SPAN[0], STEP_SPAN[1], y - STEP_RISE - 0.25, y);
    radialWall(mb, hx, hz, STEP_SPAN[0], r0, r0 + STEP_DEPTH, y - 0.6, y);
  }
  for (let deg = TERRACE_SPAN[1] - 7; deg > TERRACE_SPAN[0] + 5; deg -= 7.4) {
    const [x, z] = polar(17.5, deg);
    addTable(kit, x, z, floor + 0.03, rad(deg) + 0.5, 0x9a9da0, 0x54585c, 3);
  }

  // ---- 北側の平屋: 白い壁、テラス側にガラスの扉。屋上は手すりで囲ったテラス席
  const roof = floor + ANNEX_HEIGHT;
  const [a0, a1] = ANNEX_SPAN;
  setHex(mb, 0xe9e8e3);
  arcWall(mb, hx, hz, ANNEX_RADIUS, a0, a1, floor - 1, roof);
  for (const deg of ANNEX_SPAN) radialWall(mb, hx, hz, deg, HALL_RADIUS - 0.3, ANNEX_RADIUS, floor - 1, roof);
  setHex(mb, 0xc9c8c2);
  sectorTop(mb, hx, hz, HALL_RADIUS - 0.3, ANNEX_RADIUS, a0, a1, roof);
  setHex(mb, 0xdcdbd5);
  arcWall(mb, hx, hz, ANNEX_RADIUS + 0.12, a0, a1, roof - 0.28, roof + 0.02);
  // 扉 (テラスに面した端) と、芝生側の窓
  setHex(mb, 0x2e3b42);
  radialWall(mb, hx + 0.03 * Math.cos(rad(a1 + 90)), hz + 0.03 * Math.sin(rad(a1 + 90)), a1, 16.4, 19.6, floor + 0.05, floor + 2.75);
  arcWall(mb, hx, hz, ANNEX_RADIUS + 0.03, a0 + 6, a1 - 6, floor + 1.0, floor + 2.7);
  setHex(mb, 0xe9e8e3);
  for (let deg = a0 + 6; deg <= a1 - 5.9; deg += (a1 - a0 - 12) / 4)
    arcWall(mb, hx, hz, ANNEX_RADIUS + 0.05, deg - 0.25, deg + 0.25, floor + 1.0, floor + 2.7);
  collision.addRing(sectorRing(hx, hz, HALL_RADIUS - 0.3, ANNEX_RADIUS, a0, a1), roof);
  // 屋上の手すりと白いテーブル
  setHex(mb, 0xf0f0ec);
  for (const up of [0.55, 1.05]) arcWall(mb, hx, hz, ANNEX_RADIUS - 0.1, a0, a1, roof + up - 0.03, roof + up + 0.03);
  for (let deg = a0; deg <= a1 + 0.01; deg += (a1 - a0) / 8) {
    const [x, z] = polar(ANNEX_RADIUS - 0.1, deg);
    mb.cylinder(x, roof, z, 0.025, 0.025, 1.08, 6);
  }
  for (const deg of [a0 + 7, (a0 + a1) / 2, a1 - 7]) {
    const [x, z] = polar(18.2, deg);
    setHex(mb, 0xf0f0ec);
    mb.cylinder(x, roof + 0.7, z, 0.5, 0.5, 0.035, 12, true);
    mb.cylinder(x, roof, z, 0.04, 0.04, 0.7, 6);
  }

  // ---- 広場の東の縁の段々: 芝の斜面へ下りる、腰掛けられる高さの広い段
  const [tx, tz] = TIERS_CENTRE;
  const [t0, t1] = TIERS_SPAN;
  setHex(mb, 0xb3aea3);
  sectorTop(mb, tx, tz, TIERS_RADIUS - 1.6, TIERS_RADIUS, t0, t1, plaza + 0.02);
  for (let k = 0; k <= TIER_COUNT; k++) {
    const r = TIERS_RADIUS + TIER_DEPTH * k;
    const y = plaza - TIER_RISE * k;
    // この段の前の立ち上がり
    setHex(mb, 0x98958c);
    arcWall(mb, tx, tz, r, t0, t1, y - TIER_RISE - (k === TIER_COUNT ? 0.5 : 0), y);
    if (k === 0) continue;
    setHex(mb, k % 2 ? 0xb4b1a8 : 0xaca9a0);
    sectorTop(mb, tx, tz, r - TIER_DEPTH, r, t0, t1, y);
    setHex(mb, 0x98958c);
    for (const deg of TIERS_SPAN) radialWall(mb, tx, tz, deg, r - TIER_DEPTH, r, y - TIER_RISE * (TIER_COUNT - k + 1) - 0.5, y);
  }
}

// ---------------------------------------------------------------- グラウンド

/** 緑の防球ネット。柱と上下の横材を mb に、網を net に作る */
function addNetFence(
  kit: GroundsKit,
  net: MeshBuilder,
  a: Point,
  b: Point,
  height: number,
  spacing: number,
  mesh: number,
  post: number,
): void {
  const { mb, hf, collision } = kit;
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const posts = Math.max(1, Math.round(length / spacing));
  const rot = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
  const at = (t: number): [number, number, number] => {
    const x = a[0] + (b[0] - a[0]) * t;
    const z = a[1] + (b[1] - a[1]) * t;
    return [x, hf.heightAt(x, z), z];
  };
  for (let i = 0; i <= posts; i++) {
    const [x, y, z] = at(i / posts);
    setHex(mb, 0x2f6b4a);
    if (post > 0.09) mb.cylinder(x, y - 0.3, z, post, post * 0.8, height + 0.3, 8, true);
    else mb.box(x, y - 0.2, z, post, height + 0.2, post, rot);
    collision.addCircle(x, z, Math.max(0.06, post), y + height);
  }
  for (let i = 0; i < posts; i++) {
    const p = at(i / posts);
    const q = at((i + 1) / posts);
    const span = length / posts;
    setHex(mb, 0x2f6b4a);
    for (const up of height > 5 ? [0.1, height * 0.5, height - 0.05] : [0.08, height - 0.04]) {
      doubleQuad(
        mb,
        [p[0], p[1] + up - 0.025, p[2]],
        [q[0], q[1] + up - 0.025, q[2]],
        [q[0], q[1] + up + 0.025, q[2]],
        [p[0], p[1] + up + 0.025, p[2]],
      );
    }
    // 網: 表裏 2 枚。UV は網目 1 つを mesh (m) にする
    const u1 = span / (mesh * 8);
    const v1 = height / (mesh * 8);
    for (const flip of [false, true]) {
      const corners: [number[], number, number][] = [
        [[p[0], p[1] + 0.08, p[2]], 0, v1],
        [[q[0], q[1] + 0.08, q[2]], u1, v1],
        [[q[0], q[1] + height, q[2]], u1, 0],
        [[p[0], p[1] + height, p[2]], 0, 0],
      ];
      if (flip) corners.reverse();
      const nx = (flip ? -1 : 1) * Math.sin(rot);
      const nz = (flip ? -1 : 1) * Math.cos(rot);
      const ids = corners.map(([v, u, w]) => net.vertex(v[0], v[1], v[2], nx, 0, nz, u, w));
      net.quad(ids[0], ids[1], ids[2], ids[3]);
    }
    collision.addSegment(p[0], p[2], q[0], q[2], Math.max(p[1], q[1]) + height);
  }
}

function addField(kit: GroundsKit, net: MeshBuilder, spec: FieldSpec): number[] {
  const { mb, lamps, hf, collision } = kit;
  const { c, l, w, halfLength, halfWidth } = spec.court;
  const heads: number[] = [];
  const at = (along: number, across: number): Point => [c[0] + l[0] * along + w[0] * across, c[1] + l[1] * along + w[1] * across];
  const ground = (along: number, across: number, lift: number): number[] => {
    const [x, z] = at(along, across);
    return [x, hf.heightAt(x, z) + lift, z];
  };
  const rot = Math.atan2(-l[1], l[0]);

  // コートの白線 (外周と中央)
  setHex(mb, 0xdad8cc);
  const line = (a0: number, c0: number, a1: number, c1: number): void => {
    const horizontal = Math.abs(a1 - a0) > Math.abs(c1 - c0);
    const t = 0.05;
    mb.quadPoints(
      ground(a0 - (horizontal ? 0 : t), c0 - (horizontal ? t : 0), 0.03),
      ground(a0 + (horizontal ? 0 : t), c0 + (horizontal ? t : 0), 0.03),
      ground(a1 + (horizontal ? 0 : t), c1 + (horizontal ? t : 0), 0.03),
      ground(a1 - (horizontal ? 0 : t), c1 - (horizontal ? t : 0), 0.03),
    );
  };
  for (const side of [-1, 1]) {
    for (let s = -halfLength; s < halfLength - 0.01; s += 3.52) line(s, halfWidth * side, s + 3.52, halfWidth * side);
    for (let s = -halfWidth; s < halfWidth - 0.01; s += 3.03) line(halfLength * side, s, halfLength * side, s + 3.03);
  }
  for (let s = -halfWidth; s < halfWidth - 0.01; s += 3.03) line(0, s, 0, s + 3.03);

  // ゴール (白い枠)
  for (const side of [-1, 1]) {
    const [gx, gz] = at((halfLength - 0.2) * side, 0);
    const gy = hf.heightAt(gx, gz);
    setHex(mb, 0xeeeeea);
    for (const across of [-1.5, 1.5]) {
      const [px, pz] = at((halfLength - 0.2) * side, across);
      mb.box(px, gy, pz, 0.08, 2.0, 0.08, rot);
      const [bx, bz] = at((halfLength + 0.9) * side, across);
      mb.box(bx, gy, bz, 0.05, 1.0, 0.05, rot);
      mb.box((px + bx) / 2, gy + 0.02, (pz + bz) / 2, 1.1, 0.05, 0.05, rot);
      collision.addCircle(px, pz, 0.07, gy + 2);
    }
    mb.box(gx, gy + 2.0, gz, 0.08, 0.08, 3.08, rot);
  }

  // 防球フェンス: 南南西の端、東南東の長辺、北北東のゴール裏
  const end = halfLength + 2.5;
  const flank = halfWidth + 3;
  addNetFence(kit, net, at(end, -halfWidth - 1.5), at(end, flank), 3.2, 2.5, 0.13, 0.07);
  addNetFence(kit, net, at(end, flank), at(-12, flank), 2.6, 2.5, 0.13, 0.07);
  addNetFence(kit, net, at(-end, -5), at(-end, 5), 3.2, 2.5, 0.13, 0.07);

  // 照明: コートのまわりの細い柱に、投光器が 2 灯
  for (const [along, across] of [
    [-12, flank + 0.4],
    [2.2, flank + 0.4],
    [16, flank + 0.4],
    [-13, -halfWidth - 2.6],
    [13, -halfWidth - 2.6],
  ]) {
    const [x, z] = at(along, across);
    const y = hf.heightAt(x, z);
    const height = 8.5;
    setHex(mb, 0xa9aeb0);
    mb.cylinder(x, y - 0.3, z, 0.09, 0.06, height + 0.3, 8, true);
    const toward = across > 0 ? -1 : 1;
    mb.box(x, y + height - 0.05, z, 0.06, 0.06, 1.1, rot);
    for (const side of [-0.42, 0.42]) {
      const [hx, hz] = [x + l[0] * side + w[0] * 0.18 * toward, z + l[1] * side + w[1] * 0.18 * toward];
      setHex(mb, 0x6f7477);
      mb.box(hx, y + height - 0.32, hz, 0.34, 0.26, 0.2, rot);
      lamps.color(1, 1, 1, 1);
      lamps.box(hx + w[0] * 0.11 * toward, y + height - 0.3, hz + w[1] * 0.11 * toward, 0.28, 0.2, 0.02, rot, true, true);
    }
    heads.push(x + w[0] * 0.4 * toward, y + height - 0.4, z + w[1] * 0.4 * toward);
    collision.addCircle(x, z, 0.1, y + height);
  }

  // 国道側の高いネット
  for (const [a, b] of spec.nets) addNetFence(kit, net, a, b, 8.5, 8, 0.46, 0.11);

  // 用具の小屋
  const [ux, uz] = spec.hut;
  const uy = hf.heightAt(ux, uz);
  const hutRot = Math.atan2(0.831, 0.556);
  setHex(mb, 0xe4e3dd);
  mb.box(ux, uy - 0.3, uz, 2.6, 2.6, 2.2, hutRot);
  setHex(mb, 0x9da2a4);
  mb.box(ux, uy + 2.3, uz, 2.8, 0.1, 2.4, hutRot, true, true);
  collision.addCircle(ux, uz, 1.5, uy + 2.4);
  return heads;
}

// ---------------------------------------------------------------- G 地区の中庭

function addYard(kit: GroundsKit, spec: YardSpec): void {
  const { mb, hf, collision } = kit;
  // 駐車枠: オレンジの線で囲み、中央で 2 台ぶんに分ける
  setHex(mb, 0xd98a2b);
  const stripe = (a: Point, b: Point): void => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = (-(b[1] - a[1]) / len) * 0.06;
    const nz = ((b[0] - a[0]) / len) * 0.06;
    const p = (q: Point, s: number): number[] => [q[0] + nx * s, hf.heightAt(q[0], q[1]) + 0.03, q[1] + nz * s];
    doubleQuad(mb, p(a, -1), p(b, -1), p(b, 1), p(a, 1));
  };
  for (const bay of spec.bays) {
    for (let i = 0; i < 4; i++) stripe(bay[i], bay[(i + 1) % 4]);
    const mid = (p: Point, q: Point): Point => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    stripe(mid(bay[0], bay[3]), mid(bay[1], bay[2]));
  }
  for (const car of spec.cars) kit.car(car.x, car.z, car.dx, car.dz, car.color, car.tall);

  // 中央の芝: 石のモニュメントと、低い刈り込み
  const [mx, mz] = spec.monument;
  const my = hf.heightAt(mx, mz);
  const rand = mulberry32(4411);
  let y = my - 0.2;
  for (const [size, height, color] of [
    [1.25, 1.3, 0x6e695f],
    [1.05, 1.2, 0x79746a],
    [0.85, 1.05, 0x676258],
  ]) {
    setHex(mb, color);
    mb.box(mx + (rand() - 0.5) * 0.25, y, mz + (rand() - 0.5) * 0.25, size, height, size * 0.8, rand() * Math.PI);
    y += height;
  }
  collision.addCircle(mx, mz, 0.85, my + 3.2);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.4;
    const r = 2.1 + rand() * 0.9;
    const x = mx + Math.cos(a) * r;
    const z = mz + Math.sin(a) * r * 0.75;
    const gy = hf.heightAt(x, z);
    const size = 0.55 + rand() * 0.3;
    setHex(mb, 0x3f6a30, 0.9 + rand() * 0.25);
    mb.cylinder(x, gy - 0.05, z, size, size * 1.15, 0.4, 9);
    mb.cylinder(x, gy + 0.35, z, size * 1.15, size * 0.5, 0.35, 9, true);
  }
}

/** 防球ネットの網目 (緑の格子。すき間は透明) */
function netMaterial(): Material3D {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.strokeStyle = '#3f8a5e';
    ctx.lineWidth = 2.2;
    for (let i = 0; i <= 8; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 16, 0);
      ctx.lineTo(i * 16, 128);
      ctx.moveTo(0, i * 16);
      ctx.lineTo(128, i * 16);
      ctx.stroke();
    }
  }
  const texture = new Texture({
    source: new CanvasSource({
      resource: canvas,
      autoGenerateMipmaps: true,
      scaleMode: 'linear',
      mipmapFilter: 'linear',
      addressMode: 'repeat',
      maxAnisotropy: 8,
    }),
  });
  return new Material3D({
    baseColor: 0xffffff,
    baseColorTexture: texture,
    alphaMode: 'mask',
    alphaCutoff: 0.2,
    roughness: 0.8,
    metallic: 0,
  });
}

/** 造作を作る。戻り値は追加のメッシュと、夜に灯る照明の位置 [x, y, z, ...] */
export function addGrounds(kit: GroundsKit, grounds: Grounds): { meshes: Mesh3D[]; lampHeads: number[] } {
  const net = new MeshBuilder({ uvs: true });
  const lampHeads: number[] = [];
  if (grounds.yard) addYard(kit, grounds.yard);
  if (grounds.field) lampHeads.push(...addField(kit, net, grounds.field));
  if (grounds.hall) addHallTerrace(kit, grounds.hall);
  const meshes: Mesh3D[] = [];
  const geometry = net.build();
  if (geometry) meshes.push(new Mesh3D({ label: 'ball-nets', geometry, material: netMaterial(), castShadow: false }));
  return { meshes, lampHeads };
}
