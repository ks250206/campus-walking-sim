import { Material3D, Mesh3D } from '@pixi/3d';
import { CanvasSource, Texture } from 'pixi.js';
import { buildingStyleFor } from './buildingStyles';
import { FACADE_STYLES } from './facade';
import { pointInPolygon } from './heightfield';
import { MeshBuilder, linearRgb } from './meshBuilder';
import { addSignQuad } from './propKit';
import type { BuildingData, CampusJson } from './types';

/**
 * 高層棟の階段・エレベータの塔 (コア) と、その上部に付く棟名の白い切り文字。
 *
 * PLATEAU の LOD1 は棟全体を一様な高さに立ち上げているが、実際はコアだけが屋上より 1 層ほど
 * 高く、棟名はその塔の上のほうに付いている。コアの平面は外形の出っ張り・くびれから読み取り、
 * 文字の付く塔と向きは、大学のアクセシビリティマップの外観写真と、大学の公開している空撮で
 * 確かめた。確かめられなかった面には文字を付けていない。文字はステンレスの切り文字で、
 * 見る向きによって明るくも暗くも見える。
 */

type Face = 'u+' | 'u-' | 'v+' | 'v-';

interface TowerSpec {
  /** 棟の長手方向 (ワールド座標の単位ベクトル)。v はその左 90° (= (-uz, ux)) */
  axis: [number, number];
  /** コアの範囲 [u0, u1, v0, v1] (外形の頂点の平均を原点とする) */
  cores: [number, number, number, number][];
  /** 屋上からの高さ。コアごとに変えるときは配列 */
  rise?: number | number[];
  /** 棟名を付けるコアと面 */
  label?: { text: string; core: number; faces: Face[]; width?: number };
}

const TOWERS: Record<string, TowerSpec> = {
  // 文字: 中央のコアの、北西の面 (空撮で確認)
  R1高層棟: {
    axis: [0.766, -0.643],
    cores: [
      [-28.2, -25.5, -5.7, 5.5],
      [-3.3, 2.9, -6.0, 5.5],
      [25.4, 29.3, -5.7, 5.7],
    ],
    label: { text: 'R1', core: 1, faces: ['v-'] },
  },
  // 文字: 岡部野営場前の広場から見て左寄りの塔 (写真で確認)
  R2高層棟: {
    axis: [-0.748, 0.664],
    cores: [
      [-32.4, -28.8, -6.3, 4.3],
      [-13.0, -8.2, -5.5, 5.2],
      [8.4, 13.0, -5.0, 5.7],
      [29.0, 32.3, -4.8, 6.0],
    ],
    // 北東のブロックは 1 階低く、その端の塔は本体の屋上と同じくらいの高さ
    rise: [2.9, 5.1, 4.2, 4.2],
    label: { text: 'R2', core: 1, faces: ['v+'] },
  },
  // 文字: 中庭側 (北西) から見て左端の塔 (写真で確認)
  R3本棟: {
    axis: [0.77, -0.638],
    cores: [
      [-19.4, -15.3, -5.6, 5.2],
      [15.3, 19.5, -5.3, 5.4],
    ],
    label: { text: 'R3', core: 1, faces: ['v-'] },
  },
  // 文字: 北東の端の塔。並木道の側から見える妻面 (写真で確認)
  B1高層棟: {
    axis: [-0.768, 0.64],
    cores: [
      [-23.5, -18.3, -6.2, 9.1],
      [18.7, 22.6, -14.7, 9.1],
    ],
    label: { text: 'B1', core: 0, faces: ['u-'] },
  },
  // B1 棟との継ぎ目の塔がひときわ高く、その北西の面に文字が付く (空撮で確認)
  B2高層棟: {
    axis: [-0.768, 0.641],
    cores: [
      [-22.7, -18.8, -9.1, 14.7],
      [18.2, 24.0, -9.1, 6.2],
    ],
    rise: [7.5, 3.8],
    label: { text: 'B2', core: 0, faces: ['v+'] },
  },
  // 文字: 北東の端の塔の、北西の面 (写真で確認)
  J1高層棟: {
    axis: [0.768, -0.641],
    cores: [
      [-22.8, -16.8, -7.1, 7.1],
      [16.7, 23.0, -7.1, 7.1],
    ],
    label: { text: 'J1', core: 1, faces: ['v-'] },
  },
  // 文字: 北東の端の塔。すずかけホールの側から見える妻面 (写真で確認)
  G1高層棟: {
    axis: [0.765, -0.645],
    cores: [
      [-29.2, -23.0, -5.8, 5.5],
      [23.1, 29.2, -5.7, 5.9],
    ],
    label: { text: 'G1', core: 1, faces: ['u+'] },
  },
  // 文字: 北東の端の塔の妻面 (空撮で確認)
  G2高層棟: {
    axis: [0.778, -0.629],
    cores: [
      [-21.2, -16.2, -5.6, 6.0],
      [15.9, 21.9, -6.1, 5.4],
    ],
    label: { text: 'G2', core: 1, faces: ['u+'] },
  },
  // 文字: 北東の端の塔の妻面 (空撮で確認)
  G3高層棟: {
    axis: [-0.781, 0.625],
    cores: [
      [-33.1, -26.9, -5.3, 6.6],
      [-2.7, 2.6, -5.8, 5.9],
      [27.5, 32.9, -6.4, 5.0],
    ],
    label: { text: 'G3', core: 0, faces: ['u-'] },
  },
  // 文字: 中庭に面した正面の中央、屋上の縁 (空撮で確認)。塔は無く、縁の立ち上がりに付く
  G5高層棟: {
    axis: [0.643, 0.765],
    cores: [[-3.5, 3.5, -11.05, -10.4]],
    rise: 1.9,
    label: { text: 'G5', core: 0, faces: ['v-'], width: 2.3 },
  },
  // 文字: 北西の端の塔の上部 (写真と空撮で確認)。塔の平面は推定
  S2棟: {
    axis: [0.642, 0.766],
    cores: [[-36.1, -32.0, -5.9, 3.0]],
    rise: 4.6,
    label: { text: 'S2', core: 0, faces: ['u-', 'v-'] },
  },
};

const isTowerBody = (b: BuildingData): boolean => Boolean(b.c && b.n && TOWERS[b.n] && b.t - b.b > 18);

/** コアの塔を個別に作る棟か (屋上に自動で置く塔屋は要らない) */
export function hasCoreTowers(b: BuildingData): boolean {
  return isTowerBody(b);
}

const LABEL_W = 192;
const LABEL_H = 112;

export function addNameTowers(mb: MeshBuilder, json: CampusJson): Mesh3D | null {
  const letters = new MeshBuilder({ uvs: true });
  const labels = Object.values(TOWERS).flatMap((t) => (t.label ? [t.label.text] : []));
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // 透明な地に太字。文字の形だけが残るよう、アルファで抜く
  ctx.font = '700 96px "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#e4e7e9';
  // 文字を少し太らせて、斜めや遠くからでも欠けないようにする
  ctx.strokeStyle = '#e4e7e9';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  const cell = (text: string): [number, number, number, number] => {
    const i = labels.indexOf(text);
    const x = (i % 5) * 204 + 2;
    const y = Math.floor(i / 5) * 124 + 2;
    return [x / canvas.width, y / canvas.height, (x + LABEL_W) / canvas.width, (y + LABEL_H) / canvas.height];
  };
  labels.forEach((text, i) => {
    const x = (i % 5) * 204 + 2 + LABEL_W / 2;
    const y = Math.floor(i / 5) * 124 + 2 + LABEL_H / 2 + 6;
    ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
  });

  for (const b of json.buildings) {
    if (!isTowerBody(b)) continue;
    const spec = TOWERS[b.n ?? ''];
    const n = b.r.length / 2;
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < n; i++) {
      cx += b.r[i * 2] / n;
      cz += b.r[i * 2 + 1] / n;
    }
    // 高さの違う部分に分けた棟は、分ける前の外形を基準にする
    if (b.origin) [cx, cz] = b.origin;
    const [ux, uz] = spec.axis;
    const vx = -uz;
    const vz = ux;
    const at = (u: number, v: number): [number, number] => [cx + ux * u + vx * v, cz + uz * u + vz * v];
    let area = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      area += b.r[i * 2] * b.r[j * 2 + 1] - b.r[j * 2] * b.r[i * 2 + 1];
    }
    const style = FACADE_STYLES[buildingStyleFor(b, Math.abs(area) / 2, b.t - b.b)];
    const [wr, wg, wb] = linearRgb(style.walls[0]);
    const rot = Math.atan2(-uz, ux);

    spec.cores.forEach(([u0, u1, v0, v1], index) => {
      // 分けた棟では、塔はそれが載っている部分にだけ作る
      if (b.origin && !pointInPolygon(...at((u0 + u1) / 2, (v0 + v1) / 2), b.r)) return;
      const named = spec.label?.core === index;
      const base = Array.isArray(spec.rise) ? spec.rise[index] : (spec.rise ?? 3.8);
      const rise = base > 0 && named && !Array.isArray(spec.rise) && spec.rise === undefined ? base + 1.3 : base;
      if (rise > 0) {
        const [x, z] = at((u0 + u1) / 2, (v0 + v1) / 2);
        // 打ち放しのコンクリート: 外壁より少し暗い
        mb.color(wr * 0.88, wg * 0.88, wb * 0.88, 1);
        mb.box(x, b.t, z, u1 - u0, rise, v1 - v0, rot);
        // 笠木
        mb.color(wr * 0.74, wg * 0.74, wb * 0.74, 1);
        mb.box(x, b.t + rise, z, u1 - u0 + 0.16, 0.14, v1 - v0 + 0.16, rot);
      }
      if (!named || !spec.label) return;
      const uv = cell(spec.label.text);
      for (const face of spec.label.faces) {
        const along = face[0] === 'v';
        const sign = face[1] === '+' ? 1 : -1;
        const width = along ? u1 - u0 : v1 - v0;
        const [fx, fz] = along ? at((u0 + u1) / 2, sign > 0 ? v1 : v0) : at(sign > 0 ? u1 : u0, (v0 + v1) / 2);
        const nx = (along ? vx : ux) * sign;
        const nz = (along ? vz : uz) * sign;
        const w = spec.label.width ?? Math.min(2.7, width * 0.62);
        const h = (w * LABEL_H) / LABEL_W;
        // 塔の上端の少し下
        const y = b.t + rise - 0.55 - h / 2;
        addSignQuad(letters, fx + nx * 0.03, y, fz + nz * 0.03, w, h, nx, nz, uv);
      }
    });
  }

  const geometry = letters.build();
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
    label: 'building-names',
    geometry,
    material: new Material3D({
      baseColor: 0xffffff,
      baseColorTexture: texture,
      alphaMode: 'mask',
      alphaCutoff: 0.22,
      roughness: 0.34,
      metallic: 0.8,
    }),
    castShadow: false,
  });
}
