import { Container3D, Material3D, Mesh3D } from '@pixi/3d';
import type { ShaderBit } from '@pixi/3d';
import { CanvasSource, Rectangle, Texture } from 'pixi.js';
import { gateOffset } from './campusGates';
import type { CollisionWorld } from './collision';
import type { CampusExtras } from './extras';
import { approachPoint, entranceHedge, gatePoint, underpassWalk, okabeHedge } from './gateApproach';
import type { Heightfield } from './heightfield';
import { signedDistanceToPolygon } from './heightfield';
import { rampPoint, woodlandPath } from './j23Approach';
import { plantLabBlocks } from './labBlocks';
import { plantRoute, type PlantingApi } from './routePlanting';
import { MeshBuilder } from './meshBuilder';
import { createPaving } from './paving';
import { mulberry32 } from './rng';
import { noiseBit } from './shaderBits';
import type { CampusData } from './types';

const TILE = 512;
const COLS = 3;
const ROWS = 2;
/** アトラス内のタイル: 0,1 = 葉のかたまり, 2 = 針葉樹の全体, 3 = 広葉樹の全体, 4 = 低木, 最終タイルを幹(5)と刈り込んだ葉面(6)で共有 */
const tileRect = (i: number): [number, number, number, number] => {
  const cell = Math.min(i, 5);
  const c = cell % COLS;
  const r = Math.floor(cell / COLS);
  const pad = 6 / TILE;
  return [(c + (i === 6 ? 0.5 : 0) + pad) / COLS, (r + pad) / ROWS, (c + (i === 5 ? 0.5 : 1) - pad) / COLS, (r + 1 - pad) / ROWS];
};

/** 葉と樹形のテクスチャを手続き的に描く */
function paintAtlas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TILE * COLS;
  canvas.height = TILE * ROWS;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas が使えません');
  const rand = mulberry32(977);
  const leaf = (x: number, y: number, size: number, hue: number, light: number, sat = 42): void => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI * 2);
    ctx.fillStyle = `hsl(${hue}, ${sat}%, ${light}%)`;
    ctx.beginPath();
    ctx.ellipse(0, 0, size, size * 0.46, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `hsla(${hue + 8}, ${sat}%, ${light + 12}%, 0.55)`;
    ctx.lineWidth = Math.max(1, size * 0.08);
    ctx.beginPath();
    ctx.moveTo(-size * 0.9, 0);
    ctx.lineTo(size * 0.9, 0);
    ctx.stroke();
    ctx.restore();
  };
  const inTile = (i: number, draw: (cx: number, cy: number) => void): void => {
    const ox = (i % COLS) * TILE;
    const oy = Math.floor(i / COLS) * TILE;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, TILE, TILE);
    ctx.clip();
    draw(ox + TILE / 2, oy + TILE / 2);
    ctx.restore();
  };

  // 0, 1: 葉のかたまり (丸く、ふちが不規則)
  for (const t of [0, 1]) {
    inTile(t, (cx, cy) => {
      for (let i = 0; i < 26; i++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * TILE * 0.27;
        ctx.fillStyle = `hsl(${96 + rand() * 18}, 38%, ${15 + rand() * 7}%)`;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, TILE * (0.07 + rand() * 0.06), 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 620; i++) {
        const a = rand() * Math.PI * 2;
        const r = rand() ** 0.62 * TILE * 0.455;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r * 0.94;
        // 上のほうの葉ほど日が当たって明るい
        const sun = 1 - (y - (cy - TILE * 0.45)) / (TILE * 0.9);
        leaf(x, y, 13 + rand() * 13, 84 + rand() * 34, 17 + sun * 17 + rand() * 12, 34 + rand() * 20);
      }
    });
  }

  // 2: 針葉樹 (スギ) の全体。下に幹、上に向かって細くなる
  inTile(2, (cx, cy) => {
    const top = cy - TILE * 0.47;
    const bottom = cy + TILE * 0.47;
    ctx.fillStyle = '#4a3b2c';
    ctx.fillRect(cx - TILE * 0.022, cy + TILE * 0.1, TILE * 0.044, TILE * 0.38);
    for (let i = 0; i < 1300; i++) {
      const t = rand() ** 0.8; // 0 = 梢, 1 = 裾
      const y = top + t * (bottom - top) * 0.86;
      const half = (0.03 + t * 0.2) * TILE * (0.75 + 0.35 * Math.sin(t * 40));
      const x = cx + (rand() * 2 - 1) * half;
      const edge = Math.abs(x - cx) / half;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((x < cx ? 1 : -1) * (0.5 + rand() * 0.5) + Math.PI / 2);
      ctx.fillStyle = `hsl(${118 + rand() * 22}, ${30 + rand() * 14}%, ${11 + (1 - edge) * 4 + rand() * 11 + (1 - t) * 6}%)`;
      ctx.beginPath();
      ctx.ellipse(0, 0, 15 + rand() * 12, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });

  // 3: 広葉樹の全体 (遠くの木を板 2 枚で描く)
  inTile(3, (cx, cy) => {
    ctx.fillStyle = '#51402f';
    ctx.beginPath();
    ctx.moveTo(cx - TILE * 0.03, cy + TILE * 0.49);
    ctx.lineTo(cx + TILE * 0.03, cy + TILE * 0.49);
    ctx.lineTo(cx + TILE * 0.016, cy + TILE * 0.05);
    ctx.lineTo(cx - TILE * 0.016, cy + TILE * 0.05);
    ctx.fill();
    const crownY = cy - TILE * 0.12;
    for (let i = 0; i < 40; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand());
      ctx.fillStyle = `hsl(${98 + rand() * 16}, 38%, ${14 + rand() * 7}%)`;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r * TILE * 0.33, crownY + Math.sin(a) * r * TILE * 0.24, TILE * (0.06 + rand() * 0.06), 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 1500; i++) {
      const a = rand() * Math.PI * 2;
      const r = rand() ** 0.55;
      const x = cx + Math.cos(a) * r * TILE * 0.44;
      const y = crownY + Math.sin(a) * r * TILE * 0.33;
      const sun = 1 - (y - (crownY - TILE * 0.33)) / (TILE * 0.66);
      leaf(x, y, 8 + rand() * 8, 86 + rand() * 32, 16 + sun * 18 + rand() * 11, 34 + rand() * 20);
    }
  });

  // 4: 低木・生け垣 (ほぼ全面が葉)
  inTile(4, (cx, cy) => {
    ctx.fillStyle = '#263a1c';
    ctx.beginPath();
    ctx.ellipse(cx, cy + TILE * 0.08, TILE * 0.46, TILE * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 1100; i++) {
      const a = rand() * Math.PI * 2;
      const r = rand() ** 0.5;
      const x = cx + Math.cos(a) * r * TILE * 0.47;
      const y = cy + TILE * 0.08 + Math.sin(a) * r * TILE * 0.4;
      leaf(x, y, 9 + rand() * 8, 92 + rand() * 30, 18 + rand() * 22 + (1 - (y - cy) / TILE) * 6, 36 + rand() * 18);
    }
  });

  // 5: 無地 (幹・枝)。頂点色で樹皮の色を付ける
  inTile(5, (cx, cy) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - TILE / 2, cy - TILE / 2, TILE, TILE);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = `rgba(0, 0, 0, ${0.05 + rand() * 0.14})`;
      ctx.fillRect(cx - TILE / 2 + rand() * TILE, cy - TILE / 2 + rand() * TILE, 3 + rand() * 4, 20 + rand() * 60);
    }
    // 同じアトラスの右半分に、透けのない枝葉の面を描く。近くでは葉脈と枝が見える。
    ctx.beginPath();
    ctx.rect(cx, cy - TILE / 2, TILE / 2, TILE);
    ctx.clip();
    ctx.fillStyle = '#37412a';
    ctx.fillRect(cx, cy - TILE / 2, TILE / 2, TILE);
    for (let i = 0; i < 340; i++) {
      const x = cx + (rand() * TILE) / 2,
        y = cy + (rand() - 0.5) * TILE,
        a = rand() * 6.28;
      const dx = Math.cos(a),
        dy = Math.sin(a),
        length = 14 + rand() * 30;
      ctx.strokeStyle = rand() < 0.5 ? '#61533b' : '#494831';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + length * dx, y + length * dy);
      ctx.stroke();
      for (let k = 0; k < 6; k++) {
        const side = k % 2 === 0 ? 1 : -1,
          d = (k / 6) * length;
        leaf(
          x + dx * d - dy * side * 4,
          y + dy * d + dx * side * 4,
          3.4 + rand() * 4.6,
          70 + rand() * 31,
          21 + rand() * 23,
          28 + rand() * 14,
        );
      }
    }
  });
  return canvas;
}

/** 葉を風で揺らし、色に少しムラを付ける */
const foliageBit: ShaderBit = {
  name: 'cwFoliage',
  requires: [noiseBit],
  attributes: { aColor1: 'float32x4' },
  gl: {
    vertex: {
      beforeTransform: /* glsl */ `
  {
    if (aColor1.w != 0.0 && distance(vec2(aColor1.z, aColor1.w), uCameraPosition.xz) > 32.0) {
      position.xyz = vec3(aColor1.z, 0.0, aColor1.w);
    }
    float sway = aColor1.x;
    float phase = aColor1.y;
    position.x += (sin(uTime * 1.1 + phase) + sin(uTime * 2.7 + phase * 1.7) * 0.35) * sway;
    position.z += cos(uTime * 0.9 + phase * 1.3) * sway;
  }
`,
    },
    fragment: {
      material: /* glsl */ `
  {
    // 板を真横から見ると 1 枚の面に見えてしまうので、視線に平行な板は消す
    vec3 faceN = normalize(cross(dFdx(vPosition), dFdy(vPosition)));
    float facing = abs(dot(faceN, normalize(uCameraPosition.xyz - vPosition)));
    if (facing < 0.24 && vColor.a < 0.5) discard;
    float n = cwNoise(vPosition.xz * 0.6 + vPosition.y * 0.3);
    albedo *= 0.86 + 0.28 * n;
    alpha /= max(vColor.a, 0.001);
    roughness = 0.8;
  }
`,
    },
  },
};

interface TreeSpec {
  x: number;
  z: number;
  height: number;
  type: number;
}

const CHUNK = 72;

export function buildVegetation(data: CampusData, hf: Heightfield, collision: CollisionWorld, extras: CampusExtras): Container3D {
  const node = new Container3D({ label: 'vegetation' });
  const atlas = new Texture({
    source: new CanvasSource({
      resource: paintAtlas(),
      autoGenerateMipmaps: true,
      scaleMode: 'linear',
      mipmapFilter: 'linear',
      addressMode: 'clamp-to-edge',
      maxAnisotropy: 4,
    }),
    frame: new Rectangle(0, 0, TILE * COLS, TILE * ROWS),
  });
  const material = new Material3D({
    baseColor: 0xffffff,
    baseColorTexture: atlas,
    alphaMode: 'mask',
    alphaCutoff: 0.42,
    roughness: 0.8,
    metallic: 0,
    vertexColors: true,
    extraBits: [foliageBit],
  });

  const boundary = data.json.campusBoundary;
  const campusDistance = (x: number, z: number): number => {
    let d = Infinity;
    for (const ring of boundary) d = Math.min(d, signedDistanceToPolygon(x, z, ring));
    return d;
  };

  // あとから足した通路 (坂・階段など) の上には木を生やさない
  const inClearing = (x: number, z: number): boolean => {
    for (const c of extras.clearings) {
      for (let i = 0; i + 3 < c.p.length; i += 2) {
        const dx = c.p[i + 2] - c.p[i];
        const dz = c.p[i + 3] - c.p[i + 1];
        const l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - c.p[i]) * dx + (z - c.p[i + 1]) * dz) / l2));
        if (Math.hypot(x - (c.p[i] + dx * t), z - (c.p[i + 1] + dz * t)) < c.radius) return true;
      }
    }
    return false;
  };

  const near = new Map<string, MeshBuilder>();
  const far = new Map<string, MeshBuilder>();
  const builderFor = (map: Map<string, MeshBuilder>, x: number, z: number): MeshBuilder => {
    const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
    let mb = map.get(key);
    if (!mb) map.set(key, (mb = new MeshBuilder({ uvs: true, colors: true, data: true })));
    return mb;
  };

  const trees = data.json.trees;
  const paving = createPaving(data.json);
  const rand = mulberry32(4259);
  for (let i = 0; i < trees.length; i += 4) {
    const spec: TreeSpec = { x: trees[i], z: trees[i + 1], height: trees[i + 2], type: trees[i + 3] };
    if (!hf.contains(spec.x, spec.z) || inClearing(spec.x, spec.z)) continue;
    // 道路や歩道の幅の中に幹が来る木は生やさない (あとから足した通路や広げた道と重なるもの)
    if (paving.onRoad(spec.x, spec.z)) continue;
    const y = hf.surfaceAt(spec.x, spec.z) - 0.15;
    const detailed = campusDistance(spec.x, spec.z) < 55;
    if (detailed) {
      addDetailedTree(builderFor(near, spec.x, spec.z), spec, y, rand);
      collision.addCircle(spec.x, spec.z, 0.16 + spec.height * 0.014, y + spec.height * 0.4);
    } else {
      addSimpleTree(builderFor(far, spec.x, spec.z), spec, y, rand);
    }
  }

  // 写真6は門の左に背の高い生け垣、写真7は高架の先の歩道右側に低い刈り込み。
  const hedgeClump = (
    x: number,
    y: number,
    z: number,
    h: number,
    rand: () => number,
    olive = false,
    leaf: readonly [number, number, number] = olive ? [1.18, 0.7, 0.46] : [1.12, 1, 0.73],
  ): void => {
    const mb = builderFor(near, x, z);
    const shade = 0.77 + rand() * 0.16;
    mb.color(shade * leaf[0], shade * leaf[1], shade * leaf[2], 0.25);
    mb.setData(0.014, rand() * Math.PI * 2, 0, 0);
    const rotation = rand() * Math.PI;
    for (let k = 0; k < 3; k++) {
      const angle = rotation + (k * Math.PI) / 3;
      addCard(mb, x, y + h / 2, z, Math.cos(angle), 0, Math.sin(angle), 0, h * 0.65, 0, x, y, z, 4, k === 1);
    }
    addCard(mb, x, y + h * 0.89, z, 1, 0, 0, 0, 0.05, 0.95, x, y, z, 4, false);
  };
  // 加藤山の小径沿いの下草と低木。分岐と坑口には見通しを残す。
  const woodlandRand = mulberry32(2302);
  const undergrowth = (x: number, z: number): void => {
    if (!inClearing(x, z)) hedgeClump(x, hf.surfaceAt(x, z), z, 0.5 + woodlandRand() * 0.85, woodlandRand);
  };
  for (let i = 1; i + 1 < woodlandPath.length; i++) {
    const [ax, az] = woodlandPath[i];
    const [bx, bz] = woodlandPath[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / len;
    const dz = (bz - az) / len;
    for (let d = 0; d < len; d += 0.7 + woodlandRand()) {
      for (const side of [-1, 1]) {
        const offset = (2.7 + 1.8 * woodlandRand()) * side;
        undergrowth(ax + dx * d - dz * offset, az + dz * d + dx * offset);
      }
    }
  }
  // 坑口へ曲がった先の足元。幅約2.3 mの舗装は空け、林側は裾から肩高まで重ねる。
  for (let i = 2; i < woodlandPath.length; i++) {
    const [ax, az] = woodlandPath[i - 1],
      [bx, bz] = woodlandPath[i],
      len = Math.hypot(bx - ax, bz - az);
    for (let d = 0.45; d < len; d += 1.1) {
      for (const side of [-1, 1]) {
        const off = side * (2.16 + woodlandRand() * 0.54);
        const x = ax + ((bx - ax) * d - (bz - az) * off) / len,
          z = az + ((bz - az) * d + (bx - ax) * off) / len;
        hedgeClump(x, hf.surfaceAt(x, z), z, 0.55 + woodlandRand() * 0.77, woodlandRand);
      }
    }
  }
  for (const distance of [6, 7.4, 8, 9.1, 21, 22, 22.9, 24, 25.5, 26.3, 29, 30.2]) {
    undergrowth(...rampPoint(distance, -3.5 - woodlandRand()));
  }
  // 駅前広場から見て左右の階段を分ける、低い植え込み。
  for (const [x, z] of [
    [-208.6, -251.6],
    [-207.8, -250],
    [-207.3, -248.4],
    [-207.3, -246.8],
  ]) {
    undergrowth(x, z);
  }
  // 岡部門の格子に接する刈り込み。歩行口の前後には植えない。
  const okabe = extras.gates.find((gate) => gate.name === '岡部門');
  if (okabe) {
    const rand = mulberry32(1201);
    for (const [along, right] of [
      [0, -7.2],
      [0.5, -8],
      [1.3, -7.5],
      [0, 4.5],
      [0.1, 5.3],
      [0.6, 6.1],
      [1.4, 5.3],
      [2.2, 5.5],
    ]) {
      const [x, z] = gateOffset(okabe, along, right);
      hedgeClump(x, hf.surfaceAt(x, z), z, 1.85 + rand() * 0.38, rand);
    }
  }
  // 刈り込んだ生け垣は連続した側面と天端を持つ。折れ角では両側の稜線を留め継ぎにする。
  function addClippedHedge(points: readonly (readonly [number, number])[], height: number, half: number, olive: boolean): void {
    const rng = mulberry32(olive ? 613 : 715);
    const [u0, v0, u1, v1] = tileRect(6);
    const normals = points.slice(1).map(([x, z], i) => {
      const dx = x - points[i][0],
        dz = z - points[i][1],
        len = Math.hypot(dx, dz);
      return [-dz / len, dx / len];
    });
    const cross = (x: number, z: number, nx: number, nz: number, h: number) => {
      const w = half * (0.97 + rng() * 0.06);
      const y = hf.surfaceAt(x, z);
      return [
        [-w * 0.9, -0.06],
        [-w, h * 0.78],
        [-w * 0.81, h],
        [w * 0.81, h],
        [w, h * 0.78],
        [w * 0.9, -0.06],
      ].map(([side, lift]) => [x + nx * side, y + lift, z + nz * side]);
    };
    const corner = (i: number) => {
      const [ax, az] = normals[Math.max(0, i - 1)],
        [bx, bz] = normals[Math.min(i, normals.length - 1)];
      const divisor = 1 + ax * bx + az * bz;
      return cross(...points[i], (ax + bx) / divisor, (az + bz) / divisor, height);
    };
    let prev = corner(0);
    for (let i = 0; i < normals.length; i++) {
      const [ax, az] = points[i],
        [bx, bz] = points[i + 1],
        [nx, nz] = normals[i];
      const count = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.86);
      for (let j = 1; j <= count; j++) {
        const x = ax + ((bx - ax) * j) / count,
          z = az + ((bz - az) * j) / count;
        const next = j === count ? corner(i + 1) : cross(x, z, nx, nz, height + (rng() - 0.5) * 0.075);
        const mb = builderFor(near, x, z);
        mb.setData(0, 0, 0, 0);
        for (let k = 0; k < 5; k++) {
          const shade = 0.92 + rng() * 0.12,
            side = k < 2 ? -1 : 1;
          const tilt = k === 2 ? 1 : k === 1 || k === 3 ? 0.72 : 0.22;
          const normal = [nx * side * (1 - tilt), tilt, nz * side * (1 - tilt)];
          const uA = j % 2 ? u0 : u1,
            uB = j % 2 ? u1 : u0;
          const texHeight = Math.hypot(next[k][0] - next[k + 1][0], next[k][1] - next[k + 1][1], next[k][2] - next[k + 1][2]);
          const va = v0 + (v1 - v0) * rng() * 0.12,
            vb = va + (v1 - v0) * Math.min(0.86, texHeight / 2.25);
          const vertex = (p: number[], u: number, v: number, at: number) => {
            const light = shade * (at === 0 || at === 5 ? 0.66 : 1);
            mb.color(light * (olive ? 1.02 : 1.0), light * (olive ? 0.83 : 0.96), light * (olive ? 0.72 : 0.83));
            return mb.vertex(p[0], p[1], p[2], normal[0], normal[1], normal[2], u, v);
          };
          mb.quad(
            vertex(prev[k], uA, va, k),
            vertex(prev[k + 1], uA, vb, k + 1),
            vertex(next[k + 1], uB, vb, k + 1),
            vertex(next[k], uB, va, k),
          );
        }
        for (const k of [0, 5]) collision.addSegment(prev[k][0], prev[k][2], next[k][0], next[k][2], next[2][1]);
        // 端面の六角形を、法線を外に向けて閉じる。
        const cap = i === 0 && j === 1 ? prev : i === normals.length - 1 && j === count ? next : null;
        if (cap) {
          const sign = cap === prev ? -1 : 1;
          const ids = cap.map(([px, py, pz], k) =>
            mb.vertex(
              px,
              py,
              pz,
              sign * nz,
              0,
              -sign * nx,
              u0 + (u1 - u0) * (k < 3 ? 0.26 : 0.74),
              v0 + (v1 - v0) * (k === 0 || k === 5 ? 0.75 : 0.32),
            ),
          );
          for (let k = 1; k < 5; k++) mb.tri(ids[0], ids[sign < 0 ? k + 1 : k], ids[sign < 0 ? k : k + 1]);
          collision.addSegment(cap[0][0], cap[0][2], cap[5][0], cap[5][2], cap[2][1]);
        }
        // 小枝と新葉が稜線を少し越える。各面の葉の板は近距離だけ見せる。
        for (const side of [-1, 1]) {
          const shoulder = side < 0 ? 1 : 4,
            crown = side < 0 ? 2 : 3;
          const t = 0.18 + rng() * 0.64;
          const center = next[crown].map(
            (v, k) => ((v + prev[crown][k]) / 2) * (1 - t) + ((next[shoulder][k] + prev[shoulder][k]) / 2) * t,
          );
          const size = 0.04 + rng() * 0.045;
          mb.color(0.42, 0.48, 0.28, 0.25);
          mb.setData(0.006, rng() * 6.28, center[0], center[2]);
          for (let tip = 0; tip < 3; tip++) {
            const along = (rng() - 0.5) * 0.51;
            addCard(
              mb,
              center[0] + nz * along + side * nx * 0.041,
              center[1] + (rng() - 0.5) * 0.14,
              center[2] - nx * along + side * nz * 0.041,
              nz * size,
              0,
              -nx * size,
              -side * nx * 0.022,
              size * 0.7,
              -side * nz * 0.022,
              center[0],
              center[1] - 0.13,
              center[2],
              0,
              tip % 2 === 0,
            );
          }
        }
        prev = next;
      }
    }
  }
  const gateRand = mulberry32(612);
  // 動画では、生垣の上に奥の屋根と標識が見える高さ (肩くらい)
  addClippedHedge(entranceHedge, 1.55, 0.87, true);
  // 高架をくぐる間も左の生垣が続く。右は擁壁の笠木越しに見える葉。
  const verge = underpassWalk.slice(0, 4).map(([x, z], i) => {
    const [bx, bz] = underpassWalk[i + 1],
      dx = bx - x,
      dz = bz - z,
      len = Math.hypot(dx, dz);
    return [x + (dz * 3.05) / len, z - (dx * 3.05) / len] as [number, number];
  });
  verge[0] = entranceHedge[2];
  addClippedHedge(verge, 1.52, 0.71, true);
  for (let i = 1; i <= 3; i++) {
    const [ax, az] = underpassWalk[i - 1],
      [bx, bz] = underpassWalk[i],
      len = Math.hypot(bx - ax, bz - az);
    for (let d = 0.7; d < len; d += 1.35) {
      const off = 3.28 + gateRand() * 0.45,
        x = ax + ((bx - ax) * d - (bz - az) * off) / len,
        z = az + ((bz - az) * d + (bx - ax) * off) / len;
      hedgeClump(x, hf.surfaceAt(x, z) + 0.44, z, 1.05 + gateRand() * 0.42, gateRand, true);
    }
  }
  // 袖壁の上に見える法面の樹木。
  for (const [along, right, height] of [
    [7.5, 9, 3.9],
    [11, 8, 3.3],
    [15, 10, 5.1],
    [17, 6.8, 4.6],
  ]) {
    const [x, z] = gatePoint(along, right);
    const y = hf.surfaceAt(x, z);
    addDetailedTree(builderFor(near, x, z), { x, z, height, type: 0 }, y, gateRand);
    collision.addCircle(x, z, 0.2, y + height * 0.4);
  }
  const hedgeRand = mulberry32(714);
  addClippedHedge(okabeHedge.slice(0, 3), 1.26, 0.79, false);
  // 掲示板の後ろから先は、掲示板より少し高い
  addClippedHedge(okabeHedge.slice(2), 1.95, 0.85, false);

  // 舗装から離れた側の枝先は刈り込み線から少しこぼれる。歩道側の輪郭は連続させる。
  for (let along = 0.7; along < 21; along += 1.3 + hedgeRand() * 1.2) {
    const [x, z] = approachPoint(along, 4.04 + hedgeRand() * 0.34);
    hedgeClump(x, hf.surfaceAt(x, z), z, 0.85 + hedgeRand() * 0.44, hedgeRand, true);
  }
  for (const [cx, cz, radius] of [
    [-83.8, -76.5, 2.35],
    [-72.1, -100.1, 1.65],
  ]) {
    for (let i = 0; i < 14; i++) {
      const a = i * 2.4,
        r = radius * Math.sqrt(i / 14);
      const x = cx + Math.cos(a) * r,
        z = cz + Math.sin(a) * r;
      hedgeClump(x, hf.surfaceAt(x, z), z, 0.64 + hedgeRand() * 0.52, hedgeRand);
    }
  }
  // 車止めの先、左側の針葉樹のまとまり。
  for (const along of [17, 19, 21, 24]) {
    const [x, z] = approachPoint(along, -4.7 - hedgeRand());
    const y = hf.surfaceAt(x, z);
    addDetailedTree(builderFor(near, x, z), { x, z, height: 3.4 + hedgeRand() * 1.1, type: 1 }, y, hedgeRand);
    collision.addCircle(x, z, 0.16, y + 2);
  }

  // すずかけ門から G1 棟までの経路沿いの植栽 (動画から読み取ったもの)
  const routeRand = mulberry32(8301);
  const planting: PlantingApi = {
    hf,
    json: data.json,
    rand: routeRand,
    clump: (x, z, h, leaf, lift = 0) => {
      // 壁の上に載せるもの以外は、葉が道や広場にはみ出さない大きさにする (葉の広がりは高さの約 0.6 倍)
      let height = h;
      if (lift === 0) {
        const edge = paving.distance(x, z);
        const fit = (edge + 0.15) / 0.6;
        if (edge <= 0 || fit < 0.45) return;
        height = Math.min(h, fit);
      }
      hedgeClump(x, hf.surfaceAt(x, z) + lift, z, height, routeRand, false, leaf);
    },
    hedge: addClippedHedge,
    tree: (x, z, height, type) => {
      if (paving.distance(x, z) < 0.3) return;
      const y = hf.surfaceAt(x, z) - 0.15;
      addDetailedTree(builderFor(near, x, z), { x, z, height, type }, y, routeRand);
      collision.addCircle(x, z, 0.16 + height * 0.014, y + height * 0.4);
    },
    sheet: (corners, nx, nz, leaf) => {
      // 壁に張り付いた葉の面。模様は 1 タイル = 2.25 m の縮尺で貼り、面ごとに位置をずらす
      const SPAN = 2.25;
      const [u0, v0, u1, v1] = tileRect(6);
      const mb = builderFor(near, corners[0][0], corners[0][2]);
      const width = Math.hypot(corners[1][0] - corners[0][0], corners[1][2] - corners[0][2]);
      const low = Math.min(corners[0][1], corners[1][1]);
      const high = Math.max(corners[2][1], corners[3][1]);
      const du = Math.min(1, width / SPAN);
      const dv = Math.min(1, (high - low) / SPAN);
      const uo = routeRand() * (1 - du);
      const vo = routeRand() * (1 - dv);
      const shade = 0.92 + routeRand() * 0.06;
      mb.color(shade * leaf[0], shade * leaf[1], shade * leaf[2], 1);
      mb.setData(0, 0, 0, 0);
      const ids = corners.map(([x, y, z], i) =>
        mb.vertex(
          x,
          y,
          z,
          nx,
          0.2,
          nz,
          u0 + (uo + (i === 1 || i === 2 ? du : 0)) * (u1 - u0),
          v1 - (vo + Math.min(dv, (y - low) / SPAN)) * (v1 - v0),
        ),
      );
      mb.quad(ids[0], ids[1], ids[2], ids[3]);
      mb.quad(ids[3], ids[2], ids[1], ids[0]);
    },
    card: (x, y, z, ax, ay, az, bx, by, bz, leaf, tile = 4, solid = false) => {
      const mb = builderFor(near, x, z);
      const shade = solid ? 0.9 + routeRand() * 0.08 : 0.8 + routeRand() * 0.2;
      // solid: 壁を覆うツタなど、斜めから見ても消さない面
      mb.color(shade * leaf[0], shade * leaf[1], shade * leaf[2], solid ? 1 : 0.25);
      mb.setData(0.008, routeRand() * 6.28, 0, 0);
      addCard(mb, x, y, z, ax, ay, az, bx, by, bz, x, y - 0.5, z, tile, routeRand() < 0.5);
    },
  };
  plantRoute(planting);
  // R3 高層棟・J1 棟のまわりの植栽
  plantLabBlocks(planting, extras.labBlocks);

  for (const [map, shadow] of [
    [near, true],
    [far, false],
  ] as const) {
    for (const mb of map.values()) {
      const geometry = mb.build();
      if (!geometry) continue;
      node.addChild(new Mesh3D({ geometry, material, castShadow: shadow, receiveShadow: true }));
    }
  }
  return node;
}

/** 樹種ごとの葉の色 (線形 RGB の倍率。テクスチャの緑に掛ける) */
function tint(type: number, rand: () => number): [number, number, number] {
  const v = 0.5 + rand() * 0.32;
  if (type === 1) return [0.7 * v, 0.8 * v, 0.72 * v];
  const warm = rand();
  if (type === 2) return [(1.0 + warm * 0.2) * v, 1.0 * v, (0.84 - warm * 0.14) * v];
  return [(0.94 + warm * 0.22) * v, 1.0 * v, (0.8 + warm * 0.06) * v];
}

const BARK: [number, number, number][] = [
  [0.16, 0.125, 0.095],
  [0.2, 0.16, 0.12],
  [0.13, 0.12, 0.11],
];

function addTrunk(
  mb: MeshBuilder,
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  type: number,
  rand: () => number,
): void {
  const [u0, v0, u1, v1] = tileRect(5);
  const bark = BARK[type] ?? BARK[0];
  const k = 0.8 + rand() * 0.4;
  mb.color(bark[0] * k, bark[1] * k, bark[2] * k, 1);
  mb.setData(0, 0, 0, 0);
  const sides = 6;
  const base = mb.vertexCount;
  const top = radius * 0.55;
  for (let i = 0; i <= sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const nx = Math.sin(a);
    const nz = Math.cos(a);
    const u = u0 + ((u1 - u0) * i) / sides;
    // 根元は少し広がる
    mb.vertex(x + nx * radius * 1.35, y - 0.3, z + nz * radius * 1.35, nx, 0.2, nz, u, v1);
    mb.vertex(x + nx * top, y + height, z + nz * top, nx, 0.1, nz, u, v0);
  }
  for (let i = 0; i < sides; i++) {
    const a = base + i * 2;
    mb.quad(a, a + 2, a + 3, a + 1);
  }
}

/** 中心 c を向いた丸みのある法線で、表裏 2 枚の板を追加する */
function addCard(
  mb: MeshBuilder,
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  tile: number,
  flipU: boolean,
): void {
  const [u0, v0, u1, v1] = tileRect(tile);
  const ua = flipU ? u1 : u0;
  const ub = flipU ? u0 : u1;
  const corners: [number, number, number, number, number][] = [
    [px - ax - bx, py - ay - by, pz - az - bz, ua, v1],
    [px + ax - bx, py + ay - by, pz + az - bz, ub, v1],
    [px + ax + bx, py + ay + by, pz + az + bz, ub, v0],
    [px - ax + bx, py - ay + by, pz - az + bz, ua, v0],
  ];
  const idx: number[] = [];
  for (const [x, y, z, u, v] of corners) {
    let nx = x - cx;
    let ny = y - cy + 0.6;
    let nz = z - cz;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    idx.push(mb.vertex(x, y, z, nx, ny, nz, u, v));
  }
  mb.quad(idx[0], idx[1], idx[2], idx[3]);
  mb.quad(idx[3], idx[2], idx[1], idx[0]);
}

function addDetailedTree(mb: MeshBuilder, t: TreeSpec, y: number, rand: () => number): void {
  const h = t.height;
  const [tr, tg, tb] = tint(t.type, rand);
  const phase = rand() * 6.28;

  if (t.type === 1) {
    // スギ: まっすぐな幹のまわりに、樹形の板を 4 枚交差させる
    const radius = 0.14 + h * 0.012;
    addTrunk(mb, t.x, y, t.z, radius, h * 0.5, 1, rand);
    const half = h * 0.21;
    const rot0 = rand() * Math.PI;
    for (let i = 0; i < 4; i++) {
      const a = rot0 + (i * Math.PI) / 4;
      const k = 0.85 + rand() * 0.3;
      mb.color(tr * k, tg * k, tb * k, 0.25);
      mb.setData(0.05 + h * 0.004, phase, 0, 0);
      addCard(mb, t.x, y + h * 0.53, t.z, Math.cos(a) * half, 0, Math.sin(a) * half, 0, h * 0.5, 0, t.x, y + h * 0.3, t.z, 2, i % 2 === 1);
    }
    return;
  }

  // 広葉樹: 幹 + 楕円体の樹冠に葉のかたまりの板を散らす
  const small = t.type === 2;
  const radius = small ? 0.09 + h * 0.012 : 0.13 + h * 0.016;
  const crownR = h * (small ? 0.36 : 0.3) * (0.88 + rand() * 0.24);
  const crownH = h * (small ? 0.33 : 0.36);
  const cy = y + h - crownH * 0.98;
  addTrunk(mb, t.x, y, t.z, radius, cy - y + crownH * 0.25, small ? 1 : 0, rand);
  const cards = small ? 14 : 22;
  for (let i = 0; i < cards; i++) {
    // 樹冠の表面近くに、外向きに傾けて置く
    const theta = rand() * Math.PI * 2;
    const up = rand() * 1.45 - 0.45; // -0.45 (下) 〜 1 (てっぺん)
    const lat = Math.asin(Math.max(-1, Math.min(1, up)));
    const shell = 0.5 + rand() * 0.42;
    const dx = Math.cos(lat) * Math.cos(theta);
    const dy = Math.sin(lat);
    const dz = Math.cos(lat) * Math.sin(theta);
    const px = t.x + dx * crownR * shell;
    const py = cy + dy * crownH * shell;
    const pz = t.z + dz * crownR * shell;
    const size = crownR * (0.48 + rand() * 0.3);
    // 板の向き: 外向きの法線にランダムな傾きを足す
    let nx = dx + (rand() - 0.5) * 0.9;
    let ny = dy * 0.35 + (rand() - 0.5) * 0.5;
    let nz = dz + (rand() - 0.5) * 0.9;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;
    // 板の中の 2 軸 (a は水平に近い方向)
    let ax = -nz;
    let az = nx;
    const al = Math.hypot(ax, az);
    if (al < 0.05) {
      ax = 1;
      az = 0;
    } else {
      ax /= al;
      az /= al;
    }
    const bx = ny * az;
    const by = nz * ax - nx * az;
    const bz = -ny * ax;
    // 下・内側の葉は暗く
    const shade = (0.62 + 0.38 * Math.max(0, up * 0.7 + 0.3)) * (0.86 + rand() * 0.28);
    mb.color(tr * shade, tg * shade, tb * shade, 0.25);
    mb.setData(0.03 + (py - y) * 0.006, phase + i * 0.7, 0, 0);
    addCard(mb, px, py, pz, ax * size, 0, az * size, bx * size, by * size, bz * size, t.x, cy - crownH * 0.2, t.z, i % 2, rand() < 0.5);
  }
}

/** 遠くの木: 樹形の板を 2 枚交差させるだけ */
function addSimpleTree(mb: MeshBuilder, t: TreeSpec, y: number, rand: () => number): void {
  const h = t.height;
  const [tr, tg, tb] = tint(t.type, rand);
  const conifer = t.type === 1;
  const half = conifer ? h * 0.22 : h * 0.44 * (0.9 + rand() * 0.2);
  const rot0 = rand() * Math.PI;
  const k = 0.8 + rand() * 0.3;
  mb.color(tr * k, tg * k, tb * k, 1);
  mb.setData(0, 0, 0, 0);
  for (let i = 0; i < 2; i++) {
    const a = rot0 + (i * Math.PI) / 2;
    addCard(
      mb,
      t.x,
      y + h * 0.5,
      t.z,
      Math.cos(a) * half,
      0,
      Math.sin(a) * half,
      0,
      h * 0.5,
      0,
      t.x,
      y + h * 0.35,
      t.z,
      conifer ? 2 : 3,
      false,
    );
  }
}
