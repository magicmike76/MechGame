import { PILOT, SIDEARM, TRAINING_TARGET } from '../constants.ts';
import { type GameMap, Obstacle, Terrain, blocksBullets, inBounds, tileCenter, tileIndex, worldToTile } from '../map/types.ts';
import { circleHitsSolid, moveCircle, pilotSpeedFactor, segmentCircleHit } from '../physics.ts';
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
      let wall = this.traceWall(x0, y0, x1, y1);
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
        this.bullets.splice(i, 1);
        continue;
      }
      b.x = x1;
      b.y = y1;
      if (b.life <= 0) {
        const tx = worldToTile(b.x, this.map.tileSize);
        const ty = worldToTile(b.y, this.map.tileSize);
        let surface: 'water' | 'ground' = 'ground';
        if (inBounds(this.map, tx, ty)) {
          const t = this.map.terrain[tileIndex(this.map, tx, ty)];
          if (t === Terrain.ShallowWater || t === Terrain.DeepWater) surface = 'water';
        }
        this.events.push({ type: 'impact', x: b.x, y: b.y, surface });
        this.bullets.splice(i, 1);
      }
    }
  }

  /** Walks along a bullet's path in small steps and returns the first solid tile hit. */
  private traceWall(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): { t: number; x: number; y: number; surface: 'tree' | 'boulder' | 'edge' } | null {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const samples = Math.max(1, Math.ceil(len / 3));
    for (let s = 1; s <= samples; s++) {
      const t = s / samples;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      const tx = worldToTile(x, this.map.tileSize);
      const ty = worldToTile(y, this.map.tileSize);
      if (!blocksBullets(this.map, tx, ty)) continue;
      let surface: 'tree' | 'boulder' | 'edge' = 'edge';
      if (inBounds(this.map, tx, ty)) {
        surface = this.map.obstacle[tileIndex(this.map, tx, ty)] === Obstacle.Tree ? 'tree' : 'boulder';
      }
      return { t, x, y, surface };
    }
    return null;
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

