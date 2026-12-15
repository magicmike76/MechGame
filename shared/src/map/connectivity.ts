import { PILOT } from '../constants.ts';
import { segmentBoxHit } from '../physics.ts';
import { type GameMap, type Prop, type TilePoint, inBounds, propGap, tileCenter, tileIndex } from './types.ts';

/** Marks tiles a pilot can't stand on because a trunk or rock covers the tile centre. */
export function blockedTiles(map: GameMap): Uint8Array {
  const blocked = new Uint8Array(map.width * map.height);
  const ts = map.tileSize;
  for (const p of map.props) {
    if (p.radius <= 0) continue;
    const reach = p.radius + PILOT.radius * 0.5;
    const tx0 = Math.max(0, Math.floor((p.x - reach) / ts));
    const ty0 = Math.max(0, Math.floor((p.y - reach) / ts));
    const tx1 = Math.min(map.width - 1, Math.floor((p.x + reach) / ts));
    const ty1 = Math.min(map.height - 1, Math.floor((p.y + reach) / ts));
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (propGap(p, tileCenter(tx, ts), tileCenter(ty, ts)) < PILOT.radius * 0.5) blocked[tileIndex(map, tx, ty)] = 1;
      }
    }
  }
  return blocked;
}

/** Flood fill over walkable tiles (for pilots: water is swimmable, trunks and rocks are not). */
export function reachableFrom(map: GameMap, start: TilePoint, blocked = blockedTiles(map)): Uint8Array {
  const seen = new Uint8Array(map.width * map.height);
  const first = tileIndex(map, start.tx, start.ty);
  if (blocked[first]) return seen;
  const queue: number[] = [first];
  seen[first] = 1;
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
      if (seen[ni] || blocked[ni]) continue;
      seen[ni] = 1;
      queue.push(ni);
    }
  }
  return seen;
}

/** Removes solid props that touch a straight corridor of the given half-width (px). */
export function carveCorridor(map: GameMap, from: TilePoint, to: TilePoint, halfWidth: number): void {
  const ts = map.tileSize;
  const ax = tileCenter(from.tx, ts);
  const ay = tileCenter(from.ty, ts);
  const bx = tileCenter(to.tx, ts);
  const by = tileCenter(to.ty, ts);
  const removed: Prop[] = [];
  for (const p of map.props) {
    if (p.radius <= 0) continue;
    if (p.box) {
      const { hw, hd } = p.box;
      if (segmentBoxHit(ax, ay, bx, by, p.x - hw - halfWidth, p.y - hd - halfWidth, p.x + hw + halfWidth, p.y + hd + halfWidth) >= 0) removed.push(p);
    } else if (distanceToSegment(p.x, p.y, ax, ay, bx, by) < halfWidth + p.radius) removed.push(p);
  }
  for (const p of removed) removeProp(map, p);
}

export function removeProp(map: GameMap, prop: Prop): void {
  const i = map.props.indexOf(prop);
  if (i >= 0) map.props.splice(i, 1);
  map.propIndex.remove(prop);
}

/** Makes sure every spawn can reach spawn 0, carving corridors where needed. */
export function ensureSpawnsConnected(map: GameMap): void {
  for (let attempt = 0; attempt < map.spawns.length; attempt++) {
    const reach = reachableFrom(map, map.spawns[0]);
    const missing = map.spawns.find((s) => !reach[tileIndex(map, s.tx, s.ty)]);
    if (!missing) return;
    carveCorridor(map, missing, map.spawns[0], 14);
  }
}

function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
