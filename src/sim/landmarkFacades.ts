import type { CollisionWorld } from './collision';
import type { Heightfield } from './heightfield';
import { linearRgb, type MeshBuilder } from './meshBuilder';

/** 外周の一辺。s は外から見て右向き、out は外壁から屋外へ向かう距離。 */
export class FacadeEdge {
  private readonly x: number;
  private readonly z: number;
  private readonly tx: number;
  private readonly tz: number;
  readonly length: number;
  private readonly rot: number;

  constructor(x: number, z: number, tx: number, tz: number, length: number) {
    this.x = x;
    this.z = z;
    this.tx = tx;
    this.tz = tz;
    this.length = length;
    this.rot = Math.atan2(-tz, tx);
  }

  at(s: number, out = 0): [number, number] {
    return [this.x + this.tx * s - this.tz * out, this.z + this.tz * s + this.tx * out];
  }

  box(mb: MeshBuilder, s: number, out: number, y: number, width: number, height: number, depth: number, color: number): void {
    const [x, z] = this.at(s, out);
    mb.color(...linearRgb(color));
    mb.box(x, y, z, width, height, depth, this.rot, true, true);
  }

  panel(mb: MeshBuilder, left: number, right: number, out: number, low: number, high: number, bays: number, v0: number, v1: number): void {
    const [x0, z0] = this.at(left, out);
    const [x1, z1] = this.at(right, out);
    const start = mb.vertex(x0, low, z0, -this.tz, 0, this.tx, 0, v0);
    mb.vertex(x1, low, z1, -this.tz, 0, this.tx, bays, v0);
    mb.vertex(x1, high, z1, -this.tz, 0, this.tx, bays, v1);
    mb.vertex(x0, high, z0, -this.tz, 0, this.tx, 0, v1);
    mb.quad(start, start + 1, start + 2, start + 3);
  }
}

/** J2・J3 の妻面。白い鉄骨の側面と見付けを作り、交差部には継手のカバーを載せる。 */
export function addTowerBraces(mb: MeshBuilder, edge: FacadeEdge, base: number, top: number): void {
  const span = edge.length - 0.54;
  const rise = (top - base - 0.18) / 5;
  const half = (0.29 * Math.hypot(span, rise)) / span;
  const point = (s: number, y: number, out: number): number[] => {
    const [x, z] = edge.at(s, out);
    return [x, y, z];
  };
  for (let row = 0; row < 5; row++) {
    const y = base + row * rise;
    for (const down of [false, true]) {
      const a = down ? y + rise : y;
      const b = down ? y : y + rise;
      const depth = down ? 0.31 : 0.35;
      const corners = (out: number) => [
        point(0.27, a - half, out),
        point(span + 0.27, b - half, out),
        point(span + 0.27, b + half, out),
        point(0.27, a + half, out),
      ];
      const front = corners(depth);
      const back = corners(0.06);
      mb.color(...linearRgb(0xf9faf6));
      mb.quadPoints(front[0], front[1], front[2], front[3]);
      mb.color(...linearRgb(0xd0d4d1));
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        mb.quadPoints(back[i], back[j], front[j], front[i]);
      }
    }
    edge.box(mb, edge.length / 2, 0.37, y + rise / 2 - 0.24, 0.48, 0.48, 0.08, 0xdde0dd);
  }
}

/** R3低層棟の作業場。柱と梁の間に窓が引っ込み、窓下や軒下に配管が通る。 */
export function addWorkshopFront(
  mb: MeshBuilder,
  edge: FacadeEdge,
  floor: number,
  top: number,
  bays: number,
  hf: Heightfield,
  collision: CollisionWorld,
): void {
  const width = edge.length / bays;
  const head = floor + 2.7;
  edge.box(mb, edge.length / 2, 0.12, head, edge.length, 0.63, 0.31, 0xb7b4a8);
  edge.box(mb, edge.length / 2, 0.12, top - 0.14, edge.length, 0.16, 0.35, 0x777a76);
  edge.box(mb, edge.length / 2, 0.29, head + 0.73, edge.length, 0.085, 0.09, 0x747872);
  for (let i = 0; i <= bays; i++) {
    const s = Math.min(edge.length - 0.16, Math.max(0.16, i * width));
    const [x, z] = edge.at(s, 0.14);
    const y = hf.heightAt(x, z) - 0.12;
    edge.box(mb, s, 0.1, y, 0.32, head - y + 0.02, 0.28, 0xb3b0a4);
    if (i % 3 === 0) {
      const [px, pz] = edge.at(s, 0.32);
      mb.color(...linearRgb(0x868b86));
      mb.cylinder(px, y, pz, 0.063, 0.063, top - y - 0.12, 8);
    }
  }
  for (let i = 0; i < bays; i++) {
    const center = (i + 0.5) * width;
    edge.box(mb, center, 0.09, floor + 0.65, width - 0.34, 0.1, 0.21, 0x97988d);
    if (i % 3 !== 1) continue;
    const door = center + width * 0.29;
    const y = hf.heightAt(...edge.at(door, 0.24));
    edge.box(mb, door, 0.12, y - 0.12, 1.04, 2.2, 0.13, 0xcccac0);
    edge.box(mb, door, 0.2, y + 1.05, 0.79, 0.84, 0.05, 0x576761);
    edge.box(mb, door + 0.38, 0.242, y + 0.95, 0.12, 0.036, 0.07, 0x73766d);
    edge.box(mb, door, 0.24, y + 0.02, 1.16, 0.052, 0.39, 0x9b998d);
    const s = center - width * 0.26;
    const gy = hf.heightAt(...edge.at(s, 0.4));
    edge.box(mb, s, 0.39, gy - 0.04, 1.14, 0.17, 0.7, 0x86857c);
    edge.box(mb, s, 0.39, gy + 0.13, 0.97, 0.69, 0.46, 0xc6c6b9);
    for (let k = 0; k < 8; k++) edge.box(mb, s, 0.63, gy + 0.23 + k * 0.065, 0.73, 0.028, 0.025, 0x888f86);
    collision.addSegment(...edge.at(s - 0.53, 0.68), ...edge.at(s + 0.53, 0.68), gy + 0.82);
  }
}

/** 中庭に向いたR3高層棟。低層棟との取り合いまでの開いた間口に玄関1がある。 */
export function addR3CourtyardFront(mb: MeshBuilder, edge: FacadeEdge, base: number, top: number, firstSlab: number, story: number): void {
  const entrance = edge.length * 0.49;
  const tile = 0xb86541;
  edge.box(mb, entrance, 0.84, base - 0.15, 4.3, 0.19, 1.75, tile);
  edge.box(mb, entrance, 0.08, base + 0.04, 3.96, 2.73, 0.18, 0xbec2bc);
  for (let i = 0; i < 4; i++) edge.box(mb, entrance + (i - 1.5) * 0.91, 0.19, base + 0.14, 0.86, 2.45, 0.09, 0x697572);
  edge.box(mb, entrance, 0.25, base + 2.22, 3.9, 0.065, 0.07, 0xc0c5c1);
  edge.box(mb, entrance, 0.7, base + 2.77, 4.3, 0.16, 1.52, 0xc7c8bf);

  const width = edge.length - 1.3;
  const center = edge.length / 2;
  for (const s of [1.4, edge.length - 1.4]) edge.box(mb, s, 0.03, top - 1.35, 2.8, 2.05, 0.6, 0xbcbcb7);
  for (let y = base + firstSlab; y < top - 1.6; y += story) {
    edge.box(mb, center, 0.55, y - 0.17, width, 0.19, 1.1, 0xa4a8a6);
    edge.box(mb, center, 0.98, y + 0.05, width, 1.03, 0.045, 0x8e9796);
    for (let i = 0; i < 7; i++) edge.box(mb, center, 1.07, y + 0.03 + i * 0.17, width, 0.105, 0.14, 0xd2d7d4);
    for (let s = 0.82; s < width; s += 3.25) edge.box(mb, s, 0.99, y, 0.075, 1.15, 0.1, 0x757d7d);
  }
}

/** 道路側の写真に見える北寄りの高窓と、航空写真にある二つの小屋根。原点は北西妻面の中央。 */
export function addWorkshopRoof(mb: MeshBuilder, y: number): void {
  const roof = new FacadeEdge(-81.75, -13.925, 0.644, 0.765, 67);
  const length = 19;
  const width = 11.3;
  const center = 11.1;
  roof.box(mb, center, 0, y, length, 0.96, width, 0x878f91);
  for (const out of [-width / 2, width / 2]) {
    for (let i = 0; i < 10; i++) roof.box(mb, 2.55 + 1.9 * i, out, y + 0.29, 1.8, 0.58, 0.09, 0x627b83);
  }
  for (let i = 0; i < 6; i++) roof.box(mb, center - length / 2, (i - 2.5) * 1.86, y + 0.29, 0.09, 0.58, 1.77, 0x68818a);
  roof.box(mb, center, 0, y + 0.94, length + 0.28, 0.14, width + 0.26, 0xb4b8b5);
  for (const [s, out, w, d] of [
    [34, 0.6, 4.8, 2.7],
    [51, -2.9, 4.25, 3.25],
  ]) {
    roof.box(mb, s, out, y, w, 0.71, d, 0xa1a59d);
    roof.box(mb, s, out, y + 0.7, w + 0.17, 0.09, d + 0.17, 0xc8cac2);
  }
}
