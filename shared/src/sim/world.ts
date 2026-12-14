import { HANGAR_REPAIR, HEALTH_POD, PILOT, PILOT_JETPACK, SIDEARM, TRAINING_TARGET } from '../constants.ts';
import { removeProp } from '../map/connectivity.ts';
import { HANGAR_PAD } from '../map/biomes.ts';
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
import type { Bullet, GameEvent, HealthPod, Mech, Pilot, PilotStats, PlayerInput, TrainingTarget } from './types.ts';

type Surface = 'tree' | 'rock' | 'edge';
type Damageable = Pilot | Mech | TrainingTarget;

/** Who caused some damage: the pilot (for kill credit) and the weapon (for the kill feed). */
interface DamageSource {
  pilotId: number | null;
  weapon: string;
}

/** Team id of things nobody owns (empty mechs, practice targets): anyone can hit them. */
export const NO_TEAM = -1;

/** Seconds of protection after a pilot respawns. */
export const SPAWN_SHIELD_SECONDS = 2;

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
  readonly pods: HealthPod[] = [];
  /** Kills, deaths etc. per pilot id. */
  readonly stats = new Map<number, PilotStats>();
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

  addPilot(slot: number, name: string, opts: { team?: number; bot?: boolean } = {}): Pilot {
    const spawn = this.spawnPoint(slot);
    const pilot: Pilot = {
      id: this.nextId++,
      slot,
      team: opts.team ?? slot,
      name,
      bot: opts.bot ?? false,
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
      spawnShield: 0,
      altitude: 0,
      fuel: PILOT_JETPACK.fuel,
      fuelRegenWait: 0,
      jetting: false,
      lastHitAgo: 99,
      boarding: null,
    };
    this.pilots.push(pilot);
    this.stats.set(pilot.id, { kills: 0, deaths: 0, mechsDestroyed: 0, damageDealt: 0 });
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
      fuel: def.jetpack?.fuel ?? def.thrusters?.fuel ?? 0,
      fuelRegenWait: 0,
      boosting: false,
      secondaryAmmo: def.secondary?.ammo?.max ?? 0,
      ammoRegenWait: 0,
      lastHitAgo: 99,
      repairing: false,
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

  /** Scatters health pods around the map (default count scales with map size). */
  addHealthPods(count = Math.round((HEALTH_POD.count * this.map.width * this.map.height) / (200 * 200))): void {
    for (let i = 0; i < count; i++) {
      const pod: HealthPod = { id: this.nextId++, x: 0, y: 0, full: false, active: false, respawnTimer: 0 };
      if (this.placePod(pod)) this.pods.push(pod);
    }
  }

  /** Puts a pod at a random open spot away from hangars and other pods, and rolls half / full. */
  private placePod(pod: HealthPod): boolean {
    const W = mapPixelWidth(this.map);
    const H = mapPixelHeight(this.map);
    for (let attempt = 0; attempt < 80; attempt++) {
      const x = this.rng.float(40, W - 40);
      const y = this.rng.float(40, H - 40);
      const t = terrainAtPoint(this.map, x, y);
      if (t === Terrain.DeepWater || t === Terrain.ShallowWater) continue;
      if (circleHitsSolid(this.map, x, y, HEALTH_POD.radius + 4)) continue;
      if (this.map.spawns.some((_, slot) => {
        const s = this.spawnPoint(slot);
        return Math.hypot(s.x - x, s.y - y) < HEALTH_POD.hangarClearance;
      })) continue;
      if (this.pods.some((o) => o !== pod && o.active && Math.hypot(o.x - x, o.y - y) < 220)) continue;
      pod.x = x;
      pod.y = y;
      pod.full = this.rng.chance(HEALTH_POD.fullChance);
      pod.active = true;
      return true;
    }
    return false;
  }

  spawnPoint(slot: number): { x: number; y: number } {
    const s = this.map.spawns[slot % this.map.spawns.length];
    return { x: tileCenter(s.tx, this.map.tileSize), y: tileCenter(s.ty, this.map.tileSize) };
  }

  // ───────────────────────────── queries ─────────────────────────────

  pilotById(id: number | null): Pilot | undefined {
    return id === null ? undefined : this.pilots.find((p) => p.id === id);
  }

  /** The team a mech fights for: its pilot's (an empty mech belongs to nobody). */
  mechTeam(mech: Mech): number {
    return this.pilotById(mech.pilotId)?.team ?? NO_TEAM;
  }

  /** Empty mechs parked on their own hangar pad can't be damaged (no camping the hangars). */
  isParkedInHangar(mech: Mech): boolean {
    if (mech.pilotId !== null || mech.reservedBy !== null) return false;
    return this.onHangarPad(mech.homeSlot, mech.x, mech.y);
  }

  /** True when (x, y) is on the hangar pad of the given slot. */
  onHangarPad(slot: number, x: number, y: number): boolean {
    const spawn = this.spawnPoint(slot);
    const ts = this.map.tileSize;
    return Math.abs(x - spawn.x) <= (HANGAR_PAD.halfWidth + 0.5) * ts && Math.abs(y - spawn.y) <= (HANGAR_PAD.halfHeight + 0.5) * ts;
  }

  /** A pilot on foot on their own hangar pad is safe (no spawn camping). */
  isSafeInHangar(pilot: Pilot): boolean {
    return pilot.mechId === null && this.onHangarPad(pilot.slot, pilot.x, pilot.y);
  }

  statsFor(pilotId: number): PilotStats {
    let s = this.stats.get(pilotId);
    if (!s) {
      s = { kills: 0, deaths: 0, mechsDestroyed: 0, damageDealt: 0 };
      this.stats.set(pilotId, s);
    }
    return s;
  }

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
    this.updatePods(dt);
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
        Object.assign(pilot, { x: spawn.x, y: spawn.y + 30, hp: pilot.maxHp, alive: true, spawnShield: SPAWN_SHIELD_SECONDS, altitude: 0, fuel: PILOT_JETPACK.fuel, jetting: false });
        this.events.push({ type: 'respawn', targetId: pilot.id });
      }
      return;
    }

    pilot.spawnShield = Math.max(0, pilot.spawnShield - dt);
    pilot.lastHitAgo += dt;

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
    // Resting on your own hangar pad heals you.
    if (this.onHangarPad(pilot.slot, pilot.x, pilot.y) && pilot.lastHitAgo > HANGAR_REPAIR.calmSeconds) {
      pilot.hp = Math.min(pilot.maxHp, pilot.hp + pilot.maxHp * HANGAR_REPAIR.pilotPerSecond * dt);
    }
    this.updateRecall(pilot, input);
    this.updatePilotJetpack(pilot, input, dt);
    if (!input) {
      pilot.moving = false;
      return;
    }

    if (input.interact && pilot.altitude <= 2) {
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
      // Flying over the ground ignores mud, water and bushes.
      const speed = PILOT.speed * (pilot.altitude > 4 ? 1.1 : pilotSpeedFactor(this.map, pilot.x, pilot.y));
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
        ownerTeam: pilot.team,
        weapon: 'Sidearm',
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
        startHeight: PILOT.gunHeight,
        aimDistance: input.aimDistance,
      });
      this.events.push({ type: 'shot', ownerId: pilot.id, x, y, angle, kind: 'bullet', height: PILOT.gunHeight });
    }
  }

  /** Double-tap R (or Home) on foot: straight back to your own hangar. */
  private updateRecall(pilot: Pilot, input: PlayerInput | undefined): void {
    if (!input?.home || this.onHangarPad(pilot.slot, pilot.x, pilot.y)) return;
    const from = { x: pilot.x, y: pilot.y };
    const spawn = this.spawnPoint(pilot.slot);
    pilot.x = spawn.x;
    pilot.y = spawn.y + 30;
    pilot.altitude = 0;
    this.events.push({ type: 'recalled', pilotId: pilot.id, fromX: from.x, fromY: from.y });
  }

  /** The pilot's jetpack: hold to rise, drifts down when released; fuel refills after a short rest on the ground. */
  private updatePilotJetpack(pilot: Pilot, input: PlayerInput | undefined, dt: number): void {
    const jet = PILOT_JETPACK;
    pilot.jetting = !!input?.jet && pilot.fuel > 0;
    if (pilot.jetting) {
      pilot.altitude = Math.min(jet.maxAltitude, pilot.altitude + jet.riseSpeed * dt);
      pilot.fuel = Math.max(0, pilot.fuel - dt);
      pilot.fuelRegenWait = jet.regenDelay;
    } else {
      pilot.altitude = Math.max(0, pilot.altitude - 50 * dt);
      if (pilot.altitude === 0) {
        pilot.fuelRegenWait -= dt;
        if (pilot.fuelRegenWait <= 0) pilot.fuel = Math.min(jet.fuel, pilot.fuel + jet.regenRate * dt);
      }
    }
  }

  /** Touching an active pod heals a hurt pilot on foot or a hurt mech. */
  private updatePods(dt: number): void {
    for (const pod of this.pods) {
      if (!pod.active) {
        pod.respawnTimer -= dt;
        if (pod.respawnTimer <= 0 && this.placePod(pod)) this.events.push({ type: 'podSpawned', podId: pod.id });
        continue;
      }
      let taker: Pilot | Mech | undefined;
      for (const p of this.pilots) {
        if (p.alive && p.mechId === null && !p.boarding && p.hp < p.maxHp && Math.hypot(p.x - pod.x, p.y - pod.y) < p.radius + HEALTH_POD.radius) taker = p;
      }
      for (const m of this.mechs) {
        if (m.alive && m.pilotId !== null && m.altitude < 6 && m.hp < m.maxHp && Math.hypot(m.x - pod.x, m.y - pod.y) < m.def.radius + HEALTH_POD.radius) taker = m;
      }
      if (!taker) continue;
      const amount = Math.min(taker.maxHp - taker.hp, pod.full ? taker.maxHp : taker.maxHp * HEALTH_POD.halfFraction);
      taker.hp += amount;
      pod.active = false;
      pod.respawnTimer = this.rng.float(HEALTH_POD.respawnMin, HEALTH_POD.respawnMax);
      this.events.push({ type: 'podTaken', podId: pod.id, x: pod.x, y: pod.y, full: pod.full, targetId: taker.id, amount });
    }
  }

  private exitMech(pilot: Pilot, mech: Mech): void {
    // Climb down at the front, where the canopy opens (the side the mech faces, toward the camera).
    const front = Math.sin(mech.aim) > 0.7 || Math.sin(mech.aim) < -0.7 ? mech.aim : Math.cos(mech.aim) < 0 ? Math.PI - 0.5 : 0.5;
    const spot = this.freeSpotAround(mech.x, mech.y, mech.def.radius + pilot.radius + 4, pilot.radius, front);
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
    mech.lastHitAgo += dt;
    this.reloadAmmo(mech, dt);
    // Repairs on its own hangar pad, once it's out of the fight for a moment.
    mech.repairing = mech.hp < mech.maxHp && mech.lastHitAgo > HANGAR_REPAIR.calmSeconds && mech.altitude < 2 && this.onHangarPad(mech.homeSlot, mech.x, mech.y);
    if (mech.repairing) mech.hp = Math.min(mech.maxHp, mech.hp + mech.maxHp * HANGAR_REPAIR.mechPerSecond * dt);

    let mx = input?.moveX ?? 0;
    let my = input?.moveY ?? 0;
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }

    // Jetpack: hold to rise. Thrusters: hold to surge forward along the ground.
    // Either way the fuel refills after a short rest.
    const jet = def.jetpack;
    const thr = def.thrusters;
    let burning = false;
    if (jet) {
      if (input?.jet && mech.fuel > 0) {
        mech.altitude = Math.min(jet.maxAltitude, mech.altitude + jet.riseSpeed * dt);
        burning = true;
      } else {
        mech.altitude = Math.max(0, mech.altitude - 45 * dt);
      }
    }
    mech.boosting = !!thr && !!input?.jet && mech.fuel > 0 && len > 0.1;
    if (mech.boosting) burning = true;
    const tank = jet?.fuel ?? thr?.fuel ?? 0;
    const regen = jet ?? thr;
    if (burning) {
      mech.fuel = Math.max(0, mech.fuel - dt);
      mech.fuelRegenWait = regen!.regenDelay;
    } else if (regen && mech.altitude === 0) {
      mech.fuelRegenWait -= dt;
      if (mech.fuelRegenWait <= 0) mech.fuel = Math.min(tank, mech.fuel + regen.regenRate * dt);
    }
    const flying = mech.altitude > 4;

    // Movement: accelerate toward the desired velocity; heavier mechs respond more slowly.
    const ground = terrainAtPoint(this.map, mech.x, mech.y);
    let terrainFactor = TERRAIN_SPEED_MECH[ground] ?? 1;
    if (def.mudImmune && ground === Terrain.Mud) terrainFactor = 1;
    let speed = def.speed * (flying ? 1.15 : terrainFactor);
    let accel = def.acceleration;
    if (mech.boosting && thr) {
      speed *= thr.speedMultiplier;
      accel *= 2.2;
    }
    const k = Math.min(1, accel * dt);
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
      const p = moveCircle(this.map, mech.x, mech.y, def.radius, dx, dy);
      mech.x = p.x;
      mech.y = p.y;
      this.pushOutOfOtherMechs(mech);
      mech.stride += Math.hypot(mech.x - before.x, mech.y - before.y);
      // Thrusting heavies smash trees even harder.
      if (!flying) this.crushThings(mech, Math.atan2(dy, dx), dt * (mech.boosting ? 2 : 1));
    }

    // Weapons.
    if (input) {
      if (input.fire && mech.primaryCooldown <= 0) {
        mech.primaryCooldown = def.primary.interval;
        this.startSalvo(mech, def.primary, input.aimDistance);
      }
      const sec = def.secondary;
      if (input.fire2 && sec && mech.secondaryCooldown <= 0 && (!sec.ammo || mech.secondaryAmmo > 0)) {
        mech.secondaryCooldown = sec.interval;
        if (sec.ammo) {
          mech.secondaryAmmo--;
          mech.ammoRegenWait = sec.ammo.delay;
        }
        this.startSalvo(mech, sec, input.aimDistance);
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

  /** Limited-ammo weapons reload one round at a time once they stop firing. */
  private reloadAmmo(mech: Mech, dt: number): void {
    const ammo = mech.def.secondary?.ammo;
    if (!ammo || mech.secondaryAmmo >= ammo.max) return;
    mech.ammoRegenWait -= dt;
    if (mech.ammoRegenWait <= 0) {
      mech.secondaryAmmo++;
      mech.ammoRegenWait = ammo.reload;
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
        ownerTeam: this.mechTeam(mech),
        weapon: w.name,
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
    ownerTeam: number;
    weapon: string;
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
      ownerTeam: b.ownerTeam,
      weapon: b.weapon,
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
        // Pilots and mechs can be hit anywhere on their drawn body (see columnHit).
        for (const p of this.pilots) {
          if (!p.alive || p.mechId !== null || p.id === b.ownerId || this.sameTeam(b.ownerTeam, p.team)) continue;
          const t = columnHit(x0, y0, x1, y1, p.x, p.y - p.altitude, p.radius, PILOT.height);
          if (t >= 0 && t < hitT) {
            hitT = t;
            victim = { entity: p, t };
          }
        }
        for (const m of this.mechs) {
          if (!m.alive || m.id === b.ownerMechId || this.sameTeam(b.ownerTeam, this.mechTeam(m))) continue;
          const t = columnHit(x0, y0, x1, y1, m.x, m.y - m.altitude, m.def.radius, m.def.height);
          if (t >= 0 && t < hitT) {
            hitT = t;
            victim = { entity: m, t };
          }
        }
        for (const t of this.targets) if (t.alive) consider(t, t.x, t.y, t.radius);
      }

      const hitVictim = victim as { entity: Damageable; t: number } | null;
      if (hitVictim) {
        const hx = x0 + (x1 - x0) * hitVictim.t;
        const hy = y0 + (y1 - y0) * hitVictim.t;
        const isMech = 'def' in hitVictim.entity;
        this.damage(hitVictim.entity, b.damage * (isMech ? b.mechMultiplier : 1), hx, hy, { pilotId: this.shooterPilot(b), weapon: b.weapon });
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
    const source = { pilotId: this.shooterPilot(b), weapon: b.weapon };
    for (const p of this.pilots) {
      if (!p.alive || p.mechId !== null || this.sameTeam(b.ownerTeam, p.team)) continue;
      const d = columnDistance(x, y, p.x, p.y - p.altitude, PILOT.height);
      if (d < r + p.radius) this.damage(p, b.damage * falloff(d), p.x, p.y, source);
    }
    for (const m of this.mechs) {
      if (!m.alive || m.id === b.ownerMechId || this.sameTeam(b.ownerTeam, this.mechTeam(m))) continue;
      const d = columnDistance(x, y, m.x, m.y - m.altitude, m.def.height);
      if (d < r + m.def.radius) this.damage(m, b.damage * b.mechMultiplier * falloff(Math.max(0, d - m.def.radius)), m.x, m.y, source);
    }
    for (const t of this.targets) {
      if (!t.alive) continue;
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < r + t.radius) this.damage(t, b.damage * falloff(d), t.x, t.y, source);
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

  private sameTeam(a: number, b: number): boolean {
    return a !== NO_TEAM && a === b;
  }

  /** The pilot credited for a projectile (none if it came from an empty mech). */
  private shooterPilot(b: Bullet): number | null {
    return this.pilots.some((p) => p.id === b.ownerId) ? b.ownerId : null;
  }

  private damage(entity: Damageable, amount: number, x: number, y: number, source: DamageSource): void {
    if (!entity.alive || amount <= 0) return;
    const isMech = 'def' in entity;
    const isPilot = !isMech && 'slot' in entity;
    if (isMech && this.isParkedInHangar(entity)) return;
    if (isPilot && (entity.spawnShield > 0 || this.isSafeInHangar(entity))) return;
    const dealt = Math.min(entity.hp, amount);
    entity.hp = Math.max(0, entity.hp - amount);
    if (isMech) entity.lastHitAgo = 0;
    if (isPilot) entity.lastHitAgo = 0;
    const attacker = source.pilotId;
    if (attacker !== null && (isMech || isPilot)) this.statsFor(attacker).damageDealt += dealt;
    this.events.push({ type: 'hit', targetId: entity.id, x, y, damage: amount, attackerId: attacker });
    if (entity.hp > 0) return;
    entity.alive = false;
    if (isMech) this.destroyMech(entity, source);
    else if (isPilot) this.killPilot(entity, source);
    else {
      entity.respawnTimer = TRAINING_TARGET.respawnSeconds;
      this.events.push({ type: 'destroyed', targetId: entity.id, x: entity.x, y: entity.y });
    }
  }

  private killPilot(pilot: Pilot, source: DamageSource): void {
    pilot.respawnTimer = PILOT.respawnSeconds;
    pilot.boarding = null;
    pilot.altitude = 0;
    const res = this.mechs.find((m) => m.reservedBy === pilot.id);
    if (res) res.reservedBy = null;
    this.statsFor(pilot.id).deaths++;
    const killer = source.pilotId !== null && source.pilotId !== pilot.id ? source.pilotId : null;
    if (killer !== null) this.statsFor(killer).kills++;
    this.events.push({ type: 'destroyed', targetId: pilot.id, x: pilot.x, y: pilot.y });
    this.events.push({ type: 'killed', victimId: pilot.id, killerId: killer, weapon: source.weapon, x: pilot.x, y: pilot.y });
  }

  /** A destroyed mech explodes and throws its pilot out, hurt. That mech type is on cooldown for its hangar. */
  private destroyMech(mech: Mech, source: DamageSource): void {
    const pilot = this.pilots.find((p) => p.id === mech.pilotId);
    if (pilot) {
      pilot.mechId = null;
      const spot = this.freeSpotAround(mech.x, mech.y, mech.def.radius + pilot.radius + 6, pilot.radius, this.rng.float(0, Math.PI * 2));
      pilot.x = spot.x;
      pilot.y = spot.y;
      pilot.hp = Math.min(pilot.hp, EJECT_HP);
    }
    for (const p of this.pilots) if (p.boarding?.mechId === mech.id) p.boarding = null;
    // Only a mech with someone inside counts (no farming points off empty mechs).
    const killer = pilot && source.pilotId !== null && source.pilotId !== pilot.id ? source.pilotId : null;
    if (killer !== null) this.statsFor(killer).mechsDestroyed++;
    mech.pilotId = null;
    mech.reservedBy = null;
    mech.salvos = [];
    mech.boosting = false;
    this.cooldowns.set(mech.id, MECH_COOLDOWN_SECONDS);
    this.events.push({ type: 'mechDestroyed', mechId: mech.id, x: mech.x, y: mech.y, pilotId: pilot?.id ?? null, killerId: killer, weapon: source.weapon });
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
        fuel: mech.def.jetpack?.fuel ?? mech.def.thrusters?.fuel ?? 0,
        fuelRegenWait: 0,
        boosting: false,
        secondaryAmmo: mech.def.secondary?.ammo?.max ?? 0,
        ammoRegenWait: 0,
        lastHitAgo: 99,
        repairing: false,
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

/**
 * In the three-quarter view a standing figure is drawn above (north of) its feet, and players aim
 * at what they see. So a pilot or mech can be hit anywhere on its body: the hit area is a column
 * of circles from the feet (cx, cy) up to the top of the body. Returns the earliest hit along the
 * segment (0..1), or -1.
 */
function columnHit(x0: number, y0: number, x1: number, y1: number, cx: number, cy: number, r: number, height: number): number {
  const reach = Math.max(0, height - r);
  // Quick reject: the segment's box must touch the column's box.
  if (Math.max(x0, x1) < cx - r || Math.min(x0, x1) > cx + r || Math.max(y0, y1) < cy - reach - r || Math.min(y0, y1) > cy + r) return -1;
  const step = Math.max(3, r * 0.9);
  let best = -1;
  for (let h = 0; ; h += step) {
    const up = Math.min(h, reach);
    const t = segmentCircleHit(x0, y0, x1, y1, cx, cy - up, r);
    if (t >= 0 && (best < 0 || t < best)) best = t;
    if (up >= reach) break;
  }
  return best;
}

/** Distance from a point to a body's column (feet at (cx, cy), reaching up by height). */
function columnDistance(px: number, py: number, cx: number, cy: number, height: number): number {
  const top = cy - height * 0.85;
  const ny = py < top ? top : py > cy ? cy : py;
  return Math.hypot(px - cx, py - ny);
}
