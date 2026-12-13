import { PILOT, SIDEARM, TRAINING_TARGET } from '../constants.ts';
import { removeProp } from '../map/connectivity.ts';
import { type GameMap, type Prop, PropKind, Terrain, mapPixelHeight, mapPixelWidth, terrainAtPoint, tileCenter } from '../map/types.ts';
import { circleHitsSolid, moveCircle, pilotSpeedFactor, segmentCircleHit, traceProps } from '../physics.ts';
import { Rng } from '../rng.ts';
import type { Bullet, GameEvent, Pilot, PlayerInput, TrainingTarget } from './types.ts';

/**
 * The authoritative game state. It knows nothing about rendering; the browser (and later
 * the multiplayer server) feeds it inputs and reads its state and events.
 */
export class World {
  readonly map: GameMap;
  readonly pilots: Pilot[] = [];
  readonly bullets: Bullet[] = [];
  readonly targets: TrainingTarget[] = [];
  time = 0;

  private events: GameEvent[] = [];
  /** Remaining health of damaged trees (undamaged trees aren't listed). */
  private readonly propHp = new Map<number, number>();
  private nextId = 1;
  private readonly rng: Rng;

  constructor(map: GameMap) {
    this.map = map;
    this.rng = new Rng(map.seed ^ 0x5bd1e995);
  }

  addPilot(slot: number, name: string): Pilot {
    const spawn = this.spawnPoint(slot);
    const pilot: Pilot = {
      id: this.nextId++,
      slot,
      name,
      x: spawn.x,
      y: spawn.y,
      angle: 0,
      radius: PILOT.radius,
      hp: PILOT.maxHp,
      maxHp: PILOT.maxHp,
      alive: true,
      respawnTimer: 0,
      fireCooldown: 0,
      moving: false,
    };
    this.pilots.push(pilot);
    return pilot;
  }

  /** Places practice targets in a ring around a hangar. */
  addTrainingTargets(slot: number, count: number): void {
    const spawn = this.spawnPoint(slot);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + this.rng.float(-0.2, 0.2);
      const dist = this.map.tileSize * this.rng.float(7, 9.5);
      const x = spawn.x + Math.cos(angle) * dist;
      const y = spawn.y + Math.sin(angle) * dist;
      if (circleHitsSolid(this.map, x, y, TRAINING_TARGET.radius)) continue;
      this.targets.push({
        id: this.nextId++,
        x,
        y,
        radius: TRAINING_TARGET.radius,
        hp: TRAINING_TARGET.maxHp,
        maxHp: TRAINING_TARGET.maxHp,
        alive: true,
        respawnTimer: 0,
      });
    }
  }

  spawnPoint(slot: number): { x: number; y: number } {
    const s = this.map.spawns[slot % this.map.spawns.length];
    return { x: tileCenter(s.tx, this.map.tileSize), y: tileCenter(s.ty, this.map.tileSize) };
  }

  /** Advances the game by dt seconds. inputs is keyed by pilot id. */
  step(dt: number, inputs: ReadonlyMap<number, PlayerInput>): void {
    this.time += dt;
    for (const pilot of this.pilots) this.updatePilot(pilot, inputs.get(pilot.id), dt);
    this.updateBullets(dt);
    this.updateTargets(dt);
  }

  /** Returns and clears the events that happened since the last call (for sounds/effects). */
  drainEvents(): GameEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  private updatePilot(pilot: Pilot, input: PlayerInput | undefined, dt: number): void {
    if (!pilot.alive) {
      pilot.respawnTimer -= dt;
      if (pilot.respawnTimer <= 0) {
        const spawn = this.spawnPoint(pilot.slot);
        Object.assign(pilot, { x: spawn.x, y: spawn.y, hp: pilot.maxHp, alive: true });
        this.events.push({ type: 'respawn', targetId: pilot.id });
      }
      return;
    }
    pilot.fireCooldown = Math.max(0, pilot.fireCooldown - dt);
    if (!input) {
      pilot.moving = false;
      return;
    }

    let mx = input.moveX;
    let my = input.moveY;
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    pilot.moving = len > 0.01;
    pilot.angle = input.aimAngle;
    if (pilot.moving) {
      const speed = PILOT.speed * pilotSpeedFactor(this.map, pilot.x, pilot.y);
      const p = moveCircle(this.map, pilot.x, pilot.y, pilot.radius, mx * speed * dt, my * speed * dt);
      pilot.x = p.x;
      pilot.y = p.y;
    }

    if (input.fire && pilot.fireCooldown <= 0) {
      pilot.fireCooldown = SIDEARM.fireInterval;
      const angle = pilot.angle + this.rng.float(-SIDEARM.spread, SIDEARM.spread);
      const x = pilot.x + Math.cos(pilot.angle) * SIDEARM.muzzleOffset;
      const y = pilot.y + Math.sin(pilot.angle) * SIDEARM.muzzleOffset;
      this.bullets.push({
        id: this.nextId++,
        ownerId: pilot.id,
        x,
        y,
        vx: Math.cos(angle) * SIDEARM.bulletSpeed,
        vy: Math.sin(angle) * SIDEARM.bulletSpeed,
        life: SIDEARM.range / SIDEARM.bulletSpeed,
        damage: SIDEARM.damage,
      });
      this.events.push({ type: 'shot', ownerId: pilot.id, x, y, angle });
    }
  }

  private updateBullets(dt: number): void {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      const step = Math.min(dt, b.life);
      const x0 = b.x;
      const y0 = b.y;
      const x1 = x0 + b.vx * step;
      const y1 = y0 + b.vy * step;
      b.life -= step;

      // Earliest of: wall hit, target hit.
      let hitT = 2;
      const wall = this.traceWall(x0, y0, x1, y1);
      if (wall) hitT = wall.t;

      let victim: { kind: 'pilot' | 'target'; id: number; t: number } | null = null;
      for (const p of this.pilots) {
        if (!p.alive || p.id === b.ownerId) continue;
        const t = segmentCircleHit(x0, y0, x1, y1, p.x, p.y, p.radius);
        if (t >= 0 && t < hitT) {
          hitT = t;
          victim = { kind: 'pilot', id: p.id, t };
        }
      }
      for (const tg of this.targets) {
        if (!tg.alive) continue;
        const t = segmentCircleHit(x0, y0, x1, y1, tg.x, tg.y, tg.radius);
        if (t >= 0 && t < hitT) {
          hitT = t;
          victim = { kind: 'target', id: tg.id, t };
        }
      }

      if (victim) {
        const hx = x0 + (x1 - x0) * victim.t;
        const hy = y0 + (y1 - y0) * victim.t;
        this.applyDamage(victim.kind, victim.id, b.damage, hx, hy);
        this.bullets.splice(i, 1);
        continue;
      }
      if (wall) {
        this.events.push({ type: 'impact', x: wall.x, y: wall.y, surface: wall.surface });
        if (wall.prop) this.damageProp(wall.prop, b.damage, Math.atan2(b.vy, b.vx));
        this.bullets.splice(i, 1);
        continue;
      }
      b.x = x1;
      b.y = y1;
      if (b.life <= 0) {
        const t = terrainAtPoint(this.map, b.x, b.y);
        const surface = t === Terrain.ShallowWater || t === Terrain.DeepWater ? 'water' : 'ground';
        this.events.push({ type: 'impact', x: b.x, y: b.y, surface });
        this.bullets.splice(i, 1);
      }
    }
  }

  /** First trunk, rock or map edge hit along a bullet's path this tick. */
  private traceWall(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): { t: number; x: number; y: number; surface: 'tree' | 'rock' | 'edge'; prop?: Prop } | null {
    let best: { t: number; surface: 'tree' | 'rock' | 'edge'; prop?: Prop } | null = null;
    const hit = traceProps(this.map, x0, y0, x1, y1);
    if (hit) best = { t: hit.t, surface: hit.prop.kind === PropKind.Tree ? 'tree' : 'rock', prop: hit.prop };
    const W = mapPixelWidth(this.map);
    const H = mapPixelHeight(this.map);
    if (x1 < 0 || y1 < 0 || x1 > W || y1 > H) {
      const tx = x1 < 0 ? x0 / (x0 - x1) : x1 > W ? (W - x0) / (x1 - x0) : 1;
      const ty = y1 < 0 ? y0 / (y0 - y1) : y1 > H ? (H - y0) / (y1 - y0) : 1;
      const t = Math.min(tx, ty);
      if (!best || t < best.t) best = { t, surface: 'edge', prop: undefined };
    }
    if (!best) return null;
    return { ...best, x: x0 + (x1 - x0) * best.t, y: y0 + (y1 - y0) * best.t };
  }

  /** Damages a tree; when its health runs out it falls and no longer blocks anything. Rocks are indestructible. */
  damageProp(prop: Prop, damage: number, fromAngle: number): void {
    if (prop.maxHp <= 0) return;
    const hp = (this.propHp.get(prop.id) ?? prop.maxHp) - damage;
    if (hp > 0) {
      this.propHp.set(prop.id, hp);
      this.events.push({ type: 'propHit', propId: prop.id, x: prop.x, y: prop.y });
      return;
    }
    this.propHp.delete(prop.id);
    removeProp(this.map, prop);
    this.events.push({ type: 'propDestroyed', propId: prop.id, x: prop.x, y: prop.y, angle: fromAngle });
  }

  /** Remaining health of a prop (its max if undamaged). */
  propHealth(prop: Prop): number {
    return this.propHp.get(prop.id) ?? prop.maxHp;
  }

  private applyDamage(kind: 'pilot' | 'target', id: number, damage: number, x: number, y: number): void {
    const entity = kind === 'pilot' ? this.pilots.find((p) => p.id === id) : this.targets.find((t) => t.id === id);
    if (!entity || !entity.alive) return;
    entity.hp = Math.max(0, entity.hp - damage);
    this.events.push({ type: 'hit', targetId: id, x, y, damage });
    if (entity.hp <= 0) {
      entity.alive = false;
      entity.respawnTimer = kind === 'pilot' ? PILOT.respawnSeconds : TRAINING_TARGET.respawnSeconds;
      this.events.push({ type: 'destroyed', targetId: id, x: entity.x, y: entity.y });
    }
  }

  private updateTargets(dt: number): void {
    for (const t of this.targets) {
      if (t.alive) continue;
      t.respawnTimer -= dt;
      if (t.respawnTimer <= 0) {
        t.alive = true;
        t.hp = t.maxHp;
        this.events.push({ type: 'respawn', targetId: t.id });
      }
    }
  }
}

