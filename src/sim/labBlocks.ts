import type { Mesh3D } from '@pixi/3d';
import type { BlockKit, FloorSlab } from './blockFrame';
import type { StairSpec } from './extras';
import type { Heightfield } from './heightfield';
import { addJ1, plantJ1, prepareJ1, type J1Site } from './j1Block';
import { addR3, plantR3, prepareR3, type R3Site } from './r3Block';
import type { PlantingApi } from './routePlanting';
import type { CampusJson } from './types';

/** R3 高層棟と J1 棟のまわりの外構 (r3Block.ts・j1Block.ts) をまとめて扱う */
export interface LabBlocks {
  r3: R3Site | null;
  j1: J1Site | null;
  /** 歩ける床 (デッキ・段・ポーチ) */
  slabs: FloorSlab[];
  stairs: StairSpec[];
  clearings: { p: number[]; radius: number }[];
}

/** 地形・道路・区画を整える。ほかの階段の地形を作る前に呼ぶ */
export function prepareLabBlocks(json: CampusJson, hf: Heightfield): LabBlocks {
  const slabs: FloorSlab[] = [];
  const stairs: StairSpec[] = [];
  const clearings: LabBlocks['clearings'] = [];
  const r3 = prepareR3(json, hf, slabs);
  const j1 = prepareJ1(json, hf, stairs, clearings);
  return { r3, j1, slabs, stairs, clearings };
}

/** 造作を作る。戻り値は追加のメッシュ */
export function addLabBlocks(kit: BlockKit, blocks: LabBlocks): Mesh3D[] {
  if (blocks.r3) addR3(kit, blocks.r3);
  return blocks.j1 ? addJ1(kit, blocks.j1) : [];
}

export function plantLabBlocks(api: PlantingApi, blocks: LabBlocks): void {
  if (blocks.r3) plantR3(api, blocks.r3);
  if (blocks.j1) plantJ1(api);
}
