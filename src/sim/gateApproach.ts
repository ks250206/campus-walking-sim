/**
 * 国道246号をくぐった先、構内広場に出る手前の直線歩道 (幅4.5 m)。
 * 中心線の両端は campus.json の pedestrian の頂点。小物の位置は公式案内の
 * 「すずかけ門」写真7と地理院の空中写真からの概算。right は入構方向の右。
 */
const start = { x: -136.64, z: -107.78 };
const dx = -107.67 - start.x;
const dz = -103.87 - start.z;
export const approachLength = Math.hypot(dx, dz);

export function approachPoint(along: number, right: number): [number, number] {
  return [start.x + (dx * along - dz * right) / approachLength, start.z + (dz * along + dx * right) / approachLength];
}

// 写真6の門前。すずかけ門の歩道端を原点に、最初の曲がりの先へ向ける。
const gateX = -220.33;
const gateZ = -146.95;
const length = Math.hypot(-198.84 - gateX, -133.11 - gateZ);
export const gateForward = { x: (-198.84 - gateX) / length, z: (-133.11 - gateZ) / length };

export function gatePoint(along: number, right: number): [number, number] {
  return [gateX + gateForward.x * along - gateForward.z * right, gateZ + gateForward.z * along + gateForward.x * right];
}

// 地理院の空中写真とR3-A・B棟、既存の歩道を照合した岡部野営場の生け垣中心線。
// 門から来ると歩道右側を進み、広場との境で折れて芝地の短辺を囲む。
export const okabeHedge = [
  approachPoint(0.6, 3.17),
  approachPoint(approachLength, 3.17),
  [-95.9, -98.3],
  [-79.8, -92.1],
  [-100.9, -54.1],
] as const;

// 正面写真では歩道の左縁に刈り込んだ面が続き、道路際では左へ直角に折れる。
export const entranceHedge = [gatePoint(0, -8.25), gatePoint(0, -3.17), gatePoint(15.3, -3.17)];

// 空中写真の舗装と植栽の境。階段脇と広場の外側に丸みのある植え込みが残る。
export const okabeBeds: [number, number][][] = [
  [
    [-85.9, -79.3],
    [-83.1, -80.1],
    [-80.8, -78.1],
    [-80.5, -75.6],
    [-82, -73.5],
    [-85.6, -72.8],
    [-87, -74.3],
  ],
  [
    [-74.6, -101.6],
    [-71.9, -102.4],
    [-69.2, -101],
    [-69.5, -98.2],
    [-72.6, -97.7],
    [-74.9, -99.1],
  ],
];

// 高架下から岡部野営場までの実際の歩道の折れ点。動画の2～5秒で通る。
// 右の擁壁は橋を出た所で低くなり、その先の掲示板で芝の斜面に開く。
export const underpassWalk: [number, number][] = [
  gatePoint(15, 0),
  [-198.84, -133.11],
  [-182.91, -124.04],
  [-168.25, -115.68],
  [-154.55, -110.94],
  approachPoint(0, 0),
];
