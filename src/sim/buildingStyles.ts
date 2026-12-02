import type { FacadeStyleId } from './facade';
import type { BuildingData } from './types';

/**
 * キャンパス内の棟ごとの外観。棟名 (OSM) で引く。
 * 大学の公開資料・写真から読み取れた特徴 (外壁の色、窓の形、バルコニーの有無など) をもとにしている。
 */
const CAMPUS_STYLES: [RegExp, FacadeStyleId][] = [
  [/^J2・J3/, 'j2j3'],
  [/^J1/, 'slabJ1'],
  [/^H1/, 'h1'],
  [/^H2/, 'h2'],
  [/^G1/, 'slabG1'],
  [/^G2/, 'slabG2'],
  [/^G3/, 'g3'],
  [/^G5/, 'g5'],
  [/^G4-A/, 'g4Store'],
  [/^G4/, 'g4Hall'],
  [/^B1・B2-A/, 'bAnnexA'],
  [/^B1・B2-B/, 'greyTile'],
  [/^B1・B2-C/, 'bAnnexC'],
  [/^B[12]/, 'slabB'],
  [/^R3低層棟$/, 'r3Low'],
  [/^R3-[AB]/, 'r3Hall'],
  [/^R3-C/, 'r3C'],
  [/^R3-D/, 'r3D'],
  [/^R3/, 'slabR3'],
  [/^R[12]高層/, 'slabR'],
  [/^R1-A/, 'r1Annex'],
  [/^R1-B/, 'r1Store'],
  [/^R2-D/, 'r2D'],
  [/^R2-[ABC]/, 'r2Annex'],
  [/^S1/, 's1'],
  [/^S2/, 's2'],
  [/^S3/, 's3'],
  [/^S8/, 's8'],
  [/^S4/, 's4Panel'],
  [/^S5/, 's5Lab'],
  [/^S6/, 's6Lab'],
  [/^S7/, 's7Lab'],
  [/守衛所/, 'hut'],
];

/**
 * 大学のアクセシビリティマップ (各地区の「建物情報」) に載っている、地上の階数と主な施設。
 * 外壁の窓の段数と、現在地の表示に使う。地図から同じ棟の公式案内を参照できる。
 */
interface CampusGuide {
  floors: number;
  page: string;
  facilities?: string;
  rooms?: string;
}

const CAMPUS_INFO: Record<string, CampusGuide> = {
  G1高層棟: { floors: 10, page: 'g/g1bldg', rooms: 'G1-102・103・106・109・110' },
  G2高層棟: { floors: 11, page: 'g/g2bldg', rooms: 'G2-201・202・209' },
  G3高層棟: { floors: 11, page: 'g/g3bldg', facilities: '保健管理センター / トレーニングルーム', rooms: 'G3-117・201・202・207' },
  G4棟: { floors: 2, page: 'g/g4bldg', facilities: '卓球室' },
  'G4-A棟': { floors: 2, page: 'g/g4annex-a' },
  G5高層棟: { floors: 9, page: 'g/g5bldg', facilities: '遺失物センター', rooms: 'G5-104・105' },
  H1棟: { floors: 3, page: 'h/h1h2bldgs', facilities: '1階 生協食堂 / 2階 Kitchen MOTOTECH / 3階 多目的ホール・ラウンジ' },
  H2棟: { floors: 3, page: 'h/h1h2bldgs', facilities: '1階 生協購買・学生相談室' },
  J1高層棟: { floors: 9, page: 'j/j1bldg', facilities: '学生支援課 / 教務課 / 証明書自動発行機' },
  'J2・J3高層棟': { floors: 20, page: 'j/j2-j3bldg', rooms: 'J2-203・302・303・304・305・1207' },
  B1高層棟: { floors: 9, page: 'b/b1b2bldg', facilities: 'ものつくりセンター（B1・B2棟）' },
  B2高層棟: { floors: 11, page: 'b/b1b2bldg', facilities: 'ものつくりセンター（B1・B2棟）', rooms: 'B2-222～227' },
  'B1・B2-A棟': { floors: 5, page: 'b/b1b2annex-a' },
  'B1・B2-B棟': { floors: 3, page: 'b/b1b2annex-b' },
  'B1・B2-C棟': { floors: 4, page: 'b/b1b2annex-c' },
  R1高層棟: { floors: 9, page: 'r/r1bldg' },
  'R1-A棟': { floors: 3, page: 'r/r1annex-a' },
  'R1-B棟': { floors: 1, page: 'r/r1annex-b' },
  R2高層棟: { floors: 9, page: 'r/r2bldg' },
  'R2-A棟': { floors: 2, page: 'r/r2annex-a' },
  'R2-B棟': { floors: 2, page: 'r/r2annex-b' },
  'R2-C棟': { floors: 2, page: 'r/r2annex-c' },
  'R2-D棟': { floors: 2, page: 'r/r2annex-d' },
  R3本棟: { floors: 6, page: 'r/r3bldg' },
  R3低層棟: { floors: 1, page: 'r/r3bldg' },
  'R3-A棟': { floors: 1, page: 'r/r3annex-a' },
  'R3-B棟': { floors: 1, page: 'r/r3annex-b' },
  'R3-C棟': { floors: 2, page: 'r/r3annex-c' },
  'R3-D棟': { floors: 3, page: 'r/r3annex-d' },
  S1棟: { floors: 4, page: 's/s1bldg' },
  S2棟: { floors: 7, page: 's/s2bldg' },
  S3棟: { floors: 3, page: 's/s3bldg', facilities: '図書館 / 学修コンシェルジュ / キャリア相談窓口 / 情報ネットワーク演習室' },
  S4棟: { floors: 2, page: 's/s4bldg' },
  S5棟: { floors: 2, page: 's/s5bldg' },
  S6棟: { floors: 2, page: 's/s6bldg' },
  S7棟: { floors: 2, page: 's/s7bldg' },
  S8棟: { floors: 5, page: 's/s8bldg', facilities: 'レクチャーホール' },
};

export function campusInfo(name: string | undefined): CampusGuide | undefined {
  return name ? CAMPUS_INFO[name] : undefined;
}

/** その棟 (の、高さ height の部分) の地上階数。資料に無ければ undefined */
export function officialFloors(b: BuildingData, height: number): number | undefined {
  if (b.floors) return b.floors;
  const info = b.c ? campusInfo(b.n) : undefined;
  if (!info) {
    // PLATEAU・OSMの階数。PLATEAUの未設定値9999は実際の棟高に収まらない。
    const floors = b.lv;
    if (floors && Number.isInteger(floors) && floors > 0 && height / floors >= 1.9 && height / floors <= 9) return floors;
    return undefined;
  }
  // 同じ棟名で登録されている低い付属部分は、棟全体の階数ではなく高さから決める
  return height / info.floors < 2.9 ? Math.max(1, Math.round(height / 4)) : info.floors;
}

/** 現在地の表示に添える説明 (階数と主な施設) */
export function campusNote(name: string): string {
  const info = campusInfo(name);
  if (!info) return '';
  return `地上 ${info.floors} 階${info.facilities ? ' ・ ' + info.facilities : ''}`;
}

/** 屋上がミントグリーンの防水塗装になっている棟 (航空写真で確認できる) */
const MINT_ROOF = /^(R1-|R2-|R3|S4|S5|S6|H2|B1・B2-)/;
export const MINT_ROOF_COLOR = 0x8fd9c6;

export function hasMintRoof(b: BuildingData): boolean {
  return Boolean(b.c && b.n && MINT_ROOF.test(b.n));
}

export function buildingStyleFor(b: BuildingData, area: number, height: number): FacadeStyleId {
  if (b.c) {
    const name = b.n ?? '';
    for (const [pattern, style] of CAMPUS_STYLES) {
      if (!pattern.test(name)) continue;
      // 高層棟に付属する低い部分 (同じ名前で登録されている) は、低層棟の外観にする
      if (style.startsWith('slab') && height < 14) return 'concrete';
      return style;
    }
    if (area < 90 || height < 4.2) return 'hut';
    if (height > 24) return 'slabR';
    if (height < 9.5 && area < 600) return 'concrete';
    return 'lab';
  }
  if (b.u === 'train_station') return 'commercial';
  if (b.u === 'roof' || b.u === 'industrial') return 'warehouse';
  if (b.u === 'house') return 'house';
  if (b.u === 'apartments' || (height >= 10.5 && area > 140)) return 'apartment';
  if (area > 650 && height < 15) return 'warehouse';
  if (area > 260 || height >= 10.5) return 'commercial';
  return 'house';
}
