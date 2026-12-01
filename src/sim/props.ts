import { Container3D, Material3D, Mesh3D, PointLight } from '@pixi/3d';
import earcut from 'earcut';
import { CanvasSource, Texture } from 'pixi.js';
import type { CollisionWorld } from './collision';
import type { Decks } from './decks';
import type { CampusExtras, StairSpec, TunnelSpec, WoodDeckSpec } from './extras';
import { approachLength, approachPoint, entranceHedge, gateForward, gatePoint, underpassWalk, okabeBeds, okabeHedge } from './gateApproach';
import { addGateModels } from './gateModels';
import type { Heightfield } from './heightfield';
import { pointInPolygon, signedDistanceToPolygon } from './heightfield';
import { doorNormal, entrancePoint, forkDistance, rearCourtPoint, rampOut, rampPoint, woodlandPath } from './j23Approach';
import { MeshBuilder, linearRgb } from './meshBuilder';
import { avenueWall, g1Tree } from './suzukakeWalk';
import { parkedCars } from './parking';
import { hash2, mulberry32 } from './rng';
import { deckBit, surfaceBit } from './shaderBits';
import type { CampusData, CampusJson, RoadData } from './types';

export interface PropsResult {
  node: Container3D;
  /** 街灯の灯具 (夜に光らせる) */
  lampMaterial: Material3D;
  /** 灯具の位置 [x, y, z, ...] */
  lampPositions: number[];
}

const CAR_COLORS = [0xf2f2f0, 0xd9dadb, 0x2b2d30, 0x8a8f95, 0x1f3a5f, 0x7a1f1f, 0xb9b3a4, 0x3d4a3f, 0xc8ccd0];
/** 地区ごとの案内サインの色 (大学のサイン計画にならう) */
const AREA_COLORS: Record<string, string> = { B: '#e6b422', S: '#2ba7c9', G: '#2f62b5', H: '#3d9a55', J: '#d03a3a', R: '#c2409a' };

const setHex = (mb: MeshBuilder, hex: number, k = 1): void => {
  const [r, g, b] = linearRgb(hex);
  mb.color(r * k, g * k, b * k, 1);
};

const minOnRing = (hf: Heightfield, r: number[]): number => {
  let m = Infinity;
  for (let i = 0; i < r.length; i += 2) m = Math.min(m, hf.heightAt(r[i], r[i + 1]));
  return m;
};

const meanOnRing = (hf: Heightfield, r: number[]): number => {
  let s = 0;
  for (let i = 0; i < r.length; i += 2) s += hf.heightAt(r[i], r[i + 1]);
  return s / (r.length / 2);
};

/** 地形メッシュを作る前に、池の底やコートなどを平らにならす */
export function prepareTerrain(json: CampusJson, hf: Heightfield): void {
  // 門前の敷石の範囲。右手の擁壁の背後には元の法面を残す。
  const apron = [
    [-1.8, -2.55],
    [-1.8, 6.55],
    [1.5, 6.55],
    [1.5, 2.55],
    [15, 2.55],
    [15, -2.55],
  ].flatMap(([along, right]) => gatePoint(along, right));
  hf.flatten(apron, hf.heightAt(...gatePoint(0, 0)), 2);
  json.areas.push(
    { k: 'plaza', r: apron },
    {
      k: 'asphalt',
      r: [
        [-8, -7],
        [-1.7, -7],
        [-1.7, 6.65],
        [-5, 6.65],
      ].flatMap(([along, right]) => gatePoint(along, right)),
    },
  );
  for (const a of json.areas) {
    if (a.k === 'water') hf.flatten(a.r, minOnRing(hf, a.r) - 0.7, 2.5);
    else if (a.k === 'tennis' || a.k === 'pitch') hf.flatten(a.r, meanOnRing(hf, a.r), 3);
  }
}

export function buildProps(data: CampusData, hf: Heightfield, collision: CollisionWorld, decks: Decks, extras: CampusExtras): PropsResult {
  const json = data.json;
  const node = new Container3D({ label: 'props' });
  const mb = new MeshBuilder({ uvs: true, colors: true });
  const lamps = new MeshBuilder({ uvs: true, colors: true });
  const signs = new SignAtlas();
  const signMesh = new MeshBuilder({ uvs: true });
  const clearOfLamps = json.areas.filter((a) => a.noLamps);
  const lampBlocked = (x: number, z: number): boolean =>
    clearOfLamps.some((a) => pointInPolygon(x, z, a.r)) ||
    json.buildings.some((b) => Math.abs(b.r[0] - x) < 120 && Math.abs(b.r[1] - z) < 120 && pointInPolygon(x, z, b.r));
  const campusRoads = json.roads.filter((r) => r.c && !r.br && !r.tn);
  const glow = new MeshBuilder({ uvs: true, colors: true });

  addBridges(mb, decks, hf, collision);
  addTennisCourts(mb, json, hf, collision);
  addGate(mb, signMesh, signs, hf, collision);
  addGateApproach(mb, hf, collision);
  addWalkNotices(mb, signMesh, signs, hf, collision);
  addWalkVerges(mb, hf, collision);
  addG1TreeDetails(mb, hf, collision);
  addGateModels(mb, extras.gates, hf, collision);
  addJ23Entrance(mb, signMesh, signs, hf, collision);
  addJ23RearEntrance(mb, hf, collision);
  addBuildingSigns(mb, signMesh, signs, json, hf, campusRoads, collision);
  const lampPositions = addLamps(mb, lamps, hf, campusRoads, lampBlocked, collision);
  addCars(mb, json, hf, collision);
  addSmallProps(mb, json, hf, collision);
  addBarriers(mb, json, hf, collision);
  addCrosswalks(mb, json, hf);
  addPylons(mb, json, hf);
  for (const t of extras.tunnels) addTunnel(mb, glow, node, t, hf, collision);
  for (const st of extras.stairs) addStairs(mb, st, collision);
  const boards = new MeshBuilder({ uvs: true, colors: true });
  for (const d of extras.woodDecks) addWoodDeck(mb, boards, d, collision);

  const propGeometry = mb.build();
  if (propGeometry) {
    node.addChild(
      new Mesh3D({
        label: 'props',
        geometry: propGeometry,
        material: new Material3D({ baseColor: 0xffffff, roughness: 0.78, metallic: 0, vertexColors: true, extraBits: [surfaceBit] }),
      }),
    );
  }

  const lampMaterial = new Material3D({ baseColor: 0xf4f1e6, roughness: 0.4, metallic: 0, emissive: { color: 0xffe2b0, strength: 0 } });
  const lampGeometry = lamps.build();
  if (lampGeometry) node.addChild(new Mesh3D({ label: 'lamps', geometry: lampGeometry, material: lampMaterial, castShadow: false }));

  const boardGeometry = boards.build();
  if (boardGeometry) {
    node.addChild(
      new Mesh3D({
        label: 'wood-deck',
        geometry: boardGeometry,
        material: new Material3D({ baseColor: 0xffffff, roughness: 0.86, metallic: 0, vertexColors: true, extraBits: [deckBit] }),
        castShadow: false,
      }),
    );
  }

  // トンネルの照明は昼も夜もついている
  const glowGeometry = glow.build();
  if (glowGeometry) {
    node.addChild(
      new Mesh3D({
        label: 'tunnel-lights',
        geometry: glowGeometry,
        material: new Material3D({ baseColor: 0xfff3dc, roughness: 0.5, metallic: 0, emissive: { color: 0xffd9a0, strength: 5 } }),
        castShadow: false,
      }),
    );
  }

  const signGeometry = signMesh.build();
  if (signGeometry) {
    node.addChild(
      new Mesh3D({
        label: 'signs',
        geometry: signGeometry,
        material: new Material3D({ baseColor: 0xffffff, baseColorTexture: signs.texture(), roughness: 0.55, metallic: 0 }),
        castShadow: false,
      }),
    );
  }

  const water = buildWater(json, hf);
  if (water) node.addChild(water);
  return { node, lampMaterial, lampPositions };
}

// ---------------------------------------------------------------- 文字入りのサイン
/** サインの文字を 1 枚のキャンバスにまとめて描く */
class SignAtlas {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private x = 0;
  private y = 0;
  private rowH = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 2048;
    this.canvas.height = 2048;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas が使えません');
    this.ctx = ctx;
    ctx.fillStyle = '#888';
    ctx.fillRect(0, 0, 2048, 2048);
  }

  /** w × h ピクセルの領域を確保して描き、UV の矩形 [u0, v0, u1, v1] を返す */
  add(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): [number, number, number, number] {
    if (this.x + w > 2048) {
      this.x = 0;
      this.y += this.rowH + 4;
      this.rowH = 0;
    }
    const { ctx } = this;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    draw(ctx, w, h);
    ctx.restore();
    const rect: [number, number, number, number] = [
      (this.x + 1) / 2048,
      (this.y + 1) / 2048,
      (this.x + w - 1) / 2048,
      (this.y + h - 1) / 2048,
    ];
    this.x += w + 4;
    this.rowH = Math.max(this.rowH, h);
    return rect;
  }

  texture(): Texture {
    return new Texture({
      source: new CanvasSource({
        resource: this.canvas,
        autoGenerateMipmaps: true,
        scaleMode: 'linear',
        mipmapFilter: 'linear',
        maxAnisotropy: 8,
      }),
    });
  }
}

/** 文字の板 (中心 x, y, z、幅 w・高さ h、法線が (nx, nz) を向く) */
function addSignQuad(mb: MeshBuilder, x: number, y: number, z: number, w: number, h: number, nx: number, nz: number, uv: number[]): void {
  // 板の右方向 (外から見て) = (nz, -nx) の逆
  const rx = nz;
  const rz = -nx;
  const hw = w / 2;
  const a = mb.vertex(x - rx * hw, y - h / 2, z - rz * hw, nx, 0, nz, uv[0], uv[3]);
  const b = mb.vertex(x + rx * hw, y - h / 2, z + rz * hw, nx, 0, nz, uv[2], uv[3]);
  const c = mb.vertex(x + rx * hw, y + h / 2, z + rz * hw, nx, 0, nz, uv[2], uv[1]);
  const d = mb.vertex(x - rx * hw, y + h / 2, z - rz * hw, nx, 0, nz, uv[0], uv[1]);
  mb.quad(a, b, c, d);
}

// ---------------------------------------------------------------- 橋
function addBridges(mb: MeshBuilder, decks: Decks, hf: Heightfield, collision: CollisionWorld): void {
  for (const span of decks.spans) {
    const road = !['footway', 'path', 'pedestrian', 'cycleway'].includes(span.kind);
    const half = span.width / 2 + (road ? 0.5 : 0.15);
    const depth = road ? 1.5 : 0.45;
    const railH = road ? 0.95 : 1.1;
    const p = span.pts;
    const n = p.length / 2;
    const left: number[][] = [];
    const right: number[][] = [];
    for (let i = 0; i < n; i++) {
      const ax = p[Math.max(0, i - 1) * 2];
      const az = p[Math.max(0, i - 1) * 2 + 1];
      const bx = p[Math.min(n - 1, i + 1) * 2];
      const bz = p[Math.min(n - 1, i + 1) * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const ox = (-(bz - az) / len) * half;
      const oz = ((bx - ax) / len) * half;
      left.push([p[i * 2] + ox, span.ys[i], p[i * 2 + 1] + oz]);
      right.push([p[i * 2] - ox, span.ys[i], p[i * 2 + 1] - oz]);
    }
    const lower = (v: number[], dy: number): number[] => [v[0], v[1] + dy, v[2]];
    for (let i = 0; i + 1 < n; i++) {
      const l0 = left[i];
      const l1 = left[i + 1];
      const r0 = right[i];
      const r1 = right[i + 1];
      // 床
      setHex(mb, road ? 0x5c5b59 : 0xb9a98e);
      mb.quadPoints(l0, l1, r1, r0);
      // 桁の側面と裏面
      setHex(mb, 0xbdbbb4);
      mb.quadPoints(lower(l1, -depth), l1, l0, lower(l0, -depth));
      mb.quadPoints(lower(r0, -depth), r0, r1, lower(r1, -depth));
      mb.quadPoints(lower(r0, -depth), lower(r1, -depth), lower(l1, -depth), lower(l0, -depth));
      // 高欄 (車道はコンクリートの壁、歩道橋は手すり)
      for (const [a, b] of [
        [l0, l1],
        [r0, r1],
      ]) {
        if (road) {
          setHex(mb, 0xc9c7c0);
          const cx = (a[0] + b[0]) / 2;
          const cz = (a[2] + b[2]) / 2;
          const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
          const rot = Math.atan2(-(b[2] - a[2]), b[0] - a[0]);
          mb.box(cx, Math.min(a[1], b[1]), cz, len, railH + Math.abs(a[1] - b[1]), 0.25, rot);
        } else {
          addRail(mb, a, b, railH, 0xd8dadb);
        }
        collision.addSegment(a[0], a[2], b[0], b[2], Math.max(a[1], b[1]) + railH, Math.min(a[1], b[1]) - depth);
      }
    }
    // 橋脚: 地面からの高さがあるところに立てる
    let run = 0;
    for (let i = 0; i + 1 < n; i++) {
      const segLen = Math.hypot(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1]);
      for (let d = 12 - run; d < segLen; d += 24) {
        const t = d / segLen;
        const x = p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * t;
        const z = p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * t;
        const top = span.ys[i] + (span.ys[i + 1] - span.ys[i]) * t - depth;
        const ground = hf.heightAt(x, z);
        if (top - ground < 2.5) continue;
        setHex(mb, 0xb5b3ac);
        const r = road ? 1.1 : 0.3;
        mb.cylinder(x, ground - 0.5, z, r, r, top - ground + 0.5, 10);
        collision.addCircle(x, z, r, top);
      }
      run = (run + segLen) % 24;
    }
  }
}

/** 支柱と横桟だけの手すり */
function addRail(
  mb: MeshBuilder,
  a: number[],
  b: number[],
  height: number,
  color: number,
  bars = [height, height * 0.55, height * 0.12],
): void {
  setHex(mb, color);
  const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
  if (len < 0.1) return;
  const posts = Math.max(1, Math.round(len / 1.6));
  for (let i = 0; i <= posts; i++) {
    const t = i / posts;
    mb.box(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 0.05, height, 0.05);
  }
  for (const h of bars) railSpan(mb, [a[0], a[1] + h, a[2]], [b[0], b[1] + h, b[2]], 0.05);
}

/** 傾斜した角材。両端は支柱か隣の部材に接する。 */
function railSpan(mb: MeshBuilder, a: number[], b: number[], width: number): void {
  const dx = b[0] - a[0],
    dz = b[2] - a[2],
    len = Math.hypot(dx, dz);
  const nx = ((-dz / len) * width) / 2,
    nz = ((dx / len) * width) / 2;
  const side = (p: number[], k: number, h: number) => [p[0] + k * nx, p[1] + h, p[2] + k * nz];
  const al = side(a, -1, 0),
    ar = side(a, 1, 0),
    bl = side(b, -1, 0),
    br = side(b, 1, 0);
  mb.quadPoints(al, ar, br, bl);
  mb.quadPoints(al, bl, side(b, -1, -width), side(a, -1, -width));
  mb.quadPoints(ar, side(a, 1, -width), side(b, 1, -width), br);
}

// ---------------------------------------------------------------- トンネル
/** 表裏どちらからも見える四角形 */
function doubleQuad(mb: MeshBuilder, a: number[], b: number[], c: number[], d: number[]): void {
  mb.quadPoints(a, b, c, d);
  mb.quadPoints(d, c, b, a);
}

/** 箱形の歩行者トンネル: 床・側壁・天井と、両端の坑門 (土留めの壁) */
function addTunnel(mb: MeshBuilder, glow: MeshBuilder, node: Container3D, t: TunnelSpec, hf: Heightfield, collision: CollisionWorld): void {
  const len = Math.hypot(t.bx - t.ax, t.bz - t.az);
  const ux = (t.bx - t.ax) / len;
  const uz = (t.bz - t.az) / len;
  const nx = -uz;
  const nz = ux;
  const rot = Math.atan2(-uz, ux);
  const cx = (t.ax + t.bx) / 2;
  const cz = (t.az + t.bz) / 2;
  const floorLow = Math.min(t.ay, t.by);
  const floorHigh = Math.max(t.ay, t.by);
  const wall = 0.3;
  const ceilY = floorHigh + t.height;
  const at = (along: number, side: number, y: number): number[] => [t.ax + ux * along + nx * side, y, t.az + uz * along + nz * side];
  const floorAt = (along: number): number => t.ay + ((t.by - t.ay) * Math.min(len, Math.max(0, along))) / len;

  // 床 (坑口の前後に少し張り出す)
  setHex(mb, 0x8f8c86);
  const apron = 2.4;
  const hw = t.halfWidth;
  doubleQuad(
    mb,
    at(-apron, hw, t.ay + 0.02),
    at(len + apron, hw, t.by + 0.02),
    at(len + apron, -hw, t.by + 0.02),
    at(-apron, -hw, t.ay + 0.02),
  );

  // 側壁と天井
  setHex(mb, 0xb7b1a4);
  for (const side of [-1, 1]) {
    const off = side * (hw + wall / 2);
    mb.box(cx + nx * off, floorLow - 0.7, cz + nz * off, len, ceilY - floorLow + 0.7, wall, rot);
  }
  setHex(mb, 0xc2bcae);
  mb.box(cx, ceilY, cz, len + 0.8, 0.35, (hw + wall) * 2 + 0.2, rot, true, true);

  // 天井の照明
  const lamps = Math.max(2, Math.round(len / 4.5));
  for (let i = 0; i < lamps; i++) {
    const along = ((i + 0.5) / lamps) * len;
    glow.color(1, 1, 1, 1);
    glow.box(t.ax + ux * along, ceilY - 0.07, t.az + uz * along, 0.9, 0.06, 0.22, rot, true, true);
  }
  for (const f of [0.25, 0.75]) {
    const light = new PointLight({ color: 0xffd6a0, intensity: 10, range: 10, radius: 0.5 });
    light.position.set(t.ax + ux * len * f, floorAt(len * f) + t.height - 0.5, t.az + uz * len * f);
    node.addChild(light);
  }

  // 坑門: 山を押さえる土留めの壁に、トンネルの口が開いている
  const span = 7.5;
  const opening = hw + wall;
  const cuts = [-span, -6, -4.5, -3, -opening, opening, 3, 4.5, 6, span];
  for (const end of [0, 1]) {
    const along = end === 0 ? 0 : len;
    const inward = end === 0 ? 0.8 : -0.8;
    const floor = end === 0 ? t.ay : t.by;
    const topAt = (side: number): number => {
      const ground = hf.uncarvedAt(t.ax + ux * (along + inward) + nx * side, t.az + uz * (along + inward) + nz * side);
      return Math.max(ground + 0.45, Math.abs(side) <= 3.1 ? ceilY + 0.8 : -Infinity);
    };
    setHex(mb, 0x99978f);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const s0 = cuts[i];
      const s1 = cuts[i + 1];
      const isOpening = s0 === -opening;
      const bottom = isOpening ? floor + t.height : floor - 1.6;
      doubleQuad(mb, at(along, s0, bottom), at(along, s1, bottom), at(along, s1, topAt(s1)), at(along, s0, topAt(s0)));
    }
    // 壁は通れない (トンネルの口だけ開いている)
    for (const side of [-1, 1]) {
      const p0 = at(along, side * opening, 0);
      const p1 = at(along, side * span, 0);
      collision.addSegment(p0[0], p0[2], p1[0], p1[2], Math.max(topAt(side * opening), topAt(side * span)), floor - 1.6);
    }
    // 坑門の上には転落防止の柵
    const back = end === 0 ? 2.8 : len - 2.8;
    const posts = [-span, -2.5, 2.5, span];
    for (let i = 0; i + 1 < posts.length; i++) {
      const p0 = at(back, posts[i], 0);
      const p1 = at(back, posts[i + 1], 0);
      p0[1] = hf.uncarvedAt(p0[0], p0[2]);
      p1[1] = hf.uncarvedAt(p1[0], p1[2]);
      addRail(mb, p0, p1, 1.1, 0x4a5055);
      collision.addSegment(p0[0], p0[2], p1[0], p1[2], Math.max(p0[1], p1[1]) + 1.1, Math.min(p0[1], p1[1]) - 0.6);
    }
  }

  // 側壁の当たり判定 (山の上を歩いているときは無視される)
  for (const side of [-1, 1]) {
    const p0 = at(-0.3, side * hw, 0);
    const p1 = at(len + 0.3, side * hw, 0);
    collision.addSegment(p0[0], p0[2], p1[0], p1[2], ceilY + 0.3, floorLow - 1);
  }
}

// ---------------------------------------------------------------- 階段
function addStairs(mb: MeshBuilder, st: StairSpec, collision: CollisionWorld): void {
  const len = Math.hypot(st.bx - st.ax, st.bz - st.az);
  const ux = (st.bx - st.ax) / len;
  const uz = (st.bz - st.az) / len;
  const nx = -uz;
  const nz = ux;
  const rot = Math.atan2(-uz, ux);
  const run = len / st.steps;
  const rise = (st.ay - st.by) / st.steps;
  const thickness = st.elevated ? 0.14 : 1.1;
  for (let i = 0; i < st.steps; i++) {
    const d = (i + 0.5) * run;
    const top = st.ay - (i + 1) * rise;
    setHex(mb, st.treadColor ?? (i % 2 ? 0xaeaba3 : 0xa6a39b));
    mb.box(st.ax + ux * d, top - thickness, st.az + uz * d, run + 0.02, thickness, st.width, rot);
    if (st.stoneSlabs) {
      // 広幅の石段。段鼻を明るくし、踏面には石材の継ぎ目を通す。
      const x = st.ax + ux * d,
        z = st.az + uz * d;
      setHex(mb, 0xc3bdb0);
      mb.box(x + ux * (run / 2 - 0.035), top, z + uz * (run / 2 - 0.035), 0.07, 0.008, st.width, rot);
      setHex(mb, 0x787973);
      const units = Math.round(st.width / 1.2);
      for (let k = 1; k < units; k++) {
        const off = ((k + (i % 2) * 0.5) / units) * st.width - st.width / 2;
        mb.quadPoints(
          [x - (ux * run) / 2 + nx * off, top + 0.006, z - (uz * run) / 2 + nz * off],
          [x - (ux * run) / 2 + nx * (off + 0.023), top + 0.006, z - (uz * run) / 2 + nz * (off + 0.023)],
          [x + (ux * run) / 2 + nx * (off + 0.023), top + 0.006, z + (uz * run) / 2 + nz * (off + 0.023)],
          [x + (ux * run) / 2 + nx * off, top + 0.006, z + (uz * run) / 2 + nz * off],
        );
      }
    }
  }
  // 上下の踊り場: 地面との継ぎ目を隠すコンクリートの床
  setHex(mb, st.treadColor ?? 0xa9a69e);
  mb.box(st.ax - (ux * st.landing) / 2, st.ay - thickness, st.az - (uz * st.landing) / 2, st.landing, thickness, st.width, rot);
  mb.box(st.bx + (ux * st.landing) / 2, st.by - thickness, st.bz + (uz * st.landing) / 2, st.landing, thickness, st.width, rot);

  if (st.elevated) {
    const outerX = st.ax - ux * st.landing;
    const outerZ = st.az - uz * st.landing;
    const right = [outerX + (nx * st.width) / 2, st.ay, outerZ + (nz * st.width) / 2];
    const left = [outerX - (nx * st.width) / 2, st.ay, outerZ - (nz * st.width) / 2];
    addRail(mb, left, right, 1.0, 0x888f90);
    collision.addSegment(left[0], left[2], right[0], right[2], st.ay + 1.0, st.ay - thickness);
    // 壁側には玄関2の開口を残し、反対の縁から踏み外さないようにする。
    const side = st.concreteSide ? st.width / 2 : -st.width / 2;
    const edge = [st.ax + nx * side, st.ay, st.az + nz * side];
    const outer = st.concreteSide ? right : left;
    addRail(mb, edge, outer, 1.0, 0x888f90);
    collision.addSegment(edge[0], edge[2], outer[0], outer[2], st.ay + 1.0, st.ay - thickness);
  }
  if (st.handrails === false) return;
  const half = st.width / 2;
  const rails = st.handrails === 'sides' ? [-half, half] : [-half, 0, half];
  for (const side of rails) {
    const a = [st.ax + nx * side, st.ay, st.az + nz * side];
    const b = [st.bx + nx * side, st.by, st.bz + nz * side];
    if (st.concreteSide && side > 0) {
      setHex(mb, 0xb1b0a6);
      // 階段の傾斜に連続した、厚みのあるコンクリートの側壁。
      const point = (p: number[], inset: number, lift: number) => [p[0] + nx * inset, p[1] + lift, p[2] + nz * inset];
      const corners = (p: number[]) => [point(p, -0.07, -0.25), point(p, 0.09, -0.25), point(p, 0.09, 0.9), point(p, -0.07, 0.9)];
      const start = corners(a),
        end = corners(b);
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        mb.quadPoints(start[i], end[i], end[j], start[j]);
      }
      mb.quadPoints(end[0], end[1], end[2], end[3]);
      mb.quadPoints(start[3], start[2], start[1], start[0]);
      addRail(mb, a, b, 1.02, 0x989c99);
    } else addRail(mb, a, b, 0.95, 0xcfd3d6);
    if (side === 0) continue;
    // 斜めの手すりを 4 つに分けて、それぞれの高さの範囲で当たりを付ける
    for (let k = 0; k < 4; k++) {
      const t0 = k / 4;
      const t1 = (k + 1) / 4;
      const y0 = st.ay + (st.by - st.ay) * t0;
      const y1 = st.ay + (st.by - st.ay) * t1;
      collision.addSegment(
        a[0] + (b[0] - a[0]) * t0,
        a[2] + (b[2] - a[2]) * t0,
        a[0] + (b[0] - a[0]) * t1,
        a[2] + (b[2] - a[2]) * t1,
        y0 + 1,
        y1 - 1.4,
      );
    }
  }
}

// ---------------------------------------------------------------- ウッドデッキ

/**
 * 2 段上がりの板張りの台。板を 1 枚ずつ並べ、その上に箱形のベンチ・白いプランター・
 * ルーバー屋根のパーゴラを置く。まわりの広場には、木を囲むベンチと車止めを置く。
 */
function addWoodDeck(mb: MeshBuilder, boards: MeshBuilder, d: WoodDeckSpec, collision: CollisionWorld): void {
  const [ux, uz] = d.dir; // 板の長手方向
  const vx = -uz; // 板の幅方向
  const vz = ux;
  const BOARD = 0.145;
  const JOINT = 3.6;
  const SEAM = 0.013;
  const rand = mulberry32(0x77d0dec);
  const base = linearRgb(0x857a6d);
  const y = d.ground + d.height;
  const stepY = d.ground + d.height / 2;
  /** 板の幅方向 v0 〜 v1 の帯。s0, s1 は両端の「合わせ目への近さ」(シェーダが暗くする) */
  const strip = (u0: number, u1: number, v0: number, v1: number, s0: number, s1: number): void => {
    const a = boards.vertex(u0 * ux + v0 * vx, y, u0 * uz + v0 * vz, 0, 1, 0, s0, v0);
    const e = boards.vertex(u1 * ux + v0 * vx, y, u1 * uz + v0 * vz, 0, 1, 0, s0, v0);
    const b = boards.vertex(u0 * ux + v1 * vx, y, u0 * uz + v1 * vz, 0, 1, 0, s1, v1);
    const c = boards.vertex(u1 * ux + v1 * vx, y, u1 * uz + v1 * vz, 0, 1, 0, s1, v1);
    boards.quad(a, b, c, e);
  };

  const r = d.ring;
  const n = r.length / 2;
  let vMin = Infinity;
  let vMax = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = r[i * 2] * vx + r[i * 2 + 1] * vz;
    vMin = Math.min(vMin, v);
    vMax = Math.max(vMax, v);
  }
  for (let k = 0; vMin + k * BOARD < vMax; k++) {
    const vc = vMin + (k + 0.5) * BOARD;
    // この板の中心線が外周を横切る 2 点の間に板を張る
    const cuts: number[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const v0 = r[i * 2] * vx + r[i * 2 + 1] * vz;
      const v1 = r[j * 2] * vx + r[j * 2 + 1] * vz;
      if (v0 > vc === v1 > vc) continue;
      const u0 = r[i * 2] * ux + r[i * 2 + 1] * uz;
      const u1 = r[j * 2] * ux + r[j * 2 + 1] * uz;
      cuts.push(u0 + ((u1 - u0) * (vc - v0)) / (v1 - v0));
    }
    if (cuts.length < 2) continue;
    cuts.sort((a, b) => a - b);
    const end = cuts[cuts.length - 1];
    const offset = rand() * JOINT;
    let a = cuts[0];
    while (a < end - 0.02) {
      // 板の継ぎ目は列ごとにずらす。板ごとに色あせ具合を変える
      const next = Math.min(end, (Math.floor((a - offset) / JOINT + 1e-6) + 1) * JOINT + offset);
      const tone = 0.88 + rand() * 0.22;
      const warm = rand() < 0.22 ? 1.06 : 1;
      boards.color(base[0] * tone * warm, base[1] * tone, (base[2] * tone) / warm, 1);
      const lo = vc - BOARD / 2;
      const hi = vc + BOARD / 2;
      const u0 = a + 0.004;
      const u1 = next - 0.004;
      strip(u0, u1, lo, lo + SEAM, 1, 0);
      strip(u0, u1, lo + SEAM, hi - SEAM, 0, 0);
      strip(u0, u1, hi - SEAM, hi, 0, 1);
      a = next;
    }
  }

  // 踏み段の上面 (デッキを囲む帯) と、段の立ち上がり
  const s = d.stepRing;
  const riser = linearRgb(0x5f5348);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    boards.color(base[0] * 0.9, base[1] * 0.9, base[2] * 0.9, 1);
    const q = [
      [s[i * 2], stepY, s[i * 2 + 1]],
      [s[j * 2], stepY, s[j * 2 + 1]],
      [r[j * 2], stepY, r[j * 2 + 1]],
      [r[i * 2], stepY, r[i * 2 + 1]],
    ];
    const ids = q.map((p) => boards.vertex(p[0], p[1], p[2], 0, 1, 0, 0, 0));
    boards.quad(ids[0], ids[1], ids[2], ids[3]);
    boards.quad(ids[0], ids[3], ids[2], ids[1]);
    mb.color(riser[0], riser[1], riser[2], 1);
    doubleQuad(
      mb,
      [r[i * 2], stepY, r[i * 2 + 1]],
      [r[j * 2], stepY, r[j * 2 + 1]],
      [r[j * 2], y, r[j * 2 + 1]],
      [r[i * 2], y, r[i * 2 + 1]],
    );
    doubleQuad(
      mb,
      [s[i * 2], d.ground - 0.1, s[i * 2 + 1]],
      [s[j * 2], d.ground - 0.1, s[j * 2 + 1]],
      [s[j * 2], stepY, s[j * 2 + 1]],
      [s[i * 2], stepY, s[i * 2 + 1]],
    );
  }

  /** 向き (ax, az) を長手とする箱。du は長手方向、dv は幅方向のずれ */
  const boxAt = (
    x: number,
    z: number,
    ax: number,
    az: number,
    du: number,
    dv: number,
    y0: number,
    sx: number,
    sy: number,
    sz: number,
  ): void => {
    mb.box(x + ax * du - az * dv, y0, z + az * du + ax * dv, sx, sy, sz, Math.atan2(-az, ax));
  };

  // ベンチ: 角材を組んだ箱形。座面は細い板を並べる
  const bench = (x: number, z: number, ax: number, az: number, y0: number, len: number): void => {
    setHex(mb, 0x6a5643);
    boxAt(x, z, ax, az, 0, 0, y0, len - 0.14, 0.37, 0.8);
    for (let i = 0; i < 6; i++) {
      setHex(mb, i % 2 ? 0x8b7156 : 0x7c644b);
      boxAt(x, z, ax, az, 0, (i - 2.5) * 0.15, y0 + 0.37, len, 0.055, 0.125);
    }
    const circles = Math.max(2, Math.round(len / 0.9));
    for (let i = 0; i < circles; i++) {
      const du = ((i + 0.5) / circles - 0.5) * len;
      collision.addCircle(x + ax * du, z + az * du, 0.48, y0 + 0.45);
    }
  };
  for (const b of d.benches) bench(b.x, b.z, b.dir[0], b.dir[1], y, 2.1);

  // 広場の木を囲む四角いベンチ
  const tb = d.treeBench;
  const half = tb.size / 2 - 0.4;
  bench(tb.x, tb.z - half, 1, 0, d.ground, tb.size);
  bench(tb.x, tb.z + half, 1, 0, d.ground, tb.size);
  bench(tb.x - half, tb.z, 0, 1, d.ground, tb.size - 1.6);
  bench(tb.x + half, tb.z, 0, 1, d.ground, tb.size - 1.6);

  // プランター: 白い角形の鉢に、丸く刈り込んだ低木 (円錐台を 3 段重ねる)
  const rot = Math.atan2(-d.pergola.dir[1], d.pergola.dir[0]);
  for (const p of d.planters) {
    setHex(mb, 0xe6e5e0);
    mb.box(p.x, y, p.z, 1.1, 0.72, 1.1, rot);
    setHex(mb, 0x3a2f26);
    mb.box(p.x, y + 0.72, p.z, 0.96, 0.02, 0.96, rot);
    setHex(mb, 0x40692f);
    mb.cylinder(p.x, y + 0.7, p.z, 0.4, 0.56, 0.3, 9);
    setHex(mb, 0x4a7636);
    mb.cylinder(p.x, y + 1.0, p.z, 0.56, 0.5, 0.28, 9);
    setHex(mb, 0x578540);
    mb.cylinder(p.x, y + 1.28, p.z, 0.5, 0.2, 0.3, 9, true);
    collision.addCircle(p.x, p.z, 0.72, y + 1.6);
  }

  // パーゴラ: 細い鉄骨の柱に、片流れの金属ルーバーの屋根
  const g = d.pergola;
  const [gx, gz] = g.dir;
  const low = 2.6;
  const high = 3.2;
  const roofAt = (dv: number): number => low + (high - low) * (dv / g.d + 0.5);
  for (const du of [-g.w / 2, 0, g.w / 2]) {
    for (const dv of [-g.d / 2, g.d / 2]) {
      setHex(mb, 0x8f959b);
      boxAt(g.x, g.z, gx, gz, du, dv, y, 0.09, roofAt(dv), 0.09);
      collision.addCircle(g.x + gx * du - gz * dv, g.z + gz * du + gx * dv, 0.12);
    }
  }
  for (const dv of [-g.d / 2, g.d / 2]) {
    setHex(mb, 0x8f959b);
    boxAt(g.x, g.z, gx, gz, 0, dv, y + roofAt(dv) - 0.14, g.w + 0.3, 0.14, 0.08);
  }
  const slats = Math.round((g.d + 0.8) / 0.21);
  for (let i = 0; i < slats; i++) {
    const dv = -g.d / 2 - 0.4 + ((i + 0.5) / slats) * (g.d + 0.8);
    setHex(mb, i % 2 ? 0xc4c9ce : 0xb6bcc2);
    mb.box(g.x - gz * dv, y + roofAt(dv), g.z + gx * dv, g.w + 0.9, 0.03, 0.17, Math.atan2(-gz, gx), true, true);
  }

  // 車止め
  for (const p of d.bollards) {
    setHex(mb, 0x3d4044);
    mb.cylinder(p.x, d.ground, p.z, 0.09, 0.09, 0.72, 8, true);
    collision.addCircle(p.x, p.z, 0.12, d.ground + 0.75);
  }
}

// ---------------------------------------------------------------- 水面
function buildWater(json: CampusJson, hf: Heightfield): Mesh3D | null {
  const mb = new MeshBuilder({ uvs: true });
  for (const a of json.areas) {
    if (a.k !== 'water') continue;
    const level = minOnRing(hf, a.r) + 0.25;
    const tris = earcut(a.r, undefined, 2);
    const base = mb.vertexCount;
    for (let i = 0; i < a.r.length; i += 2) mb.vertex(a.r[i], level, a.r[i + 1], 0, 1, 0, a.r[i] * 0.1, a.r[i + 1] * 0.1);
    for (let i = 0; i < tris.length; i += 3) {
      const p = tris[i];
      const q = tris[i + 1];
      const r = tris[i + 2];
      const ux = a.r[q * 2] - a.r[p * 2];
      const uz = a.r[q * 2 + 1] - a.r[p * 2 + 1];
      const vx = a.r[r * 2] - a.r[p * 2];
      const vz = a.r[r * 2 + 1] - a.r[p * 2 + 1];
      if (uz * vx - ux * vz > 0) mb.tri(base + p, base + q, base + r);
      else mb.tri(base + p, base + r, base + q);
    }
  }
  const geometry = mb.build();
  if (!geometry) return null;
  return new Mesh3D({
    label: 'water',
    geometry,
    material: new Material3D({ baseColor: 0x2c3d33, roughness: 0.06, metallic: 0.35 }),
    castShadow: false,
  });
}

// ---------------------------------------------------------------- テニスコート
function addTennisCourts(mb: MeshBuilder, json: CampusJson, hf: Heightfield, collision: CollisionWorld): void {
  for (const a of json.areas) {
    if (a.k !== 'tennis') continue;
    const y = meanOnRing(hf, a.r) + 0.03;
    const n = a.r.length / 2;
    if (n < 4) continue;
    // 4 隅 (OSM の四角形) をそのままコートの面にする
    const c = [0, 1, 2, 3].map((i) => [a.r[i * 2], y, a.r[i * 2 + 1]]);
    const orient = (c[1][0] - c[0][0]) * (c[3][2] - c[0][2]) - (c[1][2] - c[0][2]) * (c[3][0] - c[0][0]);
    const q = orient < 0 ? c : [c[0], c[3], c[2], c[1]];
    setHex(mb, 0x3f7f63);
    mb.quadPoints(q[0], q[1], q[2], q[3]);
    const lerp = (p: number[], r: number[], t: number): number[] => [p[0] + (r[0] - p[0]) * t, y + 0.012, p[2] + (r[2] - p[2]) * t];
    const at = (u: number, v: number): number[] => lerp(lerp(q[0], q[1], u), lerp(q[3], q[2], u), v);
    const line = (u0: number, v0: number, u1: number, v1: number): void => {
      const p0 = at(u0, v0);
      const p1 = at(u1, v1);
      const len = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) || 1;
      const ox = (-(p1[2] - p0[2]) / len) * 0.035;
      const oz = ((p1[0] - p0[0]) / len) * 0.035;
      setHex(mb, 0xf0f0ec);
      mb.quadPoints(
        [p0[0] + ox, p0[1], p0[2] + oz],
        [p1[0] + ox, p1[1], p1[2] + oz],
        [p1[0] - ox, p1[1], p1[2] - oz],
        [p0[0] - ox, p0[1], p0[2] - oz],
      );
      mb.quadPoints(
        [p0[0] - ox, p0[1], p0[2] - oz],
        [p1[0] - ox, p1[1], p1[2] - oz],
        [p1[0] + ox, p1[1], p1[2] + oz],
        [p0[0] + ox, p0[1], p0[2] + oz],
      );
    };
    // 外枠・サービスライン・センターライン
    for (const [u0, v0, u1, v1] of [
      [0.12, 0.1, 0.88, 0.1],
      [0.12, 0.9, 0.88, 0.9],
      [0.12, 0.1, 0.12, 0.9],
      [0.88, 0.1, 0.88, 0.9],
      [0.22, 0.1, 0.22, 0.9],
      [0.78, 0.1, 0.78, 0.9],
      [0.22, 0.28, 0.78, 0.28],
      [0.22, 0.72, 0.78, 0.72],
      [0.5, 0.28, 0.5, 0.72],
    ]) {
      line(u0, v0, u1, v1);
    }
    // ネット
    const n0 = at(0.08, 0.5);
    const n1 = at(0.92, 0.5);
    setHex(mb, 0x23272a);
    mb.quadPoints(n0, n1, [n1[0], y + 0.95, n1[2]], [n0[0], y + 0.95, n0[2]]);
    mb.quadPoints(n1, n0, [n0[0], y + 0.95, n0[2]], [n1[0], y + 0.95, n1[2]]);
    collision.addSegment(n0[0], n0[2], n1[0], n1[2], y + 0.95);
    // 緑の防球フェンスの支柱
    for (let i = 0; i < 4; i++) {
      const p = q[i];
      const r = q[(i + 1) % 4];
      addRail(mb, [p[0], y, p[2]], [r[0], y, r[2]], 3, 0x2f6b4c);
    }
  }
}

/** 道の縁の敷石や側溝。頂点で留め継ぎし、各石の四隅を地形メッシュに載せる。 */
function pavingBand(
  mb: MeshBuilder,
  hf: Heightfield,
  points: readonly (readonly [number, number])[],
  offset: number,
  width: number,
  color: number,
  lift: number,
  joint = 0,
): void {
  const normals = points.slice(1).map(([x, z], i) => {
    const dx = x - points[i][0],
      dz = z - points[i][1],
      len = Math.hypot(dx, dz);
    return [-dz / len, dx / len];
  });
  const at = (i: number, side: number) => {
    const a = normals[Math.max(0, i - 1)],
      b = normals[Math.min(i, normals.length - 1)];
    const m = side / (1 + a[0] * b[0] + a[1] * b[1]);
    return [points[i][0] + (a[0] + b[0]) * m, points[i][1] + (a[1] + b[1]) * m];
  };
  for (let i = 1; i < points.length; i++) {
    const left = at(i - 1, offset - width / 2),
      right = at(i - 1, offset + width / 2);
    const endL = at(i, offset - width / 2),
      endR = at(i, offset + width / 2);
    const length = Math.hypot(endL[0] - left[0], endL[1] - left[1]),
      count = Math.max(1, Math.ceil(length / 0.83));
    const point = (a: number[], b: number[], t: number) => {
      const x = a[0] + (b[0] - a[0]) * t,
        z = a[1] + (b[1] - a[1]) * t;
      return [x, hf.heightAt(x, z) + lift, z];
    };
    for (let k = 0; k < count; k++) {
      const t0 = k / count,
        t1 = (k + 1) / count - joint / Math.max(length, 0.1);
      setHex(mb, color, joint ? 0.94 + (hash2(i, k) % 13) * 0.009 : 1);
      mb.quadPoints(point(left, endL, t0), point(right, endR, t0), point(right, endR, t1), point(left, endL, t1));
    }
  }
}

function addG1TreeDetails(mb: MeshBuilder, hf: Heightfield, collision: CollisionWorld): void {
  // 終点の妻面。樹冠を支える分枝、三脚の支柱、木の手前の丸い標識。
  const [cx, cz] = g1Tree,
    base = hf.heightAt(cx, cz);
  for (const angle of [0.3, 2.5, 4.6]) {
    const dx = Math.cos(angle),
      dz = Math.sin(angle);
    setHex(mb, 0x514437);
    railSpan(mb, [cx + dx * 0.17, base + 2.7, cz + dz * 0.17], [cx + dx * 1.95, base + 6.8, cz + dz * 1.95], 0.21);
    setHex(mb, 0x665642);
    railSpan(mb, [cx + dx * 1.48, base, cz + dz * 1.48], [cx + dx * 0.28, base + 2.7, cz + dz * 0.28], 0.105);
    collision.addCircle(cx + dx * 1.48, cz + dz * 1.48, 0.075, base + 0.6);
  }
  const x = cx + 0.1,
    z = cz - 2.72,
    y = hf.heightAt(x, z);
  setHex(mb, 0xc8c9c3);
  mb.cylinder(x, y - 0.05, z, 0.044, 0.044, 2.36, 10, true);
  // 表の赤縁と青い面、裏の亜鉛板。小さな文字は動画からは判別しにくい。
  for (const [radius, depth, color] of [
    [0.34, 0, 0xbbbdb6],
    [0.325, 0.036, 0xb4464c],
    [0.251, 0.04, 0x485a78],
  ]) {
    setHex(mb, color);
    const normal = depth === 0 ? 1 : -1;
    const center = mb.vertex(x, y + 2.14, z - depth, 0, 0, normal);
    for (let i = 0; i <= 24; i++) {
      const angle = (i * Math.PI) / 12;
      const edge = mb.vertex(x + radius * Math.cos(angle), y + 2.14 + radius * Math.sin(angle), z - depth, 0, 0, normal);
      if (i > 0) {
        if (normal === 1) mb.tri(center, edge - 1, edge);
        else mb.tri(center, edge, edge - 1);
      }
    }
  }
  collision.addCircle(x, z, 0.055, y + 2.48);
}

/** 駅から来る人に向く高架出口の掲示板と、野営場の生垣に沿う横向きの掲示面。 */
function addWalkNotices(mb: MeshBuilder, signMesh: MeshBuilder, signs: SignAtlas, hf: Heightfield, collision: CollisionWorld): void {
  // 動画から読めるのは掲示枠・用紙の配置まで。文字情報は追加しない。
  const posters = signs.add(144, 128, (ctx, w, h) => {
    ctx.fillStyle = '#9b9d96';
    ctx.fillRect(0, 0, w, h);
    const colors = ['#dadbd2', '#f4efe1', '#bbcbd2', '#efd7c4', '#d0c5b6', '#d9d9cb'];
    for (let i = 0; i < 6; i++) {
      const x = 5 + (i % 3) * 46,
        y = 5 + Math.floor(i / 3) * 59;
      ctx.fillStyle = colors[i];
      ctx.fillRect(x, y, 42, 54);
      ctx.fillStyle = i % 2 ? '#909a94' : '#79858a';
      ctx.fillRect(x + 4, y + 6, 34, 3);
      ctx.fillStyle = i % 2 ? '#b8bca7' : '#a5b2bd';
      ctx.fillRect(x + 5, y + 14, 32, 18);
      ctx.fillStyle = '#aaa89d';
      for (let t = 0; t < 3; t++) ctx.fillRect(x + 4, y + 37 + t * 4, 29 - t * 3, 1);
    }
  });
  function board(x: number, z: number, nx: number, nz: number, w: number, solid: boolean) {
    const y = hf.heightAt(x, z),
      tx = nz,
      tz = -nx,
      rot = Math.atan2(-tz, tx);
    if (solid) {
      setHex(mb, 0x686b68);
      mb.box(x, y - 0.05, z, w + 0.15, 2.12, 0.44, rot);
    } else {
      setHex(mb, 0x7b8080);
      for (const side of [-1, 1]) mb.box(x + tx * side * (w / 2 - 0.1), y - 0.08, z + tz * side * (w / 2 - 0.1), 0.075, 1.91, 0.075, rot);
    }
    const front = solid ? 0.235 : 0.09;
    setHex(mb, solid ? 0x656865 : 0xa3a9a7);
    mb.box(x + nx * (front - 0.08), y + 0.73, z + nz * (front - 0.08), w, 1.21, 0.16, rot);
    addSignQuad(signMesh, x + nx * front * 1.01, y + 1.335, z + nz * front * 1.01, w - 0.085, 1.12, nx, nz, posters);
    collision.addSegment(x - (tx * w) / 2, z - (tz * w) / 2, x + (tx * w) / 2, z + (tz * w) / 2, y + 2);
  }
  board(-175.6, -117.8, -0.868, -0.496, 1.62, true);
  const from = okabeHedge[1],
    to = okabeHedge[2];
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const nx = (to[1] - from[1]) / len,
    nz = -(to[0] - from[0]) / len;
  for (const t of [0.29, 0.48, 0.67]) {
    board(from[0] + (to[0] - from[0]) * t + nx * 1.08, from[1] + (to[1] - from[1]) * t + nz * 1.08, nx, nz, 2.19, false);
  }
}

function addWalkVerges(mb: MeshBuilder, hf: Heightfield, collision: CollisionWorld): void {
  // 橋の下の右手にコンクリートの笠木。壁は歩道の折れに沿って段状に低くなる。
  for (let i = 1; i < 3; i++) {
    const [ax, az] = underpassWalk[i - 1],
      [bx, bz] = underpassWalk[i];
    const len = Math.hypot(bx - ax, bz - az),
      dx = (bx - ax) / len,
      dz = (bz - az) / len;
    const count = Math.ceil(len / 2.6);
    for (let j = 0; j < count; j++) {
      const t = (j + 0.5) / count,
        x = ax + (bx - ax) * t - dz * 2.48,
        z = az + (bz - az) * t + dx * 2.48;
      const y = hf.heightAt(x, z),
        h = i === 1 ? 1.38 : 1.26 - 0.42 * t,
        rot = Math.atan2(-dz, dx);
      setHex(mb, 0xb6b6ab);
      mb.box(x, y - 0.35, z, len / count + 0.025, h + 0.35, 0.34, rot);
      setHex(mb, 0xd6d4c5);
      mb.box(x, y + h, z, len / count + 0.04, 0.12, 0.46, rot);
    }
    collision.addSegment(
      ax - dz * 2.48,
      az + dx * 2.48,
      bx - dz * 2.48,
      bz + dx * 2.48,
      Math.max(hf.heightAt(ax, az), hf.heightAt(bx, bz)) + 1.5,
    );
  }
  for (let i = 1; i < avenueWall.length; i++) {
    const [ax, az] = avenueWall[i - 1],
      [bx, bz] = avenueWall[i];
    const len = Math.hypot(bx - ax, bz - az),
      n = Math.ceil(len / 2.2),
      rot = Math.atan2(az - bz, bx - ax);
    for (let j = 0; j < n; j++) {
      const t = (j + 0.5) / n,
        x = ax + (bx - ax) * t,
        z = az + (bz - az) * t,
        y = hf.heightAt(x, z);
      const h = 0.76 + 0.5 * Math.sin((Math.PI * (i - 1 + t)) / (avenueWall.length - 1));
      setHex(mb, 0x74776b);
      mb.box(x, y - 0.38, z, len / n + 0.015, h + 0.38, 0.29, rot);
      setHex(mb, 0x9a9b8c);
      mb.box(x, y + h, z, len / n + 0.025, 0.09, 0.38, rot);
    }
    collision.addSegment(ax, az, bx, bz, Math.max(hf.heightAt(ax, az), hf.heightAt(bx, bz)) + 1.2);
  }
  pavingBand(mb, hf, underpassWalk, -0.85, 0.31, 0xc7a25b, 0.036, 0.008);
  for (const side of [-0.09, 0, 0.09]) pavingBand(mb, hf, underpassWalk, -0.85 + side, 0.023, 0xdfbc72, 0.047);
}

/** 写真7の車止めは中央の1本が構内寄り。左右の間を歩いて通り抜けられる。 */
function addGateApproach(mb: MeshBuilder, hf: Heightfield, collision: CollisionWorld): void {
  const ground = (along: number, right: number, lift = 0): number[] => {
    const [x, z] = approachPoint(along, right);
    return [x, hf.heightAt(x, z) + lift, z];
  };
  for (const [along, right] of [
    [11, -1.35],
    [12.8, 0],
    [11, 1.35],
  ]) {
    const [x, y, z] = ground(along, right);
    setHex(mb, 0xbcc2c4);
    mb.cylinder(x, y - 0.04, z, 0.11, 0.11, 0.79, 12, true);
    setHex(mb, 0xe6bc4b);
    mb.cylinder(x, y + 0.62, z, 0.113, 0.113, 0.055, 12);
    collision.addCircle(x, z, 0.11, y + 0.75);
  }
  // 写真7の灰色の敷石と縁石。広場へ入ると誘導線は野営場の角で階段へ折れる。
  const walk = [approachPoint(0, 0), approachPoint(approachLength, 0)];
  // 正方形の平板を誘導ブロックの両側に敷く。目地は細く、縁石と別の高さで納める。
  for (let lane = 0; lane < 8; lane++) {
    pavingBand(mb, hf, walk, (lane - 3.5) * 0.53, 0.52, lane % 3 === 0 ? 0xa39e91 : 0xaaa69b, 0.012, 0.012);
  }
  pavingBand(mb, hf, entranceHedge, 0, 2.12, 0x635746, 0.021);
  for (const side of [-2.21, 2.21]) pavingBand(mb, hf, walk, side, 0.18, 0x92918a, 0.032, 0.012);
  pavingBand(mb, hf, okabeHedge, 0, 1.9, 0x625744, 0.028);
  const guide: [number, number][] = [
    approachPoint(approachLength, -0.85),
    [-95.7, -101.9],
    [-75.65, -94.15],
    [-72.7, -74.9],
    [-73.8, -73.1],
  ];
  pavingBand(mb, hf, guide, 0, 0.31, 0xc8a059, 0.045, 0.009);
  for (const side of [-0.09, 0, 0.09]) pavingBand(mb, hf, guide, side, 0.024, 0xe0b967, 0.054);
  for (const bed of okabeBeds) pavingBand(mb, hf, [...bed, bed[0]], 0, 0.18, 0x909184, 0.06, 0.018);
  // 左縁の短い手すり。斜面に沿って支柱と握りをつなぐ。
  const a = ground(3, -2.22);
  const b = ground(8, -2.22);
  addRail(mb, a, b, 0.78, 0xbfc2bd, [0.78]);
  collision.addSegment(a[0], a[2], b[0], b[2], Math.max(a[1], b[1]) + 0.78);

  // 誘導ブロックとその縦リブ。短い区間ごとに地表をサンプリングする。
  const strip = (along: number, end: number, right: number, width: number, lift: number): void => {
    mb.quadPoints(
      ground(along, right - width / 2, lift),
      ground(along, right + width / 2, lift),
      ground(end, right + width / 2, lift),
      ground(end, right - width / 2, lift),
    );
  };
  for (let along = 0; along < approachLength; along += 0.6) {
    const end = Math.min(along + 0.59, approachLength);
    setHex(mb, 0xd4af5e);
    strip(along, end, -0.85, 0.31, 0.035);
    setHex(mb, 0xe9c777);
    for (const right of [-0.94, -0.88, -0.82, -0.76]) strip(along, end, right, 0.023, 0.045);
  }
}

// ---------------------------------------------------------------- すずかけ門
function addGate(mb: MeshBuilder, signMesh: MeshBuilder, signs: SignAtlas, hf: Heightfield, collision: CollisionWorld): void {
  const rot = Math.atan2(-gateForward.z, gateForward.x);
  const base = hf.heightAt(...gatePoint(0, 0));
  const box = (along: number, right: number, y: number, length: number, width: number, height: number, color: number): void => {
    const [x, z] = gatePoint(along, right);
    setHex(mb, color);
    mb.box(x, y, z, length, height, width, rot);
  };

  // 駅側に銘板を向けた壁が、通路に沿って奥へ折れる。白い笠木も壁の幅に合わせる。
  const top = base + 3.65;
  const panel = signs.add(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#dad9d2';
    ctx.fillRect(0, 0, w, h);
    const rand = mulberry32(604);
    for (let i = 0; i < 2400; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(70,66,59,.035)' : 'rgba(255,255,250,.08)';
      ctx.fillRect(rand() * w, rand() * h, 1.5, 2 + rand() * 4);
    }
    ctx.strokeStyle = '#b1b0a9';
    ctx.strokeRect(0, 0, w, h);
    for (const x of [w / 4, (3 * w) / 4]) {
      for (const y of [h / 4, (3 * h) / 4]) {
        ctx.fillStyle = '#aaa9a3';
        ctx.beginPath();
        ctx.arc(x, y, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
  const wallRun = (along: number, right: number, length: number, width: number, front: boolean): void => {
    box(along, right, base - 0.4, length, width, top - base + 0.4, 0xc6c5bf);
    box(along, right, top, length + 0.16, width + 0.16, 0.19, 0xe0ded4);
    const span = front ? width : length;
    const cols = Math.ceil(span / 1.4);
    const normal = front ? [-gateForward.x, -gateForward.z] : [gateForward.z, -gateForward.x];
    for (let i = 0; i < cols; i++) {
      const offset = ((i + 0.5) / cols - 0.5) * span;
      const [x, z] = front ? gatePoint(along - length / 2 - 0.004, right + offset) : gatePoint(along + offset, right - width / 2 - 0.004);
      for (let j = 0; j < 3; j++) {
        const h = (top - base) / 3;
        addSignQuad(signMesh, x, base + (j + 0.5) * h, z, span / cols, h, normal[0], normal[1], panel);
      }
    }
    const ring = [
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
    ].flatMap(([a, r]) => gatePoint(along + (a * length) / 2, right + (r * width) / 2));
    collision.addRing(ring, top + 0.15);
  };
  wallRun(1.7, 4.42, 0.46, 4.42, true);
  wallRun(8.2, 2.42, 12.6, 0.46, false);

  const plate = signs.add(512, 64, (ctx, w, h) => {
    ctx.fillStyle = '#adada6';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#363732';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 30px "Noto Sans JP", sans-serif';
    ctx.fillText('東京科学大学　横浜キャンパス', w / 2, h / 2);
  });
  const [px, pz] = gatePoint(1.457, 4.75);
  addSignQuad(signMesh, px, base + 2.12, pz, 2.2, 0.26, -gateForward.x, -gateForward.z, plate);

  // 通路側の壁面に掲示された案内用紙。
  for (const along of [4.8, 10.7]) {
    box(along, 2.18, base + 1.05, 0.46, 0.022, 0.69, 0x898c88);
    box(along, 2.167, base + 1.07, 0.42, 0.01, 0.65, 0xd9dbd5);
  }

  // 大判の敷石。誘導ブロックは車止めの切れ目を通し、駅側の縁に警告ブロックを置く。
  for (let i = 0; i < 28; i++) {
    const along = -1.5 + i * 0.6;
    const last = along < 1.5 ? 10 : 3;
    for (let j = -4; j <= last; j++) {
      const right = (j + 0.5) * 0.6;
      const y = hf.heightAt(...gatePoint(along, right));
      const shade = [0x96958d, 0xa7a39a, 0x9e9c92][hash2(i, j) % 3];
      box(along, right, y + 0.014, 0.591, 0.591, 0.015, shade);
    }
    box(along, -0.68, base + 0.034, 0.59, 0.3, 0.014, 0xd8b359);
    for (const r of [-0.77, -0.71, -0.65, -0.59]) box(along, r, base + 0.049, 0.55, 0.023, 0.007, 0xe5c574);
  }
  box(-1.51, -0.68, base + 0.056, 0.54, 1.76, 0.012, 0xddba66);
  for (const right of [-1.82, 0.68, 2.95]) {
    const [x, z] = gatePoint(-1.02, right);
    setHex(mb, 0x969690);
    mb.cylinder(x, base + 0.03, z, 0.19, 0.19, 0.39, 12);
    mb.cylinder(x, base + 0.42, z, 0.19, 0.15, 0.095, 12);
    mb.cylinder(x, base + 0.515, z, 0.15, 0.065, 0.067, 12, true);
    collision.addCircle(x, z, 0.19, base + 0.59);
  }
  // 壁側の道路際に並ぶ、反射帯つきのオレンジ色のポール。
  for (let i = 0; i < 4; i++) {
    const [x, z] = gatePoint(-1.95 - i * 0.2, 3.65 + i * 0.78);
    const y = hf.heightAt(x, z);
    setHex(mb, 0xd66136);
    mb.cylinder(x, y, z, 0.11, 0.07, 0.065, 8, true);
    mb.cylinder(x, y + 0.05, z, 0.055, 0.052, 0.67, 8, true);
    setHex(mb, 0xe4ddd0);
    for (const h of [0.43, 0.59]) mb.cylinder(x, y + h, z, 0.056, 0.056, 0.048, 8);
    collision.addCircle(x, z, 0.07, y + 0.72);
  }
  // 歩道の奥に見える3枚の自立式案内板は、互い違いにして歩行幅を取る。
  for (const [along, right] of [
    [7.8, -1.58],
    [10, 0.05],
    [7.8, 1.65],
  ]) {
    box(along, right, base + 0.03, 0.42, 0.56, 0.16, 0x42484a);
    box(along, right, base + 0.19, 0.1, 0.49, 0.85, 0x74797b);
    box(along - 0.054, right, base + 0.31, 0.012, 0.4, 0.65, 0xdedfd8);
    const [x, z] = gatePoint(along, right);
    collision.addCircle(x, z, 0.29, base + 1.04);
  }
}

function nearestRoadPoint(
  roads: RoadData[],
  x: number,
  z: number,
): { road: RoadData; x: number; z: number; dist: number; dx: number; dz: number } | null {
  let best: { road: RoadData; x: number; z: number; dist: number; dx: number; dz: number } | null = null;
  for (const road of roads) {
    const p = road.p;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ex = p[i + 2] - p[i];
      const ez = p[i + 3] - p[i + 1];
      const l2 = ex * ex + ez * ez;
      if (l2 === 0) continue;
      const t = Math.max(0, Math.min(1, ((x - p[i]) * ex + (z - p[i + 1]) * ez) / l2));
      const qx = p[i] + ex * t;
      const qz = p[i + 1] + ez * t;
      const dist = Math.hypot(x - qx, z - qz);
      if (!best || dist < best.dist) {
        const len = Math.sqrt(l2);
        best = { road, x: qx, z: qz, dist, dx: ex / len, dz: ez / len };
      }
    }
  }
  return best;
}

/** J2・J3棟 2階玄関1と、坂からG地区へ折れる分岐の目印。 */
function addJ23Entrance(mb: MeshBuilder, signMesh: MeshBuilder, signs: SignAtlas, hf: Heightfield, collision: CollisionWorld): void {
  const floor = hf.heightAt(...rampPoint(0));
  const rot = Math.atan2(doorNormal[0], doorNormal[1]);
  const box = (out: number, right: number, up: number, width: number, height: number, depth: number, hex: number): void => {
    const [x, z] = entrancePoint(out, right);
    setHex(mb, hex);
    mb.box(x, floor + up, z, width, height, depth, rot, true, true);
  };
  // 塔の間から張り出す二層分のガラスとアルミの方立。自動扉の前に庇がかかる。
  box(-0.33, 0, -0.25, 7.8, 6.75, 4.26, 0x73949a);
  box(-0.33, 0, 6.48, 7.92, 0.2, 4.38, 0xbcc4c4);
  for (const right of [-3.9, -2.6, -1.3, 0, 1.3, 2.6, 3.9]) box(1.82, right, 0, 0.1, 6.5, 0.12, 0xd7dcdb);
  for (const up of [2.85, 3.55, 5.85]) box(1.82, 0, up, 7.86, 0.1, 0.12, 0xd7dcdb);
  for (const right of [-3.91, 3.91]) {
    for (const out of [-2.36, -1, 0.4]) box(out, right, 0, 0.1, 6.5, 0.1, 0xd7dcdb);
    box(-0.33, right, 3.55, 0.12, 0.1, 4.26, 0xd7dcdb);
  }
  box(1.91, 0, 0, 4.35, 2.7, 0.13, 0x929da0);
  for (const right of [-1.53, -0.51, 0.51, 1.53]) box(2, right, 0.12, 0.96, 2.43, 0.07, 0x334b53);
  // ガラス扉の注意帯と、写真で戸先側に見える掲示。
  box(2.043, 0, 0.94, 4.05, 0.045, 0.015, 0xb4bdbb);
  for (const right of [-0.74, 1.38]) box(2.045, right, 1.45, 0.21, 0.3, 0.018, 0xe0e1dc);
  box(2.83, 0, 2.93, 5.3, 0.36, 2.5, 0xc2c7ca);
  for (const right of [-2.54, 2.54]) {
    box(3.92, right, 0, 0.13, 2.96, 0.13, 0xc8cdd0);
    collision.addCircle(...entrancePoint(3.92, right), 0.09, floor + 2.96);
  }
  collision.addRing(
    [entrancePoint(2.04, -3.92), entrancePoint(2.04, 3.92), entrancePoint(-2.4, 3.92), entrancePoint(-2.4, -3.92)].flat(),
    floor + 6.7,
  );

  // 右縁の腰掛けは一段ずつ水平、握りは坂と同じ勾配で連続する。
  const atRail = (d: number): number[] => {
    const [x, z] = rampPoint(d, 2.25);
    return [x, hf.heightAt(x, z), z];
  };
  const railRot = Math.atan2(-rampOut[1], rampOut[0]);
  for (let d = 4; d < 32; d += 3.5) {
    const a = atRail(d);
    const b = atRail(d + 3.5);
    const [x, z] = rampPoint(d + 1.75, 2.55);
    const top = a[1] + 0.3;
    setHex(mb, 0xa6a7a1);
    mb.box(x, b[1] - 0.32, z, 3.46, top - b[1] + 0.32, 0.85, railRot);
    setHex(mb, 0x696153);
    mb.box(x, top, z, 3.47, 0.07, 0.89, railRot);
    addRail(mb, a, b, 0.93, 0xa6adb0, [0.93]);
    collision.addSegment(a[0], a[2], b[0], b[2], Math.max(a[1], b[1]) + 0.93);
  }

  // 写真の明るい舗装帯は腰掛けの内側で戸口まで連続し、小径の林側には側溝が見える。
  pavingBand(mb, hf, [rampPoint(32, 1.55), rampPoint(3, 1.55)], 0, 1.04, 0xc6c1b4, 0.044, 0.009);
  const wooded = woodlandPath.slice(1);
  pavingBand(mb, hf, wooded, -1.04, 0.23, 0x8f9187, 0.05, 0.012);
  pavingBand(mb, hf, wooded, -1.04, 0.09, 0x4c5752, 0.058);
  // 左の案内柱を分岐の玄関側に立て、どちらからも曲がり口を塞がない。
  const [sx, sz] = rampPoint(forkDistance - 2.8, -2.45);
  const sy = hf.heightAt(sx, sz);
  const signRot = Math.atan2(rampOut[0], rampOut[1]);
  setHex(mb, 0x687579);
  mb.cylinder(sx, sy - 0.1, sz, 0.07, 0.07, 2.15, 8, true);
  const labels = ['↑  J2・J3棟', '←  G地区'];
  for (const [i, label] of labels.entries()) {
    const y = sy + 2.12 - i * 0.24;
    setHex(mb, i === 0 ? 0x345578 : 0x366b50);
    mb.box(sx, y - 0.105, sz, 1.12, 0.21, 0.08, signRot);
    const uv = signs.add(192, 36, (ctx, w, h) => {
      ctx.fillStyle = i === 0 ? '#345578' : '#366b50';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 25px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, w / 2, h / 2);
    });
    addSignQuad(signMesh, sx + rampOut[0] * 0.045, y, sz + rampOut[1] * 0.045, 1.12, 0.21, ...rampOut, uv);
  }
  collision.addCircle(sx, sz, 0.08, sy + 2.23);
  // 鎖は分岐の手前と奥で切れ、左の小径への入口は開いている。
  for (const [start, end] of [
    [6.7, 10],
    [19, 22.2],
    [22.2, 25.5],
  ]) {
    const a = rampPoint(start, -2),
      b = rampPoint(end, -2);
    const point = (t: number) => {
      const x = a[0] + (b[0] - a[0]) * t,
        z = a[1] + (b[1] - a[1]) * t;
      return [x, hf.heightAt(x, z) + 0.47 - 0.15 * 4 * t * (1 - t), z];
    };
    setHex(mb, 0x535650);
    for (let n = 0; n < 4; n++) railSpan(mb, point(n / 4), point((n + 1) / 4), 0.024);
    collision.addSegment(...a, ...b, Math.max(hf.heightAt(...a), hf.heightAt(...b)) + 0.47);
  }
  for (const d of [6.7, 10, 19, 22.2, 25.5]) {
    const [x, z] = rampPoint(d, -2);
    const y = hf.heightAt(x, z);
    setHex(mb, 0x484c47);
    mb.cylinder(x, y - 0.08, z, 0.09, 0.09, 0.69, 8, true);
    collision.addCircle(x, z, 0.09, y + 0.61);
  }
  for (const [x, z] of [rampPoint(28, -2.2), [23.4, 147.8], [37, 136.2]]) {
    const y = hf.heightAt(x, z);
    setHex(mb, 0xc7c8bf);
    mb.cylinder(x, y - 0.08, z, 0.105, 0.105, 0.94, 8, true);
    setHex(mb, 0x747978);
    for (const h of [0.7, 0.76, 0.82]) mb.cylinder(x, y + h, z, 0.108, 0.108, 0.024, 8);
    collision.addCircle(x, z, 0.105, y + 0.86);
  }
}

function addJ23RearEntrance(mb: MeshBuilder, hf: Heightfield, collision: CollisionWorld): void {
  const rot = Math.atan2(doorNormal[0], doorNormal[1]);
  // 公式の3階玄関3。奥のガラス戸まで廊下が続き、庇と側壁の下を歩ける。
  const rearY = hf.heightAt(...rearCourtPoint(-37));
  const rearBox = (out: number, side: number, up: number, width: number, height: number, depth: number, color: number): void => {
    const [x, z] = rearCourtPoint(out, side);
    setHex(mb, color);
    mb.box(x, rearY + up, z, width, height, depth, rot, true, true);
  };
  const middle = 0.66;
  rearBox(-25.5, middle, 3.25, 5.55, 0.54, 20.3, 0xbfc0bd);
  rearBox(-35.8, middle, 2.91, 6.45, 0.3, 2.1, 0xd1d2ce);
  for (const side of [middle - 2.46, middle + 2.46]) {
    rearBox(-24.75, side, 0, 0.24, 3.3, 19.9, 0xcacac5);
    collision.addSegment(...rearCourtPoint(-34.7, side), ...rearCourtPoint(-14.8, side), rearY + 3.3);
    for (let out = -32.8; out < -16; out += 3.2) rearBox(out, side + (side < middle ? 0.13 : -0.13), 1.16, 0.05, 1.22, 2.35, 0x919c9f);
  }
  // 庇の下の風除室。戸の位置で当たり判定を止める。
  rearBox(-30.9, middle, -0.02, 4.82, 2.96, 0.2, 0x8d9697);
  for (const side of [-1.08, 0, 1.08, 2.16]) rearBox(-31.03, side, 0.11, 1.01, 2.55, 0.055, 0x425b63);
  rearBox(-31.08, middle, 1.03, 4.55, 0.054, 0.05, 0xc8cac5);
  collision.addSegment(...rearCourtPoint(-31.08, middle - 2.46), ...rearCourtPoint(-31.08, middle + 2.46), rearY + 2.94);
  for (const side of [middle - 2.9, middle + 2.9]) {
    rearBox(-35.2, side, 0, 0.2, 2.96, 0.28, 0xb5b7b6);
    collision.addCircle(...rearCourtPoint(-35.2, side), 0.15, rearY + 2.96);
  }
  const pavers = [0xb38e75, 0xab9a85, 0xbda58a, 0xb99a82, 0x9d9690];
  for (let row = 0; row < 10; row++) {
    const out = -34.1 - row * 0.32;
    for (let col = 0; col < 14; col++) {
      const right = middle + (col - 6.5) * 0.46 + (row % 2) * 0.23;
      rearBox(out, right, 0.004, 0.449, 0.027, 0.308, pavers[hash2(row, col) % pavers.length]);
    }
  }
  // 玄関4は右の塔の小さな片開き扉。格子柵の脇を歩いて近寄れる。
  rearBox(-34.9, -13.8, 0, 1.68, 2.43, 0.23, 0x969c9b);
  rearBox(-35.03, -13.8, 0.07, 1.42, 2.27, 0.08, 0x37494c);
  rearBox(-35.09, -13.8, 1.24, 0.62, 0.25, 0.03, 0xb9c3bc);
  rearBox(-35.24, -13.8, 2.56, 2.05, 0.14, 1.03, 0xa9aca8);
  for (const side of [-14.94, -12.66]) {
    const a = rearCourtPoint(-38.1, side),
      b = rearCourtPoint(-35.1, side);
    addRail(mb, [a[0], rearY, a[1]], [b[0], rearY, b[1]], 0.87, 0x9fa7a7, [0.44, 0.87]);
    collision.addSegment(...a, ...b, rearY + 0.87);
  }
}

// ---------------------------------------------------------------- 棟名サイン
function addBuildingSigns(
  mb: MeshBuilder,
  signMesh: MeshBuilder,
  signs: SignAtlas,
  json: CampusJson,
  hf: Heightfield,
  roads: RoadData[],
  collision: CollisionWorld,
): void {
  const seen = new Set<string>();
  for (const b of json.buildings) {
    if (!b.c || !b.n) continue;
    const code = b.n.replace(/(高層棟|本棟|棟)$/, '');
    if (!/^[A-Z]/.test(code) || seen.has(code)) continue;
    seen.add(code);
    if (b.n === 'H2棟') {
      // 玄関2-2のガラス戸脇にある購買案内。
      const uv = signs.add(150, 100, (ctx, w, h) => {
        ctx.fillStyle = '#f3f0e5';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#42734f';
        ctx.fillRect(0, 0, w, 13);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#252d28';
        ctx.font = 'bold 28px sans-serif';
        ctx.fillText('生協購買', w / 2, 54);
        ctx.font = '15px sans-serif';
        ctx.fillText('CO-OP SHOP', w / 2, 80);
      });
      const x = 8.18,
        z = 53.99;
      addSignQuad(signMesh, x, hf.heightAt(x, z) + 1.52, z, 0.93, 0.62, 0.629, 0.777, uv);
    }
    if (b.n === 'R3本棟') {
      // 中庭の写真では左端の塔屋に白い「R3」の切り文字が載る。
      const uv = signs.add(180, 104, (ctx, w, h) => {
        ctx.fillStyle = '#bcbcb7';
        ctx.fillRect(0, 0, w, h);
        ctx.font = 'bold 82px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#777a78';
        ctx.fillText('R3', w / 2 + 2, h / 2 + 3);
        ctx.fillStyle = '#f6f6f0';
        ctx.fillText('R3', w / 2, h / 2);
      });
      // PLATEAU中庭側北隅から壁沿いに1.4 m。銘板は塔屋の表面に沿わせる。
      const tx = -23.58 / Math.hypot(23.58, 19.51);
      const tz = 19.51 / Math.hypot(23.58, 19.51);
      addSignQuad(signMesh, -19.22 + tx * 1.4 - tz * 0.35, b.t - 0.13, 19.58 + tz * 1.4 + tx * 0.35, 2.55, 1.45, -tz, tx, uv);
    }
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < b.r.length; i += 2) {
      cx += b.r[i];
      cz += b.r[i + 1];
    }
    cx /= b.r.length / 2;
    cz /= b.r.length / 2;
    const hit = nearestRoadPoint(roads, cx, cz);
    if (!hit || hit.dist > 70) continue;
    // 道から建物側へ少し入ったところに、道を向けて立てる
    let tx = cx - hit.x;
    let tz = cz - hit.z;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    const off = hit.road.w / 2 + 0.9;
    const x = hit.x + tx * off;
    const z = hit.z + tz * off;
    if (signedDistanceToPolygon(x, z, b.r) < 0.6) continue;
    const y = hf.heightAt(x, z);
    const area = code[0];
    const face = signs.add(160, 512, (ctx, w, h) => {
      ctx.fillStyle = '#d6d8d9';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = AREA_COLORS[area] ?? '#555b61';
      ctx.fillRect(20, 24, w - 40, w - 40);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 84px "Helvetica Neue", Arial, sans-serif';
      ctx.fillText(area, w / 2, 24 + (w - 40) / 2 + 4);
      ctx.fillStyle = '#2a2e33';
      const parts = code.split(/[・-]/);
      ctx.font = `700 ${code.length > 3 ? 46 : 68}px "Helvetica Neue", Arial, "Hiragino Sans", sans-serif`;
      if (code.length > 5) {
        ctx.fillText(parts.slice(0, Math.ceil(parts.length / 2)).join('・'), w / 2, 232);
        ctx.fillText(parts.slice(Math.ceil(parts.length / 2)).join('-'), w / 2, 292);
      } else ctx.fillText(code, w / 2, 250);
      ctx.font = '500 26px "Hiragino Sans", "Noto Sans JP", sans-serif';
      ctx.fillStyle = '#4a4f55';
      ctx.fillText('棟', w / 2, code.length > 5 ? 352 : 318);
    });
    const rot = Math.atan2(-hit.dz, hit.dx);
    setHex(mb, 0xc4c6c7);
    mb.box(x, y - 0.2, z, 0.5, 1.9, 0.16, rot);
    addSignQuad(signMesh, x - tx * 0.085, y + 0.9, z - tz * 0.085, 0.46, 1.5, -tx, -tz, face);
    addSignQuad(signMesh, x + tx * 0.085, y + 0.9, z + tz * 0.085, 0.46, 1.5, tx, tz, face);
    collision.addCircle(x, z, 0.3, y + 1.7);
  }
}

// ---------------------------------------------------------------- 街灯
function addLamps(
  mb: MeshBuilder,
  lamps: MeshBuilder,
  hf: Heightfield,
  roads: RoadData[],
  lampBlocked: (x: number, z: number) => boolean,
  collision: CollisionWorld,
): number[] {
  const placed: number[] = [];
  const heads: number[] = [];
  for (const road of roads) {
    if (road.noLamps || !['service', 'footway', 'pedestrian', 'unclassified', 'tertiary'].includes(road.k) || road.sv === 'parking_aisle')
      continue;
    const walk = road.k === 'footway' || road.k === 'pedestrian';
    const spacing = walk ? 22 : 30;
    const p = road.p;
    let dist = spacing * 0.5;
    let side = hash2(p[0], p[1]) % 2 ? 1 : -1;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ex = p[i + 2] - p[i];
      const ez = p[i + 3] - p[i + 1];
      const len = Math.hypot(ex, ez);
      if (len < 0.01) continue;
      while (dist < len) {
        const t = dist / len;
        const off = road.w / 2 + 0.55;
        const roadX = p[i] + ex * t;
        const roadZ = p[i + 1] + ez * t;
        const x = roadX + (-ez / len) * off * side;
        const z = roadZ + (ex / len) * off * side;
        dist += spacing;
        side = -side;
        if (lampBlocked(x, z)) continue;
        let tooClose = false;
        for (let k = 0; k < placed.length; k += 2) {
          if (Math.hypot(placed[k] - x, placed[k + 1] - z) < 9) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        placed.push(x, z);
        const y = hf.heightAt(x, z);
        const h = walk ? 3.6 : 5.2;
        setHex(mb, 0x4b5157);
        mb.cylinder(x, y - 0.2, z, 0.075, 0.055, h + 0.2, 6);
        // 灯具は道の側へ少し張り出す
        const ax = (roadX - x) / off;
        const az = (roadZ - z) / off;
        const armRot = Math.atan2(-az, ax);
        const reach = walk ? 0.88 : 1.4;
        mb.box(x + (ax * reach) / 2, y + h - 0.06, z + (az * reach) / 2, reach, 0.06, 0.07, armRot);
        lamps.color(1, 1, 1, 1);
        const headX = x + ax * reach,
          headZ = z + az * reach;
        lamps.box(headX, y + h - 0.16, headZ, 0.46, 0.1, 0.2, armRot, true, true);
        heads.push(headX, y + h - 0.3, headZ);
        collision.addCircle(x, z, 0.1, y + h);
      }
      dist -= len;
    }
  }
  return heads;
}

// ---------------------------------------------------------------- 駐車している車
function addCars(mb: MeshBuilder, json: CampusJson, hf: Heightfield, collision: CollisionWorld): void {
  const rand = mulberry32(2026);
  for (const car of parkedCars(json.areas)) {
    const { x, z, dx, dz, length, width } = car;
    const y = hf.heightAt(x, z);
    const tall = rand() < 0.35;
    addCar(mb, x, y, z, Math.atan2(-dz, dx), CAR_COLORS[Math.floor(rand() * CAR_COLORS.length)], length, width, tall);
    collision.addRing(
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].flatMap(([u, v]) => [x + (dx * u * length) / 2 - (dz * v * width) / 2, z + (dz * u * length) / 2 + (dx * v * width) / 2]),
      y + (tall ? 1.63 : 1.35),
    );
  }
}

/** 箱 2 つとタイヤで作る簡単な乗用車 (全長 4.3 m 前後) */
function addCar(
  mb: MeshBuilder,
  x: number,
  y: number,
  z: number,
  rot: number,
  color: number,
  len: number,
  wid: number,
  tall: boolean,
): void {
  setHex(mb, color);
  mb.box(x, y + 0.28, z, len, tall ? 0.72 : 0.56, wid, rot);
  // キャビン (窓ガラスの色)
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const shift = tall ? 0.1 : -0.15;
  setHex(mb, 0x1c2227);
  mb.box(x + c * shift, y + (tall ? 1.0 : 0.84), z - s * shift, len * (tall ? 0.72 : 0.5), tall ? 0.58 : 0.46, wid * 0.9, rot);
  setHex(mb, color, 0.92);
  mb.box(x + c * shift, y + (tall ? 1.58 : 1.3), z - s * shift, len * (tall ? 0.7 : 0.44), 0.05, wid * 0.88, rot);
  // タイヤ
  setHex(mb, 0x151617);
  for (const fx of [-1, 1]) {
    for (const fz of [-1, 1]) {
      const lx = fx * len * 0.32;
      const lz = fz * (wid / 2 - 0.08);
      mb.box(x + lx * c + lz * s, y, z - lx * s + lz * c, 0.62, 0.62, 0.2, rot);
    }
  }
}

// ---------------------------------------------------------------- 自販機・ポスト・バス停など
function addSmallProps(mb: MeshBuilder, json: CampusJson, hf: Heightfield, collision: CollisionWorld): void {
  const roads = json.roads.filter((r) => !r.br && !r.tn);
  const VENDING = [0xe9eef2, 0xc23b3b, 0x2b62b0, 0xf2f2ee];
  for (const p of json.pois) {
    if (!hf.contains(p.x, p.z)) continue;
    const y = hf.heightAt(p.x, p.z);
    const hit = nearestRoadPoint(roads, p.x, p.z);
    const rot = hit ? Math.atan2(-hit.dz, hit.dx) : 0;
    switch (p.k) {
      case 'vending': {
        setHex(mb, VENDING[hash2(p.x, p.z) % VENDING.length]);
        mb.box(p.x, y, p.z, 1.0, 1.83, 0.72, rot);
        collision.addCircle(p.x, p.z, 0.6, y + 1.8);
        break;
      }
      case 'post_box': {
        setHex(mb, 0xc8102e);
        mb.box(p.x, y + 0.75, p.z, 0.5, 0.62, 0.45, rot);
        mb.cylinder(p.x, y, p.z, 0.09, 0.09, 0.75, 8);
        collision.addCircle(p.x, p.z, 0.35, y + 1.4);
        break;
      }
      case 'bollard': {
        setHex(mb, 0xc9cdd0);
        mb.cylinder(p.x, y, p.z, 0.07, 0.07, 0.8, 8, true);
        collision.addCircle(p.x, p.z, 0.1, y + 0.8);
        break;
      }
      case 'bus_stop': {
        setHex(mb, 0x8a9096);
        mb.cylinder(p.x, y, p.z, 0.04, 0.04, 2.5, 6);
        setHex(mb, 0xe9a23b);
        mb.box(p.x, y + 2.1, p.z, 0.5, 0.5, 0.04, rot);
        setHex(mb, 0xf2f2ee);
        mb.box(p.x, y + 1.25, p.z, 0.42, 0.7, 0.04, rot);
        mb.cylinder(p.x, y, p.z, 0.2, 0.2, 0.12, 10, true);
        collision.addCircle(p.x, p.z, 0.2, y + 2.4);
        break;
      }
      case 'signal': {
        setHex(mb, 0x8d9398);
        mb.cylinder(p.x + 3.2, y, p.z + 3.2, 0.1, 0.08, 5.6, 8);
        setHex(mb, 0x2a2d30);
        mb.box(p.x + 3.2, y + 5.0, p.z + 3.2, 1.25, 0.45, 0.25, rot);
        break;
      }
      default:
        break;
    }
  }
}

// ---------------------------------------------------------------- 柵・ガードレール
function addBarriers(mb: MeshBuilder, json: CampusJson, hf: Heightfield, collision: CollisionWorld): void {
  for (const b of json.barriers) {
    const p = b.p;
    if (b.k === 'bollard') {
      for (let i = 0; i < p.length; i += 2) {
        const y = hf.heightAt(p[i], p[i + 1]);
        setHex(mb, 0xc9cdd0);
        mb.cylinder(p[i], y, p[i + 1], 0.07, 0.07, 0.8, 8, true);
        collision.addCircle(p[i], p[i + 1], 0.1, y + 0.8);
      }
      continue;
    }
    const height = b.k === 'guard_rail' ? 0.8 : 1.6;
    const color = b.k === 'guard_rail' ? 0xe6e7e4 : 0x3c4146;
    for (let i = 0; i + 3 < p.length; i += 2) {
      if (!hf.contains(p[i], p[i + 1]) || !hf.contains(p[i + 2], p[i + 3])) continue;
      const a = [p[i], hf.heightAt(p[i], p[i + 1]), p[i + 1]];
      const c = [p[i + 2], hf.heightAt(p[i + 2], p[i + 3]), p[i + 3]];
      addRail(mb, a, c, height, color);
      collision.addSegment(a[0], a[2], c[0], c[2], Math.max(a[1], c[1]) + height);
    }
  }
}

// ---------------------------------------------------------------- 横断歩道
/** 最寄りの車道に直交する白い縞を、路面のすぐ上に置く */
function addCrosswalks(mb: MeshBuilder, json: CampusJson, hf: Heightfield): void {
  const roads = json.roads.filter(
    (r) => !r.br && !r.tn && ['trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service'].includes(r.k),
  );
  setHex(mb, 0xe4e4df);
  for (const p of json.pois) {
    if (p.k !== 'crossing' || !hf.contains(p.x, p.z)) continue;
    const hit = nearestRoadPoint(roads, p.x, p.z);
    if (!hit || hit.dist > 4) continue;
    const { dx, dz } = hit;
    const nx = -dz;
    const nz = dx;
    const stripes = Math.max(3, Math.floor((hit.road.w - 0.5) / 0.9));
    for (let i = 0; i < stripes; i++) {
      const off = (i - (stripes - 1) / 2) * 0.9;
      const cx = hit.x + nx * off;
      const cz = hit.z + nz * off;
      const corner = (a: number, b: number): number[] => {
        const x = cx + dx * a + nx * b;
        const z = cz + dz * a + nz * b;
        return [x, hf.heightAt(x, z) + 0.035, z];
      };
      const q = [corner(-1.6, -0.225), corner(1.6, -0.225), corner(1.6, 0.225), corner(-1.6, 0.225)];
      // どちら回りでも表になるよう、上向きになる順で追加する
      const up = (q[1][0] - q[0][0]) * (q[3][2] - q[0][2]) - (q[1][2] - q[0][2]) * (q[3][0] - q[0][0]);
      if (up < 0) mb.quadPoints(q[0], q[1], q[2], q[3]);
      else mb.quadPoints(q[0], q[3], q[2], q[1]);
    }
  }
}

// ---------------------------------------------------------------- 送電鉄塔
function addPylons(mb: MeshBuilder, json: CampusJson, hf: Heightfield): void {
  for (const p of json.pois) {
    if (p.k !== 'pylon' || !hf.contains(p.x, p.z)) continue;
    const y = hf.heightAt(p.x, p.z);
    const H = 46;
    const leg = (t: number): number => 4.2 * (1 - t) + 0.7 * t; // 中心から脚までの距離
    setHex(mb, 0xb9bec2);
    const strut = (a: number[], b: number[]): void => {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dz = b[2] - a[2];
      const len = Math.hypot(dx, dy, dz);
      const w = 0.09;
      // 細い四角柱を 2 枚の交差した板で代用する
      const nx = Math.abs(dy) > len * 0.9 ? 1 : -dz / (Math.hypot(dx, dz) || 1);
      const nz = Math.abs(dy) > len * 0.9 ? 0 : dx / (Math.hypot(dx, dz) || 1);
      for (const [ox, oy, oz] of [
        [nx * w, 0, nz * w],
        [0, w, 0],
      ]) {
        const q0 = [a[0] - ox, a[1] - oy, a[2] - oz];
        const q1 = [b[0] - ox, b[1] - oy, b[2] - oz];
        const q2 = [b[0] + ox, b[1] + oy, b[2] + oz];
        const q3 = [a[0] + ox, a[1] + oy, a[2] + oz];
        mb.quadPoints(q0, q1, q2, q3);
        mb.quadPoints(q3, q2, q1, q0);
      }
    };
    const levels = 9;
    for (let i = 0; i < levels; i++) {
      const t0 = i / levels;
      const t1 = (i + 1) / levels;
      const r0 = leg(t0);
      const r1 = leg(t1);
      const y0 = y + t0 * H;
      const y1 = y + t1 * H;
      const corners = [
        [1, 1],
        [1, -1],
        [-1, -1],
        [-1, 1],
      ];
      for (let c = 0; c < 4; c++) {
        const [sx, sz] = corners[c];
        const [tx, tz] = corners[(c + 1) % 4];
        strut([p.x + sx * r0, y0, p.z + sz * r0], [p.x + sx * r1, y1, p.z + sz * r1]);
        strut([p.x + sx * r0, y0, p.z + sz * r0], [p.x + tx * r1, y1, p.z + tz * r1]);
        strut([p.x + sx * r1, y1, p.z + sz * r1], [p.x + tx * r1, y1, p.z + tz * r1]);
      }
    }
    // 腕金 (電線を吊る横木)
    for (const [t, span] of [
      [0.74, 9],
      [0.86, 7.5],
      [0.97, 6],
    ]) {
      strut([p.x - span, y + t * H, p.z], [p.x + span, y + t * H, p.z]);
      strut([p.x - span, y + t * H, p.z], [p.x, y + (t + 0.05) * H, p.z]);
      strut([p.x + span, y + t * H, p.z], [p.x, y + (t + 0.05) * H, p.z]);
    }
  }
}
