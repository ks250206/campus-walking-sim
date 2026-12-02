import { BlockFrame, type BlockKit, type FloorSlab } from './blockFrame';
import type { Heightfield } from './heightfield';
import { pointInPolygon } from './heightfield';
import { TWIN_END } from './nameTowers';
import { addRail, addSignQuad, railSpan, setHex } from './propKit';
import { DEEP, IVY, ivyWall, type IvyPoint, type PlantingApi } from './routePlanting';
import type { CampusJson } from './types';

/**
 * R3 高層棟のまわり。大学のアクセシビリティマップの玄関の写真と平面図、Google Earth の立体表示、
 * 研究室の経路動画から読み取って起こす。
 *
 *   - 北東の端: 並木道より 2 層ぶん高い中庭から、塔の根元を回るデッキが出ている。デッキの下は
 *     並木道の高さまで掘り下げてあり、地階の入口がある。デッキの南東の端からテラスへ下り、
 *     テラスからは擁壁に沿った階段で並木道へ下りる
 *   - 中庭 (北西) の面: 玄関 1。白い庇、赤いタイル、「R3」の白い壁。向かいに駐車の列
 *   - 南東の面: 玄関 2 (白いコンクリートのポーチと 5 段の段)。芝の帯の先に敷石の小道
 *   - 南西の端: 玄関 4 (青緑の扉)
 *   - 屋上: 薄緑の防水に太陽光パネル
 *
 * 高さは標高データから、平面の寸法は写真からの読み取りで、1〜2 m のずれはあり得る。
 * 並木道へ下りる階段の形と、地階の入口の扉の位置は推定。
 */

/** 棟の外形の頂点の平均を原点に、長手 (北東) が u、南東が v */
const F = new BlockFrame(-25.67, 35.65, 0.77, -0.638);
const BODY = { u0: -15.4, u1: 15.35, v0: -8.25, v1: 8.5 };
/** 北東・南西の塔の外壁 */
const NE_FACE = 19.4 + TWIN_END;
const SW_FACE = -19.5 - TWIN_END;
/** デッキの外の縁 (u) と、南東の端 (v) */
const DECK_OUT = NE_FACE + 2.4;
const DECK_END = 7.9;
/** 中庭の縁 = 擁壁の折り返し (v) */
const COURT_EDGE = -8.6;
/** 並木道の擁壁の裏と表、車道の縁 (u) */
const WALL_BACK = 22.8;
const WALL_FACE = 25.2;
const ROAD_EDGE = 25.75;
/** テラスを留める壁の面 (u) と、H2 棟の北の角 (v) */
const TERRACE_EDGE = 22.3;
const TERRACE_END = 18.1;
/**
 * 並木道から H2 棟の 2 階の玄関へ上がる階段。H2 棟の北の角の踊り場 (top〜turn) へ、R3 棟の側
 * (bottom) と、H1・H2 棟のブリッジの側 (end) の両方から上がる。u1 は道の側の縁、well は踊り場の奥の壁
 */
const STAIR = { u1: 23.9, top: 16.4, bottom: 11.2, turn: 18.4, end: 24.8, well: 20.8 };
/** テラスの縁の植え込み */
const PLANTER = { u0: 18.6, v1: 16.0 };
/** 南東の小道の中心 (v)、玄関 2 の中心 (u)、J1 棟との間の道の中心 (u) */
const PATH_V = 14.5;
const PORCH_U = 1.3;
const GAP_U = -23.2;
/** 地面に重ねる床は、ちらつかないよう少し浮かせる */
const LIFT = 0.05;
/** 標高メッシュ (2 m 刻み) の段差を隠すために、壁の線から内側へ掘り下げておく幅。格子の対角より少し広い */
const HIDE = 2.9;
/** 中庭の角の床 (擁壁の上) と、テラスの縁の床。掘り下げた地形を覆う */
const COURT_SLAB = { u0: BODY.u1 - 2 * HIDE, v0: COURT_EDGE - 2 * HIDE };
const TERRACE_SLAB = TERRACE_EDGE - 2 * HIDE - 0.3;

const CONCRETE = 0xc9c8c1;
/** 地面の舗装 (terrain.ts) に近い色 */
const ASPHALT = 0x595957;
const PAVING = 0xa9a091;
const WHITE = 0xe1e0da;

export interface R3Site {
  /** 1 階の床 = 中庭の高さ */
  floor: number;
  /** デッキの床 */
  deck: number;
  /** 北東のテラス */
  terrace: number;
  /** 並木道の高さ: 中庭の縁の下、階段の下、H2 棟の角 */
  low: [number, number, number];
  /** 玄関 2 の段の下の地面 */
  porchFoot: number;
  /** 南西の端 (J1 棟との間の道) の地面 */
  gap: number;
  /** 屋上の床 */
  roof: number;
  /** H2 棟の 2 階の玄関前の踊り場 */
  mid: number;
  /** 踊り場へ上がる 2 本の階段 (R3 棟の側、ブリッジの側) */
  stairs: { count: number; tread: number; foot: number }[];
}

/** 地形・道路・区画を整える (階段の地形を作る前に呼ぶ)。歩ける床は slabs に足す */
export function prepareR3(json: CampusJson, hf: Heightfield, slabs: FloorSlab[]): R3Site | null {
  const tower = json.buildings.find((b) => b.c && b.n === 'R3本棟' && b.t - b.b > 18);
  if (!tower) return null;
  const floor = hf.heightAt(...F.at(-2, -14));
  const roof = tower.t - 1.1;
  // 窓の階割りは 1 階の床から始める。斜面の側で見える地階は、窓の無い基礎になる
  tower.g = [Math.min(tower.g[0], tower.b), tower.g[1]];
  tower.b = floor;
  tower.roofColor = 0xb4dbc2;
  const wing = json.buildings.find((b) => b.n === 'R3低層棟');
  if (wing) wing.roofColor = 0x86bd9f;

  const road = (v: number): number => hf.heightAt(...F.at(27.6, v));
  const low: [number, number, number] = [road(COURT_EDGE), road(6), road(TERRACE_END)];
  const hall = json.buildings.find((b) => b.n === 'H2棟' && b.lv !== 2);
  const mid = (hall ? hall.b : low[2]) + 4.05;
  const gap = hf.heightAt(...F.at(GAP_U, 6));
  const terrace = floor - 1.2;
  const deck = floor + LIFT;

  // ---- 南東の面に沿う芝と小道: J1 棟との間の道から北東のテラスへ、ゆるく下る
  {
    const [ax, az] = F.at(-21, 12.4);
    const [bx, bz] = F.at(17, 12.4);
    hf.shapeCorridor({ ax, az, ay: gap, bx, bz, by: terrace, halfWidth: 4.1, feather: 1.6, mode: 'set' });
    hf.flatten(F.ring(13, TERRACE_EDGE - 0.2, 8.4, TERRACE_END + 0.4), terrace, 1.2);
  }
  // ---- 塔の足元: 並木道の高さまで掘り下げる (中庭の縁の壁は垂直)
  {
    // 標高メッシュは 2 m 刻みで、垂直な壁の線では斜めの面が壁の外へはみ出す。壁より内側 (中庭の
    // 角の床の下) まで下げておき、段差は床の下に隠す
    // 棟の中 (塔と、その奥) も同じ高さにしておく。外から見えないが、塔の足元へ斜めの面を出さないため
    hf.flatten(F.ring(BODY.u1 - HIDE, ROAD_EDGE, COURT_EDGE - HIDE, 5), low[0], 0.3);
    // 塔の前は、並木道と同じ勾配で下る
    const [ax, az] = F.at(22.75, COURT_EDGE);
    const [bx, bz] = F.at(22.75, 6);
    hf.shapeCorridor({ ax, az, ay: low[0], bx, bz, by: low[1], halfWidth: 3, feather: 0.8, mode: 'set', flatEnds: true });
  }
  // ---- テラスの壁の外 (芝と、H2 棟の 2 階へ上がる階段の足元) も並木道の高さ
  {
    // ここも壁より内側 (植え込みとテラスの縁の床の下) まで下げて、段差を隠す
    const from = TERRACE_EDGE - HIDE;
    const [ax, az] = F.at((from + 26.4) / 2, 5.6);
    const [bx, bz] = F.at((from + 26.4) / 2, STAIR.end + 2);
    hf.shapeCorridor({ ax, az, ay: low[1], bx, bz, by: road(STAIR.end + 2), halfWidth: (26.4 - from) / 2, feather: 0.4, mode: 'lower' });
  }
  // ---- 南西の端の玄関前
  hf.flatten(F.ring(-21.4, SW_FACE + 0.4, -4.8, -1.6), hf.heightAt(...F.at(GAP_U, -3.2)), 0.8);

  // ---- 道: OSM では車路が棟の南東まで回り込んでいるが、実際は敷石の歩道
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.6;
  const lane = json.roads.find((r) => r.k === 'service' && near(r.p[0], -107.3) && near(r.p[1], -26.7));
  if (lane && lane.p.length === 10) lane.p = [...lane.p.slice(0, 6), ...F.at(GAP_U, 3.5)];
  json.roads.push(
    {
      k: 'footway',
      c: 1,
      w: 4.2,
      sf: 'paving_stones',
      noLamps: true,
      p: F.line([
        [GAP_U, 3.5],
        [GAP_U, 12.4],
      ]),
    },
    {
      k: 'footway',
      c: 1,
      w: 3,
      sf: 'paving_stones',
      n: 'R3棟わきの小道',
      p: F.line([
        [-26.4, 12.2],
        [GAP_U, 12.6],
        [-19, PATH_V],
        [15.5, PATH_V],
      ]),
    },
    {
      k: 'footway',
      c: 1,
      w: 3,
      sf: 'paving_stones',
      noLamps: true,
      p: F.line([
        [PORCH_U, 11.9],
        [PORCH_U, PATH_V],
      ]),
    },
  );

  // ---- 区画
  const court = json.areas.find((a) => a.k === 'asphalt' && a.r.some((x, i) => i % 2 === 0 && near(x, -13.8) && near(a.r[i + 1], 17.9)));
  if (court) {
    // 中庭の舗装は、擁壁の折り返しまで
    const i = court.r.findIndex((x, k) => k % 2 === 0 && near(x, -13.8) && near(court.r[k + 1], 17.9));
    [court.r[i], court.r[i + 1]] = F.at(WALL_BACK, COURT_EDGE - 0.1);
  }
  json.areas.push(
    { k: 'plaza', noLamps: true, r: F.ring(13.5, PLANTER.u0, DECK_END, TERRACE_END) },
    { k: 'plaza', noLamps: true, r: F.ring(15.5, ROAD_EDGE, COURT_EDGE, -3.5) },
    { k: 'plaza', noLamps: true, r: F.ring(TERRACE_EDGE, ROAD_EDGE, STAIR.bottom - 1.9, STAIR.bottom + 0.2) },
    { k: 'plaza', noLamps: true, r: F.ring(22.6, ROAD_EDGE, STAIR.end - 0.2, STAIR.end + 1.9) },
    { k: 'grass', r: F.ring(-19.5, 13.5, BODY.v1, 13) },
    { k: 'grass', r: F.ring(NE_FACE, ROAD_EDGE, -3.5, STAIR.bottom - 1.9) },
    { k: 'grass', r: F.ring(STAIR.u1 + 0.2, ROAD_EDGE, STAIR.bottom + 0.2, STAIR.end - 0.2) },
    { k: 'asphalt', noLamps: true, r: F.ring(-21.3, SW_FACE, -4.7, -1.7) },
  );
  const zones = [
    F.ring(-27, ROAD_EDGE + 0.5, 6.5, TERRACE_END + 1),
    F.ring(22.4, ROAD_EDGE + 0.5, TERRACE_END, STAIR.end + 2.5),
    F.ring(14, ROAD_EDGE + 0.5, -12, 8),
    F.ring(-27.5, SW_FACE + 1, -8, 9),
  ];
  const kept: number[] = [];
  for (let t = 0; t < json.trees.length; t += 4) {
    if (!zones.some((zone) => pointInPolygon(json.trees[t], json.trees[t + 1], zone))) kept.push(...json.trees.slice(t, t + 4));
  }
  json.trees = kept;

  // ---- 歩ける床
  const porchFoot = hf.heightAt(...F.at(PORCH_U, 12.3));
  // 踊り場へ上がる 2 本の階段: 段数は高低差から決める
  const flight = (foot: number, run: number): { count: number; tread: number; foot: number } => {
    const count = Math.max(6, Math.round((mid - foot) / 0.165));
    return { count, tread: run / (count - 1), foot };
  };
  const stairs = [
    flight(hf.heightAt(...F.at(23.1, STAIR.bottom - 0.6)), STAIR.top - STAIR.bottom),
    flight(hf.heightAt(...F.at(23.2, STAIR.end + 0.6)), STAIR.end - STAIR.turn),
  ];
  slabs.push(
    // 中庭の角 (擁壁の上) と、塔の根元を回るデッキ
    { ring: F.ring(COURT_SLAB.u0, WALL_BACK, COURT_SLAB.v0, COURT_EDGE), y: deck },
    { ring: F.ring(TERRACE_SLAB, PLANTER.u0, DECK_END, TERRACE_END), y: terrace + LIFT },
    { ring: F.ring(NE_FACE, DECK_OUT, COURT_EDGE, DECK_END), y: deck },
    { ring: F.ring(BODY.u1, NE_FACE, 5.5, DECK_END), y: deck },
    // H2 棟の 2 階の玄関前の踊り場
    { ring: F.ring(STAIR.well, STAIR.u1, STAIR.top, STAIR.turn), y: mid },
    // 玄関 2 のポーチ
    { ring: F.ring(PORCH_U - 2, PORCH_U + 2, BODY.v1, 10.4), y: floor },
  );
  F.steps(null, slabs, { u0: 15.6, u1: 17.6, from: DECK_END, dir: 1, count: 7, tread: 0.34, top: deck, bottom: terrace, base: terrace });
  F.steps(null, slabs, {
    u0: TERRACE_EDGE,
    u1: STAIR.u1,
    from: STAIR.top,
    dir: -1,
    ...stairs[0],
    top: mid,
    bottom: stairs[0].foot,
    base: 0,
  });
  F.steps(null, slabs, { u0: 22.6, u1: STAIR.u1, from: STAIR.turn, dir: 1, ...stairs[1], top: mid, bottom: stairs[1].foot, base: 0 });
  F.steps(null, slabs, {
    u0: PORCH_U - 1.5,
    u1: PORCH_U + 1.5,
    from: 10.4,
    dir: 1,
    count: 5,
    tread: 0.32,
    top: floor,
    bottom: porchFoot,
    base: porchFoot,
  });

  return { floor, deck, terrace, low, porchFoot, gap: hf.heightAt(...F.at(-20.6, -3.2)), roof, mid, stairs };
}

// ================================================================ 造作

const insert = (p: [number, number], y: number): [number, number, number] => [p[0], y, p[1]];

/** 壁の当たり (u, v で指定) */
function wall(kit: BlockKit, u0: number, v0: number, u1: number, v1: number, top = Infinity, bottom = -Infinity): void {
  kit.collision.addSegment(...F.at(u0, v0), ...F.at(u1, v1), top, bottom);
}

/** 塔の外壁の窓。uFace は外壁の面、dir は外向き (+1 / -1) */
function towerWindow(kit: BlockKit, uFace: number, dir: number, v: number, y: number, width: number, height: number): void {
  F.block(kit.mb, uFace, uFace + dir * 0.05, v - width / 2, v + width / 2, y, y + height, 0xaeb3b1);
  F.block(
    kit.mb,
    uFace + dir * 0.05,
    uFace + dir * 0.07,
    v - width / 2 + 0.07,
    v + width / 2 - 0.07,
    y + 0.07,
    y + height - 0.07,
    0x34454b,
  );
}

/** 北東の端: 中庭の角、デッキ、その下の地階の入口、テラスと並木道への階段 */
function addNorthEnd(kit: BlockKit, site: R3Site): void {
  const { mb, collision } = kit;
  const { floor, deck, terrace, low } = site;

  // ---- 中庭の角: 擁壁の折り返し。上は中庭の舗装が続く
  F.block(mb, COURT_SLAB.u0, WALL_BACK, COURT_SLAB.v0, COURT_EDGE, low[0] - 0.6, deck - 0.02, 0x6b675e);
  F.slab(mb, COURT_SLAB.u0, WALL_BACK, COURT_SLAB.v0, COURT_EDGE, deck, ASPHALT);
  for (const [a, b] of [
    [BODY.u1, NE_FACE],
    [DECK_OUT, WALL_FACE],
  ]) {
    F.block(mb, a, b, COURT_EDGE - 0.2, COURT_EDGE, deck - 0.02, deck + 1, CONCRETE);
    wall(kit, a, COURT_EDGE - 0.1, b, COURT_EDGE - 0.1, deck + 1, deck - 0.5);
  }
  // 下から見た壁の面 (デッキの上は通れる)
  wall(kit, BODY.u1, COURT_EDGE, WALL_FACE, COURT_EDGE, deck - 0.4);

  // ---- デッキ: 鉄骨の持ち出しに板張りの床。外の縁は網の手すり
  F.block(mb, NE_FACE, DECK_OUT, COURT_EDGE, DECK_END, deck - 0.28, deck - 0.06, 0x70777a);
  F.block(mb, BODY.u1, NE_FACE, 5.5, DECK_END, deck - 0.28, deck - 0.06, 0x70777a);
  for (let v = COURT_EDGE, i = 0; v < DECK_END - 0.01; v += 0.6, i++) {
    F.block(mb, NE_FACE, DECK_OUT - 0.08, v, Math.min(DECK_END, v + 0.58), deck - 0.06, deck, 0x5c544b, i % 2 ? 0.92 : 1);
  }
  for (let u = BODY.u1, i = 0; u < NE_FACE - 0.01; u += 0.6, i++) {
    F.block(mb, u, Math.min(NE_FACE, u + 0.58), 5.5, DECK_END, deck - 0.06, deck, 0x5c544b, i % 2 ? 0.92 : 1);
  }
  F.block(mb, DECK_OUT - 0.08, DECK_OUT, COURT_EDGE, DECK_END, deck - 0.34, deck + 0.02, 0x6f7578);
  setHex(mb, 0x70777a);
  for (const v of [-5, -2.5, 0, 2.5, 5]) railSpan(mb, F.point(NE_FACE, v, deck - 1.7), F.point(DECK_OUT - 0.15, v, deck - 0.28), 0.12);
  // 中庭へ渡る部分を支える角柱
  F.block(mb, DECK_OUT - 0.8, DECK_OUT, COURT_EDGE + 0.1, COURT_EDGE + 0.9, low[0] - 0.5, deck - 0.28, CONCRETE);
  collision.addCircle(...F.at(DECK_OUT - 0.4, COURT_EDGE + 0.5), 0.5, deck - 0.3);
  F.rail(mb, collision, [DECK_OUT - 0.05, COURT_EDGE], [DECK_OUT - 0.05, DECK_END], deck);
  F.rail(mb, collision, [DECK_OUT - 0.05, DECK_END - 0.05], [17.6, DECK_END - 0.05], deck);
  F.rail(mb, collision, [NE_FACE + 0.05, COURT_EDGE], [NE_FACE + 0.05, -5.5], deck);

  // ---- 玄関 3: 黄色い枠の両開き戸と小さな庇。上の各階に階段室の窓
  F.block(mb, NE_FACE, NE_FACE + 0.07, 2, 4, deck, deck + 2.3, 0xe0bd2f);
  for (const v of [2.14, 3.03]) F.block(mb, NE_FACE + 0.07, NE_FACE + 0.09, v, v + 0.83, deck + 0.12, deck + 2.14, 0x3a4a4c);
  F.block(mb, NE_FACE, NE_FACE + 1.2, 1.7, 4.3, deck + 2.5, deck + 2.62, 0xb7b6ae);
  for (let k = 1; k < 6; k++) towerWindow(kit, NE_FACE, 1, 3, floor + 3.64 + (k - 1) * 3.08 + 1.05, 1.2, 1);

  // ---- 地階の入口 (玄関 5): 塔と中庭の壁にはさまれた窪みの奥
  F.block(mb, BODY.u1, BODY.u1 + 0.07, -7.8, -6, low[0], low[0] + 2.15, 0x9aa19f);
  for (const v of [-7.7, -6.87]) F.block(mb, BODY.u1 + 0.07, BODY.u1 + 0.09, v, v + 0.77, low[0] + 0.05, low[0] + 2.05, 0x5f6f73);
  F.block(mb, BODY.u1, BODY.u1 + 0.55, -8, -5.8, low[0] + 2.3, low[0] + 2.4, 0xa9a8a0);

  // ---- デッキの下: テラスの土を留めるコンクリートの壁
  F.block(mb, NE_FACE, TERRACE_EDGE, 5.5, 5.8, low[1] - 0.6, deck - 0.28, CONCRETE);
  wall(kit, NE_FACE, 5.5, TERRACE_EDGE, 5.5, deck - 0.4);
  F.block(mb, 17.6, DECK_OUT, DECK_END - 0.15, DECK_END, terrace - 0.4, deck - 0.28, CONCRETE);
  F.block(mb, TERRACE_EDGE - 0.3, TERRACE_EDGE, 5.8, DECK_END, low[1] - 0.8, deck - 0.28, CONCRETE);
  F.block(mb, TERRACE_EDGE - 0.3, TERRACE_EDGE, DECK_END, STAIR.top, low[1] - 0.8, terrace + 1, CONCRETE);
  // デッキからテラスへ下りる段
  F.steps(mb, null, { u0: 15.6, u1: 17.6, from: DECK_END, dir: 1, count: 7, tread: 0.34, top: deck, bottom: terrace, base: terrace - 0.4 });
  F.rail(mb, collision, [17.6, DECK_END], [17.6, DECK_END + 2.1], terrace + 0.5, 0xcfd3d6, [1.1, 0.6]);

  // ---- テラスの縁の敷石の床
  F.block(mb, TERRACE_SLAB, PLANTER.u0, DECK_END, TERRACE_END, terrace - 0.6, terrace + LIFT, PAVING);
  // ---- テラスの縁の植え込み (植栽は plantR3)。H2 棟の角の手前は、踊り場を囲む壁
  F.block(mb, PLANTER.u0, TERRACE_EDGE - 0.3, DECK_END, PLANTER.v1, terrace - 0.5, terrace + 0.55, 0xbab8ae);
  F.slab(mb, PLANTER.u0 + 0.15, TERRACE_EDGE - 0.45, DECK_END + 0.15, PLANTER.v1 - 0.15, terrace + 0.56, 0x4d4638);
  collision.addRing(F.ring(PLANTER.u0, TERRACE_EDGE, DECK_END, STAIR.top), terrace + 1);
  F.block(mb, PLANTER.u0, TERRACE_EDGE - 0.3, PLANTER.v1, STAIR.top, low[2] - 0.8, terrace + 1, CONCRETE);
  F.block(mb, PLANTER.u0, STAIR.well, STAIR.top, TERRACE_END, low[2] - 0.8, terrace + 1, CONCRETE);
  collision.addRing(F.ring(PLANTER.u0, STAIR.well, STAIR.top, TERRACE_END), terrace + 1);
  // テラスの壁の面 (下の芝から)
  wall(kit, TERRACE_EDGE, 5.5, TERRACE_EDGE, STAIR.bottom, terrace - 0.3);

  addHallStairs(kit, site);
}

/** 並木道から H2 棟の 2 階の玄関へ上がる階段。コンクリートのかたまりで、道の側は白い袖壁 */
function addHallStairs(kit: BlockKit, site: R3Site): void {
  const { mb } = kit;
  const { low, mid } = site;
  const cheek = STAIR.u1 + 0.1;
  // 踊り場と、玄関 2-3 (H2 棟の北西の面、角の近く)
  F.block(mb, STAIR.well, STAIR.u1, STAIR.top, STAIR.turn, low[2] - 0.8, mid, 0xb3b1a8);
  F.block(mb, STAIR.u1, STAIR.u1 + 0.2, STAIR.top, STAIR.turn, low[2] - 0.8, mid + 1, WHITE);
  wall(kit, cheek, STAIR.top, cheek, STAIR.turn, mid + 1);
  F.block(mb, 21, 22.2, TERRACE_END - 0.08, TERRACE_END + 0.02, mid, mid + 2.15, 0x9da3a2);
  F.block(mb, 21.08, 22.12, TERRACE_END - 0.1, TERRACE_END - 0.08, mid + 0.08, mid + 2.05, 0x34454a);
  F.block(mb, STAIR.well, 22.45, 16.8, TERRACE_END, mid + 2.4, mid + 2.52, 0xcfc8b4);
  // 踊り場の R3 棟側の縁のうち、階段の無い部分は壁 (植え込みの端)
  wall(kit, STAIR.well, STAIR.top, TERRACE_EDGE, STAIR.top);

  const flights = [
    { u0: TERRACE_EDGE, from: STAIR.top, dir: -1, end: STAIR.bottom },
    { u0: 22.6, from: STAIR.turn, dir: 1, end: STAIR.end },
  ];
  flights.forEach((f, k) => {
    const { count, tread, foot } = site.stairs[k];
    const rise = (mid - foot) / count;
    F.steps(mb, null, { u0: f.u0, u1: STAIR.u1, from: f.from, dir: f.dir, count, tread, top: mid, bottom: foot, base: foot - 0.6 });
    for (let i = 1; i < count; i++) {
      const a = f.from + f.dir * tread * (i - 1);
      const b = a + f.dir * tread;
      F.block(mb, STAIR.u1, STAIR.u1 + 0.2, Math.min(a, b), Math.max(a, b), foot - 0.6, mid - rise * i + 1, WHITE);
      if (i % 5 === 1) {
        const far = f.dir > 0 ? Math.min(f.end, a + tread * 5) : Math.max(f.end, a - tread * 5);
        wall(kit, cheek, a, cheek, far, mid - rise * i + 1);
      }
    }
    // 壁の側の手すり
    addRail(mb, F.point(f.u0 + 0.08, f.from, mid), F.point(f.u0 + 0.08, f.end, foot), 0.95, 0xcfd3d6, [0.95]);
  });
}

/** 中庭: 玄関 1 の庇・タイル・館名の壁、駐車の列、低層棟わきのガスボンベ */
function addCourt(kit: BlockKit, site: R3Site): void {
  const { mb, hf, collision, signs, signMesh } = kit;
  const { floor } = site;

  // ---- 玄関 1
  F.block(mb, -2.9, 4.7, -12, BODY.v0, floor - 0.25, floor + 0.04, 0xb86541);
  F.block(mb, -2.9, 2.9, -11.5, BODY.v0, floor + 3, floor + 3.13, 0xf1f0eb);
  setHex(mb, 0xb9bcba);
  for (const u of [-2.4, 0, 2.4]) railSpan(mb, F.point(u, -9.4, floor + 4.75), F.point(u, -11.2, floor + 3.13), 0.045);
  // 「R3」の白い壁
  F.block(mb, 2.5, 4.6, -10.15, -9.9, floor + 0.04, floor + 2.9, 0xf2f1ec);
  wall(kit, 2.5, -10.02, 4.6, -10.02, floor + 2.9);
  const uv = signs.add(420, 560, (ctx, w, h) => {
    ctx.fillStyle = '#f2f1ec';
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#c4c6c5';
    ctx.font = '500 22px "Noto Sans JP", "Hiragino Sans", sans-serif';
    ctx.fillText('科学技術創成研究院', w / 2, 62);
    ctx.fillText('フロンティア材料研究所', w / 2, 92);
    ctx.fillStyle = '#d9dad8';
    ctx.font = '800 250px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('R3', w / 2, 330);
    ctx.fillStyle = '#c4c6c5';
    ctx.font = '400 30px "Helvetica Neue", Arial, sans-serif';
    ['laboratory', 'for', 'materials', 'and', 'structures'].forEach((word, i) => ctx.fillText(word, w / 2, 400 + i * 34));
  });
  addSignQuad(signMesh, ...insert(F.at(3.55, -10.17), floor + 1.47), 2.06, 2.75, -F.vx, -F.vz, uv);
  // 案内板
  F.block(mb, -2.85, -2.75, -11.5, -10.6, floor + 0.04, floor + 1.55, 0xe6e6e2);
  F.block(mb, -2.87, -2.73, -10.85, -10.65, floor + 1.25, floor + 1.45, 0xb3287a);
  collision.addCircle(...F.at(-2.8, -11.05), 0.45, floor + 1.6);

  // ---- 駐車の列: 中庭のなかほどに、棟と平行に並ぶ
  for (let k = 0; k <= 5; k++) F.stripe(mb, hf, [4.4 + 2.95 * k, -21.6], [4.4 + 2.95 * k, -16.6], 0.12, 0xe8e8e2);
  [0x2c3037, 0xf1f1ee, 0x3b4047, 0xe8e8e4, 0x2f55a4].forEach((color, k) => {
    kit.car(...F.at(5.9 + 2.95 * k, -19.1), -F.vx, -F.vz, color, false);
  });

  // ---- 低層棟の外壁わき: 架台に並ぶ白いガスボンベと、その屋根
  const RUST = 0x7b5d43;
  F.block(mb, -3, -1.5, -29.2, -20, floor, floor + 0.3, RUST);
  for (let k = 0; k < 8; k++) {
    const [x, z] = F.at(-2.25, -20.6 - 1.14 * k);
    setHex(mb, 0xecebe6, 0.96 + (k % 3) * 0.02);
    mb.cylinder(x, floor + 0.3, z, 0.44, 0.44, 2.2, 14);
    mb.cylinder(x, floor + 2.5, z, 0.44, 0.16, 0.32, 14, true);
    setHex(mb, 0x8f9496);
    mb.cylinder(x, floor + 2.82, z, 0.07, 0.07, 0.22, 8, true);
  }
  for (const v of [-20, -24.6, -29.2]) F.block(mb, -1.6, -1.5, v - 0.05, v + 0.05, floor + 0.3, floor + 3.2, RUST);
  F.block(mb, -1.62, -1.5, -29.2, -20, floor + 1.5, floor + 1.6, RUST);
  F.block(mb, -3.1, -1.3, -29.5, -19.7, floor + 3.2, floor + 3.3, 0x8d9293);
  wall(kit, -1.4, -29.3, -1.4, -19.9, floor + 3);
  wall(kit, -1.4, -19.9, -3, -19.9, floor + 3);
  wall(kit, -1.4, -29.3, -3, -29.3, floor + 3);
}

/** 南東の面: 1 階のテラスを囲む白い壁と、玄関 2 のポーチ */
function addGardenSide(kit: BlockKit, site: R3Site): void {
  const { mb, collision } = kit;
  const { floor, terrace, porchFoot } = site;
  for (const [a, b] of [
    [BODY.u0, PORCH_U - 2],
    [PORCH_U + 2, BODY.u1],
  ]) {
    F.block(mb, a, b, 9.62, 9.82, terrace - 0.6, floor + 0.92, WHITE);
    wall(kit, a, 9.82, b, 9.82, floor + 0.92);
  }
  for (const u of [BODY.u0, BODY.u1]) {
    F.block(mb, u - 0.1, u + 0.1, BODY.v1, 9.82, terrace - 0.6, floor + 0.92, WHITE);
    wall(kit, u, BODY.v1, u, 9.82, floor + 0.92);
  }

  // ---- 玄関 2: 白いコンクリートのポーチ。5 段を上がって自動ドア
  F.block(mb, PORCH_U - 2, PORCH_U + 2, BODY.v1, 10.4, porchFoot - 0.4, floor, 0xc5c4bd);
  F.steps(
    mb,
    null,
    {
      u0: PORCH_U - 1.5,
      u1: PORCH_U + 1.5,
      from: 10.4,
      dir: 1,
      count: 5,
      tread: 0.32,
      top: floor,
      bottom: porchFoot,
      base: porchFoot - 0.4,
    },
    0xa5a39b,
  );
  for (const side of [-1, 1]) {
    const u = PORCH_U + side * 1.75;
    F.block(mb, u - 0.25, u + 0.25, 9.82, 12, porchFoot - 0.4, floor + 0.92, WHITE);
    collision.addRing(F.ring(u - 0.25, u + 0.25, 9.82, 12), floor + 0.92);
    wall(kit, PORCH_U + side * 2, BODY.v1, PORCH_U + side * 2, 9.82, floor + 0.92, floor - 0.5);
    F.rail(mb, collision, [PORCH_U + side * 1.45, 10.4], [PORCH_U + side * 1.45, 11.7], (floor + porchFoot) / 2, 0xcfd3d6, [1.1, 0.6]);
  }
  F.block(mb, PORCH_U - 1.35, PORCH_U + 1.35, BODY.v1, BODY.v1 + 0.08, floor, floor + 2.4, 0xb9bdbb);
  for (const u of [-1.25, 0.03])
    F.block(mb, PORCH_U + u, PORCH_U + u + 1.22, BODY.v1 + 0.08, BODY.v1 + 0.1, floor + 0.1, floor + 2.25, 0x34454a);
  F.block(mb, PORCH_U - 2.1, PORCH_U + 2.1, BODY.v1, 10.7, floor + 2.62, floor + 2.8, 0xe6e5df);
}

/** 南西の端: 玄関 4 (青緑の両開き戸) と、塔の窓 */
function addSouthEnd(kit: BlockKit, site: R3Site): void {
  const { mb } = kit;
  const { floor, gap } = site;
  F.block(mb, SW_FACE - 0.07, SW_FACE, -4.1, -2.3, gap, gap + 2.15, 0x2c8f8b);
  for (const v of [-3.95, -3.12]) F.block(mb, SW_FACE - 0.09, SW_FACE - 0.07, v + 0.18, v + 0.52, gap + 0.95, gap + 1.95, 0x1f3335);
  F.block(mb, SW_FACE - 0.95, SW_FACE, -4.45, -1.95, gap + 2.32, gap + 2.44, 0xa5a49c);
  for (let k = 1; k < 6; k++) {
    const y = floor + 3.64 + (k - 1) * 3.08;
    // 北西側の塔は階段室の窓、南東側の塔は小さな四角い開口
    towerWindow(kit, SW_FACE, -1, -3.2, y + 0.9, 1.5, 1.2);
    F.block(mb, SW_FACE - 0.03, SW_FACE, 2.72, 3.08, y + 1.3, y + 1.66, 0x33373a);
  }
}

/** 屋上: 太陽光パネルの列と設備 */
function addRoof(kit: BlockKit, site: R3Site): void {
  const { mb } = kit;
  const y = site.roof;
  for (let i = 0; i < 6; i++) {
    const v = -4.3 + i * 1.5;
    F.block(mb, -2.3, 13.2, v + 0.45, v + 0.55, y, y + 0.28, 0x8b9192);
    for (let j = 0; j < 9; j++) {
      const u = -2.2 + j * 1.72;
      F.block(mb, u, u + 1.6, v, v + 1.02, y + 0.28, y + 0.34, 0x26344d, 0.9 + ((i + j) % 2) * 0.14);
    }
  }
  F.block(mb, -6.4, -3.6, -6.9, -4.3, y, y + 1.7, 0xe7e7e2);
  F.block(mb, -13.6, -9.2, -0.8, 1.6, y, y + 1.3, 0xb6a58e);
  F.block(mb, -14.2, -11.6, 2.4, 4.6, y, y + 1.9, 0xdfe0dc);
  F.block(mb, -9, 13, 6.2, 6.5, y + 0.15, y + 0.4, 0xa3a9aa);
}

export function addR3(kit: BlockKit, site: R3Site): void {
  addNorthEnd(kit, site);
  addCourt(kit, site);
  addGardenSide(kit, site);
  addSouthEnd(kit, site);
  addRoof(kit, site);
}

// ================================================================ 植栽

export function plantR3(api: PlantingApi, site: R3Site): void {
  const { hf, rand } = api;
  const { deck, terrace, low } = site;

  // ---- 中庭の角の擁壁 (折り返し) を覆うツタ。デッキの通る所は床の下まで
  const points: IvyPoint[] = [];
  for (let u = WALL_FACE; u >= BODY.u1; u -= 1.1) {
    const [x, z] = F.at(u, COURT_EDGE);
    const underDeck = u > NE_FACE - 0.6 && u < DECK_OUT + 0.6;
    points.push({ x, z, bottom: low[0] + (rand() < 0.3 ? 0.5 : 0), top: underDeck ? deck - 0.35 : deck + 0.55 + (rand() - 0.5) * 0.3 });
  }
  ivyWall(api, points, 1, () => IVY);

  // ---- テラスの縁の植え込み: 擁壁の上にこんもりと茂る
  for (let v = DECK_END + 0.6; v < PLANTER.v1 - 0.3; v += 0.7 + rand() * 0.4) {
    for (let u = PLANTER.u0 + 0.5; u < TERRACE_EDGE - 0.5; u += 0.8 + rand() * 0.4) {
      const [x, z] = F.at(u + (rand() - 0.5) * 0.3, v + (rand() - 0.5) * 0.3);
      api.clump(x, z, 1.5 + rand() * 0.9, rand() < 0.5 ? DEEP : IVY, Math.max(0.01, terrace + 0.5 - hf.surfaceAt(x, z)));
    }
  }

  // ---- 塔の足元の芝: 壁ぎわの低い植え込みと、モミジ
  for (let v = -2.8; v < 3.4; v += 0.9 + rand() * 0.5) {
    for (const u of [NE_FACE + 0.9, NE_FACE + 2]) api.clump(...F.at(u + rand() * 0.4, v), 0.6 + rand() * 0.4, DEEP);
  }
  api.tree(...F.at(23.6, 0.8), 5.8, 2);
  api.tree(...F.at(24.6, 8.4), 6, 2);
  api.tree(...F.at(24.9, 21.4), 5.6, 2);
  for (let v = 6.4; v < STAIR.bottom - 2.4; v += 1 + rand() * 0.5)
    api.clump(...F.at(TERRACE_EDGE + 0.8 + rand() * 0.5, v), 0.7 + rand() * 0.4, DEEP);

  // ---- 南東の芝: 玄関のわきの丸い常緑樹、小道の向かいの低木、北東の端の生垣
  api.clump(...F.at(PORCH_U - 3.2, 11.3), 2, DEEP);
  api.clump(...F.at(PORCH_U - 3, 12), 1.7, DEEP);
  api.clump(...F.at(4.5, 16.9), 1.7, DEEP);
  api.hedge([F.at(7, 12.2), F.at(13.2, 12.2)], 1.3, 0.55, false);
}
