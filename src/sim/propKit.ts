import { CanvasSource, Texture } from 'pixi.js';
import type { Heightfield } from './heightfield';
import { linearRgb } from './meshBuilder';
import type { MeshBuilder } from './meshBuilder';
import { hash2 } from './rng';

/**
 * 小物づくりの共通部品: 色の指定、文字入りサインのアトラス、手すり、帯状の舗装など。
 */

export const setHex = (mb: MeshBuilder, hex: number, k = 1): void => {
  const [r, g, b] = linearRgb(hex);
  mb.color(r * k, g * k, b * k, 1);
};

// ---------------------------------------------------------------- 文字入りのサイン
/** サインの文字を 1 枚のキャンバスにまとめて描く */
export class SignAtlas {
  /** キャンバスの大きさ。経路沿いの標識や掲示が増えて 2048 では収まらなくなったので、縦を広げてある */
  private static readonly WIDTH = 2048;
  private static readonly HEIGHT = 2560;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private x = 0;
  private y = 0;
  private rowH = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = SignAtlas.WIDTH;
    this.canvas.height = SignAtlas.HEIGHT;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas が使えません');
    this.ctx = ctx;
    ctx.fillStyle = '#888';
    ctx.fillRect(0, 0, SignAtlas.WIDTH, SignAtlas.HEIGHT);
  }

  /** w × h ピクセルの領域を確保して描き、UV の矩形 [u0, v0, u1, v1] を返す */
  add(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): [number, number, number, number] {
    if (this.x + w > SignAtlas.WIDTH) {
      this.x = 0;
      this.y += this.rowH + 4;
      this.rowH = 0;
    }
    if (this.y + h > SignAtlas.HEIGHT) console.warn(`サインのアトラスがいっぱいです (${w}×${h} を確保できません)`);
    const { ctx } = this;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    draw(ctx, w, h);
    ctx.restore();
    const rect: [number, number, number, number] = [
      (this.x + 1) / SignAtlas.WIDTH,
      (this.y + 1) / SignAtlas.HEIGHT,
      (this.x + w - 1) / SignAtlas.WIDTH,
      (this.y + h - 1) / SignAtlas.HEIGHT,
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
export function addSignQuad(
  mb: MeshBuilder,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  nx: number,
  nz: number,
  uv: number[],
): void {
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

/** 支柱と横桟だけの手すり */
export function addRail(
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
export function railSpan(mb: MeshBuilder, a: number[], b: number[], width: number): void {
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

/** 表裏どちらからも見える四角形 */
export function doubleQuad(mb: MeshBuilder, a: number[], b: number[], c: number[], d: number[]): void {
  mb.quadPoints(a, b, c, d);
  mb.quadPoints(d, c, b, a);
}

/** 箱形の歩行者トンネル: 床・側壁・天井と、両端の坑門 (土留めの壁) */

export function pavingBand(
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
