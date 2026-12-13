import { PILOT, SIDEARM, TRAINING_TARGET } from '../constants.ts';
import { removeProp } from '../map/connectivity.ts';
import { HANGAR_PAD } from '../map/jungle.ts';
import { type GameMap, type Prop, PropKind, Terrain, mapPixelHeight, mapPixelWidth, terrainAtPoint, tileCenter } from '../map/types.ts';
import {
  BOARD_REACH,
  BOARDING_SECONDS,
  EJECT_HP,
  MECH_COOLDOWN_SECONDS,
  MECH_ORDER,
  MECHS,
  type MechClassId,
  TERRAIN_SPEED_MECH,
  type WeaponDef,
} from '../mechs/defs.ts';
import { circleHitsSolid, moveCircle, pilotSpeedFactor, segmentCircleHit, traceProps } from '../physics.ts';
import { Rng } from '../rng.ts';
import type { Bullet, GameEvent, Mech, Pilot, PlayerInput, TrainingTarget } from './types.ts';

type Surface = 'tree' | 'rock' | 'edge';
type Damageable = Pilot | Mech | TrainingTarget;

/** Height (px) at which projectiles hit things: roughly chest height of a pilot. */
const IMPACT_HEIGHT = 8;

/**
 * The authoritative game state. It knows nothing about rendering; the browser (and later
 * the multiplayer server) feeds it inputs and reads its state and events.
 */
export class World {
  readonly map: GameMap;
  readonly pilots: Pilot[] = [];
  readonly mechs: Mech[] = [];
  readonly bullets: Bullet[] = [];
  readonly targets: TrainingTarget[] = [];
  time = 0;

  private events: GameEvent[] = [];
  private nextId = 1;
  private readonly rng: Rng;
  /** Remaining health of damaged trees (undamaged trees aren't listed). */
  private readonly propHp = new Map<number, number>();
  /** Seconds until a destroyed mech returns to its hangar bay, keyed by mech id. */
  private readonly cooldowns = new Map<number, number>();

  constructor(map: GameMap) {
    this.map = map;
    this.rng = new Rng(map.seed ^ 0x5bd1e995);
  }

  // ───────────────────────────── setup ─────────────────────────────

  addPilot(slot: number, name: string): Pilot {
    const spawn = this.spawnPoint(slot);
    const pilot: Pilot = {
      id: this.nextId++,
      slot,
      name,
      x: spawn.x,
      y: spawn.y + 30,
      angle: 0,
      radius: PILOT.radius,
      hp: PILOT.maxHp,
      maxHp: PILOT.maxHp,
      alive: true,
      respawnTimer: 0,
      fireCooldown: 0,
      moving: false,
      mechId: null,
      boarding: null,
    };
    this.pilots.push(pilot);
    return pilot;
  }

  /** Parks one of each of the five mechs in a hangar's bays. */
  addHangarRoster(slot: number): Mech[] {
    return MECH_ORDER.map((classId, bay) => this.addMech(classId, slot, bay));
  }

  addMech(classId: MechClassId, homeSlot: number, bay: number): Mech {
    const def = MECHS[classId];
    const p = this.bayPosition(homeSlot, bay);
    const mech: Mech = {
      id: this.nextId++,
      classId,
      def,
      homeSlot,
      bay,
      x: p.x,
      y: p.y,
      vx: 0,
      vy: 0,
      facing: Math.PI / 2,
      aim: Math.PI / 2,
      hp: def.maxHp,
      maxHp: def.maxHp,
      alive: true,
      pilotId: null,
      reservedBy: null,
      altitude: 0,
      fuel: def.jetpack?.fuel ?? 0,
      fuelRegenWait: 0,
      primaryCooldown: 0,
      secondaryCooldown: 0,
      salvos: [],
      moving: false,
      stride: 0,
    };
    this.mechs.push(mech);
    return mech;
  }

  /** Where a bay is: five bays in a row across the top half of the hangar pad. */
  bayPosition(slot: number, bay: number): { x: number; y: number } {
    const spawn = this.spawnPoint(slot);
    const ts = this.map.tileSize;
    const spacing = ((HANGAR_PAD.halfWidth * 2 + 1) * ts) / MECH_ORDER.length;
    return { x: spawn.x + (bay - (MECH_ORDER.length - 1) / 2) * spacing, y: spawn.y - 2.5 * ts };
  }

  /** Places practice targets in a ring around a hangar. */
  addTrainingTargets(slot: number, count: number): void {
    const spawn = this.spawnPoint(slot);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + this.rng.float(-0.2, 0.2);
      const dist = this.map.tileSize * this.rng.float(12, 15);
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

  // ───────────────────────────── queries ─────────────────────────────

  mechById(id: number | null): Mech | undefined {
    return id === null ? undefined : this.mechs.find((m) => m.id === id);
  }

  /** The empty mech a pilot on foot could climb into right now, if any. */
  boardableMech(pilot: Pilot): Mech | undefined {
    if (!pilot.alive || pilot.mechId !== null || pilot.boarding) return undefined;
    let best: Mech | undefined;
    let bestDist = Infinity;
    for (const m of this.mechs) {
      if (!m.alive || m.pilotId !== null || m.reservedBy !== null || m.altitude > 2) continue;
      const d = Math.hypot(m.x - pilot.x, m.y - pilot.y) - m.def.radius;
      if (d <= BOARD_REACH + pilot.radius && d < bestDist) {
        best = m;
        bestDist = d;
      }
    }
    return best;
  }

  /** Seconds until a destroyed mech is back in its bay (0 if it's available). */
  mechCooldown(mech: Mech): number {
    return this.cooldowns.get(mech.id) ?? 0;
  }

  /** Remaining health of a prop (its max if undamaged). */
  propHealth(prop: Prop): number {
    return this.propHp.get(prop.id) ?? prop.maxHp;
  }

  // ───────────────────────────── simulation ─────────────────────────────

  /** Advances the game by dt seconds. inputs is keyed by pilot id. */
  step(dt: number, inputs: ReadonlyMap<number, PlayerInput>): void {
    this.time += dt;
    for (const pilot of this.pilots) this.updatePilot(pilot, inputs.get(pilot.id), dt);
    for (const mech of this.mechs) {
      if (!mech.alive) continue;
      const input = mech.pilotId !== null ? inputs.get(mech.pilotId) : undefined;
      this.updateMech(mech, input, dt);
    }
    this.updateBullets(dt);
    this.updateTargets(dt);
    this.updateCooldowns(dt);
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
        Object.assign(pilot, { x: spawn.x, y: spawn.y + 30, hp: pilot.maxHp, alive: true });
        this.events.push({ type: 'respawn', targetId: pilot.id });
      }
      return;
    }

    // Inside a mech: the pilot rides along; the mech handles the input.
    const mech = this.mechById(pilot.mechId);
    if (mech) {
      pilot.x = mech.x;
      pilot.y = mech.y;
      pilot.moving = false;
      if (input?.interact && mech.altitude <= 2) this.exitMech(pilot, mech);
      return;
    }

    // Climbing in.
    if (pilot.boarding) {
      const target = this.mechById(pilot.boarding.mechId);
      pilot.boarding.remaining -= dt;
      pilot.moving = false;
      if (!target || !target.alive) {
        pilot.boarding = null;
        return;
      }
      if (pilot.boarding.remaining <= 0) {
        pilot.boarding = null;
        pilot.mechId = target.id;
        target.pilotId = pilot.id;
        target.reservedBy = null;
        target.aim = pilot.angle;
        this.events.push({ type: 'boarded', pilotId: pilot.id, mechId: target.id });
      }
      return;
    }

    pilot.fireCooldown = Math.max(0, pilot.fireCooldown - dt);
    if (!input) {
      pilot.moving = false;
      return;
    }

    if (input.interact) {
      const mech = this.boardableMech(pilot);
      if (mech) {
        pilot.boarding = { mechId: mech.id, remaining: BOARDING_SECONDS };
        mech.reservedBy = pilot.id;
        return;
      }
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
    this.pushOutOfMechs(pilot);

    if (input.fire && pilot.fireCooldown <= 0) {
      pilot.fireCooldown = SIDEARM.fireInterval;
      const angle = pilot.angle + this.rng.float(-SIDEARM.spread, SIDEARM.spread);
      const x = pilot.x + Math.cos(pilot.angle) * SIDEARM.muzzleOffset;
      const y = pilot.y + Math.sin(pilot.angle) * SIDEARM.muzzleOffset;
      this.spawnBullet({
        ownerId: pilot.id,
        ownerMechId: null,
        kind: 'bullet',
        x,
        y,
        angle,
        speed: SIDEARM.bulletSpeed,
        range: SIDEARM.range,
        damage: SIDEARM.damage,
        splash: 0,
        treeMultiplier: 1,
        mechMultiplier: SIDEARM.mechDamageScale,
        startHeight: 9,
        aimDistance: input.aimDistance,
      });
      this.events.push({ type: 'shot', ownerId: pilot.id, x, y, angle, kind: 'bullet', height: 9 });
    }
  }

  private exitMech(pilot: Pilot, mech: Mech): void {
    const spot = this.freeSpotAround(mech.x, mech.y, mech.def.radius + pilot.radius + 4, pilot.radius, pilot.angle + Math.PI);
    pilot.x = spot.x;
    pilot.y = spot.y;
    pilot.mechId = null;
    mech.pilotId = null;
    mech.vx = 0;
    mech.vy = 0;
    mech.salvos = [];
    this.events.push({ type: 'exited', pilotId: pilot.id, mechId: mech.id });
  }

  /** A free spot for a pilot near a point, trying the preferred direction first. */
  private freeSpotAround(x: number, y: number, distance: number, radius: number, preferred: number): { x: number; y: number } {
    for (let ring = 0; ring < 4; ring++) {
      for (let i = 0; i < 12; i++) {
        const a = preferred + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 6);
        const d = distance + ring * 10;
        const px = x + Math.cos(a) * d;
        const py = y + Math.sin(a) * d;
        if (px < radius || py < radius || px > mapPixelWidth(this.map) - radius || py > mapPixelHeight(this.map) - radius) continue;
        if (circleHitsSolid(this.map, px, py, radius)) continue;
        if (terrainAtPoint(this.map, px, py) === Terrain.DeepWater) continue;
        if (this.mechs.some((m) => m.alive && Math.hypot(m.x - px, m.y - py) < m.def.radius + radius)) continue;
        return { x: px, y: py };
      }
    }
    return { x: x + distance, y };
  }

  private pushOutOfMechs(pilot: Pilot): void {
    for (const m of this.mechs) {
      if (!m.alive || m.altitude > 8) continue;
      const min = m.def.radius + pilot.radius;
      const dx = pilot.x - m.x;
      const dy = pilot.y - m.y;
      const d = Math.hypot(dx, dy);
      if (d >= min) continue;
      const nx = d > 1e-6 ? dx / d : 1;
      const ny = d > 1e-6 ? dy / d : 0;
      const p = moveCircle(this.map, pilot.x, pilot.y, pilot.radius, nx * (min - d), ny * (min - d));
      pilot.x = p.x;
      pilot.y = p.y;
    }
  }

  private updateMech(mech: Mech, input: PlayerInput | undefined, dt: number): void {
    const def = mech.def;
    mech.primaryCooldown = Math.max(0, mech.primaryCooldown - dt);
    mech.secondaryCooldown = Math.max(0, mech.secondaryCooldown - dt);

    // Jetpack: hold to rise; fuel refills after a short rest on the ground.
    const jet = def.jetpack;
    const overDeepWater = terrainAtPoint(this.map, mech.x, mech.y) === Terrain.DeepWater;
    if (jet) {
      if (input?.jet && mech.fuel > 0) {
        mech.altitude = Math.min(jet.maxAltitude, mech.altitude + jet.riseSpeed * dt);
        mech.fuel = Math.max(0, mech.fuel - dt);
        mech.fuelRegenWait = jet.regenDelay;
      } else {
        mech.altitude = Math.max(0, mech.altitude - 45 * dt);
        if (mech.altitude === 0) {
          mech.fuelRegenWait -= dt;
          if (mech.fuelRegenWait <= 0) mech.fuel = Math.min(jet.fuel, mech.fuel + jet.regenRate * dt);
        }
      }
      // Out of fuel above deep water: the mech scrambles to the nearest shore.
      if (mech.altitude === 0 && overDeepWater) {
        const shore = this.nearestLand(mech.x, mech.y, def.radius);
        mech.x = shore.x;
        mech.y = shore.y;
        this.damage(mech, def.maxHp * 0.05, mech.x, mech.y, null);
      }
    }
    const flying = mech.altitude > 4;

    // Movement: accelerate toward the desired velocity; heavier mechs respond more slowly.
    let mx = input?.moveX ?? 0;
    let my = input?.moveY ?? 0;
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    let terrainFactor = TERRAIN_SPEED_MECH[terrainAtPoint(this.map, mech.x, mech.y)] ?? 1;
    if (def.mudImmune && terrainFactor < 1) terrainFactor = Math.max(terrainFactor, terrainAtPoint(this.map, mech.x, mech.y) === Terrain.Mud ? 1 : terrainFactor);
    const speed = def.speed * (flying ? 1.15 : terrainFactor);
    const k = Math.min(1, def.acceleration * dt);
    mech.vx += (mx * speed - mech.vx) * k;
    mech.vy += (my * speed - mech.vy) * k;
    const moving = Math.hypot(mech.vx, mech.vy) > 4;
    mech.moving = moving;

    if (input) mech.aim = input.aimAngle;
    if (moving) {
      // Legs turn toward the direction of travel.
      const target = Math.atan2(mech.vy, mech.vx);
      let diff = target - mech.facing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      mech.facing += diff * Math.min(1, 8 * dt);

      const before = { x: mech.x, y: mech.y };
      const dx = mech.vx * dt;
      const dy = mech.vy * dt;
      let p = moveCircle(this.map, mech.x, mech.y, def.radius, dx, dy);
      if (!flying && this.inDeepWater(p.x, p.y, def.radius)) {
        // Walking mechs can't enter deep water: slide along the shore instead.
        const px = moveCircle(this.map, mech.x, mech.y, def.radius, dx, 0);
        const py = moveCircle(this.map, mech.x, mech.y, def.radius, 0, dy);
        if (!this.inDeepWater(px.x, px.y, def.radius)) p = px;
        else if (!this.inDeepWater(py.x, py.y, def.radius)) p = py;
        else p = before;
      }
      mech.x = p.x;
      mech.y = p.y;
      this.pushOutOfOtherMechs(mech);
      mech.stride += Math.hypot(mech.x - before.x, mech.y - before.y);
      if (!flying) this.crushThings(mech, Math.atan2(dy, dx), dt);
    }

    // Weapons.
    if (input) {
      if (input.fire && mech.primaryCooldown <= 0) {
        mech.primaryCooldown = def.primary.interval;
        this.startSalvo(mech, def.primary, input.aimDistance);
      }
      if (input.fire2 && def.secondary && mech.secondaryCooldown <= 0) {
        mech.secondaryCooldown = def.secondary.interval;
        this.startSalvo(mech, def.secondary, input.aimDistance);
      }
    }
    for (let i = mech.salvos.length - 1; i >= 0; i--) {
      const s = mech.salvos[i];
      s.timer -= dt;
      while (s.timer <= 0 && s.remaining > 0) {
        this.fireWeapon(mech, s.weapon, s.aimDistance);
        s.remaining--;
        s.timer += s.weapon.salvoGap;
      }
      if (s.remaining <= 0) mech.salvos.splice(i, 1);
    }
  }

  private startSalvo(mech: Mech, weapon: WeaponDef, aimDistance: number): void {
    mech.salvos.push({ weapon, remaining: weapon.salvo, timer: 0, aimDistance });
  }

  private fireWeapon(mech: Mech, w: WeaponDef, aimDistance: number): void {
    const height = w.mount.height + mech.altitude;
    const x = mech.x + Math.cos(mech.aim) * w.mount.forward;
    const y = mech.y + Math.sin(mech.aim) * w.mount.forward;
    for (let p = 0; p < w.pellets; p++) {
      const angle = mech.aim + this.rng.float(-w.spread, w.spread);
      this.spawnBullet({
        ownerId: mech.pilotId ?? mech.id,
        ownerMechId: mech.id,
        kind: w.kind,
        x,
        y,
        angle,
        speed: w.speed * (w.kind === 'flame' ? this.rng.float(0.8, 1.1) : 1),
        // Rockets and grenades come down where you aim (unless they hit something first).
        range: w.kind === 'grenade' || w.kind === 'rocket' ? Math.max(40, Math.min(w.range, aimDistance)) : w.range,
        damage: w.damage,
        splash: w.splash,
        treeMultiplier: w.treeMultiplier,
        mechMultiplier: 1,
        startHeight: height,
        aimDistance,
      });
    }
    this.events.push({ type: 'shot', ownerId: mech.pilotId ?? mech.id, x, y, angle: mech.aim, kind: w.kind, height });
  }

  private spawnBullet(b: {
    ownerId: number;
    ownerMechId: number | null;
    kind: Bullet['kind'];
    x: number;
    y: number;
    angle: number;
    speed: number;
    range: number;
    damage: number;
    splash: number;
    treeMultiplier: number;
    mechMultiplier: number;
    startHeight: number;
    aimDistance: number;
  }): void {
    this.bullets.push({
      id: this.nextId++,
      ownerId: b.ownerId,
      ownerMechId: b.ownerMechId,
      kind: b.kind,
      x: b.x,
      y: b.y,
      vx: Math.cos(b.angle) * b.speed,
      vy: Math.sin(b.angle) * b.speed,
      life: b.range / b.speed,
      damage: b.damage,
      splash: b.splash,
      treeMultiplier: b.treeMultiplier,
      mechMultiplier: b.mechMultiplier,
      startHeight: b.startHeight,
      aimDistance: Math.max(1, b.aimDistance),
      traveled: 0,
    });
  }

  private inDeepWater(x: number, y: number, radius: number): boolean {
    const r = radius * 0.7;
    if (terrainAtPoint(this.map, x, y) === Terrain.DeepWater) return true;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      if (terrainAtPoint(this.map, x + Math.cos(a) * r, y + Math.sin(a) * r) === Terrain.DeepWater) return true;
    }
    return false;
  }

  private nearestLand(x: number, y: number, radius: number): { x: number; y: number } {
    for (let d = 8; d < 600; d += 8) {
      const steps = Math.max(8, Math.round(d / 4));
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const px = x + Math.cos(a) * d;
        const py = y + Math.sin(a) * d;
        if (px < radius || py < radius || px > mapPixelWidth(this.map) - radius || py > mapPixelHeight(this.map) - radius) continue;
        if (!this.inDeepWater(px, py, radius) && !circleHitsSolid(this.map, px, py, radius)) return { x: px, y: py };
      }
    }
    return { x, y };
  }

  private pushOutOfOtherMechs(mech: Mech): void {
    for (const o of this.mechs) {
      if (o === mech || !o.alive) continue;
      if (Math.abs(o.altitude - mech.altitude) > 12) continue;
      const min = o.def.radius + mech.def.radius;
      const dx = mech.x - o.x;
      const dy = mech.y - o.y;
      const d = Math.hypot(dx, dy);
      if (d >= min) continue;
      const nx = d > 1e-6 ? dx / d : 1;
      const ny = d > 1e-6 ? dy / d : 0;
      const p = moveCircle(this.map, mech.x, mech.y, mech.def.radius, nx * (min - d), ny * (min - d));
      mech.x = p.x;
      mech.y = p.y;
    }
    for (const t of this.targets) {
      if (!t.alive) continue;
      const min = t.radius + mech.def.radius;
      const dx = mech.x - t.x;
      const dy = mech.y - t.y;
      const d = Math.hypot(dx, dy);
      if (d >= min || d < 1e-6) continue;
      mech.x = t.x + (dx / d) * min;
      mech.y = t.y + (dy / d) * min;
    }
  }

  /** Mechs push over trees they walk into (big ones almost instantly) and flatten bushes. */
  private crushThings(mech: Mech, direction: number, dt: number): void {
    const r = mech.def.radius;
    const touched: Prop[] = [];
    this.map.propIndex.forEachIn(mech.x - r - 8, mech.y - r - 8, mech.x + r + 8, mech.y + r + 8, (p) => touched.push(p));
    for (const p of touched) {
      const d = Math.hypot(p.x - mech.x, p.y - mech.y);
      if (p.kind === PropKind.Tree && d < r + p.radius + 1.5) {
        const toward = Math.cos(Math.atan2(p.y - mech.y, p.x - mech.x) - direction);
        if (toward > 0.2) this.damageProp(p, mech.def.crush * dt, direction);
      } else if (p.kind === PropKind.Bush && mech.def.flattensBushes && d < r * 0.8) {
        removeProp(this.map, p);
        this.events.push({ type: 'propDestroyed', propId: p.id, x: p.x, y: p.y, angle: direction });
      }
    }
  }

  // ───────────────────────────── projectiles ─────────────────────────────

  private updateBullets(dt: number): void {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      const step = Math.min(dt, b.life);
      const x0 = b.x;
      const y0 = b.y;
      const x1 = x0 + b.vx * step;
      const y1 = y0 + b.vy * step;
      b.life -= step;
      b.traveled += Math.hypot(x1 - x0, y1 - y0);
      const lobbed = b.kind === 'grenade';

      // Earliest of: wall hit, pilot/mech/target hit. Lobbed grenades fly over everything.
      const wall = lobbed ? null : this.traceWall(x0, y0, x1, y1);
      let hitT = wall ? wall.t : 2;
      let victim: { entity: Damageable; t: number } | null = null;
      if (!lobbed) {
        const consider = (entity: Damageable, cx: number, cy: number, r: number) => {
          const t = segmentCircleHit(x0, y0, x1, y1, cx, cy, r);
          if (t >= 0 && t < hitT) {
            hitT = t;
            victim = { entity, t };
          }
        };
        for (const p of this.pilots) if (p.alive && p.mechId === null && p.id !== b.ownerId) consider(p, p.x, p.y, p.radius);
        for (const m of this.mechs) if (m.alive && m.id !== b.ownerMechId) consider(m, m.x, m.y, m.def.radius);
        for (const t of this.targets) if (t.alive) consider(t, t.x, t.y, t.radius);
      }

      const hitVictim = victim as { entity: Damageable; t: number } | null;
      if (hitVictim) {
        const hx = x0 + (x1 - x0) * hitVictim.t;
        const hy = y0 + (y1 - y0) * hitVictim.t;
        const isMech = 'def' in hitVictim.entity;
        this.damage(hitVictim.entity, b.damage * (isMech ? b.mechMultiplier : 1), hx, hy, b.ownerMechId);
        if (isMech) this.events.push({ type: 'impact', x: hx, y: hy, surface: 'mech', height: IMPACT_HEIGHT + 10 });
        this.detonate(b, hx, hy);
        this.bullets.splice(i, 1);
        continue;
      }
      if (wall) {
        if (b.splash <= 0) this.events.push({ type: 'impact', x: wall.x, y: wall.y, surface: wall.surface, height: IMPACT_HEIGHT });
        if (wall.prop) this.damageProp(wall.prop, b.damage * b.treeMultiplier, Math.atan2(b.vy, b.vx));
        this.detonate(b, wall.x, wall.y);
        this.bullets.splice(i, 1);
        continue;
      }
      b.x = x1;
      b.y = y1;
      if (b.life <= 0) {
        if (b.splash > 0) this.detonate(b, b.x, b.y);
        else if (b.kind !== 'flame') {
          const t = terrainAtPoint(this.map, b.x, b.y);
          const surface = t === Terrain.ShallowWater || t === Terrain.DeepWater ? 'water' : 'ground';
          this.events.push({ type: 'impact', x: b.x, y: b.y, surface, height: 0 });
        }
        this.bullets.splice(i, 1);
      }
    }
  }

  /** Explosive rounds damage everything in their blast radius (less at the edge). */
  private detonate(b: Bullet, x: number, y: number): void {
    if (b.splash <= 0) return;
    this.events.push({ type: 'explosion', x, y, radius: b.splash });
    const r = b.splash;
    const falloff = (d: number) => Math.max(0, 1 - d / r) * 0.75 + 0.25;
    for (const p of this.pilots) {
      if (!p.alive || p.mechId !== null) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < r + p.radius) this.damage(p, b.damage * falloff(d), p.x, p.y, b.ownerMechId);
    }
    for (const m of this.mechs) {
      if (!m.alive || m.id === b.ownerMechId) continue;
      const d = Math.hypot(m.x - x, m.y - y);
      if (d < r + m.def.radius) this.damage(m, b.damage * b.mechMultiplier * falloff(Math.max(0, d - m.def.radius)), m.x, m.y, b.ownerMechId);
    }
    for (const t of this.targets) {
      if (!t.alive) continue;
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < r + t.radius) this.damage(t, b.damage * falloff(d), t.x, t.y, b.ownerMechId);
    }
    const trees: Prop[] = [];
    this.map.propIndex.forEachIn(x - r, y - r, x + r, y + r, (p) => {
      if (p.maxHp > 0 && Math.hypot(p.x - x, p.y - y) < r + p.radius) trees.push(p);
    });
    for (const p of trees) this.damageProp(p, b.damage * b.treeMultiplier * falloff(Math.hypot(p.x - x, p.y - y)), Math.atan2(p.y - y, p.x - x));
  }

  /** First trunk, rock or map edge hit along a bullet's path this tick. */
  private traceWall(x0: number, y0: number, x1: number, y1: number): { t: number; x: number; y: number; surface: Surface; prop?: Prop } | null {
    let best: { t: number; surface: Surface; prop?: Prop } | null = null;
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

  // ───────────────────────────── damage ─────────────────────────────

  /** Damages a tree; when its health runs out it falls and no longer blocks anything. Rocks are indestructible. */
  damageProp(prop: Prop, damage: number, fromAngle: number): void {
    if (prop.maxHp <= 0 || !this.map.props.includes(prop)) return;
    const hp = (this.propHp.get(prop.id) ?? prop.maxHp) - damage;
    if (hp > 0) {
      const before = this.propHp.get(prop.id) ?? prop.maxHp;
      this.propHp.set(prop.id, hp);
      // Don't flood events for tiny continuous damage (mechs leaning on a tree).
      if (damage >= 2 || Math.floor(before / 10) !== Math.floor(hp / 10)) this.events.push({ type: 'propHit', propId: prop.id, x: prop.x, y: prop.y });
      return;
    }
    this.propHp.delete(prop.id);
    removeProp(this.map, prop);
    this.events.push({ type: 'propDestroyed', propId: prop.id, x: prop.x, y: prop.y, angle: fromAngle });
  }

  private damage(entity: Damageable, amount: number, x: number, y: number, _sourceMechId: number | null): void {
    if (!entity.alive || amount <= 0) return;
    entity.hp = Math.max(0, entity.hp - amount);
    this.events.push({ type: 'hit', targetId: entity.id, x, y, damage: amount });
    if (entity.hp > 0) return;
    entity.alive = false;
    if ('def' in entity) this.destroyMech(entity);
    else {
      const isPilot = 'slot' in entity;
      entity.respawnTimer = isPilot ? PILOT.respawnSeconds : TRAINING_TARGET.respawnSeconds;
      if (isPilot) entity.boarding = null;
      this.events.push({ type: 'destroyed', targetId: entity.id, x: entity.x, y: entity.y });
    }
  }

  /** A destroyed mech explodes and throws its pilot out, hurt. That mech type is on cooldown for its hangar. */
  private destroyMech(mech: Mech): void {
    const pilot = this.pilots.find((p) => p.id === mech.pilotId);
    if (pilot) {
      pilot.mechId = null;
      const spot = this.freeSpotAround(mech.x, mech.y, mech.def.radius + pilot.radius + 6, pilot.radius, this.rng.float(0, Math.PI * 2));
      pilot.x = spot.x;
      pilot.y = spot.y;
      pilot.hp = Math.min(pilot.hp, EJECT_HP);
    }
    for (const p of this.pilots) if (p.boarding?.mechId === mech.id) p.boarding = null;
    mech.pilotId = null;
    mech.reservedBy = null;
    mech.salvos = [];
    this.cooldowns.set(mech.id, MECH_COOLDOWN_SECONDS);
    this.events.push({ type: 'mechDestroyed', mechId: mech.id, x: mech.x, y: mech.y, pilotId: pilot?.id ?? null });
    this.events.push({ type: 'explosion', x: mech.x, y: mech.y, radius: mech.def.radius * 2 });
  }

  private updateCooldowns(dt: number): void {
    for (const [mechId, remaining] of this.cooldowns) {
      const left = remaining - dt;
      if (left > 0) {
        this.cooldowns.set(mechId, left);
        continue;
      }
      const mech = this.mechById(mechId);
      this.cooldowns.delete(mechId);
      if (!mech) continue;
      const bay = this.bayPosition(mech.homeSlot, mech.bay);
      Object.assign(mech, {
        x: bay.x,
        y: bay.y,
        vx: 0,
        vy: 0,
        hp: mech.maxHp,
        alive: true,
        altitude: 0,
        fuel: mech.def.jetpack?.fuel ?? 0,
        facing: Math.PI / 2,
        aim: Math.PI / 2,
        primaryCooldown: 0,
        secondaryCooldown: 0,
      });
      this.events.push({ type: 'mechReady', mechId: mech.id });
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
