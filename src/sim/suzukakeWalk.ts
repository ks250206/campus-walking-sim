import { gatePoint, approachPoint, underpassWalk } from './gateApproach';
import { pointInPolygon, signedDistanceToPolygon } from './heightfield';
import type { CampusJson, Vec2 } from './types';

// ヒーロー動画の通過順。門の車止め、岡部野営場の階段、H1・H2の渡り廊下を通る。
const avenue: Vec2[] = [
  [-69.27, -59.94],
  [-48.29, -36.25],
  [-27.5, -10.94],
  [-16.02, 2.43],
  [-2.64, 18.25],
  [10.89, 33.31],
  [22.44, 46.91],
];
// R3低層棟側の下り坂に沿う植え込みの縁。交差路の手前で切れる。
export const avenueWall: Vec2[] = [
  [-52.9, -35.2],
  [-40.5, -20.7],
  [-31.1, -9.3],
  [-20.8, 2.8],
];
export const g1Tree: Vec2 = [15.8, 82.4];
export const suzukakeWalk: Vec2[] = [
  gatePoint(-6.7, -0.45),
  gatePoint(3, -0.65),
  gatePoint(12, -0.73),
  [-198.84, -133.11],
  [-182.91, -124.04],
  [-168.25, -115.68],
  [-154.55, -110.94],
  approachPoint(0, -0.71),
  approachPoint(15, -0.71),
  [-107.67, -103.87],
  [-90.72, -100.38],
  [-75.56, -96.32],
  [-70.81, -91.78],
  [-69.97, -88.94],
  [-71.12, -84.67],
  [-75.86, -77.82],
  [-79.15, -70.97],
  [-77.05, -68.62],
  [-73.34, -64.58],
  ...avenue,
  [23.63, 53.08],
  [24.06, 55.24],
  [15.54, 62.85],
  [17.89, 71.82],
  [18.3, 80.7],
  [16.2, 85.8],
  [11.7, 84.7],
];

// 空中写真のG1南東面からJ2・J3正面のアプローチまでの芝。小径の林縁は坂の反対側。
const lawn = [
  18, 95, 30.6, 104.5, 31, 111, 25.5, 121, 15.5, 137.5, 3.2, 157.1, -1, 157, -13.8, 140.1, -19.2, 130.4, -24.8, 125.4, 8.5, 97.1,
];
export function plantWalk(json: CampusJson): void {
  const kept: number[] = [];
  for (let i = 0; i < json.trees.length; i += 4) {
    const [x, z] = [json.trees[i], json.trees[i + 1]];
    if (!pointInPolygon(x, z, lawn) && Math.hypot(x - g1Tree[0], z - g1Tree[1]) > 5) kept.push(x, z, json.trees[i + 2], json.trees[i + 3]);
  }
  json.trees = kept;
  json.areas.push({ k: 'grass', r: lawn });
  // 24～27秒の木はデッキから見てG1妻面の手前。幹と玄関の間は歩いて通れる。
  json.trees.push(...g1Tree, 13.3, 3);

  // 広場側から妻面まで舗装が続き、樹の根元だけが土の島になる。
  const treeBed = [13, 79.8, 16.1, 78.9, 18.6, 81, 18.1, 84.8, 15.4, 85.8, 13.1, 83.7];
  json.areas.push({
    k: 'plaza',
    noLamps: true,
    r: [8, 79.3, 14.8, 74.7, 21.9, 82.1, 22.8, 91.3, 15.5, 94.5, 12, 91, 15.1, 89.7],
    h: [treeBed],
  });
  // 動画の2～8秒は黄線のあるアスファルト。その先で岡部野営場の敷石に替わる。
  for (let i = 1; i < underpassWalk.length; i++) {
    const [ax, az] = underpassWalk[i - 1],
      [bx, bz] = underpassWalk[i],
      len = Math.hypot(bx - ax, bz - az);
    const nx = (-(bz - az) * 2.24) / len,
      nz = ((bx - ax) * 2.24) / len;
    json.areas.push({ k: 'asphalt', r: [ax + nx, az + nz, bx + nx, bz + nz, bx - nx, bz - nz, ax - nx, az - nz] });
  }
  const mainStreet = json.roads.find((road) => road.p[0] === avenue[0][0] && road.p[1] === avenue[0][1] && road.k === 'service');
  if (mainStreet) {
    mainStreet.w = 5.6;
    // 渡り廊下に入るところで車道のアスファルトが広場の敷石に替わる。
    const join = mainStreet.p.findIndex((x, i, p) => i % 2 === 0 && x === -2.64 && p[i + 1] === 18.25);
    if (join >= 0) {
      json.roads.push({ ...mainStreet, p: mainStreet.p.slice(join), sf: 'paving_stones', noLamps: true });
      mainStreet.p = mainStreet.p.slice(0, join + 2);
      json.areas.push({
        k: 'plaza',
        noLamps: true,
        r: [-5.3, 20.6, 0.15, 15.8, 14.6, 29.2, 21.1, 35.3, 27.5, 44.4, 19, 50.1, 12.8, 44.4, 5.5, 36.3],
      });
    }
  }
  // R地区の下りの両縁。交差点と出入口は植えず、写真に写る既存の樹冠を優先する。
  const rows: [number, number, number, number][] = [
    [-65.6, -49.6, 8.8, 0],
    [-57.3, -53, 10, 0],
    [-57.8, -40.9, 10.5, 0],
    [-48.9, -43.6, 9.2, 3],
    [-50, -31.6, 9.7, 0],
    [-40.7, -35.3, 10, 0],
    [-40.3, -20.9, 10.4, 0],
    [-34, -26.5, 9.1, 3],
    [-32.5, -10.9, 9.4, 0],
    [-25, -15, 8.6, 0],
    [-23.2, -0.4, 10.4, 0],
    [-12.6, -0.5, 10.1, 3],
    [-15.2, 9.1, 9, 0],
    [-5.2, 8.9, 8.1, 0],
    [-6.4, 19.8, 8, 0],
    [3.1, 20, 7.6, 3],
    [5.8, 33.4, 6.6, 0],
    [13.3, 29.1, 7.4, 0],
  ];
  for (const [x, z, h, type] of rows) {
    if (json.buildings.some((b) => signedDistanceToPolygon(x, z, b.r) < 1.0)) continue;
    let occupied = false;
    for (let i = 0; i < json.trees.length; i += 4)
      if (Math.hypot(json.trees[i] - x, json.trees[i + 1] - z) < 4) {
        occupied = true;
        break;
      }
    if (!occupied) json.trees.push(x, z, h, type);
  }
}
