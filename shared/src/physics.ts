import { type GameMap, Obstacle, Terrain, isSolidTile, mapPixelHeight, mapPixelWidth, worldToTile } from './map/types.ts';

export interface Vec2 {
  x: number;
  y: number;
}

/**
 * Moves a circle by (dx, dy), sliding along trees, boulders and the map edge.
 * Large moves are split into small steps so fast movers can't tunnel through tiles.
 */
export function moveCircle(map: GameMap, x: number, y: number, radius: number, dx: number, dy: number): Vec2 {
  const distance = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(distance / (radius * 0.5)));
  const sx = dx / steps;
  const sy = dy / steps;
  let p: Vec2 = { x, y };
  for (let s = 0; s < steps; s++) {
    p = resolveOverlaps(map, p.x + sx, p.y + sy, radius);
  }
  return p;
}

/** Pushes a circle out of any solid tiles it overlaps and keeps it inside the map. */
export function resolveOverlaps(map: GameMap, x: number, y: number, radius: number): Vec2 {
  const ts = map.tileSize;
  for (let iteration = 0; iteration < 4; iteration++) {
    let moved = false;
    const minTx = worldToTile(x - radius, ts);
    const maxTx = worldToTile(x + radius, ts);
    const minTy = worldToTile(y - radius, ts);
    const maxTy = worldToTile(y + radius, ts);
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (!isSolidTile(map, tx, ty)) continue;
        const left = tx * ts;
        const top = ty * ts;
        const nearestX = Math.max(left, Math.min(x, left + ts));
        const nearestY = Math.max(top, Math.min(y, top + ts));
        const ox = x - nearestX;
        const oy = y - nearestY;
        const d2 = ox * ox + oy * oy;
        if (d2 >= radius * radius) continue;
        if (d2 > 1e-9) {
          const d = Math.sqrt(d2);
          const push = radius - d;
          x += (ox / d) * push;
          y += (oy / d) * push;
        } else {
          // Centre is inside the tile: push out along the shortest axis.
          const exits = [
            { dx: left - radius - x, dy: 0 },
            { dx: left + ts + radius - x, dy: 0 },
            { dx: 0, dy: top - radius - y },
            { dx: 0, dy: top + ts + radius - y },
          ];
          exits.sort((a, b) => Math.abs(a.dx + a.dy) - Math.abs(b.dx + b.dy));
          x += exits[0].dx;
          y += exits[0].dy;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
  x = Math.max(radius, Math.min(mapPixelWidth(map) - radius, x));
  y = Math.max(radius, Math.min(mapPixelHeight(map) - radius, y));
  return { x, y };
}

/** True if a circle overlaps any solid tile. */
export function circleHitsSolid(map: GameMap, x: number, y: number, radius: number): boolean {
  const ts = map.tileSize;
  for (let ty = worldToTile(y - radius, ts); ty <= worldToTile(y + radius, ts); ty++) {
    for (let tx = worldToTile(x - radius, ts); tx <= worldToTile(x + radius, ts); tx++) {
      if (!isSolidTile(map, tx, ty)) continue;
      const nx = Math.max(tx * ts, Math.min(x, tx * ts + ts));
      const ny = Math.max(ty * ts, Math.min(y, ty * ts + ts));
      if ((x - nx) ** 2 + (y - ny) ** 2 < radius * radius - 1e-6) return true;
    }
  }
  return false;
}

/** Speed multiplier for a pilot on foot standing at (x, y). */
export function pilotSpeedFactor(map: GameMap, x: number, y: number): number {
  const tx = worldToTile(x, map.tileSize);
  const ty = worldToTile(y, map.tileSize);
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return 1;
  const i = ty * map.width + tx;
  let factor = TERRAIN_SPEED_PILOT[map.terrain[i]] ?? 1;
  if (map.obstacle[i] === Obstacle.Bush) factor *= 0.8;
  return factor;
}

export const TERRAIN_SPEED_PILOT: Record<number, number> = {
  [Terrain.Grass]: 1,
  [Terrain.Dirt]: 1,
  [Terrain.Rock]: 1.1,
  [Terrain.ShallowWater]: 0.7,
  [Terrain.DeepWater]: 0.45, // swimming
  [Terrain.Mud]: 0.6,
  [Terrain.Sand]: 0.8,
};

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
