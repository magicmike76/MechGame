import { TILE_SIZE } from '../constants.ts';

/** Ground type of a tile. Affects movement speed. */
export const Terrain = {
  Grass: 0,
  Dirt: 1,
  ShallowWater: 2,
  DeepWater: 3,
  Mud: 4,
  Sand: 5,
  Rock: 6, // bare rock floor (hangar pads, paths)
} as const;
export type TerrainId = (typeof Terrain)[keyof typeof Terrain];
export const TERRAIN_COUNT = 7;

/** Thing standing on a tile. Trees and boulders block movement and bullets. */
export const Obstacle = {
  None: 0,
  Tree: 1,
  Boulder: 2,
  Bush: 3, // walkable, slows pilots slightly, bullets pass through
} as const;
export type ObstacleId = (typeof Obstacle)[keyof typeof Obstacle];

export type Environment = 'jungle' | 'desert' | 'swamp';

export interface TilePoint {
  tx: number;
  ty: number;
}

export interface GameMap {
  seed: number;
  environment: Environment;
  width: number; // tiles
  height: number; // tiles
  tileSize: number; // px
  terrain: Uint8Array;
  obstacle: Uint8Array;
  /** Visual variant 0-3 per tile, so the ground doesn't look like a repeating grid. */
  variant: Uint8Array;
  /** Hangar / spawn location per player slot (tile coordinates of the pad centre). */
  spawns: TilePoint[];
}

export function tileIndex(map: GameMap, tx: number, ty: number): number {
  return ty * map.width + tx;
}

export function inBounds(map: GameMap, tx: number, ty: number): boolean {
  return tx >= 0 && ty >= 0 && tx < map.width && ty < map.height;
}

export function terrainAt(map: GameMap, tx: number, ty: number): TerrainId {
  return map.terrain[tileIndex(map, tx, ty)] as TerrainId;
}

export function obstacleAt(map: GameMap, tx: number, ty: number): ObstacleId {
  return map.obstacle[tileIndex(map, tx, ty)] as ObstacleId;
}

/** True if a walker cannot enter this tile. Outside the map counts as solid. */
export function isSolidTile(map: GameMap, tx: number, ty: number): boolean {
  if (!inBounds(map, tx, ty)) return true;
  const o = map.obstacle[tileIndex(map, tx, ty)];
  return o === Obstacle.Tree || o === Obstacle.Boulder;
}

/** True if bullets stop at this tile. */
export function blocksBullets(map: GameMap, tx: number, ty: number): boolean {
  return isSolidTile(map, tx, ty);
}

export function worldToTile(px: number, tileSize = TILE_SIZE): number {
  return Math.floor(px / tileSize);
}

export function tileCenter(t: number, tileSize = TILE_SIZE): number {
  return t * tileSize + tileSize / 2;
}

export function mapPixelWidth(map: GameMap): number {
  return map.width * map.tileSize;
}

export function mapPixelHeight(map: GameMap): number {
  return map.height * map.tileSize;
}
