import { type GameMap, Obstacle, type TilePoint, inBounds, isSolidTile, tileIndex } from './types.ts';

/** Flood fill over walkable tiles (for pilots: water is swimmable, trees/boulders are not). */
export function reachableFrom(map: GameMap, start: TilePoint): Uint8Array {
  const seen = new Uint8Array(map.width * map.height);
  if (isSolidTile(map, start.tx, start.ty)) return seen;
  const queue: number[] = [tileIndex(map, start.tx, start.ty)];
  seen[queue[0]] = 1;
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    const x = i % map.width;
    const y = (i - x) / map.width;
    const neighbours = [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ];
    for (const [nx, ny] of neighbours) {
      if (!inBounds(map, nx, ny)) continue;
      const ni = tileIndex(map, nx, ny);
      if (seen[ni] || isSolidTile(map, nx, ny)) continue;
      seen[ni] = 1;
      queue.push(ni);
    }
  }
  return seen;
}

/** Removes obstacles along a straight line of the given radius (in tiles). */
export function carveCorridor(map: GameMap, from: TilePoint, to: TilePoint, radius: number): void {
  const dx = to.tx - from.tx;
  const dy = to.ty - from.ty;
  const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
  const r = Math.ceil(radius);
  for (let s = 0; s <= steps; s++) {
    const cx = from.tx + (dx * s) / steps;
    const cy = from.ty + (dy * s) / steps;
    for (let oy = -r; oy <= r; oy++) {
      for (let ox = -r; ox <= r; ox++) {
        if (ox * ox + oy * oy > radius * radius) continue;
        const tx = Math.round(cx + ox);
        const ty = Math.round(cy + oy);
        if (!inBounds(map, tx, ty)) continue;
        const i = tileIndex(map, tx, ty);
        if (map.obstacle[i] !== Obstacle.Bush) map.obstacle[i] = Obstacle.None;
      }
    }
  }
}

/** Makes sure every spawn can reach spawn 0, carving corridors where needed. */
export function ensureSpawnsConnected(map: GameMap): void {
  for (let attempt = 0; attempt < map.spawns.length; attempt++) {
    const reach = reachableFrom(map, map.spawns[0]);
    const missing = map.spawns.find((s) => !reach[tileIndex(map, s.tx, s.ty)]);
    if (!missing) return;
    carveCorridor(map, missing, map.spawns[0], 1.5);
  }
}
