import type { MeshBuilder } from './meshBuilder';
import { setHex } from './propKit';
import type { BuildingData, CampusJson } from './types';

/**
 * すずかけホールの丸い棟 (H1 棟) の上部。
 *
 * PLATEAU の LOD1 は外形を一様な高さに立ち上げた円筒だが、実際は 2 階の屋上がテラスで、
 * 3 階はひとまわり小さい円筒になり、その上に軒の出た円錐の金属屋根と 3 段の円盤、頂部に
 * ガラスの四角錐が載る。南西側 (H2 棟へのブリッジの側) は 3 階が外周まで張り出し、その屋上を
 * ルーバーの目隠しで囲って空調機を並べている。形は、俯瞰写真 (R3 棟の側から) と正面写真
 * (池の側から) から読み取った。
 */

/** 円筒の中心と外周の半径 (PLATEAU の外形に円を当てはめたもの) */
const CX = 27.75;
const CZ = 21.25;
const RADIUS = 15.15;
/** 3 階の円筒の半径と、軒先の半径 */
const UPPER_RADIUS = 11.3;
const EAVE_RADIUS = 13.3;
/** 地盤面からテラスの床までの高さ */
const TERRACE = 8.05;
/** H2 棟へのブリッジが外形から突き出る「腕」の先端 (H2 棟側の 2 点) */
const ARM_TIP: [number, number][] = [
  [8.1, 41.36],
  [11.42, 45.47],
];

const rad = (deg: number): number => (deg * Math.PI) / 180;
/** 角度は東を 0°、南を 90° とする (x = cx + r cos θ, z = cz + r sin θ) */
const polar = (r: number, deg: number, y: number): number[] => [CX + r * Math.cos(rad(deg)), y, CZ + r * Math.sin(rad(deg))];

// 南西 (H2 棟へのブリッジの側): 3 階が外周まで張り出す範囲。屋上が設備置き場
const BLOCK: [number, number] = [94, 176];
// 西〜北西: ルーバーの手すりが付くテラス
const BALUSTRADE: [number, number] = [182, 262];

const isMain = (b: BuildingData): boolean => b.n === 'H1棟' && b.r.length / 2 > 20;

/** 建物を作る前に、H1 棟の外形を「2 階までの円筒」「3 階の円筒」「ブリッジ」に分ける */
export function reshapeHall(json: CampusJson): void {
  // H2 棟は金属の屋根を個別に作る
  const shop = json.buildings.find((b) => b.n === 'H2棟' && b.r.length === 8 && b.lv !== 2);
  if (shop) shop.bareRoof = true;
  const main = json.buildings.find(isMain);
  if (!main || main.bareRoof) return;
  const top = main.t;
  const ring: number[] = [];
  const tip: number[][] = [];
  const n = main.r.length / 2;
  let first = -1;
  for (let i = 0; i < n; i++) {
    const x = main.r[i * 2];
    const z = main.r[i * 2 + 1];
    if (ARM_TIP.some(([ax, az]) => Math.hypot(x - ax, z - az) < 0.3)) {
      if (first < 0) first = i;
      tip.push([x, z]);
    } else ring.push(x, z);
  }
  if (tip.length !== 2 || first < 0) return;
  // 腕の付け根: 先端の前後の頂点
  const before = [main.r[((first + n - 1) % n) * 2], main.r[((first + n - 1) % n) * 2 + 1]];
  const after = [main.r[((first + 2) % n) * 2], main.r[((first + 2) % n) * 2 + 1]];
  // ブリッジは 3 階の円筒の中まで延ばして、つなぎ目をふさぐ
  const ax = (before[0] + after[0]) / 2 - (tip[0][0] + tip[1][0]) / 2;
  const az = (before[1] + after[1]) / 2 - (tip[0][1] + tip[1][1]) / 2;
  const al = Math.hypot(ax, az);
  const ex = (ax / al) * 4.2;
  const ez = (az / al) * 4.2;
  const arm: BuildingData = {
    ...main,
    r: [
      before[0] + ex,
      before[1] + ez,
      before[0],
      before[1],
      tip[0][0],
      tip[0][1],
      tip[1][0],
      tip[1][1],
      after[0],
      after[1],
      after[0] + ex,
      after[1] + ez,
    ],
    bareRoof: true,
  };
  delete arm.h;

  const upperRing: number[] = [];
  for (let i = 0; i < 48; i++)
    upperRing.push(CX + UPPER_RADIUS * Math.cos((i / 48) * Math.PI * 2), CZ + UPPER_RADIUS * Math.sin((i / 48) * Math.PI * 2));
  const floor = main.b + TERRACE;
  const upper: BuildingData = { ...main, r: upperRing, b: floor, g: [floor, floor], t: top, bareRoof: true };
  delete upper.h;

  // 元の外形は 2 階までの円筒にする (上端はテラスの手すり壁)
  main.r = ring;
  main.t = main.b + TERRACE + 0.6;
  main.bareRoof = true;
  json.buildings.push(upper, arm);
}

/** 縦の曲面の壁 (外向き。両面) */
function arcWall(mb: MeshBuilder, r: number, a0: number, a1: number, y0: number, y1: number): void {
  const steps = Math.max(1, Math.round(Math.abs(a1 - a0) / 6));
  for (let i = 0; i < steps; i++) {
    const p = a0 + ((a1 - a0) * i) / steps;
    const q = a0 + ((a1 - a0) * (i + 1)) / steps;
    const a = polar(r, p, y0);
    const b = polar(r, q, y0);
    const c = polar(r, q, y1);
    const d = polar(r, p, y1);
    mb.quadPoints(b, a, d, c);
    mb.quadPoints(a, b, c, d);
  }
}

/** 扇形の水平な面 (上向き。under なら下向き) */
function ringFloor(mb: MeshBuilder, r0: number, r1: number, a0: number, a1: number, y: number, under = false): void {
  const steps = Math.max(1, Math.round(Math.abs(a1 - a0) / 6));
  for (let i = 0; i < steps; i++) {
    const p = a0 + ((a1 - a0) * i) / steps;
    const q = a0 + ((a1 - a0) * (i + 1)) / steps;
    const q0 = polar(r0, p, y);
    const q1 = polar(r1, p, y);
    const q2 = polar(r1, q, y);
    const q3 = polar(r0, q, y);
    // 角度が増える向き (東 → 南) に進むとき、内 → 外 → 外 → 内 の順が上向き
    if (under) mb.quadPoints(q0, q1, q2, q3);
    else mb.quadPoints(q3, q2, q1, q0);
  }
}

/** 半径方向の壁 (両面) */
function radialWall(mb: MeshBuilder, deg: number, r0: number, r1: number, y0: number, y1: number): void {
  const a = polar(r0, deg, y0);
  const b = polar(r1, deg, y0);
  const c = polar(r1, deg, y1);
  const d = polar(r0, deg, y1);
  mb.quadPoints(a, b, c, d);
  mb.quadPoints(d, c, b, a);
}

/** 円錐台の屋根面。板金の継ぎ目に見えるよう、扇形ごとに明るさを少し変える */
function cone(mb: MeshBuilder, r0: number, y0: number, r1: number, y1: number, color: number, segments = 72): void {
  const slope = (r0 - r1) / Math.max(0.01, y1 - y0);
  const nl = Math.hypot(1, slope);
  for (let i = 0; i < segments; i++) {
    const p = (i / segments) * 360;
    const q = ((i + 1) / segments) * 360;
    setHex(mb, color, i % 2 ? 0.96 : 1.03);
    const mid = rad((p + q) / 2);
    const nx = Math.cos(mid) / nl;
    const nz = Math.sin(mid) / nl;
    const ny = slope / nl;
    const a = polar(r0, p, y0);
    const b = polar(r0, q, y0);
    const c = polar(r1, q, y1);
    const d = polar(r1, p, y1);
    const ids = [a, b, c, d].map((v) => mb.vertex(v[0], v[1], v[2], nx, ny, nz));
    mb.quad(ids[3], ids[2], ids[1], ids[0]);
  }
}

/** 横ルーバーの目隠し (曲面)。羽板を 1 枚ずつ並べ、間から奥が透けて見える */
function louvreScreen(mb: MeshBuilder, r: number, a0: number, a1: number, y0: number, y1: number): void {
  const pitch = 0.21;
  for (let y = y0 + 0.06; y < y1 - 0.05; y += pitch) {
    setHex(mb, 0x8d9395);
    arcWall(mb, r, a0, a1, y, y + 0.125);
  }
  // 支柱と上下の枠
  setHex(mb, 0x70777a);
  const posts = Math.max(1, Math.round((Math.abs(a1 - a0) * Math.PI * r) / 180 / 2.1));
  for (let i = 0; i <= posts; i++) {
    const [x, , z] = polar(r - 0.05, a0 + ((a1 - a0) * i) / posts, 0);
    mb.box(x, y0, z, 0.09, y1 - y0, 0.09, -rad(a0 + ((a1 - a0) * i) / posts));
  }
  arcWall(mb, r + 0.01, a0, a1, y1 - 0.07, y1);
  arcWall(mb, r + 0.01, a0, a1, y0, y0 + 0.07);
}

export function addHallRoof(mb: MeshBuilder, json: CampusJson): void {
  const main = json.buildings.find(isMain);
  if (!main || !main.bareRoof) return;
  const upper = json.buildings.find((b) => b.n === 'H1棟' && b.bareRoof && b.r.length === 96);
  if (!upper) return;
  const floor = main.b + TERRACE;
  const eave = upper.t;

  // ---- 円錐の金属屋根。軒は 3 階の壁より外へ出る
  const ROOF = 0xb7bdc0;
  setHex(mb, 0x8e9497);
  arcWall(mb, EAVE_RADIUS, 0, 360, eave - 0.22, eave + 0.04); // 鼻隠し
  setHex(mb, 0x5d6366);
  ringFloor(mb, UPPER_RADIUS - 0.1, EAVE_RADIUS, 0, 360, eave - 0.22, true); // 軒天
  cone(mb, EAVE_RADIUS, eave + 0.04, 8.5, eave + 1.3, ROOF);
  // 3 段の円盤 (立ち上がりは暗いガラリ)
  const tiers: [number, number, number, number][] = [
    // 立ち上がりの半径, 下端, 上端, 上の面が絞られる半径
    [8.3, eave + 1.3, eave + 1.85, 6.5],
    [6.3, eave + 2.2, eave + 2.75, 4.7],
    [4.5, eave + 3.05, eave + 3.6, 1.7],
  ];
  for (const [r, low, high, inner] of tiers) {
    setHex(mb, 0x596064);
    arcWall(mb, r, 0, 360, low, high);
    setHex(mb, 0x8e9497);
    arcWall(mb, r + 0.32, 0, 360, high - 0.1, high + 0.03);
    ringFloor(mb, r - 0.05, r + 0.32, 0, 360, high - 0.1, true);
    cone(mb, r + 0.32, high + 0.03, inner, high + 0.35, ROOF, 48);
  }
  const apex = eave + 3.95;
  setHex(mb, ROOF);
  ringFloor(mb, 0, 1.7, 0, 360, apex);
  // 頂部のガラスの四角錐
  const half = 1.25;
  const tipY = apex + 2.3;
  for (let i = 0; i < 4; i++) {
    const a = 45 + i * 90;
    const p = polar(half * Math.SQRT2, a, apex);
    const q = polar(half * Math.SQRT2, a + 90, apex);
    setHex(mb, i % 2 ? 0x9fc3cf : 0xb5d3dc);
    const nx = Math.cos(rad(a + 45));
    const nz = Math.sin(rad(a + 45));
    const ids = [p, q, [CX, tipY, CZ]].map((v) => mb.vertex(v[0], v[1], v[2], nx * 0.88, 0.48, nz * 0.88));
    mb.tri(ids[2], ids[1], ids[0]);
    mb.tri(ids[0], ids[1], ids[2]);
  }

  // ---- 南側: 外周まで張り出した 3 階と、その屋上の設備置き場
  const yard = eave - 0.55;
  setHex(mb, 0xe7e7e2);
  arcWall(mb, RADIUS, BLOCK[0], BLOCK[1], floor - 0.3, yard + 0.25);
  for (const a of BLOCK) radialWall(mb, a, UPPER_RADIUS - 0.2, RADIUS, floor - 0.3, yard + 0.25);
  setHex(mb, 0x9da2a3);
  ringFloor(mb, UPPER_RADIUS - 0.2, RADIUS, BLOCK[0], BLOCK[1], yard);
  // 張り出しの窓 (テラス寄りに 2 つ)
  for (const a of [BLOCK[1] - 7, BLOCK[1] - 17]) {
    setHex(mb, 0x39444b);
    arcWall(mb, RADIUS + 0.02, a - 2.6, a + 2.6, floor + 1.0, floor + 2.9);
  }
  // 目隠しのルーバーと空調機
  louvreScreen(mb, RADIUS - 0.25, BLOCK[0] + 1, BLOCK[1] - 1, yard + 0.25, yard + 2.55);
  for (const a of [BLOCK[0] + 1, BLOCK[1] - 1]) {
    setHex(mb, 0x8d9395);
    radialWall(mb, a, EAVE_RADIUS + 0.2, RADIUS - 0.25, yard + 0.25, yard + 2.55);
  }
  for (let a = BLOCK[0] + 12; a < BLOCK[1] - 8; a += 13.5) {
    const [x, , z] = polar(13.75, a, 0);
    const rot = -rad(a) + Math.PI / 2;
    setHex(mb, 0xdcdfde);
    mb.box(x, yard, z, 2.0, 1.55, 0.95, rot);
    setHex(mb, 0x4d5558);
    mb.box(x, yard + 1.55, z, 1.7, 0.04, 0.75, rot);
  }

  // ---- 西〜北西のテラス: ルーバーの手すり。その下の 2 階の壁にもルーバーのパネルが並ぶ
  louvreScreen(mb, RADIUS - 0.45, BALUSTRADE[0], BALUSTRADE[1], floor + 0.55, floor + 1.95);
  for (let a = BALUSTRADE[0] + 4; a + 15 < BALUSTRADE[1]; a += 19) {
    louvreScreen(mb, RADIUS + 0.07, a, a + 15, floor - 3.5, floor - 0.55);
  }

  // ---- 北〜東のテラス (池・芝生の側): コンクリートの床と、細い手すり (空撮で確認)
  setHex(mb, 0xbbb9b1);
  ringFloor(mb, UPPER_RADIUS, RADIUS - 0.35, BALUSTRADE[1], 360 + BLOCK[0], floor + 0.02);
  setHex(mb, 0xdfe1df);
  arcWall(mb, RADIUS - 0.3, BALUSTRADE[1], 360 + BLOCK[0], floor + 1.02, floor + 1.08);
  arcWall(mb, RADIUS - 0.3, BALUSTRADE[1], 360 + BLOCK[0], floor + 0.55, floor + 0.58);
  for (let a = BALUSTRADE[1]; a <= 360 + BLOCK[0]; a += 6) {
    const [x, , z] = polar(RADIUS - 0.3, a, 0);
    mb.cylinder(x, floor, z, 0.025, 0.025, 1.05, 6);
  }

  addShopRoof(mb, json);
}

/**
 * H2 棟の屋根: 棟のほぼ全体を覆う、銀色の金属板のゆるい曲面屋根 (空中写真と空撮で確認)。
 * 板の継ぎ目は長辺 (北東–南西) の向きに走る。
 */
function addShopRoof(mb: MeshBuilder, json: CampusJson): void {
  const h2 = json.buildings.find((b) => b.n === 'H2棟' && b.r.length === 8 && b.lv !== 2);
  if (!h2) return;
  const r = h2.r;
  // 長辺 (0 → 1) と短辺 (1 → 2)
  const ex = r[2] - r[0];
  const ez = r[3] - r[1];
  const span = Math.hypot(ex, ez);
  const fx = r[4] - r[2];
  const fz = r[5] - r[3];
  const depth = Math.hypot(fx, fz);
  const inset = 0.35;
  const rise = 1.25;
  const y0 = h2.t + 0.22;
  const at = (u: number, v: number, y: number): number[] => [
    r[0] + (ex * u) / span + (fx * v) / depth,
    y,
    r[1] + (ez * u) / span + (fz * v) / depth,
  ];
  const height = (u: number): number => y0 + rise * (1 - ((2 * u) / span - 1) ** 2);
  const SEGMENTS = 14;
  const RIB = 0.46;
  const ribs = Math.round((depth - inset * 2) / RIB);
  for (let k = 0; k < ribs; k++) {
    const v0 = inset + ((depth - inset * 2) * k) / ribs;
    const v1 = inset + ((depth - inset * 2) * (k + 1)) / ribs;
    setHex(mb, 0xd5d8da, k % 2 ? 0.93 : 1.02);
    for (let i = 0; i < SEGMENTS; i++) {
      const u0 = inset + ((span - inset * 2) * i) / SEGMENTS;
      const u1 = inset + ((span - inset * 2) * (i + 1)) / SEGMENTS;
      const a = at(u0, v0, height(u0));
      const b = at(u1, v0, height(u1));
      const c = at(u1, v1, height(u1));
      const d = at(u0, v1, height(u0));
      mb.quadPoints(a, b, c, d);
      mb.quadPoints(d, c, b, a);
    }
  }
  // 軒先と妻 (曲面の下をふさぐ)
  setHex(mb, 0xb9bcbd);
  for (const v of [inset, depth - inset]) {
    for (let i = 0; i < SEGMENTS; i++) {
      const u0 = inset + ((span - inset * 2) * i) / SEGMENTS;
      const u1 = inset + ((span - inset * 2) * (i + 1)) / SEGMENTS;
      const a = at(u0, v, h2.t - 0.1);
      const b = at(u1, v, h2.t - 0.1);
      mb.quadPoints(a, b, at(u1, v, height(u1)), at(u0, v, height(u0)));
      mb.quadPoints(b, a, at(u0, v, height(u0)), at(u1, v, height(u1)));
    }
  }
  for (const u of [inset, span - inset]) {
    const a = at(u, inset, h2.t - 0.1);
    const b = at(u, depth - inset, h2.t - 0.1);
    mb.quadPoints(a, b, at(u, depth - inset, height(u)), at(u, inset, height(u)));
    mb.quadPoints(b, a, at(u, inset, height(u)), at(u, depth - inset, height(u)));
  }
}
