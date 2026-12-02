import { addGatePaths, campusGates, type CampusGate } from './campusGates';
import { prepareGrounds, prepareHallTerrace, type Grounds } from './campusGrounds';
import { prepareLabBlocks, type LabBlocks } from './labBlocks';
import { prepareOverpass, type OverpassSite } from './overpassSite';
import { okabeBeds, okabeHedge } from './gateApproach';
import type { Heightfield } from './heightfield';
import { pointInPolygon } from './heightfield';
import { prepareRoute } from './routePlanting';
import { addSideStairs, type RetainingWall } from './sideStairs';
import { plantWalk } from './suzukakeWalk';
import { addJ23Approach } from './j23Approach';
import type { CampusJson, RoadData } from './types';

/**
 * 地図データ (OpenStreetMap / PLATEAU) には載っていないが、大学のバリアフリーマップや写真で
 * 確認できる通路を補う。
 *
 *   - H1 棟と H2 棟をつなぐ 3 階のブリッジ。下は入口から続くメインストリートが通り抜ける
 *   - J2・J3 棟わきの坂 → 加藤山をくぐる歩行者トンネル → 階段 → G2 棟 1 階の通り抜け
 *   - G4 棟をくぐる構内道路 (OSM では建物の下のトンネルとして登録されている)
 *   - すずかけホール (H1・H2 棟) 前のウッドデッキの広場
 *
 * 位置は、建物の外形・道路の端点・標高から読み取って決めている。
 */

/** 建物の下を通り抜けられる部分 */
export interface PassageSpec {
  /** 対象の建物名 */
  building: RegExp;
  /** 通り抜けの平面形 (凸多角形) [x, z, ...] */
  zone: number[];
  /** 地盤面から、上に載る階の床下までの高さ */
  clear: number;
}

/** 箱形の歩行者トンネル */
export interface TunnelSpec {
  ax: number;
  az: number;
  ay: number;
  bx: number;
  bz: number;
  by: number;
  /** 内のりの幅の半分 */
  halfWidth: number;
  /** 内のりの高さ */
  height: number;
}

/** 階段 (a が上、b が下) */
export interface StairSpec {
  ax: number;
  az: number;
  ay: number;
  bx: number;
  bz: number;
  by: number;
  width: number;
  steps: number;
  /** 上下の踊り場 (コンクリートの床) の長さ */
  landing: number;
  handrails?: boolean | 'sides';
  treadColor?: number;
  stoneSlabs?: boolean;
  /** 建物外壁に架かる鉄骨階段。階下の地形を残す。 */
  elevated?: boolean;
  /** 下り方向の右側に、S6棟のコンクリートの側壁がある。 */
  concreteSide?: boolean;
}

/** 地形とは別に歩ける面 (トンネルの床、階段の斜面) */
export interface WalkStrip {
  ax: number;
  az: number;
  ay: number;
  bx: number;
  bz: number;
  by: number;
  halfWidth: number;
}

/** 2 段上がりの板張りの台 (ウッドデッキ) と、まわりの広場の小物 */
export interface WoodDeckSpec {
  /** デッキの外周 (凸多角形) [x, z, ...] */
  ring: number[];
  /** デッキを囲む 1 段目の踏み段の外周 */
  stepRing: number[];
  /** まわりの舗装面の高さ */
  ground: number;
  /** 舗装面からデッキ上面までの高さ */
  height: number;
  /** 板を張る向き (単位ベクトル) */
  dir: [number, number];
  benches: { x: number; z: number; dir: [number, number] }[];
  planters: { x: number; z: number }[];
  /** ルーバー屋根のパーゴラ。w は長手 (dir の向き)、d は奥行き */
  pergola: { x: number; z: number; w: number; d: number; dir: [number, number] };
  /** 広場の木を囲む四角いベンチ */
  treeBench: { x: number; z: number; size: number };
  /** 車止め */
  bollards: { x: number; z: number }[];
}

export interface CampusExtras {
  /** 中庭・グラウンド・ホールのテラスなど、写真から起こした屋外の場所 */
  grounds: Grounds;
  /** R3 高層棟・J1 棟のまわりの外構 */
  labBlocks: LabBlocks;
  /** 国道 246 号の桁橋のたもとと、橋の手前の駐車場 */
  overpass: OverpassSite;
  /** 歩道と一段低い階段との間の擁壁 */
  retainingWalls: RetainingWall[];
  gates: CampusGate[];
  woodDecks: WoodDeckSpec[];
  passages: PassageSpec[];
  tunnels: TunnelSpec[];
  stairs: StairSpec[];
  strips: WalkStrip[];
  /** 木を生やさない帯 (中心線と半径) */
  clearings: { p: number[]; radius: number }[];
}

/** 線分 a → b を中心線とする幅 width の長方形 */
function rectAround(ax: number, az: number, bx: number, bz: number, width: number): number[] {
  const len = Math.hypot(bx - ax, bz - az) || 1;
  const nx = (-(bz - az) / len) * (width / 2);
  const nz = ((bx - ax) / len) * (width / 2);
  return [ax + nx, az + nz, bx + nx, bz + nz, bx - nx, bz - nz, ax - nx, az - nz];
}

const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.6;

// ---- H1–H2 ブリッジ: H1 棟の外形のうち、通りをまたいで H2 棟の壁まで伸びる「腕」の部分
const H1_BRIDGE = [8.1, 41.36, 11.42, 45.47, 25.92, 33.03, 18.03, 32.83];

// ---- G2 棟 1 階の通り抜け: 北西面 (階段側) から南東面 (中庭側) へ、棟の北東寄りを横切る
const G2_IN = { x: 92.98, z: 176.19 };
const G2_AXIS = { x: 0.647, z: 0.763 };
const G2_DEPTH = 17.25;
const G2_FLOOR = 14.42;

// ---- 加藤山のトンネル: J2・J3 棟わきの坂を上りきった所から、G4-A 棟わきの道の端まで
const TUNNEL_W = { x: 48.5, z: 141.6, y: 20.2 };
const TUNNEL_E = { x: 68.0, z: 149.2, y: 20.4 };
const TUNNEL_HALF_WIDTH = 1.3;
const TUNNEL_HEIGHT = 2.6;
/** トンネルを出た所 (G4-A 棟へ回る道と、G2 棟へ下りる階段の分かれ目) */
const JUNCTION = { x: 73.57, z: 153.3, y: 20.4 };

// ---- すずかけホール前の広場とウッドデッキ。
// H1–H2 のブリッジを抜けた先はインターロッキング舗装の広場で、その南側 (加藤山の手前) に
// 2 段上がりの板張りの台がある。範囲は、大学の公開写真 (J2・J3 棟からの俯瞰、バリアフリーマップの
// 経路写真) と航空写真 (地理院タイル) の色から読み取った。
const PLAZA_OUTLINE = [12, 44, 20, 40.2, 30.5, 39.6, 41, 43.5, 42.5, 52, 42.5, 63, 39, 72, 37, 79, 24, 79, 19.5, 71.5, 2, 71.5, 0, 66];
const DECK_RING = [26, 57.5, 40.5, 56, 41.5, 63.5, 36.5, 75.5, 29.5, 77, 26, 71];
const DECK_HEIGHT = 0.3;
const DECK_STEP = 0.42;
/** 板の向き */
const DECK_DIR: [number, number] = [0.35, 0.937];
/** パーゴラを沿わせる、デッキの山側の辺の向き */
const DECK_EAST: [number, number] = [0.132, 0.991];
/** 広場に立つ木 (航空写真で樹冠が見える位置。H1 棟へ回る歩道は避ける)。3 本目を四角いベンチで囲む */
const PLAZA_TREES = [27, 45.5, 9.5, 0, 31.5, 43.5, 8.5, 0, 30, 51.5, 10, 0, 34.5, 48.5, 9, 0];

/** 凸多角形を外側へ d だけ広げる */
function offsetConvex(ring: number[], d: number): number[] {
  const n = ring.length / 2;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += ring[i * 2] * ring[j * 2 + 1] - ring[j * 2] * ring[i * 2 + 1];
  }
  const sign = area > 0 ? 1 : -1;
  // 各辺を外側へずらした直線 (点と向き)
  const lines: number[][] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = ring[j * 2] - ring[i * 2];
    const dz = ring[j * 2 + 1] - ring[i * 2 + 1];
    const len = Math.hypot(dx, dz) || 1;
    lines.push([ring[i * 2] + ((dz * sign) / len) * d, ring[i * 2 + 1] - ((dx * sign) / len) * d, dx / len, dz / len]);
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = lines[(i + n - 1) % n];
    const b = lines[i];
    const det = a[2] * b[3] - a[3] * b[2];
    const t = Math.abs(det) < 1e-6 ? 0 : ((b[0] - a[0]) * b[3] - (b[1] - a[1]) * b[2]) / det;
    out.push(a[0] + a[2] * t, a[1] + a[3] * t);
  }
  return out;
}

function buildWoodDeck(json: CampusJson, hf: Heightfield): WoodDeckSpec {
  // 広場はほぼ平らなので、平均の高さにならして舗装する
  let sum = 0;
  let count = 0;
  for (let x = 0; x <= 44; x += 2) {
    for (let z = 38; z <= 80; z += 2) {
      if (!pointInPolygon(x, z, PLAZA_OUTLINE)) continue;
      sum += hf.heightAt(x, z);
      count++;
    }
  }
  const ground = sum / Math.max(1, count);
  hf.flatten(PLAZA_OUTLINE, ground, 3);
  json.areas.push({ k: 'plaza', r: PLAZA_OUTLINE });
  json.trees.push(...PLAZA_TREES);

  // パーゴラはデッキの山側の辺に沿って置き、その下にベンチ、柱の間にプランターを並べる
  const [ex, ez] = DECK_EAST;
  const pergola = { x: 39.1, z: 60, w: 6.6, d: 2.8, dir: DECK_EAST };
  const along = (du: number, dv: number): { x: number; z: number } => ({
    x: pergola.x + ex * du + ez * dv,
    z: pergola.z + ez * du - ex * dv,
  });
  return {
    ring: DECK_RING,
    stepRing: offsetConvex(DECK_RING, DECK_STEP),
    ground,
    height: DECK_HEIGHT,
    dir: DECK_DIR,
    pergola,
    benches: [
      { ...along(-1.7, -0.3), dir: DECK_EAST },
      { ...along(1.7, -0.3), dir: DECK_EAST },
      { x: 31, z: 63.5, dir: DECK_DIR },
      { x: 33, z: 71, dir: [DECK_DIR[1], -DECK_DIR[0]] },
    ],
    planters: [along(-2.7, 0.95), along(0, 0.95), along(2.7, 0.95), { x: 28.3, z: 72.8 }],
    treeBench: { x: PLAZA_TREES[8], z: PLAZA_TREES[9], size: 2.5 },
    bollards: [59, 61.4, 63.8, 66.2].map((z) => ({ x: 24.3, z })),
  };
}

/** 岡部野営場脇。広場の輪郭は航空写真、階段の中心線はOSMの steps に合わせる。 */
function addOkabePlaza(json: CampusJson, hf: Heightfield): StairSpec {
  const [ax, az] = [-77.05, -68.62];
  const [bx, bz] = [-73.34, -64.58];
  const width = 14.8;
  const len = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / len;
  const uz = (bz - az) / len;
  const point = (d: number, side: number): [number, number] => [ax + ux * d - uz * side, az + uz * d + ux * side];
  // DEMでは階段がなだらかに均されているので、上は広場、下は車道側の高さを採る。
  const ay = hf.heightAt(-79.15, -70.97);
  const by = hf.heightAt(-69.27, -59.94);
  const steps = Math.round((ay - by) / 0.14);
  const landing = 1.8;
  const half = width / 2;

  // 踊り場まで幅広く舗装し、野営場の生け垣と階段脇の植栽の間に通路を残す。
  json.areas.push({
    k: 'plaza',
    n: '岡部野営場前広場',
    // 階段側だけが舗装内の島。外周側の植え込みは既に広場の外にある。
    h: [okabeBeds[0].flat()],
    noLamps: true,
    r: [
      ...okabeHedge.slice(1),
      [-103.4, -50.3],
      [-96.1, -43.9],
      [-94.4, -45.3],
      [-98.6, -49.8],
      [-97.7, -53.7],
      [-95.3, -59.6],
      [-92, -63.7],
      [-87.5, -67],
      [-84.7, -67.2],
      // 階段と、下の踊り場から車道縁へ抜ける舗装面。
      point(0, half),
      point(11.5, half),
      point(11.5, -half),
      point(0, -half),
      [-73.4, -77.6],
      [-69.5, -84.3],
      [-67.8, -90.2],
      [-68.9, -94.3],
      [-71.3, -96.6],
      [-75.4, -98.2],
      [-83.6, -100.1],
      [-86.9, -103.3],
      [-98, -104.2],
      [-105.7, -104.8],
    ].flat(),
  });
  for (const bed of okabeBeds) json.areas.push({ k: 'scrub', r: bed.flat() });
  const road = json.roads.find((r) => r.k === 'steps' && near(r.p[0], ax) && near(r.p[1], az));
  if (road) road.w = width;

  return { ax, az, bx, bz, ay, by, width, steps, landing, stoneSlabs: true, handrails: false };
}

/** すずかけ門の経路写真3。駅前広場に接するOSMの2本のstepsのうち、広場側の直線区間。 */
function stationFlights(json: CampusJson, hf: Heightfield): StairSpec[] {
  const stairs: StairSpec[] = [];
  for (const [x, z, width, color] of [
    [-206.55, -254.43, 2.55, 0x64625e],
    [-209.94, -251.29, 2, 0x938a79],
  ]) {
    const road = json.roads.find((r) => r.k === 'steps' && near(r.p[r.p.length - 2], x) && near(r.p[r.p.length - 1], z));
    if (!road) continue;
    const [ax, az, bx, bz] = road.p.slice(-4);
    const len = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / len;
    const dz = (bz - az) / len;
    // 平滑化されたDEMの段差の両側、上の歩道と駅前広場から標高を拾う。
    const ay = hf.heightAt(ax - 1.2 * dx, az - 1.2 * dz);
    const by = hf.heightAt(bx + 1.4 * dx, bz + 1.4 * dz);
    stairs.push({
      ax,
      az,
      ay,
      bx,
      bz,
      by,
      width,
      steps: Math.max(1, Math.round((ay - by) / 0.145)),
      landing: 1.6,
      handrails: 'sides',
      treadColor: color,
    });
  }
  return stairs;
}

// G1南西の妻面から西の構内道路へ上る直線。空中写真で両端を、DEMで約13mの高低差を照合。
function g1BackStairs(json: CampusJson, hf: Heightfield): StairSpec[] {
  if (!json.buildings.some((b) => b.n === 'G1高層棟')) return [];
  const topX = -76.8,
    footX = -39.9,
    topZ = 123.25,
    footZ = 124.0;
  const topY = hf.heightAt(topX - 1, topZ),
    footY = hf.heightAt(footX + 1, footZ);
  const landing = 0.8,
    flights = 4,
    span = footX - topX;
  const run = (span - 2 * landing * (flights - 1)) / flights;
  const at = (x: number) => topZ + ((x - topX) * (footZ - topZ)) / span;
  const stairs: StairSpec[] = [];
  for (let i = 0; i < flights; i++) {
    const ax = topX + i * (run + 2 * landing),
      bx = ax + run;
    const ay = topY + ((footY - topY) * i) / flights,
      by = topY + ((footY - topY) * (i + 1)) / flights;
    stairs.push({
      ax,
      az: at(ax),
      bx,
      bz: at(bx),
      ay,
      by,
      width: 2.75,
      landing,
      steps: Math.round((ay - by) / 0.155),
      handrails: 'sides',
      treadColor: 0xaaa69a,
    });
  }
  json.roads.push(
    { k: 'steps', n: 'G1棟裏階段', c: 1, w: 2.75, p: [topX, topZ, footX, footZ] },
    { k: 'footway', c: 1, w: 2.6, noLamps: true, p: [-86.2, 124, topX, topZ] },
    { k: 'footway', c: 1, w: 2.6, noLamps: true, p: [footX, footZ, -32.9, 130.2, -24.5, 132, -16.84, 129.73] },
  );
  return stairs;
}

function shapeStairFlights(stairs: StairSpec[], hf: Heightfield, strips: WalkStrip[]): void {
  for (const st of stairs) {
    const { ax, az, ay, bx, bz, by, width, steps, landing } = st;
    const len = Math.hypot(bx - ax, bz - az);
    const half = width / 2;
    const point = (d: number): [number, number] => [ax + ((bx - ax) * d) / len, az + ((bz - az) * d) / len];
    // 踏面の下だけ地形を下げ、歩行面も描画する各段と同じ高さにする。
    const strip = (from: number, to: number, y: number): void => {
      const [x0, z0] = point(from);
      const [x1, z1] = point(to);
      strips.push({ ax: x0, az: z0, bx: x1, bz: z1, ay: y, by: y, halfWidth: half });
    };
    // 踊り場の前後は、左右の端も含めて元の地面へなじませる。
    if (!st.elevated) hf.flatten(rectAround(...point(-landing - 1), ax, az, width + 1), ay - 0.035, 2);
    hf.flatten(rectAround(bx, bz, ...point(len + landing + 1), width + 1), by - 0.035, 2);
    strip(-landing, 0, ay);
    for (let i = 0; i < steps; i++) strip((len * i) / steps, (len * (i + 1)) / steps, ay + ((by - ay) * (i + 1)) / steps);
    strip(len, len + landing, by);
  }
  // 隣の踊り場を均したときに踏面が埋まらないよう、すべての踊り場を作ってから掘り込む。
  for (const st of stairs) {
    if (st.elevated) continue;
    const len = Math.hypot(st.bx - st.ax, st.bz - st.az);
    const overhang = 0.6 / len;
    const dx = (st.bx - st.ax) * overhang;
    const dz = (st.bz - st.az) * overhang;
    const dy = (st.ay - st.by) * overhang;
    hf.shapeCorridor({
      ax: st.ax - dx,
      az: st.az - dz,
      bx: st.bx + dx,
      bz: st.bz + dz,
      ay: st.ay + dy - 0.43,
      by: st.by - dy - 0.43,
      halfWidth: st.width / 2 + 0.9,
      feather: 1.3,
      flatEnds: true,
      mode: 'lower',
    });
  }
}

export function applyCampusExtras(json: CampusJson, hf: Heightfield): CampusExtras {
  // R3本棟は2つの外形に分かれる。低層棟のLOD1底面は高層棟との接続部の低い地盤にあり、
  // そのままでは道路側で外壁が埋まる。棟高は維持し、1階を搬入口前の地盤に合わせる。
  const lowWing = json.buildings.find((b) => b.c && b.n === 'R3本棟' && pointInPolygon(-60, 6, b.r));
  if (lowWing) {
    const height = lowWing.t - lowWing.b;
    lowWing.b = hf.heightAt(-86, -12);
    lowWing.t = lowWing.b + height;
    lowWing.n = 'R3低層棟';
    lowWing.lv = 1;
    // 搬入車が引き戸へ回り込む舗装と、道路に面した長辺の作業帯。
    json.areas.push({
      k: 'asphalt',
      r: [-77.3, -17.4, -88.08, -8.9, -43.96, 43.51, -47.2, 46.2, -93.9, -9.3, -79.9, -20.5],
    });
    // 写真の玄関1と低層棟1階が面する中庭。建物際で標高メッシュが地下階へ落ち込む。
    const court = [
      -79.1, -22.8, -70.5, -26.3, -64, -17.5, -44.88, 4.47, -34.72, -4.68, -13.8, 17.9, -19.22, 19.58, -33.41, 31.32, -75.42, -18.95,
    ];
    hf.flatten(court, lowWing.b, 5);
    json.areas.push({ k: 'asphalt', r: court });
  }

  const shopPorch = json.buildings.find((b) => b.n === 'H2棟' && b.lv === 2);
  if (shopPorch) {
    hf.flatten(shopPorch.r, shopPorch.b + 0.08, 1.8);
    json.areas.push({ k: 'plaza', r: offsetConvex(shopPorch.r, 0.8), noLamps: true });
  }
  // 玄関1・2は車道脇の舗装から段差なく近づける。柱廊の下まで敷石を続ける。
  if (json.buildings.some((b) => b.n === 'G1高層棟')) {
    json.areas.push({ k: 'plaza', noLamps: true, r: [-8.7, 90.5, 2, 81.4, -1.2, 77.4, -12.1, 86.5] });
    json.areas.push({ k: 'plaza', noLamps: true, r: [-1.8, 102.8, 10.1, 92.9, 14.2, 97.7, 2.1, 108] });
  }

  const along = (d: number): [number, number] => [JUNCTION.x + G2_AXIS.x * d, JUNCTION.z + G2_AXIS.z * d];
  const [topX, topZ] = along(9); // 階段の上端
  const [bottomX, bottomZ] = along(25); // 階段の下端
  const outX = G2_IN.x + G2_AXIS.x * G2_DEPTH;
  const outZ = G2_IN.z + G2_AXIS.z * G2_DEPTH;
  const stairTopY = 20.2;

  const gates = campusGates(json);
  const gateClearings = addGatePaths(json, gates);
  const j23Clearings = addJ23Approach(json, hf, TUNNEL_W);

  // ---- 道路データに通路を足す (地面の舗装・地図・街灯に反映される)
  const add = (k: string, w: number, p: number[], extra: Partial<RoadData> = {}): void => {
    json.roads.push({ k, w, p, c: 1, ...extra });
  };
  add('footway', 2.4, [TUNNEL_W.x, TUNNEL_W.z, TUNNEL_E.x, TUNNEL_E.z], { tn: 1, n: '歩行者トンネル' });
  add('footway', 2.6, [TUNNEL_E.x, TUNNEL_E.z, JUNCTION.x, JUNCTION.z]);
  add('footway', 3.6, [JUNCTION.x, JUNCTION.z, topX, topZ]);
  add('steps', 3.6, [topX, topZ, bottomX, bottomZ]);
  add('footway', 5, [bottomX, bottomZ, G2_IN.x, G2_IN.z, outX, outZ, 114.04, 191.2]);

  // G4 棟の下を抜ける道は、トンネルではなく地上の道として扱う
  for (const r of json.roads) {
    if (r.tn && r.k === 'service' && near(r.p[0], 118.53) && near(r.p[1], 182.36)) delete r.tn;
  }

  // ---- 地形を整える (トンネルの掘り込みは、ほかの整形が済んでから最後に行う)
  hf.shapeCorridor({
    ax: TUNNEL_E.x,
    az: TUNNEL_E.z,
    ay: TUNNEL_E.y,
    bx: JUNCTION.x,
    bz: JUNCTION.z,
    by: JUNCTION.y,
    halfWidth: 1.6,
    feather: 2.5,
    mode: 'set',
  });
  hf.shapeCorridor({
    ax: JUNCTION.x,
    az: JUNCTION.z,
    ay: JUNCTION.y,
    bx: topX,
    bz: topZ,
    by: stairTopY,
    halfWidth: 2.2,
    feather: 2.5,
    mode: 'set',
  });
  // 階段の下の地面は、踏面より少し下に沈めておく (上下の踊り場とは垂直に切り替える)
  hf.shapeCorridor({
    ax: topX,
    az: topZ,
    ay: stairTopY - 0.45,
    bx: bottomX,
    bz: bottomZ,
    by: G2_FLOOR - 0.45,
    halfWidth: 2.3,
    feather: 3,
    mode: 'set',
    flatEnds: true,
  });
  hf.shapeCorridor({
    ax: bottomX,
    az: bottomZ,
    ay: G2_FLOOR,
    bx: G2_IN.x,
    bz: G2_IN.z,
    by: G2_FLOOR,
    halfWidth: 2.8,
    feather: 2.5,
    mode: 'set',
    flatEnds: true,
  });
  const g2Zone = rectAround(G2_IN.x - G2_AXIS.x, G2_IN.z - G2_AXIS.z, outX + G2_AXIS.x, outZ + G2_AXIS.z, 7.5);
  // 床は壁の外側 (建物の下で見えない部分) まで広めに平らにして、壁ぎわが沈まないようにする
  hf.flatten(rectAround(G2_IN.x - G2_AXIS.x * 2, G2_IN.z - G2_AXIS.z * 2, outX + G2_AXIS.x * 2, outZ + G2_AXIS.z * 2, 14), G2_FLOOR, 2);
  const g4Zone = rectAround(117.6, 183.2, 132.1, 170.5, 6.8);
  // 通り抜けの床は、壁から壁まで舗装する
  json.areas.push({ k: 'plaza', r: g2Zone }, { k: 'plaza', r: g4Zone });

  const strips: WalkStrip[] = [];
  const stationStairs = stationFlights(json, hf);
  const backStairs = g1BackStairs(json, hf);
  const exteriorStairs = [addOkabePlaza(json, hf), ...stationStairs, ...backStairs];
  const annex = json.buildings.find((b) => b.n === 'R2-D棟');
  if (annex) {
    // 公式の2階平面図と玄関2の写真。R2-A棟側の長辺に沿って登る。
    const ax = -41.01,
      az = -65.0,
      bx = -46.13,
      bz = -60.69;
    exteriorStairs.push({
      ax,
      az,
      ay: annex.b + (annex.t - annex.b) / 2,
      bx,
      bz,
      by: hf.heightAt(bx, bz) + 0.035,
      width: 1.38,
      steps: 22,
      landing: 1.32,
      handrails: 'sides',
      treadColor: 0x919799,
      elevated: true,
    });
  }
  const s6 = json.buildings.find((b) => b.n === 'S6棟');
  if (s6) {
    // 公式2階平面図の東側の外階段。南端の踊り場で右折して玄関に入る。
    exteriorStairs.push({
      ax: 194.38,
      az: 17.1,
      ay: (s6.b + s6.t) / 2,
      bx: 194.96,
      bz: 9.74,
      by: hf.heightAt(194.96, 9.74) + 0.035,
      width: 1.74,
      steps: 23,
      landing: 1.48,
      handrails: 'sides',
      treadColor: 0xaba89d,
      elevated: true,
      concreteSide: true,
    });
  }
  // G 地区の中庭とグラウンド (グラウンドから駐車場へ下りる階段を含む)
  const grounds = prepareGrounds(json, hf);
  exteriorStairs.push(...grounds.stairs);
  // 国道 246 号の桁橋: たもとの路面を道路の高さにそろえ、橋の手前を駐車場にする
  const overpass = prepareOverpass(json, hf);
  // R3 高層棟・J1 棟のまわり (H2 棟わきの階段の上端は、ここでならした小道の高さに合わせる)
  const labBlocks = prepareLabBlocks(json, hf);
  exteriorStairs.push(...labBlocks.stairs);
  grounds.platforms.push(...labBlocks.slabs);
  // 建物わきの階段 (H2 棟・G5 棟)
  const side = addSideStairs(json, hf);
  exteriorStairs.push(...side.stairs);
  shapeStairFlights(exteriorStairs, hf, strips);
  side.restoreRoads(hf);
  const woodDeck = buildWoodDeck(json, hf);
  // ホールのテラスと、広場の東の縁の段々 (広場をならしたあとに形を作る)
  prepareHallTerrace(json, hf, woodDeck.ground, grounds);
  plantWalk(json);
  prepareRoute(json, hf);

  const ceilingTop = Math.max(TUNNEL_W.y, TUNNEL_E.y) + TUNNEL_HEIGHT + 0.35;
  hf.shapeCorridor({
    ax: TUNNEL_W.x,
    az: TUNNEL_W.z,
    ay: TUNNEL_W.y - 0.7,
    bx: TUNNEL_E.x,
    bz: TUNNEL_E.z,
    by: TUNNEL_E.y - 0.7,
    halfWidth: 4.4,
    feather: 2,
    mode: 'lower',
    cap: true,
    capMin: ceilingTop + 0.12,
    capMinHalfWidth: 3,
  });

  // ---- 歩ける面: トンネルの床 (坑口の前後に少し張り出す) と階段
  const tl = Math.hypot(TUNNEL_E.x - TUNNEL_W.x, TUNNEL_E.z - TUNNEL_W.z);
  const tx = (TUNNEL_E.x - TUNNEL_W.x) / tl;
  const tz = (TUNNEL_E.z - TUNNEL_W.z) / tl;
  const apron = 2.4;
  const LANDING = 2.2;
  const landTop = along(9 - LANDING);
  const landBottom = along(25 + LANDING);
  strips.push(
    {
      ax: TUNNEL_W.x - tx * apron,
      az: TUNNEL_W.z - tz * apron,
      ay: TUNNEL_W.y,
      bx: TUNNEL_E.x + tx * apron,
      bz: TUNNEL_E.z + tz * apron,
      by: TUNNEL_E.y,
      halfWidth: TUNNEL_HALF_WIDTH,
    },
    { ax: topX, az: topZ, ay: stairTopY, bx: bottomX, bz: bottomZ, by: G2_FLOOR, halfWidth: 1.8 },
    // 階段の上下の踊り場
    { ax: landTop[0], az: landTop[1], ay: stairTopY, bx: topX, bz: topZ, by: stairTopY, halfWidth: 1.8 },
    { ax: bottomX, az: bottomZ, ay: G2_FLOOR, bx: landBottom[0], bz: landBottom[1], by: G2_FLOOR, halfWidth: 1.8 },
  );

  return {
    gates,
    woodDecks: [woodDeck],
    passages: [
      { building: /^H1/, zone: H1_BRIDGE, clear: 8.6 },
      { building: /^G2/, zone: g2Zone, clear: 4.0 },
      { building: /^G4棟/, zone: g4Zone, clear: 4.6 },
    ],
    tunnels: [
      {
        ax: TUNNEL_W.x,
        az: TUNNEL_W.z,
        ay: TUNNEL_W.y,
        bx: TUNNEL_E.x,
        bz: TUNNEL_E.z,
        by: TUNNEL_E.y,
        halfWidth: TUNNEL_HALF_WIDTH,
        height: TUNNEL_HEIGHT,
      },
    ],
    stairs: [
      ...exteriorStairs,
      { ax: topX, az: topZ, ay: stairTopY, bx: bottomX, bz: bottomZ, by: G2_FLOOR, width: 3.6, steps: 36, landing: LANDING },
    ],
    strips,
    retainingWalls: side.walls,
    grounds,
    labBlocks,
    overpass,
    clearings: [
      ...side.clearings,
      ...labBlocks.clearings,
      ...grounds.clearings,
      ...j23Clearings,
      ...backStairs.map((s) => ({ p: [s.ax, s.az, s.bx, s.bz], radius: 2.4 })),
      ...gateClearings,
      ...stationStairs.map((s) => ({ p: [s.ax, s.az, s.bx, s.bz], radius: s.width / 2 + 0.65 })),
      { p: [TUNNEL_W.x - tx * 6, TUNNEL_W.z - tz * 6, TUNNEL_W.x, TUNNEL_W.z], radius: 3.2 },
      { p: [TUNNEL_E.x, TUNNEL_E.z, JUNCTION.x, JUNCTION.z, bottomX, bottomZ, G2_IN.x, G2_IN.z], radius: 3.6 },
    ],
  };
}
