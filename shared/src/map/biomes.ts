import { DEFAULT_MAP_TILES, MAX_HANGARS, TILE_SIZE } from '../constants.ts';
import { ValueNoise } from '../noise.ts';
import { Rng } from '../rng.ts';
import { ensureSpawnsConnected } from './connectivity.ts';
import { PROP_SHAPES, VARIANTS_PER_PROP } from './props.ts';
import { type Environment, type GameMap, type Prop, type PropKindId, PropIndex, PropKind, Terrain, type TerrainId, type TilePoint, inBounds, terrainAtPoint, tileCenter, tileIndex } from './types.ts';

export interface MapOptions {
  width?: number;
  height?: number;
}

/** How much stuff a map gets (counts are for a standard 200x200-tile map). */
export interface PropDensity {
  groves: [number, number]; // tree (or cactus) groups
  groveRadius: [number, number]; // px
  /** Average px of ground per tree inside a grove (bigger = sparser groves). */
  groveSpacing: number;
  looseTrees: number;
  rockOutcrops: [number, number];
  outcropScale: [number, number];
  looseStones: number;
  bushThickets: number;
}

/** Everything that makes one environment different from another. */
export interface Biome {
  environment: Environment;
  /** Ground type from elevation (0-1) and moisture (0-1). */
  ground: (elevation: number, moisture: number) => TerrainId;
  /** Moisture noise frequency per axis (unequal values stretch patches into dunes or bands). */
  moistureFreq: [number, number];
  rivers: [number, number];
  riverWidth: [number, number];
  /** Extra small pools dotted around (swamp). */
  pools: number;
  /** Ground around a hangar pad. */
  clearing: TerrainId;
  /** Trees may stand in shallow water (swamp cypress). */
  treesInShallows: boolean;
  /** Lakes and rivers are frozen solid (ice you can walk on). */
  frozen?: boolean;
  density: PropDensity;
}

/** Lush jungle: lakes, rivers and mud, dense tree groves. */
export const JUNGLE: Biome = {
  environment: 'jungle',
  ground: (e, m) => {
    if (e < 0.3) return Terrain.DeepWater;
    if (e < 0.345) return Terrain.ShallowWater;
    if (m > 0.66 && e < 0.48) return Terrain.Mud;
    if (m < 0.33) return Terrain.Dirt;
    return Terrain.Grass;
  },
  moistureFreq: [0.05, 0.05],
  rivers: [1, 2],
  riverWidth: [2, 3.4],
  pools: 0,
  clearing: Terrain.Grass,
  treesInShallows: false,
  density: {
    groves: [24, 30],
    groveRadius: [45, 140],
    groveSpacing: 34,
    looseTrees: 40,
    rockOutcrops: [14, 20],
    outcropScale: [0.9, 1.45],
    looseStones: 60,
    bushThickets: 45,
  },
};

/** Desert: hard-packed earth with long sand dunes (which slow you down), big rock outcrops, cacti and a few oases. */
export const DESERT: Biome = {
  environment: 'desert',
  ground: (e, m) => {
    if (e < 0.25) return Terrain.DeepWater; // oasis
    if (e < 0.28) return Terrain.ShallowWater;
    if (e < 0.315) return Terrain.Grass; // green ring round an oasis
    if (m > 0.58) return Terrain.Sand; // dunes
    return Terrain.Dirt;
  },
  moistureFreq: [0.075, 0.03],
  rivers: [0, 0],
  riverWidth: [0, 0],
  pools: 0,
  clearing: Terrain.Dirt,
  treesInShallows: false,
  density: {
    groves: [12, 16],
    groveRadius: [40, 100],
    groveSpacing: 62,
    looseTrees: 70,
    rockOutcrops: [26, 34],
    outcropScale: [1.1, 1.9],
    looseStones: 90,
    bushThickets: 28,
  },
};

/** Swamp: pools and channels of murky water everywhere, wide mud flats, cypress trees standing in the shallows. */
export const SWAMP: Biome = {
  environment: 'swamp',
  ground: (e, m) => {
    if (e < 0.33) return Terrain.DeepWater;
    if (e < 0.41) return Terrain.ShallowWater;
    if (m > 0.57) return Terrain.Mud;
    return Terrain.Grass;
  },
  moistureFreq: [0.06, 0.06],
  rivers: [2, 3],
  riverWidth: [1.4, 2.4],
  pools: 70,
  clearing: Terrain.Grass,
  treesInShallows: true,
  density: {
    groves: [28, 34],
    groveRadius: [40, 120],
    groveSpacing: 36,
    looseTrees: 45,
    rockOutcrops: [5, 8],
    outcropScale: [0.8, 1.2],
    looseStones: 25,
    bushThickets: 70,
  },
};

/**
 * Snow: open snowfields, drifts of deep snow (which slow you down like sand), frozen lakes and
 * rivers you can walk across (slippery), stands of pine and snow-capped rocks.
 */
export const SNOW: Biome = {
  environment: 'snow',
  ground: (e, m) => {
    if (e < 0.33) return Terrain.Ice; // frozen lake
    if (m > 0.6) return Terrain.Sand; // deep snow drifts
    if (m < 0.3 && e > 0.55) return Terrain.Dirt; // wind-scoured ground showing through
    return Terrain.Grass; // packed snow
  },
  moistureFreq: [0.07, 0.04],
  rivers: [1, 2],
  riverWidth: [1.8, 3],
  pools: 0,
  clearing: Terrain.Grass,
  treesInShallows: false,
  frozen: true,
  density: {
    groves: [24, 30],
    groveRadius: [45, 130],
    groveSpacing: 36,
    looseTrees: 30,
    rockOutcrops: [16, 22],
    outcropScale: [0.9, 1.5],
    looseStones: 55,
    bushThickets: 30,
  },
};

/**
 * City: a street grid with blocks of buildings, parks, plazas and car parks. Laid out by its own
 * generator (city.ts); this entry only tells the rest of the game what open ground looks like.
 */
export const CITY: Biome = {
  environment: 'city',
  ground: () => Terrain.Dirt, // pavement
  moistureFreq: [0.05, 0.05],
  rivers: [0, 0],
  riverWidth: [0, 0],
  pools: 0,
  clearing: Terrain.Dirt,
  treesInShallows: false,
  density: { groves: [0, 0], groveRadius: [0, 0], groveSpacing: 40, looseTrees: 0, rockOutcrops: [0, 0], outcropScale: [1, 1], looseStones: 0, bushThickets: 0 },
};

export const BIOMES: Record<Environment, Biome> = { jungle: JUNGLE, desert: DESERT, swamp: SWAMP, snow: SNOW, city: CITY };

/** Kept for tuning convenience: the jungle's prop density. */
export const JUNGLE_DENSITY = JUNGLE.density;

export function generateJungle(seed: number, options: MapOptions = {}): GameMap {
  return generateBiome(JUNGLE, seed, options);
}
export function generateDesert(seed: number, options: MapOptions = {}): GameMap {
  return generateBiome(DESERT, seed, options);
}
export function generateSwamp(seed: number, options: MapOptions = {}): GameMap {
  return generateBiome(SWAMP, seed, options);
}

/**
 * Procedurally generates a map for a biome: water, mud or sand on the ground, with tree groves,
 * rock outcrops and bush thickets of mixed sizes on top. The same seed always gives the same map.
 */
export function generateBiome(biome: Biome, seed: number, options: MapOptions = {}): GameMap {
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
    environment: biome.environment,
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

  // 1. Ground from elevation and moisture.
  const [mfx, mfy] = biome.moistureFreq;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = tileIndex(map, x, y);
      const e = elevation.fbm(x * 0.03, y * 0.03, 4);
      const m = moisture.fbm(x * mfx + 50, y * mfy + 50, 3);
      map.terrain[i] = biome.ground(e, m);
      map.elevation[i] = e;
      map.variant[i] = rng.int(0, 3);
    }
  }

  // 2. Rivers: meandering channels from one edge of the map to the opposite edge.
  const riverCount = rng.int(biome.rivers[0], biome.rivers[1]);
  for (let r = 0; r < riverCount; r++) carveRiver(map, rng, rng.float(biome.riverWidth[0], biome.riverWidth[1]));
  if (biome.frozen) {
    for (let i = 0; i < n; i++) if (map.terrain[i] === Terrain.DeepWater || map.terrain[i] === Terrain.ShallowWater) map.terrain[i] = Terrain.Ice;
  }

  // 3. Small pools (swamp).
  const area = (width * height) / (DEFAULT_MAP_TILES * DEFAULT_MAP_TILES);
  const pools = Math.round(biome.pools * area);
  for (let p = 0; p < pools; p++) {
    const px = rng.float(0, width);
    const py = rng.float(0, height);
    const r = rng.float(1.6, 4.5);
    for (let k = 0; k < 3; k++) stampWater(map, px + rng.float(-r, r), py + rng.float(-r, r), r * rng.float(0.6, 1));
  }

  // 4. Hangar pads: one per player slot, near the corners, with a clearing around them.
  const inset = Math.round(Math.min(width, height) * 0.13);
  const corners: TilePoint[] = [
    { tx: inset, ty: inset },
    { tx: width - 1 - inset, ty: height - 1 - inset },
    { tx: width - 1 - inset, ty: inset },
    { tx: inset, ty: height - 1 - inset },
  ];
  for (let s = 0; s < MAX_HANGARS; s++) {
    const c = corners[s];
    const spawn = { tx: c.tx + rng.int(-4, 4), ty: c.ty + rng.int(-4, 4) };
    clearHangarArea(map, spawn, biome.clearing);
    map.spawns.push(spawn);
  }

  // 5. Natural curved boundaries between ground types (kept straight around hangar pads).
  buildWarp(map, new ValueNoise(rng), new ValueNoise(rng));

  // 6. Trees, rocks and bushes, grouped the way they are in nature.
  placeProps(map, rng, forest, rocks, biome);

  // 7. Fairness: every hangar must be reachable from every other.
  ensureSpawnsConnected(map);
  return map;
}

/** Hangar pad size in tiles (half-width / half-height). Wide enough for 5 parked mechs. */
export const HANGAR_PAD = { halfWidth: 9, halfHeight: 6 };
/** A big hangar (a team of 3 or 4) has a deeper pad, with two rows of bays. */
export const BIG_HANGAR_PAD = { halfWidth: 9, halfHeight: 9 };
/** The open ground around every hangar: room for a big pad. */
export const HANGAR_CLEAR_TILES = 15;

/** Turns a hangar's pad into a big one (rock floor out to BIG_HANGAR_PAD; the clearing already has room). */
export function enlargeHangarPad(map: GameMap, c: TilePoint): void {
  for (let oy = -BIG_HANGAR_PAD.halfHeight; oy <= BIG_HANGAR_PAD.halfHeight; oy++) {
    for (let ox = -BIG_HANGAR_PAD.halfWidth; ox <= BIG_HANGAR_PAD.halfWidth; ox++) {
      const tx = c.tx + ox;
      const ty = c.ty + oy;
      if (inBounds(map, tx, ty)) map.terrain[tileIndex(map, tx, ty)] = Terrain.Rock;
    }
  }
}

/** Hangar pad: rock floor in the middle, a ring of open ground around it. */
export function clearHangarArea(map: GameMap, c: TilePoint, clearing: TerrainId): void {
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
      else map.terrain[i] = clearing;
    }
  }
}

function carveRiver(map: GameMap, rng: Rng, halfWidth: number): void {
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

/** Places groves, outcrops, thickets and a few loose trees and rocks. */
function placeProps(map: GameMap, rng: Rng, forest: ValueNoise, rockNoise: ValueNoise, biome: Biome): void {
  const D = biome.density;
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
    if (!canPlace(map, prop, W, H, biome.treesInShallows)) return null;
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
  const groves = Math.round(rng.int(D.groves[0], D.groves[1]) * area);
  for (let g = 0; g < groves; g++) {
    const c = pickCenter(forest, 0.06, 6);
    const R = rng.float(D.groveRadius[0], D.groveRadius[1]);
    const target = Math.max(4, Math.min(26, Math.round((Math.PI * R * R) / (D.groveSpacing * D.groveSpacing))));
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
  const loose = Math.round(D.looseTrees * area);
  for (let i = 0; i < loose; i++) add(PropKind.Tree, rng.float(20, W - 20), rng.float(20, H - 20), rng.float(0.55, 1.25));

  // Rock outcrops: one big rock with smaller rocks piled around it.
  const outcrops = Math.round(rng.int(D.rockOutcrops[0], D.rockOutcrops[1]) * area);
  for (let o = 0; o < outcrops; o++) {
    const c = pickCenter(rockNoise, 0.08, 4);
    const big = rng.float(D.outcropScale[0], D.outcropScale[1]);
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
  const stones = Math.round(D.looseStones * area);
  for (let i = 0; i < stones; i++) add(PropKind.Rock, rng.float(20, W - 20), rng.float(20, H - 20), rng.float(0.2, 0.7));

  // Bush thickets.
  const thickets = Math.round(D.bushThickets * area);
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

function canPlace(map: GameMap, p: Prop, W: number, H: number, treesInShallows: boolean): boolean {
  const margin = Math.max(p.radius, 6);
  if (p.x < margin || p.y < margin || p.x > W - margin || p.y > H - margin) return false;

  const t = terrainAtPoint(map, p.x, p.y);
  if (t === Terrain.DeepWater) return false;
  if (t === Terrain.Rock) return false; // hangar pads
  if (t === Terrain.ShallowWater && p.kind !== PropKind.Rock && !(treesInShallows && p.kind === PropKind.Tree)) return false;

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
