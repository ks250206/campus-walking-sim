import { gateOffset, type CampusGate } from './campusGates';
import { pointInPolygon, signedDistanceToPolygon } from './heightfield';
import type { Player } from './player';
import type { CampusJson, Landmark } from './types';

export interface TravelDestination {
  name: string;
  x: number;
  z: number;
  yaw: number;
}

// 公式平面図から照合した玄関前。道路から玄関の方を向いて到着する。
const ENTRANCES: Record<string, { arrival: [number, number]; door: [number, number] }> = {
  G1高層棟: { arrival: [-6.9, 80.2], door: [-1.1, 84.2] },
  H2棟: { arrival: [13.5, 62.6], door: [7.53, 54.2] },
};

const WALKABLE_ROADS = new Set(['footway', 'pedestrian', 'path', 'service']);
const ARRIVAL_DISTANCE = 8;
const MAX_DISTANCE = 60;

/** 棟のそばにある、屋外の歩道・構内道路を到着地点にする。 */
export function findTravelDestinations(json: CampusJson, landmarks: Landmark[], gates: CampusGate[], player: Player): TravelDestination[] {
  const sites: { x: number; z: number }[] = [];
  for (const road of json.roads) {
    if (road.br || road.tn || road.pv || !WALKABLE_ROADS.has(road.k)) continue;
    const p = road.p;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i];
      const dz = p[i + 3] - p[i + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 3));
      for (let step = 0; step <= steps; step++) {
        sites.push({ x: p[i] + (dx * step) / steps, z: p[i + 1] + (dz * step) / steps });
      }
    }
  }

  const obstacles = [...json.buildings.map((b) => b.r), ...json.areas.filter((a) => a.k === 'water').map((a) => a.r)];
  const destinations = new Map<string, TravelDestination>();
  for (const landmark of landmarks) {
    if (destinations.has(landmark.name)) continue;
    const entrance = ENTRANCES[landmark.name];
    if (entrance) {
      const [x, z] = entrance.arrival;
      if (player.canStandAt(x, z) && !obstacles.some((ring) => pointInPolygon(x, z, ring))) {
        const yaw = (Math.atan2(x - entrance.door[0], z - entrance.door[1]) * 180) / Math.PI;
        destinations.set(landmark.name, { name: landmark.name, x, z, yaw });
        continue;
      }
    }
    const candidates = [];
    for (const site of sites) {
      const distance = signedDistanceToPolygon(site.x, site.z, landmark.ring);
      if (distance >= 3 && distance <= MAX_DISTANCE) candidates.push({ site, score: Math.abs(distance - ARRIVAL_DISTANCE) });
    }
    candidates.sort((a, b) => a.score - b.score);
    for (const {
      site: { x, z },
    } of candidates) {
      if (!player.canStandAt(x, z) || obstacles.some((ring) => pointInPolygon(x, z, ring))) continue;
      const yaw = (Math.atan2(x - landmark.x, z - landmark.z) * 180) / Math.PI;
      destinations.set(landmark.name, { name: landmark.name, x, z, yaw });
      break;
    }
  }
  for (const gate of gates) {
    const [x, z] = gateOffset(gate, ...gate.arrival);
    if (player.canStandAt(x, z)) {
      const yaw = (Math.atan2(x - gate.x, z - gate.z) * 180) / Math.PI;
      destinations.set(gate.name, { name: gate.name, x, z, yaw });
    }
  }
  return [...destinations.values()].sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }));
}
