import { DEFAULT_MAP_TILES, MAX_PLAYERS, TILE_SIZE } from '../constants.ts';
import { ValueNoise } from '../noise.ts';
import { Rng } from '../rng.ts';
import { ensureSpawnsConnected } from './connectivity.ts';
import { PROP_SHAPES, VARIANTS_PER_PROP } from './props.ts';
import { type GameMap, type Prop, type PropKindId, PropIndex, PropKind, Terrain, type TilePoint, inBounds, terrainAtPoint, tileCenter, tileIndex } from './types.ts';

export interface MapOptions {
  width?: number;
  height?: number;
}

/**
 * Procedurally generates a jungle map: lakes, rivers and mud on the ground, with tree groves,
 * rock outcrops and bush thickets of mixed sizes on top. The same seed always gives the same map.
 */
export function generateJungle(seed: number, options: MapOptions = {}): GameMap {
  const width = options.width ?? DEFAULT_MAP_TILES;
  const height = options.height ?? DEFAULT_MAP_TILES;
  const rng = new Rng(seed);
  const elevation = new ValueNoise(rng);
  const moisture = new ValueNoise(rng);
  const forest = new ValueNoise(rng);
  const rocks = new ValueNoise(rng);

  const n = width * height;
  const map: GameMap = {
    seed,
    environment: 'jungle',
    width,
    height,
    tileSize: TILE_SIZE,
    terrain: new Uint8Array(n),
    variant: new Uint8Array(n),
    elevation: new Float32Array(n),
    warp: { cell: 8, cols: 0, rows: 0, dx: new Float32Array(0), dy: new Float32Array(0) },
    props: [],
    propIndex: new PropIndex(width * TILE_SIZE, height * TILE_SIZE),
    spawns: [],
  };

  // 1. Ground: lakes in low areas, mud and dirt by moisture, grass elsewhere.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = tileIndex(map, x, y);
      const e = elevation.fbm(x * 0.03, y * 0.03, 4);
      const m = moisture.fbm(x * 0.05 + 50, y * 0.05 + 50, 3);
      let t: number = Terrain.Grass;
      if (e < 0.3) t = Terrain.DeepWater;
      else if (e < 0.345) t = Terrain.ShallowWater;
      else if (m > 0.66 && e < 0.48) t = Terrain.Mud;
      else if (m < 0.33) t = Terrain.Dirt;
      map.terrain[i] = t;
      map.elevation[i] = e;
      map.variant[i] = rng.int(0, 3);
    }
  }

  // 2. Rivers: meandering channels from one edge of the map to the opposite edge.
  const riverCount = rng.int(1, 2);
  for (let r = 0; r < riverCount; r++) carveRiver(map, rng);

  // 4. Hangar pads: one per player slot, near the corners, with a clearing around them.
  const inset = Math.round(Math.min(width, height) * 0.13);
  const corners: TilePoint[] = [
    { tx: inset, ty: inset },
    { tx: width - 1 - inset, ty: height - 1 - inset },
    { tx: width - 1 - inset, ty: inset },
    { tx: inset, ty: height - 1 - inset },
  ];
  for (let s = 0; s < MAX_PLAYERS; s++) {
    const c = corners[s];
    const spawn = { tx: c.tx + rng.int(-4, 4), ty: c.ty + rng.int(-4, 4) };
    clearHangarArea(map, spawn);
    map.spawns.push(spawn);
  }

  // 5. Natural curved boundaries between ground types (kept straight around hangar pads).
  buildWarp(map, new ValueNoise(rng), new ValueNoise(rng));

  // 6. Trees, rocks and bushes, grouped the way they are in nature.
  placeProps(map, rng, forest, rocks);

  // 7. Fairness: every hangar must be reachable from every other.
  ensureSpawnsConnected(map);
  return map;
}

/** Hangar pad size in tiles (half-width / half-height). Wide enough for 5 parked mechs. */
export const HANGAR_PAD = { halfWidth: 9, halfHeight: 6 };
const HANGAR_CLEAR_TILES = 13;

/** Hangar pad: rock floor in the middle, a ring of open grass around it. */
function clearHangarArea(map: GameMap, c: TilePoint): void {
  const clearRadius = HANGAR_CLEAR_TILES;
  for (let oy = -clearRadius; oy <= clearRadius; oy++) {
    for (let ox = -clearRadius; ox <= clearRadius; ox++) {
      const tx = c.tx + ox;
      const ty = c.ty + oy;
      if (!inBounds(map, tx, ty)) continue;
      const d2 = ox * ox + oy * oy;
      if (d2 > clearRadius * clearRadius) continue;
      const i = tileIndex(map, tx, ty);
      if (Math.abs(ox) <= HANGAR_PAD.halfWidth && Math.abs(oy) <= HANGAR_PAD.halfHeight) map.terrain[i] = Terrain.Rock;
      else map.terrain[i] = Terrain.Grass;
    }
  }
}

function carveRiver(map: GameMap, rng: Rng): void {
  const horizontal = rng.chance(0.5);
  const w = map.width;
  const h = map.height;
  let x: number;
  let y: number;
  let targetX: number;
  let targetY: number;
  if (horizontal) {
    x = 0;
    y = rng.float(h * 0.25, h * 0.75);
    targetX = w - 1;
    targetY = rng.float(h * 0.25, h * 0.75);
  } else {
    x = rng.float(w * 0.25, w * 0.75);
    y = 0;
    targetX = rng.float(w * 0.25, w * 0.75);
    targetY = h - 1;
  }
  const halfWidth = rng.float(2, 3.4);
  let heading = Math.atan2(targetY - y, targetX - x);
  for (let step = 0; step < (w + h) * 3; step++) {
    const toTarget = Math.atan2(targetY - y, targetX - x);
    let diff = toTarget - heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    heading += diff * 0.08 + rng.float(-0.35, 0.35);
    x += Math.cos(heading);
    y += Math.sin(heading);
    stampWater(map, x, y, halfWidth);
    if (Math.hypot(targetX - x, targetY - y) < 2) break;
  }
}

function stampWater(map: GameMap, cx: number, cy: number, halfWidth: number): void {
  const r = Math.ceil(halfWidth);
  for (let oy = -r; oy <= r; oy++) {
    for (let ox = -r; ox <= r; ox++) {
      const tx = Math.round(cx + ox);
      const ty = Math.round(cy + oy);
      if (!inBounds(map, tx, ty)) continue;
      const d = Math.hypot(tx - cx, ty - cy);
      if (d > halfWidth) continue;
      const i = tileIndex(map, tx, ty);
      if (d <= halfWidth * 0.55) map.terrain[i] = Terrain.DeepWater;
      else if (map.terrain[i] !== Terrain.DeepWater) map.terrain[i] = Terrain.ShallowWater;
    }
  }
}

const HANGAR_CLEAR_PX = HANGAR_CLEAR_TILES * TILE_SIZE;

/**
 * How much stuff a jungle map gets (counts are for a standard 200x200-tile map).
 * Raise or lower these to make maps denser or more open.
 */
export const JUNGLE_DENSITY = {
  groves: [24, 30], // tree groups
  groveRadius: [45, 140], // px
  looseTrees: 40,
  rockOutcrops: [14, 20],
  looseStones: 60,
  bushThickets: 45,
};

/** Places groves, outcrops, thickets and a few loose trees and rocks. */
function placeProps(map: GameMap, rng: Rng, forest: ValueNoise, rockNoise: ValueNoise): void {
  const area = (map.width * map.height) / (DEFAULT_MAP_TILES * DEFAULT_MAP_TILES);
  const W = map.width * map.tileSize;
  const H = map.height * map.tileSize;
  let nextId = 1;

  const add = (kind: PropKindId, x: number, y: number, scale: number): Prop | null => {
    const shape = PROP_SHAPES[kind];
    const prop: Prop = {
      id: nextId,
      kind,
      x,
      y,
      scale,
      radius: shape.radius(scale),
      spread: shape.spread * scale,
      height: shape.height * scale,
      maxHp: shape.hp(scale),
      variant: rng.int(0, VARIANTS_PER_PROP - 1),
    };
    if (!canPlace(map, prop, W, H)) return null;
    nextId++;
    map.props.push(prop);
    map.propIndex.add(prop);
    return prop;
  };

  /** Picks the best of a few random spots according to a noise field, so groups cluster in regions. */
  const pickCenter = (noise: ValueNoise, freq: number, tries: number) => {
    let best = { x: 0, y: 0, v: -1 };
    for (let t = 0; t < tries; t++) {
      const x = rng.float(40, W - 40);
      const y = rng.float(40, H - 40);
      const v = noise.fbm((x / TILE_SIZE) * freq + 200, (y / TILE_SIZE) * freq + 200, 3);
      if (v > best.v) best = { x, y, v };
    }
    return best;
  };

  // Tree groves: biggest trees in the middle, smaller toward the edge, bushes around the rim.
  const groves = Math.round(rng.int(JUNGLE_DENSITY.groves[0], JUNGLE_DENSITY.groves[1]) * area);
  for (let g = 0; g < groves; g++) {
    const c = pickCenter(forest, 0.06, 6);
    const R = rng.float(JUNGLE_DENSITY.groveRadius[0], JUNGLE_DENSITY.groveRadius[1]);
    const target = Math.max(4, Math.min(26, Math.round((Math.PI * R * R) / (34 * 34))));
    let placed = 0;
    for (let attempt = 0; attempt < target * 6 && placed < target; attempt++) {
      const d = R * Math.pow(rng.next(), 0.75);
      const a = rng.float(0, Math.PI * 2);
      const scale = (1.7 - 0.95 * (d / R)) * rng.float(0.8, 1.1);
      if (add(PropKind.Tree, c.x + Math.cos(a) * d, c.y + Math.sin(a) * d * 0.85, scale)) placed++;
    }
    const rim = Math.round(target * 0.5);
    for (let b = 0; b < rim; b++) {
      const a = rng.float(0, Math.PI * 2);
      const d = R * rng.float(0.85, 1.25);
      add(PropKind.Bush, c.x + Math.cos(a) * d, c.y + Math.sin(a) * d, rng.float(0.7, 1.4));
    }
  }

  // Loose trees scattered across the open ground.
  const loose = Math.round(JUNGLE_DENSITY.looseTrees * area);
  for (let i = 0; i < loose; i++) add(PropKind.Tree, rng.float(20, W - 20), rng.float(20, H - 20), rng.float(0.55, 1.25));

  // Rock outcrops: one big rock with smaller rocks piled around it.
  const outcrops = Math.round(rng.int(JUNGLE_DENSITY.rockOutcrops[0], JUNGLE_DENSITY.rockOutcrops[1]) * area);
  for (let o = 0; o < outcrops; o++) {
    const c = pickCenter(rockNoise, 0.08, 4);
    const big = rng.float(0.9, 1.45);
    const centre = add(PropKind.Rock, c.x, c.y, big);
    if (!centre) continue;
    const extra = rng.int(2, 8);
    for (let k = 0; k < extra * 4 && k < 40; k++) {
      const scale = big * rng.float(0.25, 0.7);
      const a = rng.float(0, Math.PI * 2);
      const d = centre.spread * rng.float(0.7, 1.5) + 16 * scale * 0.5;
      add(PropKind.Rock, c.x + Math.cos(a) * d, c.y + Math.sin(a) * d * 0.8, scale);
    }
  }

  // Lone stones and pebbles.
  const stones = Math.round(JUNGLE_DENSITY.looseStones * area);
  for (let i = 0; i < stones; i++) add(PropKind.Rock, rng.float(20, W - 20), rng.float(20, H - 20), rng.float(0.2, 0.7));

  // Bush thickets.
  const thickets = Math.round(JUNGLE_DENSITY.bushThickets * area);
  for (let t = 0; t < thickets; t++) {
    const cx = rng.float(30, W - 30);
    const cy = rng.float(30, H - 30);
    const R = rng.float(20, 55);
    const count = rng.int(4, 12);
    for (let b = 0; b < count; b++) {
      const a = rng.float(0, Math.PI * 2);
      const d = R * Math.sqrt(rng.next());
      add(PropKind.Bush, cx + Math.cos(a) * d, cy + Math.sin(a) * d, rng.float(0.6, 1.4));
    }
  }
}

function canPlace(map: GameMap, p: Prop, W: number, H: number): boolean {
  const margin = Math.max(p.radius, 6);
  if (p.x < margin || p.y < margin || p.x > W - margin || p.y > H - margin) return false;

  const t = terrainAtPoint(map, p.x, p.y);
  if (t === Terrain.DeepWater) return false;
  if (t === Terrain.Rock) return false; // hangar pads
  if (p.kind !== PropKind.Rock && t === Terrain.ShallowWater) return false;

  for (const s of map.spawns) {
    const d = Math.hypot(p.x - tileCenter(s.tx, map.tileSize), p.y - tileCenter(s.ty, map.tileSize));
    if (d < HANGAR_CLEAR_PX + p.spread * 0.5) return false;
  }

  let ok = true;
  map.propIndex.forEachIn(p.x - p.spread, p.y - p.spread, p.x + p.spread, p.y + p.spread, (q) => {
    if (!ok) return;
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (p.kind === PropKind.Tree && q.kind === PropKind.Tree) {
      // Trunks need room; canopies may overlap partly, like a real grove.
      if (d < p.radius + q.radius + Math.max(8, 0.45 * (p.spread + q.spread))) ok = false;
    } else if (p.kind === PropKind.Rock && q.kind === PropKind.Rock) {
      // Rocks may pile against each other.
      if (d < (p.spread + q.spread) * 0.62) ok = false;
    } else if (p.kind === PropKind.Bush && q.kind === PropKind.Bush) {
      if (d < (p.spread + q.spread) * 0.55) ok = false;
    } else {
      const reach = Math.max(p.radius, p.kind === PropKind.Bush ? p.spread * 0.6 : 0) + Math.max(q.radius, q.kind === PropKind.Bush ? q.spread * 0.6 : 0);
      if (d < reach + 3) ok = false;
    }
  });
  return ok;
}

/** Smooth noise offsets (up to ~7 px) that bend ground boundaries; fades to zero near hangars. */
function buildWarp(map: GameMap, nx: ValueNoise, ny: ValueNoise): void {
  const cell = map.warp.cell;
  const cols = Math.ceil((map.width * map.tileSize) / cell) + 2;
  const rows = Math.ceil((map.height * map.tileSize) / cell) + 2;
  const dx = new Float32Array(cols * rows);
  const dy = new Float32Array(cols * rows);
  const amp = 7.5;
  const quiet = (HANGAR_CLEAR_TILES + 1) * map.tileSize;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x = i * cell;
      const y = j * cell;
      let fade = 1;
      for (const s of map.spawns) {
        const d = Math.hypot(x - tileCenter(s.tx, map.tileSize), y - tileCenter(s.ty, map.tileSize));
        fade = Math.min(fade, Math.max(0, Math.min(1, (d - quiet) / 48)));
      }
      dx[j * cols + i] = (nx.fbm(x * 0.045, y * 0.045, 2) - 0.5) * 2 * amp * fade;
      dy[j * cols + i] = (ny.fbm(x * 0.045, y * 0.045, 2) - 0.5) * 2 * amp * fade;
    }
  }
  map.warp = { cell, cols, rows, dx, dy };
}
