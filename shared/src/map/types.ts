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
  Ice: 7, // frozen lakes and rivers: walkable, but slippery
} as const;
export type TerrainId = (typeof Terrain)[keyof typeof Terrain];
export const TERRAIN_COUNT = 8;

/** Objects standing on the map. Each has its own position and size (not tied to tiles). */
export const PropKind = {
  Tree: 0,
  Rock: 1,
  Bush: 2,
  Building: 3, // city: a block of flats, offices, a shop (a box; crumbles when shot enough)
  Car: 4, // city: a parked car (a box; explodes when shot enough)
} as const;
export type PropKindId = (typeof PropKind)[keyof typeof PropKind];

export interface Prop {
  id: number;
  kind: PropKindId;
  /** Position of the base on the ground (px). */
  x: number;
  y: number;
  /** Collision footprint radius (px). Tree trunk or rock base. 0 means you can walk through it (bushes). */
  radius: number;
  /** Visual size multiplier (1 = the standard-size art). */
  scale: number;
  /** Which art variant to draw. */
  variant: number;
  /** Visual height above the ground (px), for depth effects such as canopy fading. */
  height: number;
  /** Visual half-width (px): canopy or bush radius, rock half-width. */
  spread: number;
  /** Health for destructible props (trees). 0 means indestructible (rocks, bushes). */
  maxHp: number;
  /**
   * Box-shaped props (buildings, cars): the solid footprint is a rectangle centred on (x, y),
   * hw across and hd up/down the map either side. radius is then the box's bounding circle, used
   * only for quick "anything near here" checks; use propGap for real distances.
   */
  box?: { hw: number; hd: number };
}

/** Distance from a point to a prop's solid footprint (negative inside it). */
export function propGap(p: Prop, x: number, y: number): number {
  if (p.box) {
    const dx = Math.abs(x - p.x) - p.box.hw;
    const dy = Math.abs(y - p.y) - p.box.hd;
    if (dx <= 0 && dy <= 0) return Math.max(dx, dy);
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  }
  return Math.hypot(x - p.x, y - p.y) - p.radius;
}

/**
 * Smooth random offsets applied when looking up the ground type at a point, so boundaries
 * between grass, water and mud are natural curves instead of tile squares. Gameplay and
 * rendering use the same lookup, so what you see is what you walk on.
 */
export interface TerrainWarp {
  /** Grid spacing in px. */
  cell: number;
  cols: number;
  rows: number;
  dx: Float32Array;
  dy: Float32Array;
}

export type Environment = 'jungle' | 'desert' | 'swamp' | 'snow' | 'city';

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
  /** Visual variant 0-3 per tile, so the ground doesn't look like a repeating grid. */
  variant: Uint8Array;
  /** Ground height 0..1 per tile, used for hill shading. */
  elevation: Float32Array;
  warp: TerrainWarp;
  props: Prop[];
  /** Spatial index of props, for fast "what is near here" lookups. */
  propIndex: PropIndex;
  /** Hangar / spawn location per player slot (tile coordinates of the pad centre). */
  spawns: TilePoint[];
  /** City: road surfaces (px rectangles), for painting lane markings and crossings. */
  roads?: { x0: number; y0: number; x1: number; y1: number }[];
}

/** Buckets props into square cells so collision checks only look at nearby props. */
export class PropIndex {
  readonly cellSize = 64;
  readonly cols: number;
  readonly rows: number;
  private readonly cells: Prop[][];
  /** Largest reach of any prop (radius or spread), used to widen queries. */
  private maxReach = 0;

  constructor(pixelWidth: number, pixelHeight: number) {
    this.cols = Math.max(1, Math.ceil(pixelWidth / this.cellSize));
    this.rows = Math.max(1, Math.ceil(pixelHeight / this.cellSize));
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
  }

  add(prop: Prop): void {
    if (prop.box) {
      // Big boxes (buildings) go in every cell they cover, so queries needn't be widened for them.
      this.forBoxCells(prop, (cell) => cell.push(prop));
      return;
    }
    this.cells[this.cellOf(prop.x, prop.y)].push(prop);
    this.maxReach = Math.max(this.maxReach, prop.radius, prop.spread);
  }

  remove(prop: Prop): void {
    const drop = (cell: Prop[]) => {
      const i = cell.indexOf(prop);
      if (i >= 0) cell.splice(i, 1);
    };
    if (prop.box) this.forBoxCells(prop, drop);
    else drop(this.cells[this.cellOf(prop.x, prop.y)]);
  }

  /**
   * Calls fn once for every prop that could be within the rectangle: round props by their base
   * (the rectangle is widened by the largest of them), boxes by their footprint.
   */
  forEachIn(x0: number, y0: number, x1: number, y1: number, fn: (p: Prop) => void): void {
    const pad = this.maxReach;
    const cx0 = Math.max(0, Math.floor((Math.min(x0, x1) - pad) / this.cellSize));
    const cy0 = Math.max(0, Math.floor((Math.min(y0, y1) - pad) / this.cellSize));
    const cx1 = Math.min(this.cols - 1, Math.floor((Math.max(x0, x1) + pad) / this.cellSize));
    const cy1 = Math.min(this.rows - 1, Math.floor((Math.max(y0, y1) + pad) / this.cellSize));
    let seen: Set<Prop> | null = null;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        for (const p of this.cells[cy * this.cols + cx]) {
          if (p.box) {
            seen ??= new Set();
            if (seen.has(p)) continue;
            seen.add(p);
          }
          fn(p);
        }
      }
    }
  }

  private forBoxCells(prop: Prop, fn: (cell: Prop[]) => void): void {
    const b = prop.box!;
    const cx0 = Math.max(0, Math.floor((prop.x - b.hw) / this.cellSize));
    const cy0 = Math.max(0, Math.floor((prop.y - b.hd) / this.cellSize));
    const cx1 = Math.min(this.cols - 1, Math.floor((prop.x + b.hw) / this.cellSize));
    const cy1 = Math.min(this.rows - 1, Math.floor((prop.y + b.hd) / this.cellSize));
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) fn(this.cells[cy * this.cols + cx]);
  }

  private cellOf(x: number, y: number): number {
    const cx = Math.min(this.cols - 1, Math.max(0, Math.floor(x / this.cellSize)));
    const cy = Math.min(this.rows - 1, Math.max(0, Math.floor(y / this.cellSize)));
    return cy * this.cols + cx;
  }
}

/** Collects props near a point. */
export function propsNear(map: GameMap, x: number, y: number, range: number): Prop[] {
  const out: Prop[] = [];
  map.propIndex.forEachIn(x - range, y - range, x + range, y + range, (p) => out.push(p));
  return out;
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

/** Smooth warp offset at a world position (bilinear between warp grid points). */
export function warpAt(map: GameMap, x: number, y: number): [number, number] {
  const w = map.warp;
  const fx = Math.max(0, Math.min(w.cols - 1.001, x / w.cell));
  const fy = Math.max(0, Math.min(w.rows - 1.001, y / w.cell));
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const ax = fx - ix;
  const ay = fy - iy;
  const i = iy * w.cols + ix;
  const lerp2 = (arr: Float32Array) => {
    const top = arr[i] + (arr[i + 1] - arr[i]) * ax;
    const bottom = arr[i + w.cols] + (arr[i + w.cols + 1] - arr[i + w.cols]) * ax;
    return top + (bottom - top) * ay;
  };
  return [lerp2(w.dx), lerp2(w.dy)];
}

/** Ground type under a world position (px), with natural curved boundaries. Outside the map, the nearest edge tile counts. */
export function terrainAtPoint(map: GameMap, x: number, y: number): TerrainId {
  const [dx, dy] = warpAt(map, x, y);
  return terrainAtWarped(map, x + dx, y + dy);
}

/**
 * Ground type at an already-warped position. Instead of taking the tile the point falls in
 * (which gives square stair-step edges), the four nearest tiles vote, weighted by closeness;
 * that rounds off corners so ponds and dunes get natural outlines. At a tile centre the
 * answer is always that tile's own type.
 */
export function terrainAtWarped(map: GameMap, wx: number, wy: number): TerrainId {
  const ts = map.tileSize;
  const fx = wx / ts - 0.5;
  const fy = wy / ts - 0.5;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const ax = fx - ix;
  const ay = fy - iy;
  const t00 = tileOrGrass(map, ix, iy);
  const t10 = tileOrGrass(map, ix + 1, iy);
  const t01 = tileOrGrass(map, ix, iy + 1);
  const t11 = tileOrGrass(map, ix + 1, iy + 1);
  if (t00 === t10 && t00 === t01 && t00 === t11) return t00;
  const w00 = (1 - ax) * (1 - ay);
  const w10 = ax * (1 - ay);
  const w01 = (1 - ax) * ay;
  const w11 = ax * ay;
  const weight = (t: number) => (t00 === t ? w00 : 0) + (t10 === t ? w10 : 0) + (t01 === t ? w01 : 0) + (t11 === t ? w11 : 0);
  // The tile the point is closest to wins ties.
  let best: TerrainId = ax < 0.5 ? (ay < 0.5 ? t00 : t01) : ay < 0.5 ? t10 : t11;
  let bestW = weight(best);
  for (const t of [t00, t10, t01, t11]) {
    if (t === best) continue;
    const w = weight(t);
    if (w > bestW) {
      best = t;
      bestW = w;
    }
  }
  return best;
}

function tileOrGrass(map: GameMap, tx: number, ty: number): TerrainId {
  // Clamp to the map edge so the border doesn't turn to grass.
  const cx = tx < 0 ? 0 : tx >= map.width ? map.width - 1 : tx;
  const cy = ty < 0 ? 0 : ty >= map.height ? map.height - 1 : ty;
  return terrainAt(map, cx, cy);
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
