import type { CollisionWorld } from './collision';
import { gateForward, gatePoint } from './gateApproach';
import type { Heightfield } from './heightfield';
import type { MeshBuilder } from './meshBuilder';
import { addRail, addSignQuad, doubleQuad, railSpan, setHex } from './propKit';
import type { SignAtlas } from './propKit';
import { routeFrame, routePoint } from './routeFrame';
import { avenueWall, avenueWallTop, wingWall, wingWallTop } from './routePlanting';
import { mulberry32 } from './rng';
import { g1Tree } from './suzukakeWalk';
import type { CampusJson } from './types';

/**
 * すずかけ門から G1 棟までの経路沿いの造作 (壁・高架・門柱・標識・街灯・柵など)。
 * 研究室の公開している経路動画の各場面から形と色を読み取り、位置は航空写真 (地理院タイル) と
 * 経路の道のり s (m) で合わせている。文字が読み取れない掲示物は、紙の配置だけを再現する。
 */

export interface SceneryKit {
  mb: MeshBuilder;
  /** 街灯の灯具 (夜に光る) */
  lamps: MeshBuilder;
  signMesh: MeshBuilder;
  signs: SignAtlas;
  hf: Heightfield;
  collision: CollisionWorld;
  json: CampusJson;
}

type UV = [number, number, number, number];

// ---------------------------------------------------------------- 標識・掲示の絵柄

interface Textures {
  pedBike: UV;
  noEntry: UV;
  noParking: UV;
  aBoard: UV;
  whitePlate: UV;
  posters: UV[];
  blueArrow: UV;
  warning: UV;
  infoPillar: UV;
  campusMap: UV;
  textBoard: UV;
  blueStand: UV;
  areaGuide: UV;
  blackGuide: UV;
  fingerpost: UV;
}

function paintTextures(signs: SignAtlas): Textures {
  const disc = (ctx: CanvasRenderingContext2D, w: number, color: string): void => {
    ctx.fillStyle = '#c9cbc6';
    ctx.fillRect(0, 0, w, w);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(w / 2, w / 2, w / 2 - 1, 0, Math.PI * 2);
    ctx.fill();
  };
  // 自転車及び歩行者専用: 青地に白の親子と自転車
  const pedBike = signs.add(128, 128, (ctx, w) => {
    disc(ctx, w, '#1c5fb0');
    ctx.strokeStyle = '#f4f6f6';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(w / 2, w / 2, w / 2 - 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#f4f6f6';
    const person = (x: number, y: number, k: number): void => {
      ctx.beginPath();
      ctx.arc(x, y, 6 * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(x - 5 * k, y + 7 * k, 10 * k, 20 * k);
      ctx.fillRect(x - 5 * k, y + 27 * k, 4 * k, 16 * k);
      ctx.fillRect(x + 1 * k, y + 27 * k, 4 * k, 16 * k);
    };
    person(46, 26, 1);
    person(66, 38, 0.72);
    ctx.lineWidth = 3.5;
    for (const x of [44, 84]) {
      ctx.beginPath();
      ctx.arc(x, 96, 12, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(44, 96);
    ctx.lineTo(60, 78);
    ctx.lineTo(80, 78);
    ctx.lineTo(84, 96);
    ctx.moveTo(60, 78);
    ctx.lineTo(66, 96);
    ctx.lineTo(80, 78);
    ctx.stroke();
  });
  // 車両進入禁止: 赤地に白の横棒
  const noEntry = signs.add(128, 128, (ctx, w) => {
    disc(ctx, w, '#c9252d');
    ctx.fillStyle = '#f6f4f0';
    ctx.fillRect(w * 0.14, w * 0.41, w * 0.72, w * 0.18);
  });
  // 駐車禁止: 青地に赤の縁と斜線
  const noParking = signs.add(128, 128, (ctx, w) => {
    disc(ctx, w, '#c9252d');
    ctx.fillStyle = '#2b5bab';
    ctx.beginPath();
    ctx.arc(w / 2, w / 2, w / 2 - 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c9252d';
    ctx.lineWidth = 15;
    ctx.beginPath();
    ctx.moveTo(w * 0.2, w * 0.2);
    ctx.lineTo(w * 0.8, w * 0.8);
    ctx.stroke();
  });
  // 通路に置かれた白い立て看板 (丸い禁止マークと注意書き)
  const aBoard = signs.add(128, 176, (ctx, w, h) => {
    ctx.fillStyle = '#e9e9e2';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#2c2e30';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(w / 2, 58, 34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#2c2e30';
    ctx.beginPath();
    ctx.arc(w / 2, 40, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(w / 2 - 6, 49, 12, 22);
    ctx.fillRect(w / 2 - 14, 71, 28, 5);
    ctx.fillStyle = '#6d7072';
    for (let i = 0; i < 4; i++) ctx.fillRect(18, 112 + i * 13, w - 36 - (i === 3 ? 30 : 0), 4);
  });
  const whitePlate = signs.add(64, 96, (ctx, w, h) => {
    ctx.fillStyle = '#eceae3';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#4f6f9c';
    ctx.fillRect(6, 8, w - 12, 20);
    ctx.fillStyle = '#7a7d7f';
    for (let i = 0; i < 5; i++) ctx.fillRect(8, 38 + i * 11, w - 16 - (i % 2) * 10, 3);
  });
  // 掲示物の貼られた面: 紙の大きさと色の並びだけを描く
  const rand = mulberry32(4107);
  const posters: UV[] = [];
  for (let n = 0; n < 3; n++) {
    posters.push(
      signs.add(192, 224, (ctx, w, h) => {
        ctx.fillStyle = n === 2 ? '#e4e3dc' : '#5a5d5f';
        ctx.fillRect(0, 0, w, h);
        const paper = ['#d9d7cc', '#e4e0d4', '#cfd4d6', '#dccdc4', '#cfcab9', '#d8d3b8', '#c5ccc0'];
        const ink = ['#9a4f4c', '#4b6585', '#55755d', '#a98a52', '#5e6266', '#7c5a72'];
        let y = 8;
        while (y < h - 40) {
          const rowH = 30 + rand() * 20;
          let x = 6 + rand() * 6;
          while (x < w - 36) {
            const pw = 22 + rand() * 20;
            if (rand() < 0.86) {
              ctx.fillStyle = paper[Math.floor(rand() * paper.length)];
              ctx.fillRect(x, y, pw, rowH - 6);
              ctx.fillStyle = ink[Math.floor(rand() * ink.length)];
              ctx.fillRect(x + 3, y + 4, pw - 6, 4 + rand() * 7);
              ctx.fillStyle = 'rgba(70,72,74,0.55)';
              for (let t = 0; t < 3; t++) ctx.fillRect(x + 3, y + 16 + t * 4, (pw - 6) * (0.5 + rand() * 0.5), 1.2);
            }
            x += pw + 4;
          }
          y += rowH;
        }
      }),
    );
  }
  // 指定方向 (青地に白の矢印)
  const blueArrow = signs.add(128, 128, (ctx, w) => {
    disc(ctx, w, '#1c5fb0');
    ctx.fillStyle = '#f4f6f6';
    ctx.fillRect(w * 0.44, w * 0.3, w * 0.12, w * 0.5);
    ctx.beginPath();
    ctx.moveTo(w * 0.5, w * 0.12);
    ctx.lineTo(w * 0.72, w * 0.4);
    ctx.lineTo(w * 0.28, w * 0.4);
    ctx.fill();
  });
  // 警戒標識 (黄色のひし形。板を 45 度回して貼る)
  const warning = signs.add(96, 96, (ctx, w) => {
    ctx.fillStyle = '#1d1d1b';
    ctx.fillRect(0, 0, w, w);
    ctx.fillStyle = '#f2c81c';
    ctx.fillRect(5, 5, w - 10, w - 10);
    ctx.save();
    ctx.translate(w / 2, w / 2);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#1d1d1b';
    ctx.fillRect(-4, -26, 8, 34);
    ctx.fillRect(-4, 14, 8, 8);
    ctx.restore();
  });
  // 交差点の角に立つ、案内の貼られた箱形の柱
  const infoPillar = signs.add(96, 192, (ctx, w, h) => {
    ctx.fillStyle = '#b7c3c8';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#a5b2b8';
    ctx.fillRect(0, 0, w, 12);
    const stickers = ['#d9463f', '#f0c53a', '#3b7fc2', '#e9e7df', '#e58a2b', '#e9e7df'];
    stickers.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(12 + ((i * 37) % 52), 30 + i * 24, 20 + ((i * 13) % 16), 15);
    });
  });
  // 構内案内図
  const campusMap = signs.add(256, 176, (ctx, w, h) => {
    ctx.fillStyle = '#2f3b46';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#dfe3dc';
    ctx.fillRect(10, 26, w - 20, h - 38);
    ctx.fillStyle = '#b7d3a6';
    ctx.fillRect(16, 32, w - 32, h - 50);
    const blocks = ['#d98aa8', '#7fb7d6', '#e3c35a', '#7fae7a', '#d0736b', '#6f8fc4'];
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = blocks[i % blocks.length];
      ctx.fillRect(26 + ((i * 53) % 190), 40 + ((i * 29) % 96), 22 + ((i * 7) % 14), 12 + ((i * 5) % 9));
    }
    ctx.fillStyle = '#eef0ea';
    ctx.fillRect(12, 8, 96, 10);
  });
  // 文字だけの白い案内板
  const textBoard = signs.add(256, 96, (ctx, w, h) => {
    ctx.fillStyle = '#e9e9e3';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#3f6aa0';
    ctx.fillRect(10, 10, w - 20, 16);
    ctx.fillStyle = '#6b6e70';
    for (let i = 0; i < 5; i++) ctx.fillRect(12, 36 + i * 11, (w - 24) * (i === 4 ? 0.55 : 0.92 - (i % 2) * 0.1), 3.5);
  });
  // 青い丸印の付いた白い立て看板
  const blueStand = signs.add(96, 160, (ctx, w, h) => {
    ctx.fillStyle = '#e7e8e2';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#2d73b8';
    ctx.beginPath();
    ctx.arc(w / 2, 48, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2f4f2';
    ctx.fillRect(w / 2 - 4, 30, 8, 26);
    ctx.fillRect(w / 2 - 4, 60, 8, 7);
    ctx.fillStyle = '#6b6e70';
    for (let i = 0; i < 5; i++) ctx.fillRect(12, 92 + i * 12, w - 24 - (i % 2) * 14, 4);
  });
  // 地区ごとの色の付いた誘導サイン (G1 棟の妻面の前)。左の色札に白い矢印、右に行き先
  const areaGuide = signs.add(256, 192, (ctx, w, h) => {
    ctx.fillStyle = '#b9bab4';
    ctx.fillRect(0, 0, w, h);
    ['#d43f8d', '#36a9c9', '#d5403a', '#e8b923'].forEach((c, i) => {
      const y = 8 + i * 45;
      ctx.fillStyle = c;
      ctx.fillRect(8, y, 52, 38);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(50, y + 19);
      ctx.lineTo(20, y + 19);
      ctx.moveTo(31, y + 9);
      ctx.lineTo(19, y + 19);
      ctx.lineTo(31, y + 29);
      ctx.stroke();
      ctx.fillStyle = '#55585a';
      ctx.fillRect(72, y + 8, 150 - i * 12, 6);
      ctx.fillStyle = '#7d8082';
      ctx.fillRect(72, y + 22, 110 + ((i * 17) % 40), 4);
    });
  });
  // 電柱に付いた黒い案内板 (白い矢印と文字)
  const blackGuide = signs.add(160, 112, (ctx, w, h) => {
    ctx.fillStyle = '#1e2022';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#e9e9e4';
    ctx.fillStyle = '#e9e9e4';
    for (let i = 0; i < 3; i++) {
      const y = 22 + i * 30;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(34, y);
      ctx.lineTo(12, y);
      ctx.moveTo(20, y - 7);
      ctx.lineTo(11, y);
      ctx.lineTo(20, y + 7);
      ctx.stroke();
      ctx.fillRect(44, y - 4, 96 - i * 14, 7);
    }
  });
  // 広場の矢羽根形の案内標識 (白い板に緑の帯)
  const fingerpost = signs.add(160, 40, (ctx, w, h) => {
    ctx.fillStyle = '#ecece6';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#3d9a55';
    ctx.fillRect(0, 0, w, 9);
    ctx.fillStyle = '#5a5d5f';
    ctx.fillRect(12, 18, w - 50, 6);
    ctx.fillRect(12, 29, w - 80, 4);
  });
  return {
    pedBike,
    noEntry,
    noParking,
    aBoard,
    whitePlate,
    posters,
    blueArrow,
    warning,
    infoPillar,
    campusMap,
    textBoard,
    blueStand,
    areaGuide,
    blackGuide,
    fingerpost,
  };
}

// ---------------------------------------------------------------- 部品

/** 円い標識板 (表は絵柄、裏は亜鉛めっきの色)。法線 (nx, nz) の向きに表を向ける */
function addDiscSign(kit: SceneryKit, x: number, y: number, z: number, radius: number, nx: number, nz: number, uv: UV): void {
  const { signMesh, mb } = kit;
  const rx = nz;
  const rz = -nx;
  const N = 20;
  const center = signMesh.vertex(x, y, z, nx, 0, nz, (uv[0] + uv[2]) / 2, (uv[1] + uv[3]) / 2);
  const ring: number[] = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    ring.push(
      signMesh.vertex(
        x + rx * c * radius,
        y + s * radius,
        z + rz * c * radius,
        nx,
        0,
        nz,
        uv[0] + (0.5 + 0.5 * c) * (uv[2] - uv[0]),
        uv[3] - (0.5 + 0.5 * s) * (uv[3] - uv[1]),
      ),
    );
  }
  for (let i = 0; i < N; i++) signMesh.tri(center, ring[i], ring[i + 1]);
  // 裏面
  setHex(mb, 0xb4b7b2);
  const bx = x - nx * 0.012;
  const bz = z - nz * 0.012;
  const back = mb.vertex(bx, y, bz, -nx, 0, -nz);
  const backRing: number[] = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    backRing.push(mb.vertex(bx + rx * Math.cos(a) * radius, y + Math.sin(a) * radius, bz + rz * Math.cos(a) * radius, -nx, 0, -nz));
  }
  for (let i = 0; i < N; i++) mb.tri(back, backRing[i + 1], backRing[i]);
}

/** 標識の柱 (白い鋼管) */
function addSignPole(kit: SceneryKit, x: number, z: number, height: number, color = 0xd9dad6): number {
  const y = kit.hf.heightAt(x, z);
  setHex(kit.mb, color);
  kit.mb.cylinder(x, y - 0.1, z, 0.038, 0.038, height + 0.1, 8, true);
  kit.collision.addCircle(x, z, 0.06, y + height);
  return y;
}

/** 歩道の街灯: 細い鋼管の柱の先に、箱形の灯具が道の側へ張り出す */
function addPathLamp(kit: SceneryKit, x: number, z: number, towardX: number, towardZ: number, height = 5.6): number[] {
  const { mb, lamps, hf, collision } = kit;
  const y = hf.heightAt(x, z);
  const len = Math.hypot(towardX - x, towardZ - z) || 1;
  const ax = (towardX - x) / len;
  const az = (towardZ - z) / len;
  const rot = Math.atan2(-az, ax);
  setHex(mb, 0xaeb3b5);
  mb.cylinder(x, y - 0.2, z, 0.075, 0.055, height + 0.2, 8);
  mb.box(x + ax * 0.3, y + height - 0.05, z + az * 0.3, 0.7, 0.07, 0.07, rot);
  // 灯具: 上面は柱と同じ色、下面が光る
  mb.box(x + ax * 0.62, y + height - 0.03, z + az * 0.62, 0.62, 0.11, 0.3, rot, true, false);
  lamps.color(1, 1, 1, 1);
  lamps.box(x + ax * 0.62, y + height - 0.06, z + az * 0.62, 0.54, 0.035, 0.24, rot, false, true);
  collision.addCircle(x, z, 0.09, y + height);
  return [x + ax * 0.62, y + height - 0.2, z + az * 0.62];
}

/** 消火栓などの位置を示す赤い短い柱 */
function addRedPost(kit: SceneryKit, x: number, z: number): void {
  const y = kit.hf.heightAt(x, z);
  setHex(kit.mb, 0xb2333b);
  kit.mb.cylinder(x, y - 0.05, z, 0.085, 0.085, 0.95, 10, true);
  setHex(kit.mb, 0xe7e2d6);
  kit.mb.cylinder(x, y + 0.66, z, 0.088, 0.088, 0.09, 10);
  kit.collision.addCircle(x, z, 0.1, y + 0.95);
}

/** 2 点間に立つ、上端が斜めの壁。from は道側の面の下端、top は上端の高さ */
function addSlopedWall(
  mb: MeshBuilder,
  a: readonly [number, number],
  b: readonly [number, number],
  thickness: number,
  baseA: number,
  baseB: number,
  topA: number,
  topB: number,
  /** 道側から見て壁の奥へ向かう向き */
  backX: number,
  backZ: number,
): void {
  const fa0 = [a[0], baseA, a[1]];
  const fb0 = [b[0], baseB, b[1]];
  const fa1 = [a[0], topA, a[1]];
  const fb1 = [b[0], topB, b[1]];
  const back = (p: number[]): number[] => [p[0] + backX * thickness, p[1], p[2] + backZ * thickness];
  doubleQuad(mb, fa0, fb0, fb1, fa1);
  doubleQuad(mb, back(fa0), back(fb0), back(fb1), back(fa1));
  doubleQuad(mb, fa1, fb1, back(fb1), back(fa1));
}

// ---------------------------------------------------------------- 門の袖壁

/** 歩道の右に続く白いコンクリートの擁壁。高架に向かって高くなり、上からツタが垂れる */
function addWingWall(kit: SceneryKit): void {
  const { mb, hf, collision } = kit;
  const backX = -gateForward.z;
  const backZ = gateForward.x;
  const step = 2.43;
  const count = Math.round((wingWall.to - wingWall.from) / step);
  const at = (along: number): [number, number] => gatePoint(along, wingWall.face);
  const ground = (along: number): number => hf.heightAt(...gatePoint(along, 0)) - 0.5;
  for (let i = 0; i < count; i++) {
    const a0 = wingWall.from + ((wingWall.to - wingWall.from) * i) / count;
    const a1 = wingWall.from + ((wingWall.to - wingWall.from) * (i + 1)) / count;
    const tone = 0.97 + (i % 3) * 0.015;
    setHex(mb, 0xdcdbd4, tone);
    addSlopedWall(mb, at(a0), at(a1), wingWall.thickness, ground(a0), ground(a1), wingWallTop(hf, a0), wingWallTop(hf, a1), backX, backZ);
    // 笠木
    setHex(mb, 0xe9e7df);
    const lip = (along: number, dy: number, out: number): number[] => {
      const [x, z] = at(along);
      return [x - backX * out, wingWallTop(hf, along) + dy, z - backZ * out];
    };
    doubleQuad(mb, lip(a0, 0, 0.05), lip(a1, 0, 0.05), lip(a1, 0.17, 0.05), lip(a0, 0.17, 0.05));
    doubleQuad(
      mb,
      lip(a0, 0.17, 0.05),
      lip(a1, 0.17, 0.05),
      lip(a1, 0.17, -wingWall.thickness - 0.05),
      lip(a0, 0.17, -wingWall.thickness - 0.05),
    );
    // 打ち継ぎの目地
    setHex(mb, 0xaeada6);
    const [jx, jz] = gatePoint(a0, wingWall.face - 0.004);
    mb.box(jx, ground(a0), jz, 0.025, wingWallTop(hf, a0) - ground(a0), 0.01, Math.atan2(-gateForward.z, gateForward.x));
  }
  const [sx, sz] = at(wingWall.from);
  const [ex, ez] = at(wingWall.to);
  collision.addSegment(sx, sz, ex, ez);
  // 高架側の小口
  setHex(mb, 0xd2d1ca);
  const endTop = wingWallTop(hf, wingWall.to);
  doubleQuad(
    mb,
    [ex, ground(wingWall.to), ez],
    [ex + backX * wingWall.thickness, ground(wingWall.to), ez + backZ * wingWall.thickness],
    [ex + backX * wingWall.thickness, endTop, ez + backZ * wingWall.thickness],
    [ex, endTop, ez],
  );
  // 壁に立て掛けられた白い板
  const [bx, bz] = gatePoint(4.1, wingWall.face - 0.07);
  const by = hf.heightAt(bx, bz);
  setHex(mb, 0xecebe6);
  mb.box(bx, by, bz, 1.25, 2.35, 0.05, Math.atan2(-gateForward.z, gateForward.x));
  setHex(mb, 0xc9c9c4);
  mb.box(bx, by + 2.35, bz, 1.29, 0.03, 0.07, Math.atan2(-gateForward.z, gateForward.x));
}

// ---------------------------------------------------------------- 国道 246 号の高架

// 歩道がくぐる 2 本の桁橋 (OSM の trunk、上下線)。南西の端から北東の端へ
const CARRIAGEWAYS: [number, number, number, number][] = [
  [-198.9, -122.9, -166.8, -173.2],
  [-192.9, -119.1, -160.8, -169.3],
];
const DECK_HALF = 4.75;
const DECK_DEPTH = 1.5;

/** 高架の見え方を動画に合わせる: 白い壁高欄と手すり、黄土色の鋼桁、桁下の主桁と横桁 */
function addOverpass(kit: SceneryKit): void {
  const { mb, hf } = kit;
  CARRIAGEWAYS.forEach(([ax, az, bx, bz], lane) => {
    const length = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / length;
    const dz = (bz - az) / length;
    const nx = -dz; // 構内側 (南東) への向き
    const nz = dx;
    const rot = Math.atan2(-dz, dx);
    const ya = hf.heightAt(ax, az);
    const yb = hf.heightAt(bx, bz);
    const top = (d: number): number => ya + ((yb - ya) * d) / length;
    const point = (d: number, across: number): [number, number] => [ax + dx * d + nx * across, az + dz * d + nz * across];
    const face = lane === 0 ? -1 : 1; // 外側の面: 上り線は駅側、下り線は構内側
    const pieces = 6;
    for (let i = 0; i < pieces; i++) {
      const d0 = (length * i) / pieces;
      const d1 = (length * (i + 1)) / pieces;
      const mid = (d0 + d1) / 2;
      const y = top(mid);
      const span = d1 - d0 + 0.02;
      // 白い壁高欄 (床版の小口まで一体に見える)
      setHex(mb, 0xe3e1d8);
      mb.box(...insert(point(mid, face * (DECK_HALF + 0.14)), y - 0.72), span, 1.74, 0.1, rot, true, true);
      // 黄土色の鋼桁と下フランジ
      setHex(mb, 0xb59c63);
      mb.box(...insert(point(mid, face * (DECK_HALF + 0.07)), y - DECK_DEPTH - 0.1), span, DECK_DEPTH - 0.62, 0.16, rot, false, true);
      mb.box(...insert(point(mid, face * (DECK_HALF - 0.05)), y - DECK_DEPTH - 0.15), span, 0.05, 0.42, rot, true, true);
      // 高欄の上の手すり
      const a = point(d0, face * (DECK_HALF + 0.1));
      const b = point(d1, face * (DECK_HALF + 0.1));
      addRail(mb, [a[0], top(d0) + 1.0, a[1]], [b[0], top(d1) + 1.0, b[1]], 0.62, 0x9fb4bf, [0.62, 0.33]);
    }
    // 桁下: 主桁 4 本と横桁 (歩道から見える南西の 42 m ぶん)
    const visible = Math.min(length, 42);
    const ribs = 4;
    for (let k = 0; k < ribs; k++) {
      const across = -3.3 + (6.6 * k) / (ribs - 1);
      for (let i = 0; i < 4; i++) {
        const mid = (visible * (i + 0.5)) / 4;
        setHex(mb, 0xa68f5b);
        mb.box(...insert(point(mid, across), top(mid) - DECK_DEPTH - 0.36), visible / 4 + 0.02, 0.37, 0.4, rot, false, true);
      }
    }
    for (let d = 2.6; d < visible; d += 5.2) {
      setHex(mb, 0x9b8655);
      mb.box(...insert(point(d, 0), top(d) - DECK_DEPTH - 0.27), 0.2, 0.28, 6.4, rot, false, true);
    }
  });
}

/** [x, z] の間に高さ y を挟んで [x, y, z] にする */
function insert(p: [number, number], y: number): [number, number, number] {
  return [p[0], y, p[1]];
}

// ---------------------------------------------------------------- 高架下の通路

/** 高架の下から先に続く低い擁壁 (白いパネルにクリーム色の笠木)、左の金網の柵、手前の柱と屋根 */
function addUnderpassWalk(kit: SceneryKit, tex: Textures): void {
  const { mb, hf, collision } = kit;
  // 右の低い擁壁: 坂に合わせて段々に下がる
  const from = 32.9;
  const to = 53.2;
  const block = 2.54;
  const blocks = Math.round((to - from) / block);
  for (let i = 0; i < blocks; i++) {
    const s0 = from + ((to - from) * i) / blocks;
    const s1 = from + ((to - from) * (i + 1)) / blocks;
    const f = routeFrame((s0 + s1) / 2);
    const [x, z] = routePoint((s0 + s1) / 2, 2.52);
    const rot = Math.atan2(-f.dz, f.dx);
    const y0 = hf.heightAt(...routePoint(s0, 2.2));
    const y1 = hf.heightAt(...routePoint(s1, 2.2));
    const top = Math.max(y0, y1) + 1.0;
    const bottom = Math.min(y0, y1) - 0.4;
    const len = s1 - s0 + 0.02;
    setHex(mb, 0xdad8ce, 0.97 + (i % 2) * 0.03);
    mb.box(x, bottom, z, len, top - bottom, 0.3, rot);
    // パネルの縦目地
    setHex(mb, 0xa5a39a);
    for (let k = 1; k < 3; k++) {
      const [jx, jz] = routePoint(s0 + ((s1 - s0) * k) / 3, 2.52 - 0.153);
      mb.box(jx, bottom, jz, 0.018, top - bottom, 0.01, rot);
    }
    // 笠木
    setHex(mb, 0xd6cfb4);
    mb.box(x, top, z, len + 0.04, 0.13, 0.5, rot, true, true);
    const a = routePoint(s0, 2.37);
    const b = routePoint(s1, 2.37);
    collision.addSegment(a[0], a[1], b[0], b[1], top + 0.13);
  }
  // 端の親柱
  {
    const [x, z] = routePoint(to + 0.28, 2.52);
    const y = hf.heightAt(x, z);
    const f = routeFrame(to);
    setHex(mb, 0xdcdad1);
    mb.box(x, y - 0.4, z, 0.56, 1.52, 0.52, Math.atan2(-f.dz, f.dx));
    setHex(mb, 0xd6cfb4);
    mb.box(x, y + 1.12, z, 0.64, 0.12, 0.6, Math.atan2(-f.dz, f.dx), true, true);
    collision.addCircle(x, z, 0.36, y + 1.24);
  }

  // 左: 桁下の金網の柵 (枯れたつるがからむ)
  for (let s = 29.5; s < 49.5; s += 2) {
    const a = routePoint(s, -2.38);
    const b = routePoint(s + 2, -2.38);
    addRail(mb, [a[0], hf.heightAt(a[0], a[1]), a[1]], [b[0], hf.heightAt(b[0], b[1]), b[1]], 1.3, 0x7c8076, [1.3, 1.0, 0.7, 0.4, 0.1]);
  }

  // 生垣の奥に立つ、自転車・歩行者専用の標識
  {
    const [x, z] = gatePoint(11.6, -4.75);
    const y = addSignPole(kit, x, z, 3.05);
    addDiscSign(kit, x - gateForward.x * 0.05, y + 2.72, z - gateForward.z * 0.05, 0.3, -gateForward.x, -gateForward.z, tex.pedBike);
  }

  // 高架の手前、生垣の奥: 濃い色の幕を張った屋根と、細い柱 2 本
  const rot = Math.atan2(-gateForward.z, gateForward.x);
  const [tx, tz] = gatePoint(16.8, -8.1);
  const ty = hf.heightAt(tx, tz);
  setHex(mb, 0x2b2d30);
  mb.box(tx, ty, tz, 8.2, 2.25, 4.4, rot);
  setHex(mb, 0xc9cac6);
  mb.box(tx, ty + 2.25, tz, 8.5, 0.5, 4.7, rot, true, true);
  collision.addCircle(tx, tz, 3.2);
  for (const [along, right, h] of [
    [22.6, -3.75, 5.6],
    [23.9, -4.4, 4.7],
  ]) {
    const [x, z] = gatePoint(along, right);
    const y = hf.heightAt(x, z);
    setHex(mb, 0xa9adaf);
    mb.cylinder(x, y - 0.2, z, 0.07, 0.05, h + 0.2, 8, true);
    mb.box(x, y + h - 0.55, z, 0.16, 0.12, 0.24, rot);
    collision.addCircle(x, z, 0.09, y + h);
  }
}

// ---------------------------------------------------------------- 門柱と門扉

/** 高架をくぐった先の門: 掲示物の貼られた門柱と、開いたままの縦格子の扉 */
function addGatePillar(kit: SceneryKit, tex: Textures): void {
  const { mb, signMesh, hf, collision } = kit;
  const f = routeFrame(65.6);
  const [x, z] = routePoint(65.6, 1.5);
  const y = hf.heightAt(x, z);
  const rot = Math.atan2(-f.dz, f.dx);
  const width = 1.7; // 道を横切る向き
  const depth = 0.85; // 道に沿う向き
  const height = 2.42;
  setHex(mb, 0x4d5154);
  mb.box(x, y - 0.2, z, depth, height + 0.2, width, rot);
  setHex(mb, 0x5c6063);
  mb.box(x, y + height, z, depth + 0.06, 0.07, width + 0.06, rot, true, true);
  // 駅側の正面と、道に面した側面に掲示物
  addSignQuad(
    signMesh,
    x - f.dx * (depth / 2 + 0.006),
    y + 1.22,
    z - f.dz * (depth / 2 + 0.006),
    width - 0.14,
    2.0,
    -f.dx,
    -f.dz,
    tex.posters[0],
  );
  addSignQuad(
    signMesh,
    x + f.dz * (width / 2 + 0.006),
    y + 1.22,
    z - f.dx * (width / 2 + 0.006),
    depth - 0.1,
    2.0,
    f.dz,
    -f.dx,
    tex.posters[1],
  );
  const corner = (along: number, right: number): [number, number] => [x + f.dx * along - f.dz * right, z + f.dz * along + f.dx * right];
  collision.addRing(
    [
      ...corner(-depth / 2, -width / 2),
      ...corner(-depth / 2, width / 2),
      ...corner(depth / 2, width / 2),
      ...corner(depth / 2, -width / 2),
    ],
    y + height,
  );

  // 門扉: 柱の右手前の角を軸に、駅側へ開いている
  const [hx, hz] = corner(-depth / 2, width / 2);
  const angle = 0.6; // 柱の正面から駅側へ開いた角度
  const lx = -f.dz * Math.cos(angle) - f.dx * Math.sin(angle);
  const lz = f.dx * Math.cos(angle) - f.dz * Math.sin(angle);
  const leaf = 2.75;
  const leafH = 2.5;
  const leafRot = Math.atan2(-lz, lx);
  const hy = hf.heightAt(hx + lx * leaf * 0.5, hz + lz * leaf * 0.5);
  setHex(mb, 0x3c4045);
  for (const up of [0.12, leafH - 0.06]) mb.box(hx + (lx * leaf) / 2, hy + up, hz + (lz * leaf) / 2, leaf, 0.06, 0.05, leafRot, true, true);
  for (const d of [0.03, leaf - 0.03]) mb.box(hx + lx * d, hy + 0.05, hz + lz * d, 0.06, leafH, 0.06, leafRot);
  setHex(mb, 0x474b50);
  const bars = 24;
  for (let i = 1; i < bars; i++)
    mb.box(hx + (lx * leaf * i) / bars, hy + 0.14, hz + (lz * leaf * i) / bars, 0.026, leafH - 0.2, 0.026, leafRot);
  collision.addSegment(hx, hz, hx + lx * leaf, hz + lz * leaf, hy + leafH);
}

// ---------------------------------------------------------------- 歩道沿いの小物

/** 立て看板、街灯と標識、赤い柱、白い低い柵 */
function addPathFurniture(kit: SceneryKit, tex: Textures): number[] {
  const { mb, signMesh, hf, collision } = kit;
  const heads: number[] = [];

  // 門の手前、左端の立て看板
  {
    const f = routeFrame(62.2);
    const [x, z] = routePoint(62.2, -2.05);
    const y = hf.heightAt(x, z);
    const rot = Math.atan2(-f.dz, f.dx);
    setHex(mb, 0x2a2c2e);
    mb.box(x, y, z, 0.46, 0.16, 0.6, rot);
    setHex(mb, 0xd5d6d0);
    mb.box(x, y + 0.16, z, 0.05, 1.0, 0.62, rot);
    addSignQuad(signMesh, x - f.dx * 0.03, y + 0.7, z - f.dz * 0.03, 0.58, 0.84, -f.dx, -f.dz, tex.aBoard);
    collision.addCircle(x, z, 0.36, y + 1.38);
  }

  // 街灯 (左側)。門のすぐ先の 1 本には、自転車・歩行者専用の標識と補助の札が付く
  for (const s of [56.5, 71.5, 93, 114.5, 136.5]) {
    const [x, z] = routePoint(s, -2.72);
    const [tx, tz] = routePoint(s, 0);
    heads.push(...addPathLamp(kit, x, z, tx, tz));
    if (s === 71.5 || s === 93) addRedPost(kit, ...routePoint(s + 0.45, -2.3));
    if (s === 71.5) {
      const f = routeFrame(s);
      const y = hf.heightAt(x, z);
      addDiscSign(kit, x - f.dx * 0.085, y + 2.62, z - f.dz * 0.085, 0.3, -f.dx, -f.dz, tex.pedBike);
      setHex(mb, 0xdfe0db);
      mb.box(x - f.dx * 0.07, y + 1.72, z - f.dz * 0.07, 0.02, 0.56, 0.36, Math.atan2(-f.dz, f.dx));
      addSignQuad(signMesh, x - f.dx * 0.085, y + 2.0, z - f.dz * 0.085, 0.34, 0.52, -f.dx, -f.dz, tex.whitePlate);
    }
  }

  // 門の内側: 左の縁に続く白い低い柵
  const fenceFrom = 67.2;
  const fenceTo = 100.4;
  const pitch = 0.17;
  for (let s = fenceFrom; s < fenceTo; s += pitch) {
    const f = routeFrame(s);
    const [x, z] = routePoint(s, -2.52);
    const y = hf.heightAt(x, z);
    setHex(mb, 0xe6e5df, 0.94 + ((Math.round(s / pitch) * 7) % 5) * 0.015);
    mb.box(x, y - 0.05, z, 0.115, 0.58, 0.022, Math.atan2(-f.dz, f.dx));
  }
  for (let s = fenceFrom; s < fenceTo; s += 1.9) {
    const a = routePoint(s, -2.545);
    const b = routePoint(Math.min(fenceTo, s + 1.9), -2.545);
    const ya = hf.heightAt(a[0], a[1]);
    const yb = hf.heightAt(b[0], b[1]);
    setHex(mb, 0xdcdbd5);
    railSpan(mb, [a[0], ya + 0.5, a[1]], [b[0], yb + 0.5, b[1]], 0.035);
    railSpan(mb, [a[0], ya + 0.16, a[1]], [b[0], yb + 0.16, b[1]], 0.035);
    collision.addSegment(a[0], a[1], b[0], b[1], Math.max(ya, yb) + 0.6);
  }
  return heads;
}

// ---------------------------------------------------------------- 岡部野営場前の広場

/** 球形の灯具の街灯 (広場の庭園灯) */
function addGlobeLamp(kit: SceneryKit, x: number, z: number, globes = 1): number[] {
  const { mb, lamps, hf, collision } = kit;
  const y = hf.heightAt(x, z);
  const h = 3.3;
  setHex(mb, 0x8d9296);
  mb.cylinder(x, y - 0.2, z, 0.06, 0.05, h + 0.2, 8);
  const heads: number[] = [];
  for (let i = 0; i < globes; i++) {
    const off = globes === 1 ? 0 : (i - 0.5) * 0.62;
    if (globes > 1) mb.box(x, y + h - 0.12, z, 0.7, 0.05, 0.05, 0.6);
    const gx = x + off * Math.cos(0.6);
    const gz = z - off * Math.sin(0.6);
    lamps.color(1, 1, 1, 1);
    lamps.cylinder(gx, y + h, gz, 0.1, 0.21, 0.14, 10);
    lamps.cylinder(gx, y + h + 0.14, gz, 0.21, 0.21, 0.12, 10);
    lamps.cylinder(gx, y + h + 0.26, gz, 0.21, 0.08, 0.13, 10, true);
    heads.push(gx, y + h, gz);
  }
  collision.addCircle(x, z, 0.08, y + h);
  return heads;
}

/** 道の進行方向 s の右 right の位置に、歩いてくる人のほうを向いた板を立てる */
function facingWalker(s: number): { nx: number; nz: number; rot: number } {
  const f = routeFrame(s);
  return { nx: -f.dx, nz: -f.dz, rot: Math.atan2(-f.dz, f.dx) };
}

/** 赤いカラーコーン */
function addCone(kit: SceneryKit, x: number, z: number): void {
  const y = kit.hf.heightAt(x, z);
  setHex(kit.mb, 0x2b2b2b);
  kit.mb.box(x, y, z, 0.36, 0.03, 0.36);
  setHex(kit.mb, 0xd8432b);
  kit.mb.cylinder(x, y + 0.03, z, 0.14, 0.025, 0.68, 10, true);
  kit.collision.addCircle(x, z, 0.16, y + 0.7);
}

function addPlazaProps(kit: SceneryKit, tex: Textures): number[] {
  const { mb, signMesh, hf, collision } = kit;
  const heads: number[] = [];

  // 文字だけの白い案内板 (生垣の前、2 本脚)
  {
    const s = 138.6;
    const { nx, nz, rot } = facingWalker(s);
    const [x, z] = routePoint(s, 2.75);
    const y = hf.heightAt(x, z);
    setHex(mb, 0x8a8f92);
    for (const side of [-0.66, 0.66]) mb.box(x + nz * side, y - 0.05, z - nx * side, 0.05, 1.32, 0.05, rot);
    setHex(mb, 0xdadbd6);
    mb.box(x, y + 0.72, z, 0.04, 0.58, 1.5, rot);
    addSignQuad(signMesh, x + nx * 0.025, y + 1.01, z + nz * 0.025, 1.46, 0.54, nx, nz, tex.textBoard);
    collision.addSegment(x - nz * 0.7, z + nx * 0.7, x + nz * 0.7, z - nx * 0.7, y + 1.3);
  }

  // 掲示板: 白い板に紙が並ぶ。生垣の前に 3 面
  for (let i = 0; i < 3; i++) {
    const s = 147.4 + i * 2.32;
    const f = routeFrame(s);
    const [x, z] = routePoint(s, 2.5);
    const y = hf.heightAt(x, z);
    const rot = Math.atan2(-f.dz, f.dx);
    setHex(mb, 0x8f9496);
    for (const d of [-1.08, 1.08]) mb.box(x + f.dx * d, y - 0.05, z + f.dz * d, 0.06, 2.0, 0.06, rot);
    setHex(mb, 0xe3e3dd);
    mb.box(x, y + 0.72, z, 2.22, 1.24, 0.07, rot);
    setHex(mb, 0xb9bcbb);
    mb.box(x, y + 1.96, z, 2.26, 0.05, 0.11, rot, true, true);
    // 板は道のほう (進行方向の左) を向く
    addSignQuad(signMesh, x + f.dz * 0.04, y + 1.34, z - f.dx * 0.04, 2.12, 1.14, f.dz, -f.dx, tex.posters[2]);
    collision.addSegment(x - f.dx * 1.1, z - f.dz * 1.1, x + f.dx * 1.1, z + f.dz * 1.1, y + 2);
  }

  // 左: 青い丸印の立て看板、背の高い街灯、球形の庭園灯、斜めに立つ構内案内図
  {
    const s = 146.5;
    const { nx, nz, rot } = facingWalker(s);
    const [x, z] = routePoint(s, -2.5);
    const y = hf.heightAt(x, z);
    setHex(mb, 0x2a2c2e);
    mb.box(x, y, z, 0.44, 0.14, 0.56, rot);
    setHex(mb, 0xd8d9d3);
    mb.box(x, y + 0.14, z, 0.05, 1.18, 0.62, rot);
    addSignQuad(signMesh, x + nx * 0.03, y + 0.76, z + nz * 0.03, 0.58, 1.0, nx, nz, tex.blueStand);
    collision.addCircle(x, z, 0.34, y + 1.32);
  }
  heads.push(...addPathLamp(kit, ...routePoint(142.5, -3.3), ...routePoint(142.5, 0)));
  heads.push(...addGlobeLamp(kit, ...routePoint(133, -5.2), 2));
  heads.push(...addGlobeLamp(kit, ...routePoint(158.5, -3.6)));
  {
    const s = 158.8;
    const { nx, nz, rot } = facingWalker(s);
    const [x, z] = routePoint(s, -2.7);
    const y = hf.heightAt(x, z);
    setHex(mb, 0x4a4f54);
    mb.box(x, y, z, 0.3, 0.72, 0.9, rot);
    // 斜めの盤面 (上辺が奥へ倒れる)
    const up = 0.62;
    const back = 0.42;
    const half = 0.62;
    const corners = [
      [x + nx * 0.2 + nz * half, y + 0.72, z + nz * 0.2 - nx * half],
      [x + nx * 0.2 - nz * half, y + 0.72, z + nz * 0.2 + nx * half],
      [x - nx * back - nz * half, y + 0.72 + up, z - nz * back + nx * half],
      [x - nx * back + nz * half, y + 0.72 + up, z - nz * back - nx * half],
    ];
    setHex(mb, 0x3b4046);
    doubleQuad(mb, corners[0], corners[1], corners[2], corners[3]);
    const uv = tex.campusMap;
    const lift = (p: number[]): number[] => [p[0] + nx * 0.008, p[1] + 0.012, p[2] + nz * 0.008];
    const ids = [
      [corners[0], uv[0], uv[3]],
      [corners[1], uv[2], uv[3]],
      [corners[2], uv[2], uv[1]],
      [corners[3], uv[0], uv[1]],
    ].map(([p, u, v]) => {
      const q = lift(p as number[]);
      return signMesh.vertex(q[0], q[1], q[2], nx * 0.55, 0.83, nz * 0.55, u as number, v as number);
    });
    signMesh.quad(ids[0], ids[1], ids[2], ids[3]);
    collision.addCircle(x, z, 0.55, y + 1.3);
  }

  // 広場の東の縁: 丸く回り込む低い石積み
  const edge: [number, number][] = [
    [-76.9, -99.4],
    [-74.2, -98.3],
    [-71.2, -96.9],
    [-68.9, -94.5],
    [-67.7, -90.4],
    [-68.5, -86.4],
    [-70.4, -82.6],
    [-72.9, -78.4],
  ];
  const stone = mulberry32(5521);
  for (let i = 1; i < edge.length; i++) {
    const [ax, az] = edge[i - 1];
    const [bx, bz] = edge[i];
    const len = Math.hypot(bx - ax, bz - az);
    const count = Math.max(1, Math.round(len / 0.62));
    const rot = Math.atan2(-(bz - az), bx - ax);
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      const y = hf.heightAt(x, z);
      setHex(mb, [0x8d877b, 0x7b766c, 0x9a9488, 0x6f6b63][Math.floor(stone() * 4)]);
      mb.box(x, y - 0.3, z, len / count - 0.02, 0.62 + stone() * 0.16, 0.36 + stone() * 0.1, rot + (stone() - 0.5) * 0.1);
    }
    collision.addSegment(ax, az, bx, bz, Math.max(hf.heightAt(ax, az), hf.heightAt(bx, bz)) + 0.45);
  }

  // 生垣の端に置かれたカラーコーン
  addCone(kit, ...routePoint(175.2, 2.9));
  addCone(kit, ...routePoint(176, 3.45));
  return heads;
}

// ---------------------------------------------------------------- 並木道の入口の交差点

function addJunctionSigns(kit: SceneryKit, tex: Textures): void {
  const { mb, signMesh, hf, collision } = kit;
  // 並木道の入口、左: 車両進入禁止と補助標識
  {
    const s = 211.5;
    const { nx, nz, rot } = facingWalker(s);
    const [x, z] = routePoint(s, -3.5);
    const y = addSignPole(kit, x, z, 2.75);
    addDiscSign(kit, x + nx * 0.05, y + 2.42, z + nz * 0.05, 0.3, nx, nz, tex.noEntry);
    setHex(mb, 0xdfe0db);
    mb.box(x + nx * 0.045, y + 1.72, z + nz * 0.045, 0.012, 0.3, 0.42, rot);
  }
  // 右の角: 逆三角形の標識 (こちらからは裏が見える) と、案内の貼られた箱形の柱、青い標識
  {
    const s = 211;
    const { nx, nz } = facingWalker(s);
    const [x, z] = routePoint(s, 4.4);
    const y = addSignPole(kit, x, z, 2.7);
    const rx = nz;
    const rz = -nx;
    setHex(mb, 0xc9cbc6);
    const top = y + 2.68;
    const a = [x + rx * 0.4 + nx * 0.045, top, z + rz * 0.4 + nz * 0.045];
    const b = [x - rx * 0.4 + nx * 0.045, top, z - rz * 0.4 + nz * 0.045];
    const c = [x + nx * 0.045, top - 0.69, z + nz * 0.045];
    const ia = mb.vertex(a[0], a[1], a[2], nx, 0, nz);
    const ib = mb.vertex(b[0], b[1], b[2], nx, 0, nz);
    const ic = mb.vertex(c[0], c[1], c[2], nx, 0, nz);
    mb.tri(ia, ib, ic);
    mb.tri(ia, ic, ib);
  }
  // (右へ分かれる車道と並木道の間の芝に立つ。車道の中心は経路の s = 207 を横切る)
  {
    const s = 211.4;
    const { nx, nz, rot } = facingWalker(s);
    const [x, z] = routePoint(s, 8.4);
    const y = hf.heightAt(x, z);
    setHex(mb, 0xb7c3c8);
    mb.box(x, y - 0.1, z, 0.86, 1.95, 0.86, rot);
    setHex(mb, 0x9aa7ad);
    mb.box(x, y + 1.85, z, 0.9, 0.05, 0.9, rot, true, true);
    addSignQuad(signMesh, x + nx * 0.435, y + 0.95, z + nz * 0.435, 0.8, 1.7, nx, nz, tex.infoPillar);
    addSignQuad(signMesh, x - nz * 0.435, y + 0.95, z + nx * 0.435, 0.8, 1.7, -nz, nx, tex.infoPillar);
    collision.addCircle(x, z, 0.56, y + 1.9);
    const [px, pz] = routePoint(s + 1.0, 8.0);
    const py = addSignPole(kit, px, pz, 2.75);
    addDiscSign(kit, px + nx * 0.05, py + 2.45, pz + nz * 0.05, 0.3, nx, nz, tex.blueArrow);
  }
  // 右奥、R3-A 棟の前の芝: 黄色い警戒標識と青い標識が 1 本の柱に付く
  {
    const s = 210.2;
    const { nx, nz } = facingWalker(s);
    const [x, z] = routePoint(s, 18);
    const y = addSignPole(kit, x, z, 2.9);
    const uv = tex.warning;
    const cx = x + nx * 0.05;
    const cz = z + nz * 0.05;
    const cy = y + 2.5;
    const r = 0.36;
    const rx = nz;
    const rz = -nx;
    const ids = [
      [0, r, uv[0], uv[1]],
      [r, 0, uv[2], uv[1]],
      [0, -r, uv[2], uv[3]],
      [-r, 0, uv[0], uv[3]],
    ].map(([side, up, u, v]) => signMesh.vertex(cx + rx * side, cy + up, cz + rz * side, nx, 0, nz, u, v));
    signMesh.quad(ids[3], ids[2], ids[1], ids[0]);
    addDiscSign(kit, cx, y + 1.78, cz, 0.24, nx, nz, tex.blueArrow);
  }
  // 植え込みの名札 (白い小さな板)
  for (const [s, right] of [
    [210.7, 12.5],
    [210.9, 15.8],
  ]) {
    const { rot } = facingWalker(s);
    const [x, z] = routePoint(s, right);
    const y = hf.heightAt(x, z);
    setHex(mb, 0x8f9294);
    mb.box(x, y, z, 0.03, 0.42, 0.03, rot);
    setHex(mb, 0xe7e7e1);
    mb.box(x, y + 0.36, z, 0.03, 0.22, 0.36, rot);
  }
  // 交差点の右手前: 頭の丸い黒い車止め。階段 (幅 14.8 m) の右の縁のすぐ外に並ぶ
  for (const [s, right] of [
    [196, 7.9],
    [198.2, 7.9],
    [200.4, 7.9],
  ]) {
    const [x, z] = routePoint(s, right);
    const y = hf.heightAt(x, z);
    setHex(mb, 0x27292b);
    mb.cylinder(x, y - 0.05, z, 0.11, 0.11, 0.5, 10);
    mb.cylinder(x, y + 0.45, z, 0.11, 0.05, 0.08, 10, true);
    collision.addCircle(x, z, 0.12, y + 0.55);
  }
}

// ---------------------------------------------------------------- 並木道

/** 並木道の右 (R3 棟側) に続く擁壁。坂を下るほど高くなり、全面をツタが覆う */
function addAvenueWalls(kit: SceneryKit): void {
  const { mb, hf, collision } = kit;
  const step = 3;
  for (let s = avenueWall.from; s < avenueWall.to; s += step) {
    const s1 = Math.min(avenueWall.to, s + step);
    const mid = (s + s1) / 2;
    const f = routeFrame(mid);
    const rot = Math.atan2(-f.dz, f.dx);
    const [x, z] = routePoint(mid, avenueWall.face + avenueWall.depth / 2);
    const base = Math.min(hf.heightAt(...routePoint(s, 2.6)), hf.heightAt(...routePoint(s1, 2.6))) - 0.5;
    const top = avenueWallTop(hf, mid);
    setHex(mb, 0x6b675e, 0.92 + ((Math.round(s) * 13) % 7) * 0.02);
    mb.box(x, base, z, s1 - s + 0.03, top - base, avenueWall.depth, rot);
    setHex(mb, 0x7d7a70);
    mb.box(x, top, z, s1 - s + 0.05, 0.1, avenueWall.depth + 0.12, rot, true, true);
    const a = routePoint(s, avenueWall.face);
    const b = routePoint(s1, avenueWall.face);
    collision.addSegment(a[0], a[1], b[0], b[1], top + 0.1);
  }
  // 下の端の折り返し
  const end = routePoint(avenueWall.to, avenueWall.face);
  const back = routePoint(avenueWall.to, avenueWall.face + avenueWall.depth);
  collision.addSegment(end[0], end[1], back[0], back[1], avenueWallTop(hf, avenueWall.to) + 0.1);

  // 左の縁: R2-A 棟の前庭へ落ちる側の、白い低い壁
  for (let s = 221; s < 258; s += 2.4) {
    const f = routeFrame(s + 1.2);
    const [x, z] = routePoint(s + 1.2, -3.35);
    const road = hf.heightAt(...routePoint(s + 1.2, -2.4));
    const low = Math.min(hf.heightAt(x, z), road) - 0.6;
    setHex(mb, 0xdddcd5, 0.96 + ((Math.round(s * 10) * 7) % 5) * 0.012);
    mb.box(x, low, z, 2.42, road + 0.72 - low, 0.26, Math.atan2(-f.dz, f.dx));
    setHex(mb, 0xc7c6bf);
    mb.box(x, road + 0.72, z, 2.44, 0.06, 0.34, Math.atan2(-f.dz, f.dx), true, true);
    const a = routePoint(s, -3.22);
    const b = routePoint(s + 2.4, -3.22);
    collision.addSegment(a[0], a[1], b[0], b[1], road + 0.8);
  }

  // 左: R2 棟の玄関前の分かれ道にある、縁石で囲った植え込みの島
  const island = mulberry32(911);
  const center = routePoint(271.5, -6.4);
  const f = routeFrame(271.5);
  const ring: number[][] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const along = Math.cos(a) * 5.2;
    const across = Math.sin(a) * 2.1;
    ring.push([center[0] + f.dx * along - f.dz * across, center[1] + f.dz * along + f.dx * across]);
  }
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const x = (ax + bx) / 2;
    const z = (az + bz) / 2;
    const y = hf.heightAt(x, z);
    setHex(mb, [0x9a968c, 0x8b877d, 0xa5a197][Math.floor(island() * 3)]);
    mb.box(x, y - 0.3, z, Math.hypot(bx - ax, bz - az) + 0.04, 0.66, 0.3, Math.atan2(-(bz - az), bx - ax));
    collision.addSegment(ax, az, bx, bz, y + 0.4);
  }
  addCone(kit, ...routePoint(266, -4.0));
}

// ---------------------------------------------------------------- H1・H2 棟のブリッジのまわり

function addHallApproach(kit: SceneryKit, tex: Textures): void {
  const { mb, signMesh, hf, collision } = kit;

  // ブリッジの H2 棟側を支える、茶色いタイル張りの柱
  {
    const [x, z] = [11.6, 42.3];
    const y = hf.heightAt(x, z);
    const f = routeFrame(339);
    const rot = Math.atan2(-f.dz, f.dx);
    for (let i = 0; i < 27; i++) {
      setHex(mb, i % 2 ? 0x9a7a58 : 0xa5845f);
      mb.box(x, y - 0.2 + i * 0.32, z, 1.25, 0.325, 1.25, rot, i === 26);
    }
    collision.addCircle(x, z, 0.85);
  }

  // ブリッジを抜けた所の車止め: 白い帯の付いた細い黒いポールの列と、頭の丸い石の車止め
  for (const right of [-5.6, -3.9, -2.2, 2.0, 3.6]) {
    const [x, z] = routePoint(347.2, right);
    const y = hf.heightAt(x, z);
    setHex(mb, 0x232527);
    mb.cylinder(x, y - 0.05, z, 0.045, 0.045, 0.92, 8, true);
    setHex(mb, 0xe6e4dc);
    mb.cylinder(x, y + 0.6, z, 0.048, 0.048, 0.08, 8);
    collision.addCircle(x, z, 0.07, y + 0.9);
  }
  for (const right of [5.3, 6.5]) {
    const [x, z] = routePoint(346.4, right);
    const y = hf.heightAt(x, z);
    setHex(mb, 0x8e8d86);
    mb.cylinder(x, y - 0.05, z, 0.2, 0.2, 0.48, 12);
    mb.cylinder(x, y + 0.43, z, 0.2, 0.08, 0.14, 12, true);
    collision.addCircle(x, z, 0.21, y + 0.6);
  }

  // H2 棟の入口わきの、背の高い案内パネル
  {
    const f = routeFrame(345);
    const [x, z] = routePoint(345, 7.3);
    const y = hf.heightAt(x, z);
    setHex(mb, 0x2f3338);
    mb.box(x, y, z, 0.12, 1.72, 0.62, Math.atan2(-f.dz, f.dx));
    setHex(mb, 0x76828c);
    mb.box(x - f.dx * 0.065, y + 0.5, z - f.dz * 0.065, 0.01, 1.05, 0.5, Math.atan2(-f.dz, f.dx));
    collision.addCircle(x, z, 0.33, y + 1.7);
  }

  // 広場の矢羽根形の案内標識
  {
    const [x, z] = [26.4, 54.6];
    const y = hf.heightAt(x, z);
    setHex(mb, 0x6f7477);
    mb.cylinder(x, y - 0.1, z, 0.045, 0.045, 2.75, 8, true);
    const blades: [number, number][] = [
      [0.3, 2.5],
      [2.2, 2.22],
      [3.9, 1.94],
      [5.3, 2.36],
    ];
    for (const [angle, up] of blades) {
      const nx = Math.cos(angle);
      const nz = Math.sin(angle);
      // 板は柱から片側へ伸びる
      const cx = x + nz * 0.5;
      const cz = z - nx * 0.5;
      addSignQuad(signMesh, cx + nx * 0.012, y + up, cz + nz * 0.012, 0.9, 0.22, nx, nz, tex.fingerpost);
      addSignQuad(signMesh, cx - nx * 0.012, y + up, cz - nz * 0.012, 0.9, 0.22, -nx, -nz, tex.fingerpost);
    }
    collision.addCircle(x, z, 0.07, y + 2.7);
  }

  // 並木道の下の端、右: 芝の斜面を留める白い低い壁 (道に沿って下がる)
  for (let s = 305; s < 327; s += 2.2) {
    const f = routeFrame(s + 1.1);
    const [x, z] = routePoint(s + 1.1, 4.4);
    const road = hf.heightAt(...routePoint(s + 1.1, 3));
    setHex(mb, 0xdcdbd4, 0.97 + ((Math.round(s * 5) * 3) % 4) * 0.012);
    mb.box(x, road - 0.4, z, 2.22, 1.3 - (s - 305) * 0.02, 0.28, Math.atan2(-f.dz, f.dx));
    const a = routePoint(s, 4.27);
    const b = routePoint(s + 2.2, 4.27);
    collision.addSegment(a[0], a[1], b[0], b[1], road + 0.95);
  }
}

// ---------------------------------------------------------------- G1 棟の妻面の前

function addG1Front(kit: SceneryKit, tex: Textures): void {
  const { mb, signMesh, hf, collision, json } = kit;
  const g1 = json.buildings.find((b) => b.n === 'G1高層棟');
  if (!g1) return;
  // 大きな木に面した妻面の辺を探す
  const r = g1.r;
  const n = r.length / 2;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    cx += r[i * 2] / n;
    cz += r[i * 2 + 1] / n;
  }
  let best = { d: Infinity, ax: 0, az: 0, bx: 0, bz: 0 };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const len = Math.hypot(r[j * 2] - r[i * 2], r[j * 2 + 1] - r[i * 2 + 1]);
    if (len < 8) continue;
    const d = Math.hypot((r[i * 2] + r[j * 2]) / 2 - g1Tree[0], (r[i * 2 + 1] + r[j * 2 + 1]) / 2 - g1Tree[1]);
    if (d < best.d) best = { d, ax: r[i * 2], az: r[i * 2 + 1], bx: r[j * 2], bz: r[j * 2 + 1] };
  }
  const len = Math.hypot(best.bx - best.ax, best.bz - best.az);
  let nx = -(best.bz - best.az) / len;
  let nz = (best.bx - best.ax) / len;
  const mx = (best.ax + best.bx) / 2;
  const mz = (best.az + best.bz) / 2;
  if ((mx - cx) * nx + (mz - cz) * nz < 0) {
    nx = -nx;
    nz = -nz;
  }
  // 外から見て右向き
  const rx = nz;
  const rz = -nx;
  /** 妻面の中央から右へ side、外へ out の点 */
  const at = (side: number, out: number): [number, number] => [mx + rx * side + nx * out, mz + rz * side + nz * out];
  const rot = Math.atan2(-rz, rx);

  // 妻面の左寄り: 各階の外階段の踊り場が、縦に並ぶ暗い開口として見える
  const story = (g1.t - g1.b - 1.3) / 10;
  for (let floor = 1; floor < 10; floor++) {
    const y = g1.b + floor * story + 0.95;
    const [x, z] = at(-len * 0.2, 0.035);
    setHex(mb, 0x1f2226);
    mb.box(x, y, z, 2.7, story - 1.45, 0.05, rot, true, true);
    setHex(mb, 0xa9aaa5);
    mb.box(...insert(at(-len * 0.2, 0.09), y - 0.12), 2.9, 0.12, 0.16, rot, true, true);
  }
  for (const side of [-len * 0.2 - 1.5, -len * 0.2 + 1.5]) {
    setHex(mb, 0xb3b4af);
    mb.box(...insert(at(side, 0.12), g1.b + story * 0.9), 0.28, g1.t - g1.b - story * 0.9, 0.24, rot, true, true);
  }

  // 地区の色札の付いた誘導サインと、その脇の木の電柱・黒い案内板
  {
    const [x, z] = at(-len * 0.5 - 1.2, 4.6);
    const y = hf.heightAt(x, z);
    setHex(mb, 0x7b8083);
    for (const side of [-0.78, 0.78]) mb.box(x + rx * side, y - 0.05, z + rz * side, 0.06, 2.15, 0.06, rot);
    setHex(mb, 0xa6a8a3);
    mb.box(x, y + 0.86, z, 1.72, 1.3, 0.05, rot);
    addSignQuad(signMesh, x + nx * 0.03, y + 1.51, z + nz * 0.03, 1.68, 1.26, nx, nz, tex.areaGuide);
    collision.addSegment(x - rx * 0.85, z - rz * 0.85, x + rx * 0.85, z + rz * 0.85, y + 2.1);

    const [px, pz] = at(-len * 0.5 + 0.5, 4.9);
    const py = hf.heightAt(px, pz);
    setHex(mb, 0x4f3f31);
    mb.cylinder(px, py - 0.3, pz, 0.15, 0.11, 8.6, 10, true);
    setHex(mb, 0x2a2c2e);
    mb.box(px + nx * 0.17, py + 2.25, pz + nz * 0.17, 1.1, 0.78, 0.03, rot);
    addSignQuad(signMesh, px + nx * 0.19, py + 2.64, pz + nz * 0.19, 1.06, 0.74, nx, nz, tex.blackGuide);
    collision.addCircle(px, pz, 0.17);
  }

  // 木の左手前: 一時停止の逆三角形 (こちらからは裏) と、丸い標識の裏
  {
    const [x, z] = [g1Tree[0] - rx * 3.4 + nx * 1.2, g1Tree[1] - rz * 3.4 + nz * 1.2];
    const y = addSignPole(kit, x, z, 2.75);
    setHex(mb, 0xc4c6c1);
    const top = y + 2.72;
    const a = mb.vertex(x + rx * 0.4 + nx * 0.045, top, z + rz * 0.4 + nz * 0.045, nx, 0, nz);
    const b = mb.vertex(x - rx * 0.4 + nx * 0.045, top, z - rz * 0.4 + nz * 0.045, nx, 0, nz);
    const c = mb.vertex(x + nx * 0.045, top - 0.69, z + nz * 0.045, nx, 0, nz);
    mb.tri(a, b, c);
    mb.tri(a, c, b);
    // 下の丸い標識は向こう向き (こちらには亜鉛めっきの裏が見える)
    addDiscSign(kit, x - nx * 0.05, y + 1.72, z - nz * 0.05, 0.3, -nx, -nz, tex.blueArrow);
  }
  // 駐車禁止 (建物寄り)
  {
    const [x, z] = [g1Tree[0] + rx * 2.6 + nx * 1.6, g1Tree[1] + rz * 2.6 + nz * 1.6];
    const y = addSignPole(kit, x, z, 2.7);
    addDiscSign(kit, x + nx * 0.05, y + 2.38, z + nz * 0.05, 0.3, nx, nz, tex.noParking);
    setHex(mb, 0xdfe0db);
    mb.box(x + nx * 0.045, y + 1.74, z + nz * 0.045, 0.012, 0.26, 0.44, Math.atan2(-nz, nx));
  }

  // 建物の右手 (長い面の前) に停まっている、青い幌付きトラックと白いバン
  const vehicle = (side: number, out: number, body: number, cab: number, length: number, height: number): void => {
    const [x, z] = at(side, out);
    const y = hf.heightAt(x, z);
    const carRot = Math.atan2(-nz, nx); // 車体の長手を妻面の外向きにそろえる (前が手前)
    const along = (d: number): [number, number] => [x + nx * d, z + nz * d];
    // 荷台 / 車体
    setHex(mb, body);
    mb.box(...insert(along(-length * 0.14), y + 0.55), length * 0.72, height - 0.55, 1.86, carRot);
    // 運転台
    setHex(mb, cab);
    mb.box(...insert(along(length * 0.36), y + 0.5), length * 0.28, height - 0.75, 1.82, carRot);
    setHex(mb, 0x1d2227);
    mb.box(...insert(along(length * 0.5 - 0.01), y + 1.15), 0.04, height - 1.55, 1.6, carRot);
    setHex(mb, 0x17181a);
    for (const d of [length * 0.32, -length * 0.3]) {
      for (const w of [-0.86, 0.86]) {
        const [wx, wz] = along(d);
        mb.box(wx + rx * w, y, wz + rz * w, 0.72, 0.72, 0.24, carRot);
      }
    }
    setHex(mb, 0x2b2d30);
    mb.box(...insert(along(0), y + 0.3), length * 0.96, 0.25, 1.7, carRot);
    for (const d of [-length * 0.3, 0, length * 0.3]) collision.addCircle(...along(d), 1.05, y + height);
  };
  vehicle(len * 0.5 + 3.4, -2.2, 0x3d6aa8, 0x4a79b8, 5.4, 2.45);
  vehicle(len * 0.5 + 8.6, -5.5, 0xe6e6e2, 0xe6e6e2, 4.5, 1.92);
}

// ---------------------------------------------------------------- まとめ

/** 経路沿いの造作を作る。戻り値は、夜に灯る街灯の位置 [x, y, z, ...] */
export function addRouteScenery(kit: SceneryKit): number[] {
  const tex = paintTextures(kit.signs);
  addWingWall(kit);
  addOverpass(kit);
  addUnderpassWalk(kit, tex);
  addGatePillar(kit, tex);
  const heads = addPathFurniture(kit, tex);
  heads.push(...addPlazaProps(kit, tex));
  addJunctionSigns(kit, tex);
  addAvenueWalls(kit);
  addHallApproach(kit, tex);
  addG1Front(kit, tex);
  return heads;
}
