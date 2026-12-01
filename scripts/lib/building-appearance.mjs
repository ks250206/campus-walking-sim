// 大学の建物案内で同定した外形と、地理院の全国最新写真から得た屋根色。
import { cleanRing, distToRing, flat, pointInRing, round, toLatLon } from './geo.mjs';

const pairs = (coords) => Array.from({ length: coords.length / 2 }, (_, i) => coords.slice(i * 2, i * 2 + 2));

// B1 (J1寄り) と B2 は一つのLOD1立体。公式平面図の二棟間のくびれを横断して分ける。
const wingDistance = ([x, z]) => -(x + 125) * 0.767 + (z - 118) * 0.64;
function splitWings(ring) {
  const near = [];
  const far = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const da = wingDistance(a);
    const db = wingDistance(b);
    if (da <= 0) near.push(a);
    if (da >= 0) far.push(a);
    if (da * db < 0) {
      const t = da / (da - db);
      const seam = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
      near.push(seam);
      far.push(seam);
    }
  }
  return [flat(cleanRing(near)), flat(cleanRing(far))];
}

function roofColor(photo, outer, holes) {
  const xs = outer.map(([x]) => x);
  const zs = outer.map(([, z]) => z);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const z0 = Math.min(...zs);
  const z1 = Math.max(...zs);
  const step = Math.max(0.9, (x1 - x0) / 28, (z1 - z0) / 28);
  const inset = Math.min(2.2, (x1 - x0) * 0.1, (z1 - z0) * 0.1);
  const samples = [];
  for (let z = z0 + step / 2; z < z1; z += step) {
    for (let x = x0 + step / 2; x < x1; x += step) {
      const point = [x, z];
      if (!pointInRing(point, outer) || distToRing(point, outer) < inset) continue;
      if (holes.some((h) => pointInRing(point, h) || distToRing(point, h) < inset)) continue;
      const { lat, lon } = toLatLon(x, z);
      const rgb = [0, 1, 2].map((c) => photo.sample(lat, lon, c));
      const [r, g, b] = rgb;
      // 影と張り出した樹冠を除く。青緑の防水塗装は候補に残す。
      if (!rgb.every(Number.isFinite) || Math.max(...rgb) < 38 || (g > r * 1.13 && g > b * 1.23)) continue;
      samples.push(rgb);
    }
  }
  if (samples.length < 3) return undefined;
  // 屋上設備の明色と片流れ屋根の影に偏らない、明度の中央付近の色を使う。
  const light = ([r, g, b]) => r * 0.3 + g * 0.59 + b * 0.11;
  samples.sort((a, b) => light(a) - light(b));
  const middle = samples.slice(Math.floor(samples.length * 0.4), Math.ceil(samples.length * 0.7));
  return [0, 1, 2].reduce((hex, c) => hex * 256 + Math.round(middle.reduce((sum, rgb) => sum + rgb[c], 0) / middle.length), 0);
}

export function applyBuildingAppearance(buildings, photo) {
  const result = [];
  for (const building of buildings) {
    const ring = pairs(building.r);
    let parts = [building];
    if (building.c && building.n === 'B1高層棟' && !building.h?.length && pointInRing([-108, 99], ring) && pointInRing([-148, 145], ring)) {
      const [b1, b2] = splitWings(ring);
      parts = [
        { ...building, r: b1, lv: 9, t: round(building.b + ((building.t - building.b) * 9) / 11, 2), est: 1 },
        { ...building, r: b2, n: 'B2高層棟', lv: 11 },
      ];
    } else if (building.c && !building.n && pointInRing([-47, -66], ring)) {
      // R2-A棟の北西端、構内道路に面した独立した2階建て。
      parts = [{ ...building, n: 'R2-D棟', lv: 2 }];
    } else if (building.c && !building.n && pointInRing([3.2, 62.1], ring)) {
      // H2棟の購買に面する2階の張り出し。1階は広場につながる柱廊。
      parts = [{ ...building, n: 'H2棟', lv: 2 }];
    }
    for (const part of parts) {
      const color = photo && roofColor(photo, pairs(part.r), (part.h ?? []).map(pairs));
      result.push(color != null ? { ...part, roofColor: color } : part);
    }
  }
  return result;
}
