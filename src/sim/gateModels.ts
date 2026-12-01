import { gateOffset } from './campusGates';
import type { CampusGate } from './campusGates';
import type { CollisionWorld } from './collision';
import type { Heightfield } from './heightfield';
import { linearRgb } from './meshBuilder';
import type { MeshBuilder } from './meshBuilder';

/** 大学の「入口（門）Gate Information」の写真と航空写真をもとに、既存の守衛所と道路に合わせて配置。 */
export function addGateModels(mb: MeshBuilder, gates: CampusGate[], hf: Heightfield, collision: CollisionWorld): void {
  for (const gate of gates) {
    if (gate.name !== '長津田門' && gate.name !== '岡部門') continue;
    const at = (along: number, right: number) => gateOffset(gate, along, right);
    const ground = (along: number, right: number) => hf.heightAt(...at(along, right));
    const rot = Math.atan2(-gate.inward[1], gate.inward[0]);
    const box = (along: number, right: number, y: number, length: number, height: number, width: number, color: number): void => {
      const [x, z] = at(along, right);
      mb.color(...linearRgb(color), 1);
      mb.box(x, y, z, length, height, width, rot, true, true);
    };
    const post = (along: number, right: number, top: number, radius: number, color: number): void => {
      const y = ground(along, right) - 0.12;
      box(along, right, y, 2 * radius, top - y, 2 * radius, color);
      collision.addCircle(...at(along, right), radius, top);
    };

    if (gate.name === '岡部門') {
      // 写真では車道を2枚の青灰色の縦格子が塞ぎ、その脇に人が通れる幅の開口がある。
      const base = ground(0, 0) + 0.1;
      for (const right of [-3.4, 3.4, -6.15]) {
        post(0, right, base + 1.94, 0.23, 0x68655c);
        box(0, right, base + 1.94, 0.52, 0.065, 0.52, 0x99988e);
      }
      for (const center of [-1.61, 1.61]) {
        for (const up of [0.11, 1.48]) box(0, center, base + up, 0.1, 0.11, 3.18, 0x537484);
        for (let i = 0; i <= 19; i++) box(0, center - 1.56 + i * (3.12 / 19), base + 0.18, 0.065, 1.34, 0.048, 0x738f98);
      }
      collision.addSegment(...at(0, -3.4), ...at(0, 3.4), base + 1.6);
      // 格子の左端に掛かる青い掲示板と白い掲示紙。
      box(-0.08, -2.87, base + 0.79, 0.04, 0.68, 0.43, 0x3a7c9d);
      box(-0.11, -2.87, base + 1.08, 0.015, 0.28, 0.25, 0xe6e4da);
      continue;
    }

    // 長津田門。S1棟と反対側の守衛所前を、車路と並行する屋根付き歩道が通る。
    const eaves = ground(-3.5, 4.8) + 2.82;
    for (const right of [3.63, 5.97]) {
      for (const along of [-3.4, 0.4, 4.2]) post(along, right, eaves, 0.074, 0x839094);
      box(0.4, right, eaves, 8.55, 0.16, 0.11, 0x637175);
    }
    for (let i = 0; i < 8; i++) {
      const d = -3.8 + i * 1.06;
      box(d + 0.53, 4.8, eaves + 0.13, 1.04, 0.045, 2.72, 0xc7cfcb);
      box(d, 4.8, eaves + 0.02, 0.06, 0.13, 2.75, 0x758184);
    }
    // 点字ブロックと車道中央の白線を、傾斜した地表に沿わせる。
    const marking = (from: number, to: number, right: number, width: number, lift: number, color: number): void => {
      mb.color(...linearRgb(color), 1);
      const vertex = (d: number, r: number): number[] => {
        const [x, z] = at(d, r);
        return [x, hf.heightAt(x, z) + lift, z];
      };
      for (let d = from; d < to; d += 0.5) {
        const end = Math.min(d + 0.5, to);
        mb.quadPoints(
          vertex(d, right - width / 2),
          vertex(d, right + width / 2),
          vertex(end, right + width / 2),
          vertex(end, right - width / 2),
        );
      }
    };
    marking(-3, 12, 4.8, 0.32, 0.022, 0xd4ac48);
    for (const r of [4.7, 4.8, 4.9]) marking(-3, 12, r, 0.025, 0.03, 0xe3bf5a);
    for (const d of [-15, -9, -3, 3, 9]) marking(d, d + 3.2, 0.1, 0.13, 0.025, 0xdeddd1);

    // 守衛所前の車路にある中央の操作盤と赤白の遮断棒。歩道は右を通り抜ける。
    const d = 15.5;
    const y = ground(d, 0);
    box(d, 0, y - 0.12, 1.4, 0.25, 0.7, 0xabafa7);
    box(d, 0, y + 0.13, 0.65, 1.07, 0.42, 0xb7bfc1);
    box(d, 0, y + 1.2, 0.68, 0.09, 0.45, 0x68767c);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 9; i++) {
        box(d, side * (0.27 + i * 0.36), y + 0.91, 0.085, 0.09, 0.36, i % 2 ? 0xc15645 : 0xe6e5d8);
      }
    }
    collision.addSegment(...at(d, -3.33), ...at(d, 3.33), y + 1.2);
    // 車道と歩道の境に並ぶ白いプランター。
    for (const along of [-10.8, -8.3, -5.8]) {
      const right = 3.75;
      const y = ground(along, right);
      box(along, right, y - 0.1, 1.18, 0.48, 0.5, 0xc0c1b8);
      box(along, right, y + 0.38, 0.99, 0.015, 0.33, 0x635844);
      collision.addSegment(...at(along - 0.6, right), ...at(along + 0.6, right), y + 0.39);
    }
  }
}
