import type { FacadeStyle, FacadeStyleId } from './facade';
import type { FacadeEdge } from './landmarkFacades';
import type { MeshBuilder } from './meshBuilder';

/** 大学の各棟の外観写真で見える外付けの部材。窓と同じ階割りを使う。 */
export function addCampusElevation(
  mb: MeshBuilder,
  edge: FacadeEdge,
  id: FacadeStyleId,
  style: FacadeStyle,
  base: number,
  top: number,
  from: number,
  scale: number,
  bays: number,
  across: boolean,
): void {
  const len = edge.length;
  const mid = len / 2;
  const first = base + (style.groundH || style.floorH) / scale;
  const story = style.floorH / scale;
  const box = (s: number, out: number, y: number, w: number, h: number, d: number, color: number): void =>
    edge.box(mb, s, out, y, w, h, d, color);

  if (id === 'h1') {
    // 短い弦をつないで、ガラスの円筒を白い庇が一周する。ブリッジの切り欠きは塞がない。
    for (let y = first; y < top - 0.7; y += story) {
      if (y >= from + 0.18) box(mid, 0.13, y - 0.18, len, 0.32, 0.36, 0xdce2df);
    }
    return;
  }
  if (id === 'g3' && !across && len > 4 && len < 6.5) {
    // PLATEAU外形でも一段突き出ている中央の耐震壁。
    const y = Math.max(base, from);
    box(mid, 0.12, y, len - 0.08, top - y + 0.65, 0.32, 0xb2afa5);
    for (const s of [0.16, len - 0.16]) box(s, 0.33, y, 0.16, top - y + 0.68, 0.19, 0x878984);
    return;
  }
  if (across || len < 7) return;

  if (id === 's2' || id === 's7Lab' || id === 'g3') {
    const blade = id === 's2' ? 0.86 : id === 'g3' ? 0.3 : 0.36;
    const y = Math.max(base + 0.35, from);
    const width = id === 'g3' ? 0.77 : id === 's2' ? 0.38 : 0.27;
    for (let i = 1; i < bays; i++) box((i * len) / bays, blade / 2, y, width, top - y, blade, style.accent);
  }

  const balcony = ['slabB', 'slabG2', 'slabJ1', 'slabR'].includes(id);
  const ribbon = ['g3', 's1', 'h2', 'g4Hall', 'r2Annex', 'bAnnexA', 's7Lab'].includes(id);
  if (!balcony && !ribbon) return;
  const depth = balcony ? (id === 'slabB' ? 1.16 : 0.91) : 0.35;
  if (id === 'slabB' || id === 'slabJ1') {
    // 写真では複数のバルコニーが太いコンクリート柱の間に収まる。
    const spans = Math.max(1, Math.round(len / 8));
    const y = Math.max(base, from);
    for (let i = 0; i <= spans; i++) {
      const s = Math.min(len - 0.32, Math.max(0.32, (i * len) / spans));
      box(s, depth / 2, y, 0.64, top - y, depth + 0.18, style.walls[0]);
    }
  }
  for (let y = first; y < top - 0.7; y += story) {
    if (y < from + 0.21) continue;
    box(mid, depth / 2 - 0.04, y - 0.2, len - 0.1, balcony ? 0.23 : 0.29, depth, style.walls[0]);
    if (!balcony) continue;
    if (id === 'slabJ1') {
      // J1 棟の手すりはコンクリートの腰壁。バルコニーには柱間ごとに室外機が並ぶ (Google Earth で確認)
      box(mid, depth - 0.08, y, len - 0.14, 1.02, 0.14, style.walls[0]);
      const spans = Math.max(1, Math.round(len / 8));
      for (let i = 0; i < spans; i++) {
        for (const t of [0.24, 0.8]) box(((i + t) * len) / spans, depth - 0.42, y + 1.02, 0.82, 0.3, 0.32, 0xe2e3df);
      }
      continue;
    }
    // 張り出した床先の手すりと支柱。離れた視点でも開口越しの空間を残す。
    for (const h of [0.33, 0.68, 0.96]) box(mid, depth - 0.1, y + h, len - 0.18, 0.09, 0.1, style.accent);
    for (let s = 0.25; s < len - 0.1; s += len / bays) box(s, depth - 0.12, y + 0.025, 0.067, 1.0, 0.08, style.frame);
  }
}
