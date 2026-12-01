import type { CollisionWorld } from './collision';
import type { FacadeStyleId } from './facade';
import type { Heightfield } from './heightfield';
import { FacadeEdge } from './landmarkFacades';
import { linearRgb, type MeshBuilder } from './meshBuilder';

/** サッシ・欄間のあるガラス面。ガラスの奥は外壁と同じ室内シェーダで描く。 */
function glazing(
  glass: MeshBuilder,
  trim: MeshBuilder,
  edge: FacadeEdge,
  s: number,
  out: number,
  y: number,
  width: number,
  height: number,
  panes: number,
): void {
  glass.color(...linearRgb(0xc8d0d2));
  glass.setData(width / panes, 0.38, 3, 0);
  edge.panel(glass, s - width / 2, s + width / 2, out, y, y + height, panes, 0, 3);
  for (let i = 0; i <= panes; i++) edge.box(trim, s - width / 2 + (width * i) / panes, out + 0.05, y, 0.064, height, 0.095, 0xbcc1c0);
  for (const level of [0.08, height * 0.72, height - 0.04]) edge.box(trim, s, out + 0.055, y + level, width, 0.076, 0.095, 0xbcc1c0);
}

/** 1階平面図の玄関1・2。両長辺ともH地区側の端で、窓面より奥に自動ドアがある。 */
export function addG1GroundFloor(
  trim: MeshBuilder,
  glass: MeshBuilder,
  wall: MeshBuilder,
  edge: FacadeEdge,
  collision: CollisionWorld,
  base: number,
  bottom: number,
  ceiling: number,
  scale: number,
  northSide: boolean,
): void {
  const length = edge.length;
  const opening = northSide ? 8.9 : 15.2;
  const left = northSide ? 0 : length - opening;
  const right = left + opening;
  const center = (left + right) / 2;
  const depth = northSide ? 0.85 : 2.3;
  const solidStart = northSide ? right : 0;
  const solidEnd = northSide ? length : left;
  edge.panel(
    wall,
    solidStart,
    solidEnd,
    0,
    bottom,
    ceiling,
    Math.round((solidEnd - solidStart) / 3.5),
    (bottom - base) * scale,
    (ceiling - base) * scale,
  );
  collision.addSegment(...edge.at(solidStart), ...edge.at(solidEnd));
  edge.box(trim, center, -depth / 2, ceiling - 0.19, opening, 0.19, depth + 0.08, 0xc4c1b7);
  for (const s of [left, right]) {
    edge.box(trim, s, -depth / 2, bottom, 0.14, ceiling - bottom, depth, 0xc2bfb6);
    collision.addSegment(...edge.at(s), ...edge.at(s, -depth));
  }
  collision.addSegment(...edge.at(left, -depth), ...edge.at(right, -depth));
  glazing(glass, trim, edge, center, -depth + 0.065, base, opening - 0.19, ceiling - base - 0.25, northSide ? 6 : 10);
  const door = northSide ? left + 2.35 : right - 2.65;
  glazing(glass, trim, edge, door, -depth + 0.18, base + 0.015, 2.65, 2.34, 2);
  edge.box(trim, door, -depth + 0.22, base + 2.35, 2.83, 0.17, 0.22, 0xa6aaa7);
  if (northSide) {
    edge.box(trim, door, 0.37, base + 2.67, 3.55, 0.13, 2.38, 0xc2c6c3);
    for (const s of [door - 1.53, door + 1.53]) {
      edge.box(trim, s, 0.96, base, 0.085, 2.68, 0.085, 0xb3b8b5);
      collision.addCircle(...edge.at(s, 0.96), 0.055, base + 2.68);
    }
  } else {
    // 窓下の褐色の段床。自動ドアへは端のタイル舗装から近づける。
    for (let i = 0; i < 3; i++) edge.box(trim, left + 5, 0.92 - i * 0.37, base - 0.12, 9.8, 0.24 + i * 0.11, 0.42, 0xad8468);
    for (const s of [left + 0.3, left + opening * 0.52]) {
      edge.box(trim, s, 0.1, base - 0.15, 0.48, ceiling - base + 0.15, 0.56, 0xbdbbb4);
      collision.addCircle(...edge.at(s, 0.1), 0.28, ceiling);
    }
  }
}

export function addG1Balconies(mb: MeshBuilder, edge: FacadeEdge, first: number, story: number, top: number): void {
  const mid = edge.length / 2;
  for (let y = first; y < top - 1.0; y += story) {
    edge.box(mb, mid, 0.65, y - 0.19, edge.length, 0.22, 1.42, 0xc1c3c1);
    // 斜めに折った金属羽根。通りから見上げると、細い前縁の後ろに暗い裏面と窓が見える。
    const point = (s: number, out: number, lift: number) => {
      const [x, z] = edge.at(s, out);
      return [x, y + lift, z];
    };
    for (let i = 0; i < 6; i++) {
      const level = 0.13 + i * 0.18;
      const a = point(0, 1.41, level),
        b = point(edge.length, 1.41, level);
      const c = point(edge.length, 1.24, level + 0.055),
        d = point(0, 1.24, level + 0.055);
      mb.color(...linearRgb(0xb7bdbd));
      mb.quadPoints(a, b, c, d);
      mb.color(...linearRgb(0x737d80));
      mb.quadPoints(d, c, b, a);
      edge.box(mb, mid, 1.41, y + level - 0.034, edge.length, 0.039, 0.036, 0xc5cbcb);
    }
    for (let s = 0.15; s < edge.length; s += 3.55) edge.box(mb, s, 1.22, y, 0.075, 1.12, 0.09, 0x7d817e);
  }
  for (let i = 0; i <= 8; i++) {
    const s = 0.13 + ((edge.length - 0.26) * i) / 8;
    edge.box(mb, s, 1.12, top - 0.22, 0.115, 1.28, 0.13, 0x949a99);
    edge.box(mb, s, 0.58, top + 0.98, 0.105, 0.1, 1.35, 0xb9bfbf);
  }
  edge.box(mb, mid, 1.18, top + 0.97, edge.length, 0.11, 0.15, 0xa7aeaf);
}

/** H2の低い張り出しは2階の外壁。1階は購買前を歩ける柱廊。 */
export function addShopArcade(
  mb: MeshBuilder,
  glass: MeshBuilder,
  ring: number[],
  base: number,
  ceiling: number,
  top: number,
  hf: Heightfield,
  collision: CollisionWorld,
): void {
  for (let i = 0; i < ring.length; i += 2) {
    const next = (i + 2) % ring.length;
    const dx = ring[next] - ring[i],
      dz = ring[next + 1] - ring[i + 1];
    const len = Math.hypot(dx, dz);
    const edge = new FacadeEdge(ring[i], ring[i + 1], dx / len, dz / len, len);
    const nx = -dz / len,
      nz = dx / len;
    if (nx < 0 && nz < 0) continue; // 本体と接する内側
    const mid = len / 2;
    // 広場側の褐色の壁を額縁状に残し、H1側の端は2階の開放廊下とする。
    const color = 0xa68969;
    edge.box(mb, mid, 0, ceiling, len, 1.08, 0.32, color);
    edge.box(mb, mid, 0, top - 1.02, len, 1.02, 0.32, color);
    const openEnd = len > 10 && nz > 0.5;
    const glazedWidth = openEnd ? len * 0.56 : len - 0.68;
    if (nz > 0 || nx < 0) {
      glazing(
        glass,
        mb,
        edge,
        0.34 + glazedWidth / 2,
        -0.17,
        ceiling + 1.08,
        glazedWidth,
        top - ceiling - 2.1,
        Math.max(2, Math.round(glazedWidth / 1.35)),
      );
    }
    if (openEnd) {
      edge.box(mb, glazedWidth + 0.5, 0, ceiling, 0.64, top - ceiling, 0.35, color);
      // 開放廊下の奥の手すりと、購買の柱に載る水平梁。
      edge.box(mb, (len + glazedWidth) / 2, -0.45, ceiling + 1.35, len - glazedWidth - 0.65, 0.065, 0.09, 0x838b88);
    }
    edge.box(mb, mid, -0.27, ceiling - 0.29, len, 0.29, 0.65, 0xaca899);
    for (const s of [0.27, len - 0.27]) edge.box(mb, s, 0, ceiling, 0.54, top - ceiling, 0.35, color);
    if (nx < 0) continue;
    const columns = Math.max(1, Math.round(len / 5.8));
    for (let k = 0; k < columns; k++) {
      const [x, z] = edge.at(((k + 0.3) * len) / columns, -0.32);
      const y = Math.min(base, hf.heightAt(x, z)) - 0.1;
      mb.color(...linearRgb(0xc4beb0));
      mb.cylinder(x, y, z, 0.33, 0.33, ceiling - y, 16);
      mb.color(...linearRgb(0x9a978a));
      mb.cylinder(x, y, z, 0.345, 0.345, 0.27, 16);
      collision.addCircle(x, z, 0.33, ceiling);
    }
  }
}

/** H2棟のブリッジ脇。上階の白壁に奥まった四角い開口が一つずつある。 */
function addHallCorner(mb: MeshBuilder, edge: FacadeEdge, center: number, width: number, y: number, top: number): void {
  const opening = 2.1,
    border = (width - opening) / 2,
    color = 0xe2dfd3;
  edge.box(mb, center, 0.45, y, width, 0.92, 0.96, color);
  edge.box(mb, center, 0.45, top - 0.8, width, 0.8, 0.96, color);
  for (const side of [-1, 1]) edge.box(mb, center + (side * (width - border)) / 2, 0.45, y + 0.92, border, top - y - 1.72, 0.96, color);
  edge.box(mb, center, 0.07, y + 0.94, opening, top - y - 1.76, 0.12, 0x596367);
}

/** B1・B2-A棟の玄関前。細い格子梁の下をガラス張りの風除室まで歩ける。 */
function addAnnexCanopy(mb: MeshBuilder, glass: MeshBuilder, edge: FacadeEdge, hf: Heightfield, collision: CollisionWorld): void {
  const end = edge.length - 0.15,
    width = 12.3,
    mid = end - width / 2;
  const y = hf.heightAt(...edge.at(mid, 0.4));
  glazing(glass, mb, edge, end - 3.7, 0.1, y, 7.4, 6.4, 5);
  glazing(glass, mb, edge, end - 3.25, 0.23, y, 2.8, 2.5, 2);
  const roof = y + 4.35;
  for (const d of [0.15, 2.65, 5.15]) edge.box(mb, mid, d, roof, width, 0.15, 0.11, 0xd5d2bf);
  for (let i = 0; i <= 8; i++) edge.box(mb, end - (i * width) / 8, 2.65, roof - 0.08, 0.1, 0.14, 5.24, 0xe2dfcc);
  for (const s of [end - 0.2, end - width / 2, end - width + 0.2]) {
    const [x, z] = edge.at(s, 5.05),
      ground = hf.heightAt(x, z);
    mb.color(...linearRgb(0xd4d1bd));
    mb.cylinder(x, ground - 0.06, z, 0.11, 0.11, roof - ground + 0.11, 10);
    collision.addCircle(x, z, 0.11, roof);
  }
}

/** 大学の写真と平面図で面を照合した玄関・開口。方位は各外壁の外向き法線。 */
export function addEntranceDetails(
  roofs: MeshBuilder,
  glass: MeshBuilder,
  edge: FacadeEdge,
  styleId: FacadeStyleId,
  normal: [number, number],
  across: boolean,
  base: number,
  wallTop: number,
  firstFloor: number,
  storyHeight: number,
  hf: Heightfield,
  collision: CollisionWorld,
): void {
  const [nx, nz] = normal,
    len = edge.length;
  if (styleId === 'slabG1' && across && len > 10) {
    const center = len / 2;
    const y = hf.heightAt(...edge.at(center, 0.22));
    glazing(glass, roofs, edge, center, 0.09, y, 1.75, 2.18, 2);
    edge.box(roofs, center, 0.39, y + 2.28, 2.24, 0.12, 0.85, 0xb9b8b1);
  } else if (styleId === 'h2' && !across && nx > 0) {
    // H1から見て左へ続く広場側。1階の玄関2-2の上にガラス張りの角窓がある。
    const y = hf.heightAt(...edge.at(len * 0.68, 0.25));
    glazing(glass, roofs, edge, len * 0.51, 0.11, y - 0.02, len * 0.92, 3.42, 15);
    glazing(glass, roofs, edge, len * 0.68, 0.21, y, 2.8, 2.32, 2);
    const door = len * 0.68;
    edge.box(roofs, door, 0.34, y - 0.01, 2.88, 0.055, 0.55, 0x92928a);
    edge.box(roofs, door, 0.31, y + 2.31, 3.14, 0.23, 0.31, 0xa9aeaa);
    for (const s of [door - 0.7, door + 0.7]) {
      edge.box(roofs, s, 0.275, y + 1.2, 1.21, 0.046, 0.018, 0xc3c8bb);
      edge.box(roofs, s + 0.38, 0.28, y + 1.48, 0.25, 0.35, 0.025, 0xdad9c9);
    }
    glazing(glass, roofs, edge, len * 0.86, 0.18, base + 4.35, 7.1, 3.25, 6);
    edge.box(roofs, len * 0.86, 0.61, base + 4.0, 7.7, 0.31, 1.32, 0xa6afb3);
    addHallCorner(roofs, edge, len - 4.45, 8.9, base + 7.92, wallTop);
  } else if (styleId === 'h2' && across && nx > 0) {
    const y = hf.heightAt(...edge.at(len * 0.55, 0.25));
    glazing(glass, roofs, edge, len * 0.55, 0.12, y, 2.4, 2.6, 2);
    glazing(glass, roofs, edge, 1.8, 0.16, base + 4.35, 3.6, 3.25, 3);
    addHallCorner(roofs, edge, 2.4, 4.8, base + 7.92, wallTop);
  } else if (styleId === 'bAnnexA' && !across && nx > 0.5 && len > 30) {
    addAnnexCanopy(roofs, glass, edge, hf, collision);
  } else if (styleId === 'bAnnexA' && across && nx > 0.5 && len > 15) {
    glazing(glass, roofs, edge, 3.15, 0.13, hf.heightAt(...edge.at(3.15, 0.3)), 6.3, 6.4, 4);
  } else if (styleId === 's8' && nx < -0.7 && nz > 0.5) {
    // R1-B棟に面する壁では、幅広の開口が階を上がるごとに右へずれる。

    for (let level = 0; level < 4; level++) {
      const center = len * (0.35 + level * 0.14),
        y = base + firstFloor + storyHeight * (level + 0.2);
      glazing(glass, roofs, edge, center, 0.048, y, 5.8, storyHeight * 0.59, 2);
      for (const s of [center - 2.96, center, center + 2.96]) edge.box(roofs, s, 0.13, y, 0.19, storyHeight * 0.63, 0.28, 0xd4d6d2);
      edge.box(roofs, center, 0.12, y - 0.1, 6.13, 0.12, 0.3, 0xc9ccca);
    }
  } else if (styleId === 'g5' && !across && nx > 0.6) {
    const center = len * 0.49,
      y = hf.heightAt(...edge.at(center, 0.25));
    glazing(glass, roofs, edge, center, 0.12, y - 0.04, 5.2, 2.75, 4);
    edge.box(roofs, center, 1.15, y + 2.91, 7.8, 0.49, 2.5, 0x48494a);
  } else if (styleId === 'r3D' && across && nz > 0.5 && len > 10) {
    const center = len * 0.6,
      y = hf.heightAt(...edge.at(center, 0.25));
    glazing(glass, roofs, edge, center, 0.14, y, 5.7, 2.86, 4);
    edge.box(roofs, center, 0.87, y + 2.92, 6.5, 0.44, 1.95, 0x36383b);
  } else if (styleId === 's6Lab' && nx > 0.9 && len > 15) {
    glazing(glass, roofs, edge, 3.85, 0.12, base + (wallTop - base) / 2, 1.75, 2.15, 2);
  }
}
