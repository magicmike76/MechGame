import { DEFAULT_MAP_TILES, MAX_PLAYERS, TILE_SIZE } from '../constants.ts';
import { Rng } from '../rng.ts';
import { HANGAR_CLEAR_TILES, clearHangarArea } from './biomes.ts';
import { ensureSpawnsConnected } from './connectivity.ts';
import { PROP_SHAPES, VARIANTS_PER_PROP } from './props.ts';
import { type GameMap, type Prop, type PropKindId, PropIndex, PropKind, Terrain, type TerrainId, type TilePoint, propGap, tileCenter } from './types.ts';

/** Street layout, in tiles. */
export const CITY_GRID = {
  /** Road width (wide enough for two Titans to pass). */
  road: 5,
  /** Distance from one road to the next. */
  pitch: 32,
  /** Pavement round the edge of each block. */
  sidewalk: 2,
};

/** Building heights to pick from (px): low shops up to office towers. */
const STOREY = 26;
const STOREYS = [2, 3, 4, 6];

/** Car footprint, half-length and half-width (px). */
const CAR = { long: 13, wide: 7, hp: 90 };

/**
 * Generates a city: a grid of roads, blocks of buildings with alleys between them, parks with
 * trees and ponds, plazas, car parks, and cars parked along the kerbs. The same seed always gives
 * the same city.
 */
export function generateCity(seed: number, size = DEFAULT_MAP_TILES): GameMap {
  const rng = new Rng(seed);
  const width = size;
  const height = size;
  const ts = TILE_SIZE;
  const n = width * height;
  const map: GameMap = {
    seed,
    environment: 'city',
    width,
    height,
    tileSize: ts,
    terrain: new Uint8Array(n).fill(Terrain.Dirt),
    variant: new Uint8Array(n),
    elevation: new Float32Array(n).fill(0.5),
    warp: { cell: 8, cols: 0, rows: 0, dx: new Float32Array(0), dy: new Float32Array(0) },
    props: [],
    propIndex: new PropIndex(width * ts, height * ts),
    spawns: [],
    roads: [],
  };
  for (let i = 0; i < n; i++) map.variant[i] = rng.int(0, 3);
  const set = (tx: number, ty: number, t: TerrainId) => {
    if (tx >= 0 && ty >= 0 && tx < width && ty < height) map.terrain[ty * width + tx] = t;
  };

  // 1. Roads: a grid of avenues across the whole map.
  const { road, pitch, sidewalk } = CITY_GRID;
  const lines: number[] = [];
  for (let at = rng.int(6, 14); at + road < size - 4; at += pitch) lines.push(at);
  for (const at of lines) {
    for (let a = 0; a < size; a++) {
      for (let k = 0; k < road; k++) {
        set(a, at + k, Terrain.Rock);
        set(at + k, a, Terrain.Rock);
      }
    }
    map.roads!.push({ x0: 0, y0: at * ts, x1: size * ts, y1: (at + road) * ts });
    map.roads!.push({ x0: at * ts, y0: 0, x1: (at + road) * ts, y1: size * ts });
  }

  // 2. Hangar pads near the corners, each in an open square.
  const inset = Math.round(size * 0.13);
  const corners: TilePoint[] = [
    { tx: inset, ty: inset },
    { tx: size - 1 - inset, ty: size - 1 - inset },
    { tx: size - 1 - inset, ty: inset },
    { tx: inset, ty: size - 1 - inset },
  ];
  for (let s = 0; s < MAX_PLAYERS; s++) {
    const spawn = { tx: corners[s].tx + rng.int(-3, 3), ty: corners[s].ty + rng.int(-3, 3) };
    clearHangarArea(map, spawn, Terrain.Dirt);
    map.spawns.push(spawn);
  }
  const nearHangar = (x: number, y: number, extra: number) =>
    map.spawns.some((s) => Math.hypot(x - tileCenter(s.tx, ts), y - tileCenter(s.ty, ts)) < (HANGAR_CLEAR_TILES + 2) * ts + extra);

  let nextId = 1;
  const add = (kind: PropKindId, x: number, y: number, scale: number, box?: { hw: number; hd: number }, extra: Partial<Prop> = {}): Prop | null => {
    const shape = PROP_SHAPES[kind];
    const prop: Prop = {
      id: nextId,
      kind,
      x,
      y,
      scale,
      radius: box ? Math.hypot(box.hw, box.hd) : shape.radius(scale),
      spread: box ? box.hw : shape.spread * scale,
      height: shape.height * scale,
      maxHp: shape.hp(scale),
      variant: rng.int(0, VARIANTS_PER_PROP - 1),
      ...(box ? { box } : {}),
      ...extra,
    };
    // Keep clear of the hangars and of everything solid already placed.
    if (nearHangar(x, y, box ? Math.max(box.hw, box.hd) : prop.spread)) return null;
    const reach = box ? Math.max(box.hw, box.hd) : Math.max(prop.radius, 4);
    let ok = true;
    map.propIndex.forEachIn(x - reach - 8, y - reach - 8, x + reach + 8, y + reach + 8, (q) => {
      if (!ok || (q.radius <= 0 && prop.radius <= 0)) return;
      const gap = box ? (q.box ? boxGap(prop, q) : propGap(prop, q.x, q.y) - q.radius) : propGap(q, x, y) - prop.radius;
      if (gap < 3) ok = false;
    });
    if (!ok) return null;
    nextId++;
    map.props.push(prop);
    map.propIndex.add(prop);
    return prop;
  };

  // 3. Blocks between the roads.
  const edges = [0, ...lines.flatMap((at) => [at, at + road]), size];
  const spans: [number, number][] = [];
  for (let i = 0; i + 1 < edges.length; i += 2) if (edges[i + 1] - edges[i] >= 8) spans.push([edges[i], edges[i + 1]]);
  for (const [by0, by1] of spans) {
    for (const [bx0, bx1] of spans) {
      const x0 = bx0 + sidewalk;
      const y0 = by0 + sidewalk;
      const x1 = bx1 - sidewalk;
      const y1 = by1 - sidewalk;
      if (x1 - x0 < 4 || y1 - y0 < 4) continue;
      const cx = ((x0 + x1) / 2) * ts;
      const cy = ((y0 + y1) / 2) * ts;
      const half = (Math.max(x1 - x0, y1 - y0) / 2) * ts;
      const roll = rng.next();
      if (nearHangar(cx, cy, half * 0.6)) plaza(x0, y0, x1, y1, false);
      else if (roll < 0.58) buildingsBlock(x0, y0, x1, y1);
      else if (roll < 0.8) park(x0, y0, x1, y1);
      else if (roll < 0.9) carPark(x0, y0, x1, y1);
      else plaza(x0, y0, x1, y1, true);
    }
  }

  function buildingsBlock(x0: number, y0: number, x1: number, y1: number): void {
    // Split into 1, 2 or 4 lots with alleys between them.
    const alley = 3;
    const w = x1 - x0;
    const h = y1 - y0;
    const splitX = w >= 18 && rng.chance(0.75);
    const splitY = h >= 18 && rng.chance(0.75);
    const xs: [number, number][] = splitX ? cut(x0, x1, alley) : [[x0, x1]];
    const ys: [number, number][] = splitY ? cut(y0, y1, alley) : [[y0, y1]];
    for (const [lx0, lx1] of xs) {
      for (const [ly0, ly1] of ys) {
        if (rng.chance(0.08)) {
          // An empty lot: a patch of rough grass.
          for (let ty = ly0; ty < ly1; ty++) for (let tx = lx0; tx < lx1; tx++) set(tx, ty, Terrain.Grass);
          continue;
        }
        // Set back a little from the pavement; footprints in whole tiles.
        const wT = Math.max(4, lx1 - lx0 - rng.int(0, 2));
        const dT = Math.max(4, ly1 - ly0 - rng.int(0, 2));
        const area = wT * dT;
        const storeys = area > 220 ? rng.pick(STOREYS) : rng.pick(STOREYS.slice(0, 3));
        const box = { hw: (wT * ts) / 2, hd: (dT * ts) / 2 };
        const bx = ((lx0 + lx1) / 2) * ts;
        const by = ((ly0 + ly1) / 2) * ts;
        add(PropKind.Building, bx, by, 1, box, { height: storeys * STOREY, maxHp: Math.round(500 + area * 7 + storeys * 120) });
      }
    }
  }

  function cut(a: number, b: number, gap: number): [number, number][] {
    const mid = Math.round((a + b) / 2 + rng.int(-2, 2));
    return [
      [a, mid - Math.floor(gap / 2)],
      [mid + Math.ceil(gap / 2), b],
    ];
  }

  function park(x0: number, y0: number, x1: number, y1: number): void {
    for (let ty = y0; ty < y1; ty++) for (let tx = x0; tx < x1; tx++) set(tx, ty, Terrain.Grass);
    const pond = rng.chance(0.35);
    const pcx = (x0 + x1) / 2 + rng.float(-2, 2);
    const pcy = (y0 + y1) / 2 + rng.float(-2, 2);
    const prx = (x1 - x0) * rng.float(0.16, 0.24);
    const pry = (y1 - y0) * rng.float(0.14, 0.2);
    if (pond) {
      for (let ty = y0; ty < y1; ty++) {
        for (let tx = x0; tx < x1; tx++) {
          const d = Math.hypot((tx + 0.5 - pcx) / prx, (ty + 0.5 - pcy) / pry);
          if (d < 0.6) set(tx, ty, Terrain.DeepWater);
          else if (d < 1) set(tx, ty, Terrain.ShallowWater);
        }
      }
    }
    // Trees scattered over the lawn, hedges along the edges.
    const trees = Math.round(((x1 - x0) * (y1 - y0)) / rng.float(18, 30));
    for (let i = 0; i < trees * 3 && i < 200; i++) {
      const tx = rng.float(x0 + 1, x1 - 1);
      const ty = rng.float(y0 + 1, y1 - 1);
      if (pond && Math.hypot((tx - pcx) / prx, (ty - pcy) / pry) < 1.3) continue;
      add(PropKind.Tree, tx * ts, ty * ts, rng.float(0.7, 1.25));
    }
    for (let tx = x0 + 1; tx < x1 - 1; tx += 1.5) {
      if (rng.chance(0.6)) add(PropKind.Bush, tx * ts, (y0 + 0.4) * ts, rng.float(0.8, 1.2));
      if (rng.chance(0.6)) add(PropKind.Bush, tx * ts, (y1 - 0.4) * ts, rng.float(0.8, 1.2));
    }
  }

  function carPark(x0: number, y0: number, x1: number, y1: number): void {
    for (let ty = y0; ty < y1; ty++) for (let tx = x0; tx < x1; tx++) set(tx, ty, Terrain.Rock);
    // Rows of cars parked nose-in, with driving lanes between the rows.
    for (let ty = y0 + 2; ty + 2 < y1; ty += 5) {
      for (let tx = x0 + 1; tx + 1 < x1; tx += 1.4) {
        if (rng.chance(0.62)) add(PropKind.Car, (tx + 0.5) * ts, (ty + 1) * ts, 1, { hw: CAR.wide, hd: CAR.long }, { maxHp: CAR.hp, height: 14 });
      }
    }
  }

  function plaza(x0: number, y0: number, x1: number, y1: number, fountain: boolean): void {
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    if (fountain) {
      for (let ty = y0; ty < y1; ty++) for (let tx = x0; tx < x1; tx++) if (Math.hypot(tx + 0.5 - cx, ty + 0.5 - cy) < 3.2) set(tx, ty, Terrain.ShallowWater);
    }
    // Planters (concrete) and a few trees in tubs.
    for (let i = 0; i < 10; i++) {
      const tx = rng.float(x0 + 1, x1 - 1);
      const ty = rng.float(y0 + 1, y1 - 1);
      if (Math.hypot(tx - cx, ty - cy) < 5) continue;
      if (rng.chance(0.5)) add(PropKind.Rock, tx * ts, ty * ts, rng.float(0.6, 0.9));
      else add(PropKind.Tree, tx * ts, ty * ts, rng.float(0.6, 0.9));
    }
  }

  // 4. Cars parked along the kerbs, a few trees on the pavements and concrete barriers on the roads.
  const onRoad = (tx: number, ty: number) => map.terrain[ty * width + tx] === Terrain.Rock;
  for (const at of lines) {
    for (let a = 2; a < size - 2; a += 1.8) {
      const ai = Math.floor(a);
      // Not in a crossing (where the other road runs through).
      const crossing = lines.some((o) => ai >= o - 1 && ai <= o + road);
      if (crossing) continue;
      for (const lane of [at + 0.55, at + road - 0.55]) {
        if (rng.chance(0.3)) {
          if (onRoad(ai, Math.floor(lane))) add(PropKind.Car, (a + 0.5) * ts, lane * ts, 1, { hw: CAR.long, hd: CAR.wide }, { maxHp: CAR.hp, height: 14 });
        }
        if (rng.chance(0.3)) {
          if (onRoad(Math.floor(lane), ai)) add(PropKind.Car, lane * ts, (a + 0.5) * ts, 1, { hw: CAR.wide, hd: CAR.long }, { maxHp: CAR.hp, height: 14 });
        }
      }
      // Street trees on the pavement.
      if (rng.chance(0.08)) add(PropKind.Tree, (a + 0.5) * ts, (at - 1) * ts, rng.float(0.6, 0.85));
      if (rng.chance(0.08)) add(PropKind.Tree, (at + road + 1) * ts, (a + 0.5) * ts, rng.float(0.6, 0.85));
    }
  }
  const barriers = Math.round(14 * (size * size) / (DEFAULT_MAP_TILES * DEFAULT_MAP_TILES));
  for (let i = 0; i < barriers; i++) {
    const at = rng.pick(lines);
    const a = rng.float(4, size - 4);
    const across = (at + rng.float(1.5, road - 1.5)) * ts;
    if (rng.chance(0.5)) add(PropKind.Rock, a * ts, across, rng.float(0.7, 1));
    else add(PropKind.Rock, across, a * ts, rng.float(0.7, 1));
  }

  // 5. Straight edges everywhere (no warp), and every hangar reachable from every other.
  const cols = Math.ceil((width * ts) / map.warp.cell) + 2;
  const rows = Math.ceil((height * ts) / map.warp.cell) + 2;
  map.warp = { cell: map.warp.cell, cols, rows, dx: new Float32Array(cols * rows), dy: new Float32Array(cols * rows) };
  ensureSpawnsConnected(map);
  return map;
}

/** Gap between two box props (negative if they overlap). */
function boxGap(a: Prop, b: Prop): number {
  const dx = Math.abs(a.x - b.x) - a.box!.hw - b.box!.hw;
  const dy = Math.abs(a.y - b.y) - a.box!.hd - b.box!.hd;
  if (dx <= 0 && dy <= 0) return Math.max(dx, dy);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
}
