import { type GameMap, type Prop, PropKind, Terrain, mapPixelHeight, mapPixelWidth, terrainAtPoint } from './map/types.ts';

export interface Vec2 {
  x: number;
  y: number;
}

/**
 * Moves a circle by (dx, dy), sliding around tree trunks, rocks and the map edge.
 * Large moves are split into small steps so fast movers can't tunnel through anything.
 */
export function moveCircle(map: GameMap, x: number, y: number, radius: number, dx: number, dy: number): Vec2 {
  const distance = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(distance / (radius * 0.5)));
  const sx = dx / steps;
  const sy = dy / steps;
  let p: Vec2 = { x, y };
  for (let s = 0; s < steps; s++) p = resolveOverlaps(map, p.x + sx, p.y + sy, radius);
  return p;
}

/** Pushes a circle out of any solid props it overlaps and keeps it inside the map. */
export function resolveOverlaps(map: GameMap, x: number, y: number, radius: number): Vec2 {
  for (let iteration = 0; iteration < 4; iteration++) {
    let moved = false;
    map.propIndex.forEachIn(x - radius, y - radius, x + radius, y + radius, (p) => {
      if (p.radius <= 0) return;
      const min = radius + p.radius;
      const ox = x - p.x;
      const oy = y - p.y;
      const d2 = ox * ox + oy * oy;
      if (d2 >= min * min) return;
      const d = Math.sqrt(d2);
      if (d > 1e-6) {
        x = p.x + (ox / d) * min;
        y = p.y + (oy / d) * min;
      } else {
        x = p.x + min;
      }
      moved = true;
    });
    if (!moved) break;
  }
  x = Math.max(radius, Math.min(mapPixelWidth(map) - radius, x));
  y = Math.max(radius, Math.min(mapPixelHeight(map) - radius, y));
  return { x, y };
}

/** True if a circle overlaps any solid prop. */
export function circleHitsSolid(map: GameMap, x: number, y: number, radius: number): boolean {
  let hit = false;
  map.propIndex.forEachIn(x - radius, y - radius, x + radius, y + radius, (p) => {
    if (p.radius > 0 && Math.hypot(x - p.x, y - p.y) < radius + p.radius - 1e-6) hit = true;
  });
  return hit;
}

export const TERRAIN_SPEED_PILOT: Record<number, number> = {
  [Terrain.Grass]: 1,
  [Terrain.Dirt]: 1,
  [Terrain.Rock]: 1.1,
  [Terrain.ShallowWater]: 0.7,
  [Terrain.DeepWater]: 0.45, // swimming
  [Terrain.Mud]: 0.6,
  [Terrain.Sand]: 0.8,
  [Terrain.Ice]: 1.05,
};

/** Speed multiplier for a pilot on foot standing at (x, y): terrain, slowed further inside bushes. */
export function pilotSpeedFactor(map: GameMap, x: number, y: number): number {
  let factor = TERRAIN_SPEED_PILOT[terrainAtPoint(map, x, y)] ?? 1;
  if (inBush(map, x, y)) factor *= 0.8;
  return factor;
}

export function inBush(map: GameMap, x: number, y: number): boolean {
  let found = false;
  map.propIndex.forEachIn(x, y, x, y, (p) => {
    if (p.kind === PropKind.Bush && Math.hypot(x - p.x, y - p.y) < p.spread * 0.8) found = true;
  });
  return found;
}

/** First solid prop hit along a segment, with the fraction 0..1 along it, or null. */
export function traceProps(map: GameMap, x0: number, y0: number, x1: number, y1: number): { prop: Prop; t: number } | null {
  let best: { prop: Prop; t: number } | null = null;
  map.propIndex.forEachIn(x0, y0, x1, y1, (p) => {
    if (p.radius <= 0) return;
    const t = segmentCircleHit(x0, y0, x1, y1, p.x, p.y, p.radius);
    if (t >= 0 && (!best || t < best.t)) best = { prop: p, t };
  });
  return best;
}

/**
 * Distance along segment (x0,y0)->(x1,y1) at which it first touches a circle,
 * as a fraction 0..1, or -1 if it misses.
 */
export function segmentCircleHit(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  cx: number,
  cy: number,
  r: number,
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const fx = x0 - cx;
  const fy = y0 - cy;
  const a = dx * dx + dy * dy;
  const c = fx * fx + fy * fy - r * r;
  if (c <= 0) return 0; // starts inside
  if (a === 0) return -1;
  const b = 2 * (fx * dx + fy * dy);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : -1;
}
