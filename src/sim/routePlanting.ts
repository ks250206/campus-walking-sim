import { gateForward, gatePoint } from './gateApproach';
import type { Heightfield } from './heightfield';
import { nearestOnRoute, routePoint } from './routeFrame';
import type { CampusJson } from './types';

/**
 * すずかけ門から G1 棟までの経路沿いの植栽。
 * 研究室の公開している経路動画の各場面から、木・生垣・茂みの位置と大きさを読み取って置く。
 * 動画は秋だが、ここでは夏の想定で葉はすべて緑にする。
 * 位置は経路の道のり s (m) と進行方向の右へのずれで表す (routeFrame.ts)。
 */

type Leaf = readonly [number, number, number];

export interface PlantingApi {
  hf: Heightfield;
  json: CampusJson;
  rand: () => number;
  /** 葉のかたまり。舗装の上には置かれず、縁に近いものは小さくなる */
  clump(x: number, z: number, h: number, leaf: Leaf, lift?: number): void;
  /** 刈り込んだ生垣 */
  hedge(points: readonly (readonly [number, number])[], height: number, half: number, olive: boolean): void;
  /** 木。type: 0 広葉樹, 1 針葉樹, 2 小さな広葉樹 */
  tree(x: number, z: number, height: number, type: number): void;
  /** 葉の板 1 枚 (中心、板の 2 軸、色) */
  /** 壁に張り付いた葉の面。corners は左下・右下・右上・左上の [x, y, z]、(nx, nz) は面の向き */
  sheet(corners: number[][], nx: number, nz: number, leaf: Leaf): void;
  card(
    x: number,
    y: number,
    z: number,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    leaf: Leaf,
    tile?: number,
    /** 壁を覆う面など、斜めから見ても消さない */
    solid?: boolean,
  ): void;
}

// 葉の色 (テクスチャの緑に掛ける倍率)
const KUDZU: Leaf = [0.94, 1.04, 0.44]; // クズなどのつる草: 黄みの強い緑
const SUNLIT: Leaf = [1.0, 1.1, 0.5];
const DEEP: Leaf = [0.72, 0.9, 0.6]; // 常緑の低木
const WEED: Leaf = [0.9, 1.1, 0.52];
const IVY: Leaf = [0.78, 1.0, 0.5];

/** 門の袖壁 (歩道の右の白い擁壁)。高架の手前まで続き、上端は高架に向かって高くなる */
export const wingWall = { from: 1.93, to: 26.2, face: 2.19, thickness: 0.5 };

/** 袖壁の上端の高さ */
export function wingWallTop(hf: Heightfield, along: number): number {
  const [x0, z0] = gatePoint(wingWall.from, 0);
  const [x1, z1] = gatePoint(wingWall.to, 0);
  const t = Math.max(0, Math.min(1, (along - wingWall.from) / (wingWall.to - wingWall.from)));
  return hf.heightAt(x0, z0) + 3.65 + (hf.heightAt(x1, z1) + 4.75 - (hf.heightAt(x0, z0) + 3.65)) * t;
}

/**
 * 並木道の右 (R3 棟側) の擁壁。道は H1・H2 棟へ向かって下り、R3 棟の地盤は高いままなので、
 * 壁は下るほど高くなる。face は道の中心から壁の面まで、depth は壁の上の植え込みの奥行き。
 */
// 壁は R3 棟の中庭の角で折り返す。その先は塔の足元まで並木道の高さに掘り下げてある (r3Block.ts)
export const avenueWall = { from: 217, to: 299.9, face: 3.55, depth: 2.4 };

/** 擁壁の上端 (奥の地盤) の高さ */
export function avenueWallTop(hf: Heightfield, s: number): number {
  const road = hf.heightAt(...routePoint(s, 2.4));
  // 奥の地盤は中庭の高さ。壁の端の先は掘り下げてあるので、端の手前で測る
  const upper = hf.heightAt(...routePoint(Math.min(s, avenueWall.to - 9), 9.5));
  // 上の端は道から立ち上がる
  const rise = Math.min(1, (s - avenueWall.from + 2) / 9);
  return road + Math.max(0.55, (upper - road) * rise);
}

/** ツタで覆う壁の面に沿った点。bottom〜top の高さを葉で埋める */
export interface IvyPoint {
  x: number;
  z: number;
  bottom: number;
  top: number;
}

/**
 * 壁を覆うツタ。points を順につないだ面を、下端から上端まで葉の面で埋める。
 * 隣どうしで上端・下端がつながるので、柱ごとの段にならない。上端には小さな葉を散らす。
 * side は、進む向きの左 (1) と右 (-1) のどちらが壁の表か。
 */
export function ivyWall(api: PlantingApi, points: IvyPoint[], side: 1 | -1, tint: (i: number) => Leaf): void {
  const { rand } = api;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.05 || Math.max(a.top - a.bottom, b.top - b.bottom) < 0.3) continue;
    const tx = (b.x - a.x) / len;
    const tz = (b.z - a.z) / len;
    const nx = tz * side;
    const nz = -tx * side;
    const leaf = tint(i);
    const out = 0.045;
    const rows = Math.max(1, Math.ceil(Math.max(a.top - a.bottom, b.top - b.bottom) / 2));
    for (let r = 0; r < rows; r++) {
      const t0 = r / rows;
      const t1 = (r + 1) / rows;
      const at = (p: IvyPoint, t: number): number[] => [p.x + nx * out, p.bottom + (p.top - p.bottom) * t, p.z + nz * out];
      api.sheet([at(a, t0), at(b, t0), at(b, t1), at(a, t1)], nx, nz, leaf);
    }
    // 伸びていく先の葉 (葉の面より明るい模様なので、色を落としてなじませる)
    const tuft: Leaf = [leaf[0] * 0.7, leaf[1] * 0.7, leaf[2] * 0.7];
    for (let k = 0; k < 3; k++) {
      const t = rand();
      const size = 0.16 + rand() * 0.2;
      api.card(
        a.x + (b.x - a.x) * t + nx * (out + 0.02),
        a.top + (b.top - a.top) * t + (rand() - 0.45) * 0.3,
        a.z + (b.z - a.z) * t + nz * (out + 0.02),
        tx * size,
        0,
        tz * size,
        0,
        size,
        0,
        tuft,
        k % 2,
        true,
      );
    }
  }
}

/** 木を植え直す範囲と、街灯を個別に置く道の指定 (地形・植生を作る前に呼ぶ) */
export function prepareRoute(json: CampusJson, hf: Heightfield): void {
  // 歩道の右は擁壁で土を留めている。標高メッシュでは法面が歩道まではみ出すので、壁の位置まで切り下げる
  const cut = (a: [number, number], b: [number, number], halfWidth: number, feather: number): void => {
    hf.shapeCorridor({
      ax: a[0],
      az: a[1],
      ay: hf.heightAt(a[0], a[1]),
      bx: b[0],
      bz: b[1],
      by: hf.heightAt(b[0], b[1]),
      halfWidth,
      feather,
      mode: 'lower',
    });
  };
  cut(gatePoint(2.5, 0), gatePoint(wingWall.to + 0.5, 0), 3.9, 1.6);
  for (let s = 33; s < 53; s += 5) cut(routePoint(s), routePoint(s + 5), 3.1, 2.6);
  // 並木道の擁壁の位置まで、R3 棟側の法面を切り下げる (壁と上の植え込みの奥行きぶん)
  for (let s = avenueWall.from - 1; s < avenueWall.to; s += 4) {
    cut(routePoint(s, 1.4), routePoint(Math.min(avenueWall.to, s + 4), 1.4), avenueWall.face + avenueWall.depth - 1.9, 0.9);
  }

  // 岡部野営場前の広場の舗装は、インターロッキングのまま少し灰色がかって見える (動画 12 秒)

  // 動画では、高架の先から岡部野営場の広場まで、歩道のすぐ脇は芝・草・低木で、高木は離れて立つ
  const kept: number[] = [];
  for (let i = 0; i < json.trees.length; i += 4) {
    const near = nearestOnRoute(json.trees[i], json.trees[i + 1]);
    const lawnSide = near.s > 64 && near.s < 104 && near.right > 0 && near.distance < 15;
    const verge = near.s > 50 && near.s < 162 && near.distance < 9;
    // 並木道: 車道の上と、擁壁を立てる帯
    const avenue = near.s > 208 && near.s < 306 && near.right > -3.1 && near.right < avenueWall.face + avenueWall.depth + 0.4;
    // H1・H2 棟の手前は、動画ではモミジが数本あるだけ
    const hall = near.s > 298 && near.s < 334 && near.distance < 12;
    if (!lawnSide && !verge && !avenue && !hall) kept.push(json.trees[i], json.trees[i + 1], json.trees[i + 2], json.trees[i + 3]);
  }
  json.trees = kept;

  // 経路沿いの街灯は動画の位置に合わせて個別に立てるので、自動配置はしない
  for (const road of json.roads) {
    if (road.noLamps || !['footway', 'pedestrian', 'path'].includes(road.k)) continue;
    let along = true;
    for (let i = 0; i < road.p.length; i += 2) {
      const near = nearestOnRoute(road.p[i], road.p[i + 1]);
      if (near.distance > 4 || near.s > 205) along = false;
    }
    if (along) road.noLamps = true;
  }
}

export function plantRoute(api: PlantingApi): void {
  const { hf, rand } = api;
  const pick = (a: Leaf, b: Leaf): Leaf => (rand() < 0.5 ? a : b);
  /** 経路の s0〜s1、右 r0〜r1 の帯に茂みを散らす */
  const thicket = (s0: number, s1: number, r0: number, r1: number, h0: number, h1: number, step: number, a: Leaf, b: Leaf = a): void => {
    for (let s = s0; s < s1; s += step * (0.75 + rand() * 0.5)) {
      for (let r = Math.min(r0, r1); r < Math.max(r0, r1); r += step * (0.8 + rand() * 0.5)) {
        const [x, z] = routePoint(s + (rand() - 0.5) * step, r + (rand() - 0.5) * step * 0.6);
        api.clump(x, z, h0 + rand() * (h1 - h0), pick(a, b));
      }
    }
  };

  // ---- 門〜高架: 袖壁の上から垂れるツタ (高架に近いほど多い)
  for (let along = 17.5; along < wingWall.to - 0.3; along += 0.55 + rand() * 0.5) {
    const density = (along - 17.5) / (wingWall.to - 17.5);
    if (rand() > 0.35 + density * 0.65) continue;
    const [x, z] = gatePoint(along, wingWall.face - 0.06);
    const top = wingWallTop(hf, along);
    const drop = 0.5 + rand() * (0.6 + density * 1.5);
    const half = 0.45 + rand() * 0.35;
    api.card(x, top - drop / 2 + 0.25, z, gateForward.x * half, 0, gateForward.z * half, 0, drop / 2 + 0.2, 0, rand() < 0.3 ? SUNLIT : IVY);
    if (density > 0.45 && rand() < 0.6) api.card(x, top - 0.35, z, gateForward.x * 0.6, 0, gateForward.z * 0.6, 0, 0.6, 0, IVY, 6, true);
  }
  // 壁の上の法面の茂み
  for (let along = 4; along < wingWall.to; along += 1.1 + rand()) {
    const [x, z] = gatePoint(along, wingWall.face + 0.9 + rand() * 1.6);
    api.clump(x, z, 1.1 + rand() * 1.2, pick(DEEP, IVY), Math.max(0, wingWallTop(hf, along) - hf.surfaceAt(x, z) - 0.3));
  }

  // ---- 高架を出た先: 右は擁壁の上にかぶさる大きな茂み、左は丸く伸びた生垣
  thicket(47, 63.5, 3.1, 7.5, 2.1, 3.9, 1.05, KUDZU, DEEP);
  thicket(53.5, 63.5, 2.3, 3.2, 1.2, 2.3, 0.95, KUDZU, SUNLIT);
  thicket(49, 66, -3.9, -2.9, 1.5, 2.1, 0.95, SUNLIT, KUDZU);
  thicket(60, 69, -6.5, -3.6, 2.2, 3.2, 1.2, DEEP, SUNLIT);

  // ---- 門柱の先: 左は白い柵の奥の草むら、その先に針葉樹の列
  thicket(69, 100, -5.2, -2.75, 0.7, 1.5, 0.9, WEED, SUNLIT);
  thicket(72, 96, -9, -5.2, 1.4, 2.6, 1.6, DEEP, WEED);
  for (const [s, right, h] of [
    [86, -6.2, 5.2],
    [89.5, -6.8, 4.6],
    [93, -6.1, 5.6],
    [96.5, -6.6, 5],
    [100, -6, 5.4],
    [103.5, -6.5, 4.8],
    [107, -6.2, 5.3],
  ]) {
    api.tree(...routePoint(s, right), h, 1);
  }
  // 右は芝生。サクラが 1 本、奥に常緑の茂みと木立
  api.tree(...routePoint(77, 8.2), 6.2, 0);
  api.tree(...routePoint(71, 13.5), 7.5, 0);
  api.tree(...routePoint(84, 15), 8.5, 0);
  api.tree(...routePoint(91, 7.5), 8.2, 0);
  api.tree(...routePoint(96, 11.5), 7, 0);
  thicket(70, 82, 11, 15.5, 1.6, 2.8, 1.5, DEEP);
  thicket(86, 99, 4.6, 9.5, 1.3, 2.6, 1.3, DEEP, KUDZU);

  // ---- 車止めの先: 右の生垣はつる草に覆われて大きくふくらんでいる
  // (歩道の中心は経路より 0.71 m 右。生垣の中心は経路の右 3.9 m で、その上と奥に載せる)
  thicket(101.5, 141, 3.7, 7.3, 1.6, 2.6, 0.9, KUDZU, DEEP);
  // 左は枯れ草まじりの草むら
  thicket(108, 128, -4.6, -2.9, 0.5, 1.15, 1.2, WEED, [1.25, 1.05, 0.55]);

  // ---- 広場: 左に丸い樹冠の木、東の石積みの奥にモミジとツツジの刈り込み
  api.tree(...routePoint(148, -9.5), 8.5, 0);
  api.tree(...routePoint(136, -8), 7, 0);
  api.tree(-66.2, -95.6, 5.2, 2);
  api.tree(-64.6, -88.2, 6, 2);
  api.tree(-66.8, -81.4, 5, 0);
  for (let i = 0; i < 26; i++) {
    const a = rand() * 6.28;
    const r = Math.sqrt(rand()) * 3.2;
    api.clump(-65.4 + Math.cos(a) * r * 0.8, -89 + Math.sin(a) * r * 2.6, 0.6 + rand() * 0.6, pick(DEEP, IVY));
  }
  // 交差点の角 (並木道と、右へ分かれる車道の間): 標識の奥に、丸く刈り込んだ大きな常緑樹。
  // 車道の側は芝のまま残す
  {
    const dome = (ring: number, count: number, h: number): void => {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + ring;
        api.clump(...routePoint(214.6 + Math.cos(a) * ring, 6.2 + Math.sin(a) * ring), h * (0.94 + rand() * 0.12), DEEP);
      }
    };
    dome(0, 1, 2.15);
    dome(1.0, 6, 1.85);
    dome(1.9, 11, 1.35);
  }
  api.tree(...routePoint(197, 15), 9, 0);

  // 交差点の右の R3-A 棟は、外壁の大半をツタが覆っている
  const annex = api.json.buildings.find((b) => b.n === 'R3-A棟');
  if (annex) {
    const ring = annex.r;
    const count = ring.length / 2;
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < count; i++) {
      cx += ring[i * 2] / count;
      cz += ring[i * 2 + 1] / count;
    }
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const [ax, az, bx, bz] = [ring[i * 2], ring[i * 2 + 1], ring[j * 2], ring[j * 2 + 1]];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 3 || nearestOnRoute((ax + bx) / 2, (az + bz) / 2).distance > 32) continue;
      const tx = (bx - ax) / len;
      const tz = (bz - az) / len;
      // 外向きの法線
      let nx = -tz;
      let nz = tx;
      if (((ax + bx) / 2 - cx) * nx + ((az + bz) / 2 - cz) * nz < 0) {
        nx = -nx;
        nz = -nz;
      }
      const height = annex.t - annex.b;
      // ツタは壁の端と屋上を越えない。上端はなだらかに上下し、ところどころ壁が見える
      const columns = Math.max(1, Math.round((len - 0.3) / 1.1));
      const phase = rand() * 6.28;
      const points: IvyPoint[] = [];
      for (let c = 0; c <= columns; c++) {
        const d = 0.15 + ((len - 0.3) * c) / columns;
        const wave = 0.52 + 0.3 * Math.sin(d * 0.31 + phase) + 0.13 * Math.sin(d * 0.83 + phase * 2.3) + (rand() - 0.5) * 0.06;
        const reach = wave < 0.2 ? 0 : Math.min(height - 0.8, height * wave);
        points.push({ x: ax + tx * d, z: az + tz * d, bottom: annex.b - 0.2, top: annex.b + reach });
      }
      // 壁の表は外向きの法線の側
      ivyWall(api, points, tz * nx - tx * nz > 0 ? 1 : -1, () => IVY);
    }
  }

  // ---- 並木道: 擁壁の上の植え込みと、並木。壁はツタが覆う
  for (let s = avenueWall.from + 0.5; s < avenueWall.to - 0.3; s += 0.95 + rand() * 0.5) {
    const top = avenueWallTop(hf, s);
    const [x, z] = routePoint(s, avenueWall.face + 0.55 + rand() * 1.3);
    api.clump(x, z, 1.1 + rand() * 1.3, pick(DEEP, IVY), Math.max(0, top - hf.surfaceAt(x, z)));
  }
  // ツタ: 壁の面をほぼ覆う。裾はところどころ壁が見え、色は壁に沿ってゆるやかに変わる
  {
    const points: IvyPoint[] = [];
    const count = Math.round((avenueWall.to - avenueWall.from - 0.4) / 1.1);
    for (let i = 0; i <= count; i++) {
      const s = avenueWall.from + 0.2 + ((avenueWall.to - avenueWall.from - 0.4) * i) / count;
      const [x, z] = routePoint(s, avenueWall.face);
      const ground = hf.heightAt(...routePoint(s, 2.4));
      const bare = Math.max(0, 1.6 * (0.5 + 0.5 * Math.sin(s * 0.41 + 1.3) * Math.sin(s * 0.13 + 0.4) - 0.68));
      points.push({ x, z, bottom: ground - 0.1 + bare, top: avenueWallTop(hf, s) + 0.14 + (rand() - 0.5) * 0.08 });
    }
    // 壁の表は道の側 (進む向きの左)
    ivyWall(api, points, 1, (i) => {
      const sunny = 0.5 + 0.5 * Math.sin(i * 0.25);
      return [IVY[0] + 0.12 * sunny, IVY[1] + 0.05 * sunny, IVY[2]];
    });
  }
  for (const [s, right, h, type] of [
    [219, 6.6, 9.5, 0],
    [228, 6.9, 10.5, 0],
    [238, 6.4, 9, 0],
    [249, 6.8, 11, 0],
    [261, 6.5, 10, 0],
    [273, 6.9, 10.5, 0],
    [286, 6.4, 9.5, 0],
    [297, 6.6, 9, 0],
    [224, -5.4, 9, 0],
    [234, -4.6, 8.5, 0],
    [246, -4.9, 9.5, 0],
    [257, -4.5, 8, 0],
    [271.5, -6.4, 4.2, 1],
    [281, -4.4, 9, 0],
    [292, -4.8, 8.5, 0],
  ]) {
    api.tree(...routePoint(s, right), h, type);
  }
  thicket(267.5, 275.5, -7.6, -5.2, 0.5, 0.9, 0.9, DEEP);

  // ---- H1・H2 棟の手前: モミジ。右 (R3 棟の塔の足元) の植え込みは r3Block.ts で植える
  for (const [s, right, h] of [
    [301, -6.5, 5.6],
    [308, -8.8, 5],
    [316, -6.8, 5.4],
  ]) {
    api.tree(...routePoint(s, right), h, 2);
  }
  // デッキの端の、丸く刈り込んだ常緑樹
  for (let i = 0; i < 7; i++) api.clump(27.5 + Math.cos(i * 0.9) * 0.5, 81.4 + Math.sin(i * 0.9) * 0.5, 1.5 + rand() * 0.4, DEEP);
}

export { IVY, KUDZU, DEEP, SUNLIT, WEED };
export type { Leaf };
