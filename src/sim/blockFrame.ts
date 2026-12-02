import type { CollisionWorld } from './collision';
import type { Heightfield } from './heightfield';
import type { MeshBuilder } from './meshBuilder';
import { addRail, doubleQuad, setHex } from './propKit';
import type { SignAtlas } from './propKit';

/** 棟まわりの造作を作るときに使う道具 */
export interface BlockKit {
  mb: MeshBuilder;
  hf: Heightfield;
  collision: CollisionWorld;
  /** 文字入りの板 (サインのアトラスを貼るメッシュ) */
  signMesh: MeshBuilder;
  signs: SignAtlas;
  /** 駐車している車を 1 台置く */
  car(x: number, z: number, dx: number, dz: number, color: number, tall: boolean): void;
}

/** 地形とは別に立てる、水平な床 (段やデッキ)。Decks が歩ける面として扱う */
export interface FloorSlab {
  ring: number[];
  y: number;
}

/**
 * 棟に沿った座標系。u は棟の長手方向、v はその右 90° (上から見て時計回り) で、どちらもメートル。
 * 棟のまわりの造作は「長手に何 m、外壁から何 m」と読み取るので、この座標で置く。
 */
export class BlockFrame {
  readonly ox: number;
  readonly oz: number;
  readonly ux: number;
  readonly uz: number;
  readonly vx: number;
  readonly vz: number;
  readonly rot: number;

  constructor(ox: number, oz: number, ux: number, uz: number) {
    this.ox = ox;
    this.oz = oz;
    this.ux = ux;
    this.uz = uz;
    this.vx = -uz;
    this.vz = ux;
    this.rot = Math.atan2(-uz, ux);
  }

  at(u: number, v: number): [number, number] {
    return [this.ox + this.ux * u + this.vx * v, this.oz + this.uz * u + this.vz * v];
  }

  point(u: number, v: number, y: number): number[] {
    return [this.ox + this.ux * u + this.vx * v, y, this.oz + this.uz * u + this.vz * v];
  }

  local(x: number, z: number): [number, number] {
    const dx = x - this.ox;
    const dz = z - this.oz;
    return [dx * this.ux + dz * this.uz, dx * this.vx + dz * this.vz];
  }

  /** u0〜u1, v0〜v1 の長方形の外周 [x, z, ...] */
  ring(u0: number, u1: number, v0: number, v1: number): number[] {
    return [...this.at(u0, v0), ...this.at(u1, v0), ...this.at(u1, v1), ...this.at(u0, v1)];
  }

  /** 折れ線 [[u, v], ...] を [x, z, ...] にする */
  line(points: readonly (readonly [number, number])[]): number[] {
    return points.flatMap(([u, v]) => this.at(u, v));
  }

  /** u0〜u1, v0〜v1, y0〜y1 の直方体 */
  block(mb: MeshBuilder, u0: number, u1: number, v0: number, v1: number, y0: number, y1: number, color: number, shade = 1): void {
    const [x, z] = this.at((u0 + u1) / 2, (v0 + v1) / 2);
    setHex(mb, color, shade);
    mb.box(x, y0, z, Math.abs(u1 - u0), y1 - y0, Math.abs(v1 - v0), this.rot, true, true);
  }

  /** 高さ y の水平な面 (表裏) */
  slab(mb: MeshBuilder, u0: number, u1: number, v0: number, v1: number, y: number, color: number, shade = 1): void {
    setHex(mb, color, shade);
    doubleQuad(mb, this.point(u0, v1, y), this.point(u1, v1, y), this.point(u1, v0, y), this.point(u0, v0, y));
  }

  /** 地面に沿う細い線 (駐車枠など)。a・b は [u, v] */
  stripe(mb: MeshBuilder, hf: Heightfield, a: readonly [number, number], b: readonly [number, number], width: number, color: number): void {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nu = (-(b[1] - a[1]) / len) * (width / 2);
    const nv = ((b[0] - a[0]) / len) * (width / 2);
    const pieces = Math.max(1, Math.ceil(len / 2.5));
    setHex(mb, color);
    for (let i = 0; i < pieces; i++) {
      const corner = (t: number, side: number): number[] => {
        const u = a[0] + (b[0] - a[0]) * t + nu * side;
        const v = a[1] + (b[1] - a[1]) * t + nv * side;
        const [x, z] = this.at(u, v);
        return [x, hf.heightAt(x, z) + 0.03, z];
      };
      const t0 = i / pieces;
      const t1 = (i + 1) / pieces;
      doubleQuad(mb, corner(t0, -1), corner(t1, -1), corner(t1, 1), corner(t0, 1));
    }
  }

  /** 手すり (支柱と横桟) と、その当たり。a・b は [u, v]、床の高さ y */
  rail(
    mb: MeshBuilder,
    collision: CollisionWorld,
    a: readonly [number, number],
    b: readonly [number, number],
    y: number,
    color = 0x8c9396,
    bars: number[] = [1.1, 0.84, 0.58, 0.32, 0.08],
  ): void {
    const p = this.point(a[0], a[1], y);
    const q = this.point(b[0], b[1], y);
    addRail(mb, p, q, 1.1, color, bars);
    collision.addSegment(p[0], p[2], q[0], q[2], y + 1.1, y - 0.5);
  }

  /**
   * コンクリートの段。(u0〜u1) の幅で、v = from から dir (+1 / -1) の向きへ下りる。
   * 段は地面まで詰まったかたまりで、踏面は歩ける床として slabs に足す。
   */
  steps(
    mb: MeshBuilder | null,
    slabs: FloorSlab[] | null,
    spec: { u0: number; u1: number; from: number; dir: number; count: number; tread: number; top: number; bottom: number; base: number },
    color = 0xb9b7ad,
  ): void {
    const rise = (spec.top - spec.bottom) / spec.count;
    // 最後の 1 段は地面そのものなので、踏面は count - 1 枚
    for (let i = 1; i < spec.count; i++) {
      const v0 = spec.from + spec.dir * spec.tread * (i - 1);
      const v1 = spec.from + spec.dir * spec.tread * i;
      const y = spec.top - rise * i;
      if (mb) this.block(mb, spec.u0, spec.u1, Math.min(v0, v1), Math.max(v0, v1), spec.base, y, color, i % 2 ? 1 : 0.96);
      if (slabs) slabs.push({ ring: this.ring(spec.u0, spec.u1, Math.min(v0, v1), Math.max(v0, v1)), y });
    }
  }
}
