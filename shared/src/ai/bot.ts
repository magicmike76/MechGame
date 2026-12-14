import { type MechClassId, MECH_ORDER } from '../mechs/defs.ts';
import { PropKind, Terrain, mapPixelHeight, mapPixelWidth, terrainAtPoint } from '../map/types.ts';
import { traceProps } from '../physics.ts';
import { Rng } from '../rng.ts';
import { type PlayerInput, NO_INPUT, type Mech, type Pilot } from '../sim/types.ts';
import { NO_TEAM, type World } from '../sim/world.ts';

/**
 * A simple computer opponent (Phase 3 sparring partner). It walks to its hangar, climbs into a
 * mech, hunts the nearest enemy and fights: keeps a good range, strafes, leads its shots, uses
 * thrusters to close distance. Real pathfinding and team tactics arrive with the AI phase.
 *
 * It only produces PlayerInput, exactly like a human, so it plays by the same rules.
 */
export interface BotOptions {
  /** Aim wobble in radians (bigger = worse shot). */
  aimError: number;
  /** How far away (px) it notices enemies. */
  sight: number;
  /** Seconds before it starts shooting at a newly spotted enemy. */
  reaction: number;
  /** Seconds of shooting, then seconds of pause (bots don't hold the trigger forever). */
  burst: number;
  pause: number;
  /** Lead the target (aim where it's going)? */
  leads: boolean;
}

/** Easy-going defaults: shaky aim, slow to react, fires in bursts. */
export const BOT_DEFAULTS: BotOptions = { aimError: 0.24, sight: 720, reaction: 1.3, burst: 1.3, pause: 1, leads: false };

interface Enemy {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  isMech: boolean;
}

export class BotBrain {
  private readonly rng: Rng;
  private readonly opts: BotOptions;
  private preferred: MechClassId;
  private strafe = 1;
  private strafeTimer = 0;
  private wobble = 0;
  private roam: { x: number; y: number } | null = null;
  private stuckCheck = { x: 0, y: 0, timer: 0 };
  private detour: { angle: number; timer: number } | null = null;
  private interactWait = 0;
  private targetId = 0;
  private sighting = 0;
  private burstTimer = 0;
  private firing = true;

  readonly pilotId: number;

  constructor(pilotId: number, seed: number, opts: Partial<BotOptions> = {}) {
    this.pilotId = pilotId;
    this.rng = new Rng(seed);
    this.opts = { ...BOT_DEFAULTS, ...opts };
    this.preferred = this.rng.pick(MECH_ORDER);
  }

  think(world: World, dt: number): PlayerInput {
    const me = world.pilotById(this.pilotId);
    if (!me || !me.alive || me.boarding) return NO_INPUT;
    this.interactWait = Math.max(0, this.interactWait - dt);
    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafe = this.rng.chance(0.5) ? 1 : -1;
      this.strafeTimer = this.rng.float(1.2, 3);
    }
    this.wobble += (this.rng.float(-1, 1) * this.opts.aimError - this.wobble) * Math.min(1, dt * 4);
    this.burstTimer -= dt;
    if (this.burstTimer <= 0) {
      this.firing = !this.firing;
      this.burstTimer = (this.firing ? this.opts.burst : this.opts.pause) * this.rng.float(0.7, 1.3);
    }

    const mech = world.mechById(me.mechId);
    return mech ? this.fightInMech(world, me, mech, dt) : this.onFoot(world, me, dt);
  }

  // ───────────────────────────── on foot ─────────────────────────────

  private onFoot(world: World, me: Pilot, dt: number): PlayerInput {
    const input: PlayerInput = { ...NO_INPUT };
    const want = this.pickMech(world, me);
    // Shoot enemy pilots that come close while running.
    const enemy = this.nearestEnemy(world, me, me.x, me.y, 320, false);
    if (enemy) this.aimAt(input, me.x, me.y, enemy, 560, 0);
    input.fire = !!enemy && !enemy.isMech && this.firing;

    // Far from home with nothing to drive nearby: recall to the hangar.
    const home = world.spawnPoint(me.slot);
    const homeDist = Math.hypot(home.x - me.x, home.y - me.y);
    const mechNearby = want && Math.hypot(want.x - me.x, want.y - me.y) < 600;
    if (homeDist > 900 && !mechNearby) {
      if (this.interactWait <= 0 && !enemy) {
        input.home = true;
        this.interactWait = 1;
        return input;
      }
    }
    const pod = me.hp < me.maxHp * 0.5 ? this.nearestPod(world, me.x, me.y, 400) : undefined;
    if (pod) {
      this.steer(input, me.x, me.y, pod.x, pod.y, dt, 0);
      return input;
    }

    if (want) {
      this.steer(input, me.x, me.y, want.x, want.y, dt, want.def.radius + 4);
      this.hopOverSlowGround(world, me, input);
      if (!enemy) input.aimAngle = Math.atan2(want.y - me.y, want.x - me.x);
      if (world.boardableMech(me) === want && this.interactWait <= 0) {
        input.interact = true;
        this.interactWait = 0.5;
      }
      return input;
    }
    // Every mech is on cooldown: hold near home and fight on foot.
    const hunt = this.nearestEnemy(world, me, me.x, me.y, 500, false);
    if (hunt && !hunt.isMech) this.steer(input, me.x, me.y, hunt.x, hunt.y, dt, 120);
    else this.steer(input, me.x, me.y, home.x, home.y + 30, dt, 40);
    return input;
  }

  /** The mech to go for: its own hangar first, its favourite type first. */
  /** On foot: use the jetpack to hop over water and mud (if there is fuel to spare). */
  private hopOverSlowGround(world: World, me: Pilot, input: PlayerInput): void {
    const ahead = terrainAtPoint(world.map, me.x + input.moveX * 30, me.y + input.moveY * 30);
    const slow = ahead === Terrain.DeepWater || ahead === Terrain.ShallowWater || ahead === Terrain.Mud;
    input.jet = (slow && me.fuel > 0.6) || (me.altitude > 2 && me.fuel > 0.1 && slow);
  }

  private pickMech(world: World, me: Pilot): Mech | undefined {
    let best: Mech | undefined;
    let bestScore = Infinity;
    for (const m of world.mechs) {
      if (!m.alive || m.pilotId !== null || (m.reservedBy !== null && m.reservedBy !== me.id)) continue;
      const d = Math.hypot(m.x - me.x, m.y - me.y);
      const own = m.homeSlot === me.slot;
      if (!own && d > 700) continue;
      const score = d + (own ? 0 : 400) + (m.classId === this.preferred ? 0 : 180);
      if (score < bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best;
  }

  // ───────────────────────────── in a mech ─────────────────────────────

  private fightInMech(world: World, me: Pilot, mech: Mech, dt: number): PlayerInput {
    const input: PlayerInput = { ...NO_INPUT };
    const def = mech.def;
    const enemy = this.nearestEnemy(world, me, mech.x, mech.y, this.opts.sight, true);

    const pod = mech.hp < mech.maxHp * 0.45 ? this.nearestPod(world, mech.x, mech.y, 900) : undefined;
    if (!enemy || (pod && mech.hp < mech.maxHp * 0.3)) {
      if (pod) {
        this.steer(input, mech.x, mech.y, pod.x, pod.y, dt, 0);
        input.jet = !!def.thrusters && mech.fuel > def.thrusters.fuel * 0.3;
        if (enemy) {
          this.aimAt(input, mech.x, mech.y, enemy, def.primary.speed, 0);
          input.fire = this.firing && Math.hypot(enemy.x - mech.x, enemy.y - mech.y) < def.primary.range * 0.8;
        } else {
          input.aimAngle = Math.atan2(input.moveY, input.moveX) || mech.aim;
          input.aimDistance = 200;
        }
        return input;
      }
    }
    if (!enemy) {
      if (!this.roam || Math.hypot(this.roam.x - mech.x, this.roam.y - mech.y) < 80) this.roam = this.randomRoamPoint(world);
      this.steer(input, mech.x, mech.y, this.roam.x, this.roam.y, dt, 0);
      input.aimAngle = Math.atan2(input.moveY, input.moveX) || mech.aim;
      input.aimDistance = 200;
      input.jet = !!def.thrusters && mech.fuel > (def.thrusters.fuel * 0.7);
      return input;
    }
    this.roam = null;
    // A moment to react before opening fire on someone new.
    if (enemy.id !== this.targetId) {
      this.targetId = enemy.id;
      this.sighting = this.opts.reaction;
    }
    this.sighting -= dt;

    const dist = Math.hypot(enemy.x - mech.x, enemy.y - mech.y);
    const flamer = def.primary.kind === 'flame';
    const ideal = flamer ? def.primary.range * 0.6 : Math.min(def.primary.range * 0.55, 340);
    // Close in, back off, or circle the target.
    const toward = Math.atan2(enemy.y - mech.y, enemy.x - mech.x);
    const radial = dist > ideal + 50 ? 1 : dist < ideal - 50 ? -0.8 : 0;
    const side = 0.75 * this.strafe;
    let mx = Math.cos(toward) * radial + Math.cos(toward + Math.PI / 2) * side;
    let my = Math.sin(toward) * radial + Math.sin(toward + Math.PI / 2) * side;
    ({ mx, my } = this.unstick(mech.x, mech.y, mx, my, dt));
    input.moveX = mx;
    input.moveY = my;

    // Thrusters to close a long gap; jetpack when hurt or to hop around.
    if (def.thrusters) input.jet = dist > ideal + 220 && mech.fuel > def.thrusters.fuel * 0.3;
    if (def.jetpack) input.jet = mech.fuel > def.jetpack.fuel * 0.5 && (mech.hp < mech.maxHp * 0.5 || this.strafeTimer < 0.6);

    const shotSpeed = def.primary.speed;
    this.aimAt(input, mech.x, mech.y, enemy, shotSpeed, mech.altitude);
    const blockedByRock = this.rockInTheWay(world, mech.x, mech.y, enemy.x, enemy.y);
    if (!blockedByRock && this.sighting <= 0 && this.firing) {
      input.fire = dist < def.primary.range * 0.85;
      const sec = def.secondary;
      if (sec) {
        const close = sec.pellets > 1 ? dist < sec.range * 0.8 : dist < sec.range * 0.95;
        const hasAmmo = !sec.ammo || mech.secondaryAmmo > 0;
        input.fire2 = close && hasAmmo && this.rng.chance(0.5) && dist > (sec.splash > 0 ? sec.splash + def.radius : 0);
      }
    } else if (this.strafeTimer > 0.8) {
      this.strafeTimer = 0.8; // reposition sooner
    }
    return input;
  }

  // ───────────────────────────── helpers ─────────────────────────────

  private nearestEnemy(world: World, me: Pilot, x: number, y: number, range: number, includeMechs: boolean): Enemy | null {
    let best: Enemy | null = null;
    let bestD = range;
    for (const p of world.pilots) {
      if (!p.alive || p.mechId !== null || p.team === me.team || p.spawnShield > 0 || world.isSafeInHangar(p)) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) {
        bestD = d;
        best = { id: p.id, x: p.x, y: p.y, vx: 0, vy: 0, radius: p.radius, isMech: false };
      }
    }
    if (includeMechs) {
      for (const m of world.mechs) {
        if (!m.alive || m.pilotId === null) continue;
        const team = world.mechTeam(m);
        if (team === NO_TEAM || team === me.team) continue;
        // Mechs are the bigger threat: prefer them a little.
        const d = Math.hypot(m.x - x, m.y - y) * 0.85;
        if (d < bestD) {
          bestD = d;
          best = { id: m.id, x: m.x, y: m.y, vx: m.vx, vy: m.vy, radius: m.def.radius, isMech: true };
        }
      }
    }
    return best;
  }

  /** Aims with a little lead (where the target will be) and a human-like wobble. */
  private aimAt(input: PlayerInput, x: number, y: number, e: Enemy, shotSpeed: number, _altitude: number): void {
    const d = Math.hypot(e.x - x, e.y - y);
    const t = this.opts.leads ? Math.min(1.2, d / Math.max(100, shotSpeed)) : 0;
    const ax = e.x + e.vx * t;
    const ay = e.y + e.vy * t;
    input.aimAngle = Math.atan2(ay - y, ax - x) + this.wobble;
    input.aimDistance = Math.hypot(ax - x, ay - y);
  }

  private steer(input: PlayerInput, x: number, y: number, tx: number, ty: number, dt: number, stopAt: number): void {
    const d = Math.hypot(tx - x, ty - y);
    if (d <= stopAt) return;
    let mx = (tx - x) / d;
    let my = (ty - y) / d;
    ({ mx, my } = this.unstick(x, y, mx, my, dt));
    input.moveX = mx;
    input.moveY = my;
  }

  /** If the bot hasn't moved for a moment (stuck on rocks or trees), it sidesteps for a second. */
  private unstick(x: number, y: number, mx: number, my: number, dt: number): { mx: number; my: number } {
    const wants = Math.hypot(mx, my) > 0.1;
    this.stuckCheck.timer -= dt;
    if (this.stuckCheck.timer <= 0) {
      const moved = Math.hypot(x - this.stuckCheck.x, y - this.stuckCheck.y);
      if (wants && moved < 10 && !this.detour) {
        const a = Math.atan2(my, mx) + (this.rng.chance(0.5) ? 1 : -1) * this.rng.float(1.2, 2);
        this.detour = { angle: a, timer: this.rng.float(0.7, 1.4) };
      }
      this.stuckCheck = { x, y, timer: 0.7 };
    }
    if (this.detour) {
      this.detour.timer -= dt;
      const a = this.detour.angle;
      if (this.detour.timer <= 0) this.detour = null;
      return { mx: Math.cos(a), my: Math.sin(a) };
    }
    return { mx, my };
  }

  private nearestPod(world: World, x: number, y: number, range: number): { x: number; y: number } | undefined {
    let best: { x: number; y: number } | undefined;
    let bestD = range;
    for (const p of world.pods) {
      if (!p.active) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  private rockInTheWay(world: World, x0: number, y0: number, x1: number, y1: number): boolean {
    const hit = traceProps(world.map, x0, y0, x1, y1);
    return !!hit && hit.prop.kind === PropKind.Rock;
  }

  private randomRoamPoint(world: World): { x: number; y: number } {
    const w = mapPixelWidth(world.map);
    const h = mapPixelHeight(world.map);
    return { x: this.rng.float(w * 0.2, w * 0.8), y: this.rng.float(h * 0.2, h * 0.8) };
  }
}
