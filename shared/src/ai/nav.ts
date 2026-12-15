import { PILOT } from '../constants.ts';
import { type MechDef, TERRAIN_SPEED_MECH } from '../mechs/defs.ts';
import { TERRAIN_SPEED_PILOT } from '../physics.ts';
import { type GameMap, type Prop, TERRAIN_COUNT, Terrain, propGap, tileCenter } from '../map/types.ts';

/**
 * Navigation for bots: a grid with one cell per map tile, recording how much room there is around
 * each cell (distance to the nearest tree trunk or rock) and how slow its ground is. A* finds the
 * quickest route for a given body size: a Titan needs wide gaps, a pilot squeezes through anywhere.
 *
 * Built once per map and refreshed when trees are destroyed (that only opens new routes).
 */
const MAX_CLEARANCE = 60; // px; more room than this doesn't matter

export interface Mover {
  /** Body radius (px): the route keeps at least this much room from obstacles. */
  radius: number;
  /** Seconds per px multiplier for each ground type (1 = normal ground). */
  cost: Float32Array;
}

export function mechMover(def: MechDef): Mover {
  const cost = new Float32Array(TERRAIN_COUNT).fill(1);
  for (let t = 0; t < TERRAIN_COUNT; t++) {
    let speed = TERRAIN_SPEED_MECH[t] ?? 1;
    if (def.mudImmune && t === Terrain.Mud) speed = 1;
    cost[t] = 1 / speed;
  }
  return { radius: def.radius, cost };
}

export function pilotMover(): Mover {
  const cost = new Float32Array(TERRAIN_COUNT).fill(1);
  for (let t = 0; t < TERRAIN_COUNT; t++) cost[t] = 1 / (TERRAIN_SPEED_PILOT[t] ?? 1);
  return { radius: PILOT.radius, cost };
}

export interface Point {
  x: number;
  y: number;
}

export class NavGrid {
  readonly width: number;
  readonly height: number;
  readonly ts: number;
  /** Room around each cell, in px (0 = inside an obstacle). */
  readonly clearance: Float32Array;
  readonly terrain: Uint8Array;
  private readonly map: GameMap;
  private propCount = -1;
  // A* scratch space, reused between searches.
  private readonly g: Float32Array;
  private readonly from: Int32Array;
  private readonly stamp: Uint32Array;
  private readonly closed: Uint32Array;
  private search = 0;
  private readonly heap: Heap;

  constructor(map: GameMap) {
    this.map = map;
    this.width = map.width;
    this.height = map.height;
    this.ts = map.tileSize;
    const n = map.width * map.height;
    this.clearance = new Float32Array(n);
    this.terrain = map.terrain;
    this.g = new Float32Array(n);
    this.from = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.heap = new Heap(n);
    this.refresh();
  }

  /** Updates the room-around-each-cell field if obstacles changed (trees cut down, cars blown up). */
  refresh(): void {
    if (this.map.props.length === this.propCount) return;
    const first = this.propCount < 0;
    this.propCount = this.map.props.length;
    if (first) {
      this.known = new Set(this.map.props);
      this.rebuild(0, 0, this.width - 1, this.height - 1);
      return;
    }
    // Only the ground round the props that are gone needs working out again.
    const now = new Set(this.map.props);
    for (const p of this.known) {
      if (now.has(p)) continue;
      const [x0, y0, x1, y1] = this.reachCells(p);
      this.rebuild(x0, y0, x1, y1);
    }
    this.known = now;
  }

  private known = new Set<Prop>();

  /** Cells within MAX_CLEARANCE of a prop. */
  private reachCells(p: Prop): [number, number, number, number] {
    const { width: W, height: H, ts } = this;
    const rx = (p.box ? p.box.hw : p.radius) + MAX_CLEARANCE;
    const ry = (p.box ? p.box.hd : p.radius) + MAX_CLEARANCE;
    return [Math.max(0, Math.floor((p.x - rx) / ts)), Math.max(0, Math.floor((p.y - ry) / ts)), Math.min(W - 1, Math.floor((p.x + rx) / ts)), Math.min(H - 1, Math.floor((p.y + ry) / ts))];
  }

  /** Recomputes clearance for a rectangle of cells from the map edge and every prop near it. */
  private rebuild(x0: number, y0: number, x1: number, y1: number): void {
    const { width: W, height: H, ts } = this;
    const c = this.clearance;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const cx = tileCenter(x, ts);
        const cy = tileCenter(y, ts);
        c[y * W + x] = Math.min(MAX_CLEARANCE, cx, cy, W * ts - cx, H * ts - cy);
      }
    }
    const apply = (p: Prop) => {
      if (p.radius <= 0) return;
      const [px0, py0, px1, py1] = this.reachCells(p);
      for (let y = Math.max(y0, py0); y <= Math.min(y1, py1); y++) {
        for (let x = Math.max(x0, px0); x <= Math.min(x1, px1); x++) {
          const d = propGap(p, tileCenter(x, ts), tileCenter(y, ts));
          const i = y * W + x;
          if (d < c[i]) c[i] = Math.max(0, d);
        }
      }
    };
    if (x0 === 0 && y0 === 0 && x1 === W - 1 && y1 === H - 1) {
      for (const p of this.map.props) apply(p);
    } else {
      const m = MAX_CLEARANCE;
      this.map.propIndex.forEachIn(x0 * ts - m, y0 * ts - m, (x1 + 1) * ts + m, (y1 + 1) * ts + m, apply);
    }
  }

  cellOf(x: number, y: number): number {
    const cx = Math.max(0, Math.min(this.width - 1, Math.floor(x / this.ts)));
    const cy = Math.max(0, Math.min(this.height - 1, Math.floor(y / this.ts)));
    return cy * this.width + cx;
  }

  /** Can a body of this size stand in the cell? */
  passable(i: number, radius: number): boolean {
    return this.clearance[i] >= radius * 0.9;
  }

  /**
   * Quickest route from (x0, y0) to (x1, y1) for the mover, as a list of waypoints (px), ending at
   * the goal. If the goal can't be reached, the route goes to the reachable point closest to it.
   * Returns null if the start is boxed in. maxExpand caps the work per search.
   */
  findPath(x0: number, y0: number, x1: number, y1: number, mover: Mover, maxExpand = 12000): Point[] | null {
    this.refresh();
    const { width: W, height: H } = this;
    let start = this.cellOf(x0, y0);
    const goal = this.cellOf(x1, y1);
    const r = mover.radius;
    if (!this.passable(start, r)) {
      // Standing right against something: start from the roomiest neighbour.
      let best = -1;
      for (const n of this.neighbours(start)) if (best < 0 || this.clearance[n] > this.clearance[best]) best = n;
      if (best < 0 || this.clearance[best] <= 0) return null;
      start = best;
    }
    const minCost = Math.min(...mover.cost);
    const gx = goal % W;
    const gy = (goal / W) | 0;
    const h = (i: number) => {
      const dx = Math.abs((i % W) - gx);
      const dy = Math.abs(((i / W) | 0) - gy);
      return (Math.max(dx, dy) + 0.4142 * Math.min(dx, dy)) * minCost;
    };
    const s = ++this.search;
    const heap = this.heap;
    heap.clear();
    this.g[start] = 0;
    this.from[start] = -1;
    this.stamp[start] = s;
    heap.push(start, h(start));
    let closest = start;
    let closestH = h(start);
    let expanded = 0;
    while (heap.size > 0 && expanded < maxExpand) {
      const cur = heap.pop();
      if (this.closed[cur] === s) continue;
      this.closed[cur] = s;
      expanded++;
      const hc = h(cur);
      if (hc < closestH) {
        closest = cur;
        closestH = hc;
      }
      if (cur === goal) break;
      const cx = cur % W;
      const cy = (cur / W) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const ni = ny * W + nx;
          if (this.closed[ni] === s || !this.passable(ni, r)) continue;
          // No cutting corners between two blocked cells.
          if (dx && dy && (!this.passable(cy * W + nx, r) || !this.passable(ny * W + cx, r))) continue;
          const step = (dx && dy ? 1.4142 : 1) * (mover.cost[this.terrain[ni]] + mover.cost[this.terrain[cur]]) * 0.5;
          // Prefer a little more room than the bare minimum.
          const tight = this.clearance[ni] < r + 8 ? 0.25 : 0;
          const ng = this.g[cur] + step + tight;
          if (this.stamp[ni] === s && ng >= this.g[ni]) continue;
          this.stamp[ni] = s;
          this.g[ni] = ng;
          this.from[ni] = cur;
          heap.push(ni, ng + h(ni));
        }
      }
    }
    // Walk back from the goal (or the closest point we got to).
    const end = this.closed[goal] === s ? goal : closest;
    const cells: number[] = [];
    for (let i = end; i !== -1; i = this.from[i]) cells.push(i);
    cells.reverse();
    const pts = cells.map((i) => ({ x: tileCenter(i % W, this.ts), y: tileCenter((i / W) | 0, this.ts) }));
    if (end === goal) pts.push({ x: x1, y: y1 });
    return this.smooth({ x: x0, y: y0 }, pts, mover);
  }

  /** Drops waypoints that can be skipped by walking straight, without crossing slower ground or tight spots. */
  private smooth(start: Point, pts: Point[], mover: Mover): Point[] {
    if (pts.length <= 2) return pts;
    const out: Point[] = [];
    let anchor = start;
    let i = 0;
    while (i < pts.length) {
      let j = Math.min(pts.length - 1, i + 24);
      while (j > i && !this.straight(anchor, pts, i, j, mover)) j--;
      out.push(pts[j]);
      anchor = pts[j];
      i = j + 1;
    }
    return out;
  }

  /** Can you walk straight from a to pts[j] instead of following pts[i..j]? */
  private straight(a: Point, pts: Point[], i: number, j: number, mover: Mover): boolean {
    let worst = 0;
    for (let k = i; k <= j; k++) worst = Math.max(worst, mover.cost[this.terrain[this.cellOf(pts[k].x, pts[k].y)]]);
    const b = pts[j];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.ceil(len / (this.ts * 0.5));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const c = this.cellOf(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
      if (!this.passable(c, mover.radius)) return false;
      if (mover.cost[this.terrain[c]] > worst + 0.01) return false;
    }
    return true;
  }

  private neighbours(i: number): number[] {
    const W = this.width;
    const x = i % W;
    const y = (i / W) | 0;
    const out: number[] = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if ((dx || dy) && nx >= 0 && ny >= 0 && nx < W && ny < this.height) out.push(ny * W + nx);
      }
    }
    return out;
  }
}

/** Binary min-heap of cell indices keyed by priority. */
class Heap {
  private readonly items: Int32Array;
  private readonly keys: Float32Array;
  size = 0;
  constructor(capacity: number) {
    this.items = new Int32Array(capacity * 4);
    this.keys = new Float32Array(capacity * 4);
  }
  clear(): void {
    this.size = 0;
  }
  push(item: number, key: number): void {
    if (this.size >= this.items.length) return;
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= key) break;
      this.items[i] = this.items[p];
      this.keys[i] = this.keys[p];
      i = p;
    }
    this.items[i] = item;
    this.keys[i] = key;
  }
  pop(): number {
    const top = this.items[0];
    const lastItem = this.items[--this.size];
    const lastKey = this.keys[this.size];
    let i = 0;
    for (;;) {
      let c = i * 2 + 1;
      if (c >= this.size) break;
      if (c + 1 < this.size && this.keys[c + 1] < this.keys[c]) c++;
      if (this.keys[c] >= lastKey) break;
      this.items[i] = this.items[c];
      this.keys[i] = this.keys[c];
      i = c;
    }
    this.items[i] = lastItem;
    this.keys[i] = lastKey;
    return top;
  }
}

const grids = new WeakMap<GameMap, NavGrid>();

/** The shared navigation grid for a map (built on first use). */
export function navGridFor(map: GameMap): NavGrid {
  let g = grids.get(map);
  if (!g) {
    g = new NavGrid(map);
    grids.set(map, g);
  }
  return g;
}
