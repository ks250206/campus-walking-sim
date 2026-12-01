import { gateForward } from './gateApproach';
import type { CampusJson, Vec2 } from './types';

interface GateLayout {
  name: string;
  access: string;
  /** 既存道路に沿って外から構内に向かう単位ベクトル */
  inward: Vec2;
  /** 門を見渡せる歩行者の到着点 [前方, 右] */
  arrival: Vec2;
}
export interface CampusGate extends GateLayout {
  x: number;
  z: number;
}

const layouts: GateLayout[] = [
  { name: 'すずかけ門', access: '徒歩・自転車の入口', inward: [gateForward.x, gateForward.z], arrival: [-6.7, -0.45] },
  { name: '長津田門', access: '車両入口・守衛所側に歩道', inward: [-0.234, 0.972], arrival: [-8.1, 5.5] },
  { name: '岡部門', access: '徒歩・自転車の入口', inward: [-1, 0], arrival: [-8, -1.8] },
];

// 大学の「入口（門）」に掲載された3か所をOSMの名前付き gate に対応させる。
export function campusGates(json: CampusJson): CampusGate[] {
  const gates: CampusGate[] = [];
  for (const layout of layouts) {
    const poi = json.pois.find((p) => p.k === 'gate' && p.n === layout.name);
    if (poi) gates.push({ ...layout, x: poi.x, z: poi.z });
  }
  return gates;
}

export function gateOffset(gate: CampusGate, along: number, right: number): Vec2 {
  const [dx, dz] = gate.inward;
  return [gate.x + dx * along - dz * right, gate.z + dz * along + dx * right];
}

/** 守衛所と門柱の間に歩行面を通し、既存の公道側の入口と構内道路へつなぐ。 */
export function addGatePaths(json: CampusJson, gates: CampusGate[]): { p: number[]; radius: number }[] {
  const clearings = [];
  for (const gate of gates) {
    const poly = (points: Vec2[]): number[] => points.flatMap(([along, right]) => gateOffset(gate, along, right));
    let walk: Vec2[];
    let apron: Vec2[];
    if (gate.name === '長津田門') {
      // 最初の点は公道側から来る既存の歩道端。守衛所は構内に向かって右、S1棟は左。
      walk = [
        [-8.1, 5.5],
        [-3, 4.8],
        [12, 4.8],
        [19, 4.6],
        [23, 3.6],
        [29, 0],
      ];
      apron = [
        [-22, -2.4],
        [-14, -3.7],
        [17, -3.7],
        [28, -2.1],
        [28, 2.1],
        [18, 3.65],
        [-8, 4.6],
        [-22, 2.1],
      ];
    } else if (gate.name === '岡部門') {
      // 車道を閉じる格子門の脇を通り、すずかけ池側の構内道路へ合流。
      walk = [
        [-11, 0],
        [-6, -2.8],
        [-2.8, -4.65],
        [3, -4.65],
        [8, -3.1],
        [15, 0],
      ];
      apron = [
        [-10, -2.1],
        [-2, -3.6],
        [5, -3.6],
        [15, -2.1],
        [15, 2.1],
        [5, 3.6],
        [-2, 3.6],
        [-10, 2.1],
      ];
    } else continue;
    const p = poly(walk);
    json.roads.push({
      k: 'footway',
      n: gate.name + '歩道',
      p,
      w: 2,
      c: 1,
      noLamps: true,
      sf: gate.name === '岡部門' ? 'asphalt' : 'paved',
    });
    json.areas.push({ k: 'asphalt', r: poly(apron), noLamps: true });
    clearings.push(
      { p, radius: 1.7 },
      {
        p: poly([
          [-8, 0],
          [16, 0],
        ]),
        radius: 3.95,
      },
    );
  }
  return clearings;
}
