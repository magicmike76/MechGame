import { DEFAULT_MAP_TILES, MAX_PLAYERS, TILE_SIZE } from '../constants.ts';
import { ValueNoise } from '../noise.ts';
import { Rng } from '../rng.ts';
import { ensureSpawnsConnected } from './connectivity.ts';
import { type GameMap, Obstacle, Terrain, type TilePoint, inBounds, tileIndex } from './types.ts';

export interface MapOptions {
  width?: number;
  height?: number;
}

/**
 * Procedurally generates a jungle map: dense tree clusters, boulders, lakes, rivers,
 * muddy patches and bushes. The same seed always gives the same map.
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
    obstacle: new Uint8Array(n),
    variant: new Uint8Array(n),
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
      map.variant[i] = rng.int(0, 3);
    }
  }

  // 2. Rivers: meandering channels from one edge of the map to the opposite edge.
  const riverCount = rng.int(1, 2);
  for (let r = 0; r < riverCount; r++) carveRiver(map, rng);

  // 3. Obstacles: tree clusters from forest noise, boulder fields, scattered bushes.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = tileIndex(map, x, y);
      const t = map.terrain[i];
      const isWater = t === Terrain.DeepWater || t === Terrain.ShallowWater;
      const f = forest.fbm(x * 0.06 + 200, y * 0.06 + 200, 3);
      const k = rocks.fbm(x * 0.08 + 400, y * 0.08 + 400, 2);
      if (isWater) {
        if (t === Terrain.ShallowWater && rng.chance(0.025)) map.obstacle[i] = Obstacle.Boulder;
        continue;
      }
      if (k > 0.7 && rng.chance(0.35)) map.obstacle[i] = Obstacle.Boulder;
      else if (f > 0.47 && rng.chance(Math.min(0.85, (f - 0.47) * 4.5))) map.obstacle[i] = Obstacle.Tree;
      else if (rng.chance(0.035)) map.obstacle[i] = Obstacle.Tree;
      else if (rng.chance(0.004)) map.obstacle[i] = Obstacle.Boulder;
      else if (rng.chance(f > 0.45 ? 0.12 : 0.05)) map.obstacle[i] = Obstacle.Bush;
    }
  }

  // 4. Hangar pads: one per player slot, near the corners, with a clearing around them.
  const inset = Math.round(Math.min(width, height) * 0.12);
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

  // 5. Fairness: every hangar must be reachable from every other.
  ensureSpawnsConnected(map);
  return map;
}

/** Hangar pad: rock floor in the middle, a ring of open grass around it. */
function clearHangarArea(map: GameMap, c: TilePoint): void {
  const padRadius = 5;
  const clearRadius = 10;
  for (let oy = -clearRadius; oy <= clearRadius; oy++) {
    for (let ox = -clearRadius; ox <= clearRadius; ox++) {
      const tx = c.tx + ox;
      const ty = c.ty + oy;
      if (!inBounds(map, tx, ty)) continue;
      const d2 = ox * ox + oy * oy;
      if (d2 > clearRadius * clearRadius) continue;
      const i = tileIndex(map, tx, ty);
      map.obstacle[i] = Obstacle.None;
      if (Math.abs(ox) <= padRadius && Math.abs(oy) <= padRadius) map.terrain[i] = Terrain.Rock;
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
