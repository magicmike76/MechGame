import { PILOT } from '../constants.ts';
import { type MechClassId, MECH_ORDER } from '../mechs/defs.ts';
import { PropKind, Terrain, mapPixelHeight, mapPixelWidth, terrainAtPoint } from '../map/types.ts';
import { traceProps } from '../physics.ts';
import { Rng } from '../rng.ts';
import { SPECIAL_WEAPONS } from '../pickups/defs.ts';
import { BUILD_MENU, type BuildKind, CORE_MENU, CORE_UPGRADES, SIEGE, STRUCTURE_MAX_LEVEL, STRUCTURES, upgradeCost } from '../base/defs.ts';
import { type PlayerInput, NO_INPUT, type BuildSpot, type Mech, type Pickup, type Pilot, type Structure } from '../sim/types.ts';
import { NO_TEAM, type World } from '../sim/world.ts';
import { type Mover, type Point, mechMover, navGridFor, pilotMover } from './nav.ts';

/** Pilots on foot score nothing, so bots only shoot one this close (in the way)... */
const PILOT_IN_THE_WAY = 150;
/** ...or this close to the edge of an empty mech (about to climb in). */
const PILOT_NEAR_MECH = 70;

/**
 * A computer opponent. Each tick it picks a behaviour (state) and turns it into PlayerInput,
 * exactly like a human player, so it plays by the same rules.
 *
 * On foot:  getMech → run to a mech (own hangar first) and climb in
 *           heal    → grab a nearby health pod when hurt
 *           goHome  → far from home with nothing to drive: double-tap home
 *           defend  → every mech on cooldown: guard the hangar, shoot enemy pilots who get close
 * In a mech: fight  → enemy in sight: keep a good range, strafe, shoot, dodge
 *           hunt    → an enemy is known but out of sight or behind rocks: go after it
 *           retreat → badly hurt: head for a health pod or the home hangar
 *           repair  → on the home pad: wait until repaired (fights back if attacked)
 *           roam    → nobody around: pick up pods, wander toward the action
 * Either:    pickup  → detour to a nearby weapon crate, upgrade core or piece of gear
 * Capture the Flag (in a mech): carryFlag → bring the enemy flag home
 *           returnFlag → touch our dropped flag to send it home
 *           chaseCarrier → hunt down whoever has our flag
 *           attackFlag / escort → go for the enemy flag, or guard the teammate carrying it
 *           defendFlag → stay near our flag and fight off attackers
 * Base Defense (in a mech): attackBase → push on the enemy core, shooting turrets on the way
 *           defendBase → stay near our core, fight attackers and raiding wildlife
 *           (on foot) build → spend credits at our build spots and core terminal
 * Bots are given a role (attack or defend) by the game.
 *
 * Routes come from the navigation grid (A*), so bots walk around groves, outcrops and lakes
 * instead of bumping into them. Difficulty sets aim, reactions and tactics.
 */
export type BotDifficulty = 'easy' | 'normal' | 'hard';
export const BOT_DIFFICULTIES: readonly BotDifficulty[] = ['easy', 'normal', 'hard'];

export type BotState =
  | 'getMech'
  | 'heal'
  | 'goHome'
  | 'defend'
  | 'fight'
  | 'hunt'
  | 'retreat'
  | 'repair'
  | 'roam'
  | 'pickup'
  | 'carryFlag'
  | 'returnFlag'
  | 'chaseCarrier'
  | 'attackFlag'
  | 'escort'
  | 'defendFlag'
  | 'build'
  | 'attackBase'
  | 'defendBase';

export interface BotOptions {
  /** Aim wobble in radians (bigger = worse shot). */
  aimError: number;
  /** How far away (px) it notices enemies. */
  sight: number;
  /** How far away (px) it goes looking for enemies it can't see yet. */
  huntRange: number;
  /** Seconds before it starts shooting at a newly spotted enemy. */
  reaction: number;
  /** Seconds of shooting, then seconds of pause (bots don't hold the trigger forever). */
  burst: number;
  pause: number;
  /** How much it aims ahead of a moving target (0 = not at all, 1 = perfectly). */
  lead: number;
  /** Health fraction at which a mech pulls back to heal. */
  retreatAt: number;
  /** Chance per moment to use the secondary weapon when it's in range. */
  secondaryChance: number;
  /** Jinks and fires its jetpack/thrusters when it's being hit. */
  dodges: boolean;
}

export const BOT_DIFFICULTY: Record<BotDifficulty, BotOptions> = {
  easy: { aimError: 0.24, sight: 650, huntRange: 900, reaction: 1.3, burst: 1.3, pause: 1, lead: 0, retreatAt: 0.25, secondaryChance: 0.4, dodges: false },
  normal: { aimError: 0.14, sight: 760, huntRange: 1500, reaction: 0.8, burst: 1.6, pause: 0.7, lead: 0.5, retreatAt: 0.35, secondaryChance: 0.6, dodges: false },
  hard: { aimError: 0.07, sight: 860, huntRange: 2600, reaction: 0.45, burst: 2.2, pause: 0.4, lead: 1, retreatAt: 0.4, secondaryChance: 0.85, dodges: true },
};

/** Default: easy. */
export const BOT_DEFAULTS: BotOptions = BOT_DIFFICULTY.easy;

interface Enemy {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Height above the ground and body height: bots aim at the middle of what they see. */
  altitude: number;
  height: number;
  isMech: boolean;
}

const PILOT_MOVER = pilotMover();
const MECH_MOVERS = new Map<MechClassId, Mover>();

export class BotBrain {
  private readonly rng: Rng;
  private opts: BotOptions;
  private preferred: MechClassId;
  private _state: BotState = 'getMech';
  /** Capture the Flag / Base Defense role. */
  ctfRole: 'attack' | 'defend' = 'attack';
  /** Capture the Flag / Base Defense: which flank (0 or 1) to take on the way in, so a team's attackers don't all meet the other team's head-on in the middle. */
  lane = 0;
  /** The mech that has already passed its flank point (reset with each new mech). */
  private laneDoneMech: number | null = null;
  private strafe = 1;
  private strafeTimer = 0;
  private wobble = 0;
  private roam: Point | null = null;
  private stuckCheck = { x: 0, y: 0, timer: 0 };
  private detour: { angle: number; timer: number } | null = null;
  private interactWait = 0;
  private targetId = 0;
  private sighting = 0;
  private burstTimer = 0;
  private firing = true;
  /** Use the mech's defence (G) this tick. */
  private pendingThrow = false;
  private dt = 1 / 60;
  // Route following.
  private path: Point[] | null = null;
  private pathGoal: Point = { x: 0, y: 0 };
  private pathAge = 0;
  private pathMover: Mover | null = null;

  readonly pilotId: number;

  constructor(pilotId: number, seed: number, opts: Partial<BotOptions> | BotDifficulty = {}) {
    this.pilotId = pilotId;
    this.rng = new Rng(seed);
    this.opts = typeof opts === 'string' ? { ...BOT_DIFFICULTY[opts] } : { ...BOT_DEFAULTS, ...opts };
    this.preferred = this.rng.pick(MECH_ORDER);
  }

  /** What the bot is doing right now (for tests, debugging and the HUD). */
  get state(): BotState {
    return this._state;
  }

  setDifficulty(difficulty: BotDifficulty): void {
    this.opts = { ...BOT_DIFFICULTY[difficulty] };
  }

  think(world: World, dt: number): PlayerInput {
    const me = world.pilotById(this.pilotId);
    if (!me || !me.alive || me.boarding) return NO_INPUT;
    this.dt = dt;
    this.interactWait = Math.max(0, this.interactWait - dt);
    this.pathAge += dt;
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
    const input = mech ? this.inMech(world, me, mech, dt) : this.onFoot(world, me, dt);
    if (this.pendingThrow) input.throw = true;
    this.pendingThrow = false;
    return input;
  }

  // ───────────────────────────── on foot ─────────────────────────────

  private onFoot(world: World, me: Pilot, dt: number): PlayerInput {
    const input: PlayerInput = { ...NO_INPUT };
    const want = this.pickMech(world, me);
    // Shoot enemy pilots that come close while running.
    const enemy = this.nearestEnemy(world, me, me.x, me.y, 320, false);
    if (enemy) {
      this.aimAt(input, me.x, me.y, enemy, 560);
      input.fire = this.firing;
    }

    // Far from home with nothing to drive nearby: jump home.
    const home = world.spawnPoint(me.hangar);
    const homeDist = Math.hypot(home.x - me.x, home.y - me.y);
    const mechNearby = want && Math.hypot(want.x - me.x, want.y - me.y) < 600;
    if (homeDist > 900 && !mechNearby && !enemy) {
      this._state = 'goHome';
      if (this.interactWait <= 0) {
        input.home = true;
        this.interactWait = 1;
      }
      return input;
    }

    // Capture the Flag: a pilot on foot can still send its own dropped flag home by touching it.
    const ownFlag = world.flagOf(me.team);
    if (ownFlag?.state === 'dropped' && Math.hypot(ownFlag.x - me.x, ownFlag.y - me.y) < 350) {
      this._state = 'returnFlag';
      this.go(world, input, me.x, me.y, ownFlag.x, ownFlag.y, PILOT_MOVER, dt, 0);
      this.hopOverSlowGround(world, me, input);
      return input;
    }
    const pod = me.hp < me.maxHp * 0.5 ? this.nearestPod(world, me.x, me.y, 500) : undefined;
    const job = !enemy && !pod ? this.buildJob(world, me) : null;
    if (job) {
      this._state = 'build';
      this.go(world, input, me.x, me.y, job.x, job.y, PILOT_MOVER, dt, 6);
      const at = world.buildTargetFor(me);
      const here = job.terminal ? at?.terminal : at?.spot?.id === job.spotId;
      if (here && this.interactWait <= 0) {
        input.build = job.key;
        this.interactWait = 0.4;
      }
      this.hopOverSlowGround(world, me, input);
      return input;
    }
    if (pod) {
      this._state = 'heal';
      this.go(world, input, me.x, me.y, pod.x, pod.y, PILOT_MOVER, dt, 0);
    } else if (want) {
      this._state = 'getMech';
      this.go(world, input, me.x, me.y, want.x, want.y, PILOT_MOVER, dt, want.def.radius + 4);
      if (!enemy) input.aimAngle = Math.atan2(want.y - me.y, want.x - me.x);
      if (world.boardableMech(me) === want && this.interactWait <= 0) {
        input.interact = true;
        this.interactWait = 0.5;
        return input;
      }
    } else {
      // Every mech is on cooldown: guard the hangar.
      this._state = 'defend';
      const hunt = this.nearestEnemy(world, me, me.x, me.y, 500, false);
      if (hunt) this.go(world, input, me.x, me.y, hunt.x, hunt.y, PILOT_MOVER, dt, 120);
      else {
        const h = world.pilotHome(me);
        this.go(world, input, me.x, me.y, h.x, h.y, PILOT_MOVER, dt, 40);
      }
    }
    this.hopOverSlowGround(world, me, input);
    return input;
  }

  /** On foot: use the jetpack to hop over water and mud (if there is fuel to spare). */
  private hopOverSlowGround(world: World, me: Pilot, input: PlayerInput): void {
    if (Math.hypot(input.moveX, input.moveY) < 0.1) return;
    const ahead = terrainAtPoint(world.map, me.x + input.moveX * 30, me.y + input.moveY * 30);
    const slow = ahead === Terrain.DeepWater || ahead === Terrain.ShallowWater || ahead === Terrain.Mud;
    input.jet = slow && (me.fuel > 0.6 || (me.altitude > 2 && me.fuel > 0.1));
  }

  /** The mech to go for: its own hangar first, its favourite type first. */
  private pickMech(world: World, me: Pilot): Mech | undefined {
    let best: Mech | undefined;
    let bestScore = Infinity;
    for (const m of world.mechs) {
      if (!m.alive || m.pilotId !== null || (m.reservedBy !== null && m.reservedBy !== me.id)) continue;
      const d = Math.hypot(m.x - me.x, m.y - me.y);
      const own = m.homeSlot === me.hangar;
      if (!own && d > 700) continue;
      // Sharing a hangar: leave a mech to a teammate on foot who is nearer to it.
      const mateNearer = m.reservedBy !== me.id && world.pilots.some((p) => p !== me && p.alive && p.mechId === null && p.team === me.team && Math.hypot(m.x - p.x, m.y - p.y) < d);
      const score = d + (own ? 0 : 400) + (m.classId === this.preferred ? 0 : 180) + (mateNearer ? 260 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best;
  }

  // ───────────────────────────── in a mech ─────────────────────────────

  private inMech(world: World, me: Pilot, mech: Mech, dt: number): PlayerInput {
    const input: PlayerInput = { ...NO_INPUT };
    const def = mech.def;
    let mover = MECH_MOVERS.get(def.id);
    if (!mover) {
      mover = mechMover(def);
      MECH_MOVERS.set(def.id, mover);
    }
    const hp = mech.hp / mech.maxHp;
    const enemy = this.nearestEnemy(world, me, mech.x, mech.y, this.opts.sight, true);
    const dist = enemy ? Math.hypot(enemy.x - mech.x, enemy.y - mech.y) : Infinity;
    const home = world.spawnPoint(me.hangar);
    const onPad = world.onHangarPad(me.hangar, mech.x, mech.y);
    const hunted = enemy ? null : this.nearestEnemy(world, me, mech.x, mech.y, this.opts.huntRange, true);
    this.useDefense(world, mech, enemy, dist, hp);

    if (world.flags.length > 0 && this.playCtf(world, me, mech, mover, input, enemy, dist, hp, dt)) return input;
    if (world.bases.length > 0 && !(enemy && dist < 450) && this.buildFromMech(world, me, mech, mover, input, dt)) return input;
    if (world.bases.length > 0 && this.playBase(world, me, mech, mover, input, enemy, dist, hp, dt)) return input;

    // ── choose a behaviour ──
    if (this._state === 'repair' && onPad && hp < 0.92 && !(enemy && dist < 260)) {
      // keep repairing
    } else if (hp < this.opts.retreatAt || (this._state === 'retreat' && hp < this.opts.retreatAt + 0.2)) {
      this._state = onPad ? 'repair' : 'retreat';
    } else if (enemy && !this.rockInTheWay(world, mech.x, mech.y, enemy.x, enemy.y)) {
      this._state = 'fight';
    } else if (this.nearestPickup(world, me, mech, mech.x, mech.y, enemy || hunted ? 260 : 650)) {
      this._state = 'pickup';
    } else if (enemy || hunted) {
      this._state = 'hunt';
    } else {
      this._state = 'roam';
    }

    // ── act on it ──
    switch (this._state) {
      case 'repair': {
        // Stand on the pad until repaired, shooting back at anyone who comes close.
        this.go(world, input, mech.x, mech.y, home.x, home.y + 20, mover, dt, 50);
        if (enemy) this.shoot(world, input, mech, enemy, dist);
        else this.lookAhead(input, mech);
        break;
      }
      case 'retreat': {
        // A pod if one is near, otherwise the home hangar (which repairs).
        const pod = this.nearestPod(world, mech.x, mech.y, 700);
        const goal = pod ?? { x: home.x, y: home.y + 20 };
        this.go(world, input, mech.x, mech.y, goal.x, goal.y, mover, dt, 0);
        if (def.thrusters) input.jet = mech.fuel > def.thrusters.fuel * 0.2;
        if (def.jetpack) input.jet = mech.fuel > def.jetpack.fuel * 0.3;
        if (enemy && dist < def.primary.range * 0.8) this.shoot(world, input, mech, enemy, dist);
        else this.lookAhead(input, mech);
        // Leave mines behind for whoever is chasing.
        if (mech.special?.id === 'mines' && enemy && dist < 320) input.fire2 = this.rng.chance(0.3);
        break;
      }
      case 'fight':
        this.fight(world, input, mech, mover, enemy!, dist, dt);
        break;
      case 'pickup': {
        const pickup = this.nearestPickup(world, me, mech, mech.x, mech.y, 700);
        if (pickup) this.go(world, input, mech.x, mech.y, pickup.x, pickup.y, mover, dt, 0);
        if (def.thrusters) input.jet = mech.fuel > def.thrusters.fuel * 0.8;
        this.lookAhead(input, mech);
        break;
      }
      case 'hunt': {
        const target = (enemy ?? hunted)!;
        this.go(world, input, mech.x, mech.y, target.x, target.y, mover, dt, 120);
        if (def.thrusters) input.jet = mech.fuel > def.thrusters.fuel * 0.6;
        this.lookAhead(input, mech);
        break;
      }
      case 'roam': {
        // Top up at a pod if a bit hurt, otherwise wander toward the middle of the map.
        const pod = hp < 0.8 ? this.nearestPod(world, mech.x, mech.y, 900) : undefined;
        if (pod) this.go(world, input, mech.x, mech.y, pod.x, pod.y, mover, dt, 0);
        else {
          if (!this.roam || Math.hypot(this.roam.x - mech.x, this.roam.y - mech.y) < 100) this.roam = this.randomRoamPoint(world);
          this.go(world, input, mech.x, mech.y, this.roam.x, this.roam.y, mover, dt, 0);
        }
        if (def.thrusters) input.jet = mech.fuel > def.thrusters.fuel * 0.8;
        this.lookAhead(input, mech);
        break;
      }
      default:
        break;
    }
    return input;
  }

  /** Capture the Flag decisions in a mech. Returns false to fall back to the normal behaviours (e.g. when badly hurt). */
  private playCtf(world: World, me: Pilot, mech: Mech, mover: Mover, input: PlayerInput, enemy: Enemy | null, dist: number, hp: number, dt: number): boolean {
    const def = mech.def;
    const own = world.flagOf(me.team);
    const theirs = world.flags.find((f) => f.team !== me.team);
    if (!own || !theirs) return false;
    const shootOnTheWay = () => {
      if (enemy && dist < def.primary.range * 0.9) this.shoot(world, input, mech, enemy, dist);
      else this.lookAhead(input, mech);
    };
    const thrust = (reserve: number) => {
      if (def.thrusters) input.jet = mech.fuel > def.thrusters.fuel * reserve;
    };
    const asEnemy = (m: Mech): Enemy => ({ id: m.id, x: m.x, y: m.y, vx: m.vx, vy: m.vy, altitude: m.altitude, height: m.def.height, isMech: true });

    if (world.flagCarriedBy(mech.id)) {
      // Run it home, shooting at anyone in the way.
      this._state = 'carryFlag';
      this.go(world, input, mech.x, mech.y, own.homeX, own.homeY, mover, dt, 0);
      thrust(0.2);
      shootOnTheWay();
      return true;
    }
    // Close to their flag, attackers push on unless nearly dead; otherwise the usual retreat.
    const nearTheirFlag = Math.hypot(theirs.x - mech.x, theirs.y - mech.y) < 450;
    if (hp < (this.ctfRole === 'attack' && nearTheirFlag ? 0.15 : this.opts.retreatAt)) return false;
    if (own.state === 'dropped' && Math.hypot(own.x - mech.x, own.y - mech.y) < 1600) {
      this._state = 'returnFlag';
      this.go(world, input, mech.x, mech.y, own.x, own.y, mover, dt, 0);
      thrust(0.3);
      shootOnTheWay();
      return true;
    }
    if (own.state === 'carried') {
      const carrier = world.mechById(own.carrierId);
      if (carrier) {
        this._state = 'chaseCarrier';
        const d = Math.hypot(carrier.x - mech.x, carrier.y - mech.y);
        if (d < def.primary.range * 0.8 && !this.rockInTheWay(world, mech.x, mech.y, carrier.x, carrier.y)) this.fight(world, input, mech, mover, asEnemy(carrier), d, dt);
        else {
          this.go(world, input, mech.x, mech.y, carrier.x, carrier.y, mover, dt, 0);
          thrust(0.3);
          shootOnTheWay();
        }
        return true;
      }
    }
    // Defenders join the attack while nobody threatens our flag (and hurry back when someone does).
    const attacking = this.ctfRole === 'attack' || (own.state === 'home' && this.nearestThreat(world, me, own.homeX, own.homeY) > 1400 && hp > 0.6);
    if (attacking) {
      const carrier = theirs.state === 'carried' ? world.mechById(theirs.carrierId) : undefined;
      if (carrier) {
        // A teammate has their flag: stay close and keep enemies off it.
        this._state = 'escort';
        if (enemy && dist < 420) this.fight(world, input, mech, mover, enemy, dist, dt);
        else {
          this.go(world, input, mech.x, mech.y, carrier.x, carrier.y, mover, dt, 90);
          shootOnTheWay();
        }
        return true;
      }
      this._state = 'attackFlag';
      // Only stop to duel someone right on top of us, and not when the flag is within reach.
      if (enemy && dist < 140 && !nearTheirFlag) {
        this.fight(world, input, mech, mover, enemy, dist, dt);
        return true;
      }
      const far = Math.hypot(theirs.x - mech.x, theirs.y - mech.y);
      const via = theirs.state === 'home' ? this.flankPoint(world, mech, theirs.x, theirs.y) : null;
      if (via) this.go(world, input, mech.x, mech.y, via.x, via.y, mover, dt, 120);
      else this.go(world, input, mech.x, mech.y, theirs.x, theirs.y, mover, dt, 0);
      thrust(far > 500 ? 0.5 : 0.2);
      shootOnTheWay();
      return true;
    }
    // Defender: fight anyone near our flag, otherwise stand guard by it.
    this._state = 'defendFlag';
    if (enemy && Math.hypot(enemy.x - own.homeX, enemy.y - own.homeY) < 750) {
      this.fight(world, input, mech, mover, enemy, dist, dt);
      return true;
    }
    this.go(world, input, mech.x, mech.y, own.homeX, own.homeY, mover, dt, 110);
    shootOnTheWay();
    return true;
  }

  /**
   * Base Defense: something to buy with the credits it has (near home). The first spots
   * get turrets, later ones a mix; then upgrades, then core upgrades. Null when it can't afford
   * anything worth walking over for.
   */
  private buildJob(world: World, me: Pilot): { x: number; y: number; key: number; spotId: number | null; terminal: boolean } | null {
    const base = world.baseOf(me.team);
    const core = base ? world.structureById(base.coreId) : undefined;
    if (!base || !core?.alive || me.credits < 100) return null;
    if (Math.hypot(core.x - me.x, core.y - me.y) > 700) return null;
    // By spot (see BUILD_SPOTS): turrets on the front corners and sides, traps across the front, then the back.
    const plan: BuildKind[] = ['mgTurret', 'rocketTurret', 'tesla', 'tarPit', 'mgTurret', 'flakTurret', 'rocketTurret', 'mgTurret', 'mines', 'empPlate'];
    // Nearest empty spot first (start from the side facing the enemy).
    const empty = base.spots.filter((s) => s.structureId === null);
    if (empty.length > 0) {
      const enemyCore = world.bases.find((b) => b.team !== me.team);
      const ref = enemyCore ? world.structureById(enemyCore.coreId) ?? core : core;
      empty.sort((a, b) => Math.hypot(a.x - ref.x, a.y - ref.y) - Math.hypot(b.x - ref.x, b.y - ref.y));
      const spot = empty[0];
      const kind = plan[base.spots.indexOf(spot) % plan.length];
      if (me.credits >= STRUCTURES[kind].cost) return { x: spot.x, y: spot.y, key: BUILD_MENU.indexOf(kind) + 1, spotId: spot.id, terminal: false };
      return null;
    }
    // Everything built: upgrade the weakest turret, then the core.
    let best: { spot: BuildSpot; st: Structure; cost: number } | null = null;
    for (const spot of base.spots) {
      const st = world.structureById(spot.structureId);
      if (!st || st.kind === 'core') continue;
      const cost = upgradeCost(st.kind, st.level);
      if (cost === null || me.credits < cost) continue;
      if (!best || st.level < best.st.level || (st.level === best.st.level && STRUCTURES[st.kind].turret && !STRUCTURES[best.st.kind].turret)) best = { spot, st, cost };
    }
    if (best) return { x: best.spot.x, y: best.spot.y, key: 1, spotId: best.spot.id, terminal: false };
    for (const [i, up] of CORE_MENU.entries()) {
      const level = up === 'armor' ? core.armor : core.shieldLevel;
      if (level < STRUCTURE_MAX_LEVEL && me.credits >= CORE_UPGRADES[up].cost[level]) return { x: base.terminalX, y: base.terminalY, key: i + 1, spotId: null, terminal: true };
    }
    return null;
  }

  /** Base Defense: nobody around and credits to spend: stop by a build spot on the way. */
  private buildFromMech(world: World, me: Pilot, mech: Mech, mover: Mover, input: PlayerInput, dt: number): boolean {
    if (me.credits < 150) return false;
    const job = this.buildJob(world, me);
    if (!job) return false;
    this._state = 'build';
    this.go(world, input, mech.x, mech.y, job.x, job.y, mover, dt, mech.def.radius + 10);
    this.lookAhead(input, mech);
    const at = world.buildTargetFor(me);
    const here = job.terminal ? at?.terminal : at?.spot?.id === job.spotId;
    if (here && this.interactWait <= 0) {
      input.build = job.key;
      this.interactWait = 0.4;
    }
    return true;
  }

  /** Base Defense decisions in a mech. Returns false to fall back to the normal behaviours (e.g. when badly hurt). */
  private playBase(world: World, me: Pilot, mech: Mech, mover: Mover, input: PlayerInput, enemy: Enemy | null, dist: number, hp: number, dt: number): boolean {
    const def = mech.def;
    const ownBase = world.baseOf(me.team);
    const theirBase = world.bases.find((b) => b.team !== me.team);
    const own = ownBase ? world.structureById(ownBase.coreId) : undefined;
    const theirs = theirBase ? world.structureById(theirBase.coreId) : undefined;
    if (!own?.alive || !theirs?.alive) return false;
    if (hp < this.opts.retreatAt) return false;
    const asTarget = (st: Structure, x = st.x, y = st.y): Enemy => ({ id: st.id, x, y, vx: 0, vy: 0, altitude: 0, height: st.height, isMech: true });
    const thrust = (reserve: number) => {
      if (def.thrusters) input.jet = mech.fuel > def.thrusters.fuel * reserve;
    };

    // Once the siege is on, everyone goes for the enemy core (unless ours is under attack right now).
    const ownUnderAttack = !!enemy && Math.hypot(enemy.x - own.x, enemy.y - own.y) < 500;
    if (this.ctfRole === 'defend' && (world.time < SIEGE.after || ownUnderAttack)) {
      this._state = 'defendBase';
      // Raiding wildlife at our base.
      let raider: Enemy | null = null;
      let rd = 650;
      for (const c of world.creatures) {
        if (!c.alive || c.state !== 'raid' || c.raidTeam !== me.team) continue;
        const d = Math.hypot(c.x - mech.x, c.y - mech.y);
        if (d < rd) {
          rd = d;
          raider = { id: c.id, x: c.x, y: c.y, vx: c.vx, vy: c.vy, altitude: 0, height: c.height, isMech: false };
        }
      }
      if (enemy && Math.hypot(enemy.x - own.x, enemy.y - own.y) < 800) {
        this.fight(world, input, mech, mover, enemy, dist, dt);
        return true;
      }
      if (raider) {
        this.fight(world, input, mech, mover, raider, rd, dt);
        return true;
      }
      // Stand guard between our core and theirs.
      const a = Math.atan2(theirs.y - own.y, theirs.x - own.x);
      this.go(world, input, mech.x, mech.y, own.x + Math.cos(a) * 200, own.y + Math.sin(a) * 200, mover, dt, 60);
      this.lookAhead(input, mech);
      return true;
    }

    // Attacker: fight mechs that get in the way, otherwise knock down their defences on the way to the core.
    this._state = 'attackBase';
    const nearTheirBase = Math.hypot(theirs.x - mech.x, theirs.y - mech.y) < 700;
    if (enemy && dist < (nearTheirBase ? 160 : 260)) {
      this.fight(world, input, mech, mover, enemy, dist, dt);
      return true;
    }
    const range = def.primary.range * 0.85;
    let target: Enemy | null = null;
    let td = Infinity;
    for (const st of world.structures) {
      if (!st.alive || st.team === me.team || st.maxHp <= 0) continue;
      for (const k of st.blocks) {
        const d = Math.hypot(k.x - mech.x, k.y - mech.y);
        // The core when it's in range, then turrets; walls only when right in front of us.
        const score = d * (st.kind === 'wall' ? 1.8 : st.kind === 'core' ? 0.6 : 1);
        if (d < range && score < td && !this.rockInTheWay(world, mech.x, mech.y, k.x, k.y)) {
          td = score;
          target = asTarget(st, k.x, k.y);
        }
      }
    }
    if (target) {
      const d = Math.hypot(target.x - mech.x, target.y - mech.y);
      this.fight(world, input, mech, mover, target, d, dt);
      return true;
    }
    const far = Math.hypot(theirs.x - mech.x, theirs.y - mech.y);
    const via = this.flankPoint(world, mech, theirs.x, theirs.y);
    if (via) this.go(world, input, mech.x, mech.y, via.x, via.y, mover, dt, 120);
    else this.go(world, input, mech.x, mech.y, theirs.x, theirs.y, mover, dt, range * 0.7);
    thrust(far > 600 ? 0.5 : 0.25);
    if (enemy && dist < def.primary.range * 0.9) this.shoot(world, input, mech, enemy, dist);
    else this.lookAhead(input, mech);
    return true;
  }

  /**
   * On the way to the enemy base or flag: a point out on our flank (towards a map corner that has no
   * base) to pass first, or null once it's passed or we're already close to the target.
   */
  private flankPoint(world: World, mech: Mech, tx: number, ty: number): Point | null {
    if (this.laneDoneMech === mech.id) return null;
    const used = new Set(world.pilots.map((p) => p.hangar));
    const corners: Point[] = [];
    for (let i = 0; i < world.map.spawns.length; i++) if (!used.has(i)) corners.push(world.spawnPoint(i));
    if (corners.length === 0) return null;
    const corner = corners[this.lane % corners.length];
    const cx = mapPixelWidth(world.map) / 2;
    const cy = mapPixelHeight(world.map) / 2;
    const via = { x: cx + (corner.x - cx) * 0.55, y: cy + (corner.y - cy) * 0.55 };
    const toTarget = Math.hypot(tx - mech.x, ty - mech.y);
    if (Math.hypot(via.x - mech.x, via.y - mech.y) < 260 || toTarget < Math.hypot(tx - via.x, ty - via.y)) {
      this.laneDoneMech = mech.id;
      return null;
    }
    return via;
  }

  /** Enemy in sight: hold a good range, circle, shoot, dodge. */
  private fight(world: World, input: PlayerInput, mech: Mech, mover: Mover, enemy: Enemy, dist: number, dt: number): void {
    const def = mech.def;
    const ideal = Math.min(def.primary.range * 0.55, 340);
    if (dist > ideal + 160) {
      // Too far: take a proper route in (around trees and water).
      this.go(world, input, mech.x, mech.y, enemy.x, enemy.y, mover, dt, ideal);
    } else {
      this.path = null;
      const toward = Math.atan2(enemy.y - mech.y, enemy.x - mech.x);
      const radial = dist > ideal + 50 ? 1 : dist < ideal - 50 ? -0.8 : 0;
      const side = 0.75 * this.strafe;
      let mx = Math.cos(toward) * radial + Math.cos(toward + Math.PI / 2) * side;
      let my = Math.sin(toward) * radial + Math.sin(toward + Math.PI / 2) * side;
      ({ mx, my } = this.unstick(mech.x, mech.y, mx, my, dt));
      input.moveX = mx;
      input.moveY = my;
    }
    // Thrusters to close a long gap; jetpack to hop around when hurt.
    if (def.thrusters) input.jet = dist > ideal + 220 && mech.fuel > def.thrusters.fuel * 0.3;
    if (def.jetpack) input.jet = mech.fuel > def.jetpack.fuel * 0.5 && (mech.hp < mech.maxHp * 0.5 || this.strafeTimer < 0.6);
    // Under fire: jink the other way and burn fuel to get out of the line of fire.
    if (this.opts.dodges && mech.lastHitAgo < 0.3) {
      if (this.strafeTimer > 0.5) this.strafe = -this.strafe;
      this.strafeTimer = Math.min(this.strafeTimer, 0.5);
      if ((def.jetpack || def.thrusters) && mech.fuel > 0.4) input.jet = true;
    }
    this.shoot(world, input, mech, enemy, dist);
  }

  private shoot(world: World, input: PlayerInput, mech: Mech, enemy: Enemy, dist: number): void {
    const def = mech.def;
    if (enemy.id !== this.targetId) {
      // A moment to react before opening fire on someone new.
      this.targetId = enemy.id;
      this.sighting = this.opts.reaction;
    }
    this.sighting -= this.dt;
    this.aimAt(input, mech.x, mech.y, enemy, def.primary.speed);
    if (this.sighting > 0 || !this.firing || this.rockInTheWay(world, mech.x, mech.y, enemy.x, enemy.y)) return;
    input.fire = dist < def.primary.range * 0.85;
    const sec = def.secondary;
    if (mech.special) {
      // Crate weapons: mines when an enemy is close behind or alongside, the rest when in range.
      const w = SPECIAL_WEAPONS[mech.special.id];
      const inRange = w.kind === 'mine' ? dist < 160 : dist < w.range * 0.9 && dist > w.splash + def.radius;
      input.fire2 = inRange && this.rng.chance(this.opts.secondaryChance);
    } else if (sec) {
      const close = sec.pellets > 1 ? dist < sec.range * 0.8 : dist < sec.range * 0.95;
      const hasAmmo = !sec.ammo || mech.secondaryAmmo > 0;
      input.fire2 = close && hasAmmo && this.rng.chance(this.opts.secondaryChance) && dist > (sec.splash > 0 ? sec.splash + def.radius : 0);
    }
  }

  /** Point the guns where it's walking. */
  private lookAhead(input: PlayerInput, mech: Mech): void {
    input.aimAngle = Math.hypot(input.moveX, input.moveY) > 0.1 ? Math.atan2(input.moveY, input.moveX) : mech.aim;
    input.aimDistance = 200;
  }

  // ───────────────────────────── movement ─────────────────────────────

  /**
   * Walks toward (tx, ty) along a planned route. The route is re-planned now and then, when the
   * goal moves, or when the bot gets stuck. Stops within stopAt px.
   */
  private go(world: World, input: PlayerInput, x: number, y: number, tx: number, ty: number, mover: Mover, dt: number, stopAt: number): void {
    const d = Math.hypot(tx - x, ty - y);
    if (d <= stopAt) {
      this.path = null;
      return;
    }
    const goalMoved = Math.hypot(tx - this.pathGoal.x, ty - this.pathGoal.y) > Math.max(48, d * 0.15);
    if (!this.path || this.pathMover !== mover || goalMoved || this.pathAge > 1.5) {
      this.path = navGridFor(world.map).findPath(x, y, tx, ty, mover);
      this.pathGoal = { x: tx, y: ty };
      this.pathMover = mover;
      this.pathAge = this.rng.float(0, 0.5); // stagger re-planning between bots
    }
    let wx = tx;
    let wy = ty;
    if (this.path && this.path.length > 0) {
      const reach = Math.max(14, mover.radius * 0.8);
      while (this.path.length > 1 && Math.hypot(this.path[0].x - x, this.path[0].y - y) < reach) this.path.shift();
      wx = this.path[0].x;
      wy = this.path[0].y;
    }
    const wd = Math.hypot(wx - x, wy - y);
    if (wd < 1) return;
    let mx = (wx - x) / wd;
    let my = (wy - y) / wd;
    ({ mx, my } = this.unstick(x, y, mx, my, dt));
    input.moveX = mx;
    input.moveY = my;
  }

  /** If the bot hasn't moved for a moment, it sidesteps for a second and plans a new route. */
  private unstick(x: number, y: number, mx: number, my: number, dt: number): { mx: number; my: number } {
    const wants = Math.hypot(mx, my) > 0.1;
    this.stuckCheck.timer -= dt;
    if (this.stuckCheck.timer <= 0) {
      const moved = Math.hypot(x - this.stuckCheck.x, y - this.stuckCheck.y);
      if (wants && moved < 10 && !this.detour) {
        const a = Math.atan2(my, mx) + (this.rng.chance(0.5) ? 1 : -1) * this.rng.float(1.2, 2);
        this.detour = { angle: a, timer: this.rng.float(0.5, 1.1) };
        this.path = null;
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

  // ───────────────────────────── helpers ─────────────────────────────

  /** Distance from (x, y) to the nearest enemy pilot or piloted mech, anywhere on the map. */
  private nearestThreat(world: World, me: Pilot, x: number, y: number): number {
    let best = Infinity;
    for (const p of world.pilots) {
      if (!p.alive || p.team === me.team) continue;
      const m = p.mechId !== null ? world.mechById(p.mechId) : null;
      best = Math.min(best, Math.hypot((m ?? p).x - x, (m ?? p).y - y));
    }
    return best;
  }

  private nearestEnemy(world: World, me: Pilot, x: number, y: number, range: number, includeMechs: boolean): Enemy | null {
    let best: Enemy | null = null;
    let bestD = range;
    for (const p of world.pilots) {
      if (!p.alive || p.mechId !== null || p.team === me.team || p.spawnShield > 0 || world.isSafeInHangar(p) || world.inSmoke(p.x, p.y)) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      // Pilots on foot are worth nothing: only shoot one that's in the way or about to climb into a mech.
      if (d < bestD && (d < PILOT_IN_THE_WAY || this.aboutToBoard(world, p))) {
        bestD = d;
        best = { id: p.id, x: p.x, y: p.y, vx: 0, vy: 0, altitude: p.altitude, height: PILOT.height, isMech: false };
      }
    }
    if (includeMechs) {
      for (const m of world.mechs) {
        if (!m.alive || m.pilotId === null) continue;
        const team = world.mechTeam(m);
        if (team === NO_TEAM || team === me.team || world.inSmoke(m.x, m.y)) continue;
        // Mechs are the bigger threat: prefer them a little.
        const d = Math.hypot(m.x - x, m.y - y) * 0.85;
        if (d < bestD) {
          bestD = d;
          best = { id: m.id, x: m.x, y: m.y, vx: m.vx, vy: m.vy, altitude: m.altitude, height: m.def.height, isMech: true };
        }
      }
    }
    // Wild creatures: shoot back at one that's coming for us, or that gets close.
    for (const c of world.creatures) {
      if (!c.alive) continue;
      const huntingMe = c.targetId === me.id || (me.mechId !== null && c.targetId === me.mechId);
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < Math.min(range, huntingMe ? 480 : 200) && d < bestD) {
        bestD = d;
        best = { id: c.id, x: c.x, y: c.y, vx: c.vx, vy: c.vy, altitude: 0, height: c.submerged ? c.radius : c.height, isMech: false };
      }
    }
    return best;
  }

  /** G: a force field when taking heavy fire close up; smoke to cover a retreat or a flag run. */
  private useDefense(world: World, mech: Mech, enemy: Enemy | null, dist: number, hp: number): void {
    if (!mech.defense || mech.defenseCharges <= 0 || mech.defenseCooldown > 0 || mech.lastHitAgo > 0.3 || !this.rng.chance(0.15)) return;
    if (mech.defense === 'shield') {
      if (mech.shieldTime <= 0 && enemy && dist < 450 && hp < 0.65) this.pendingThrow = true;
    } else {
      const carrying = world.flags.some((f) => f.carrierId === mech.id);
      if (this._state === 'retreat' || hp < 0.35 || carrying) this.pendingThrow = true;
    }
  }

  /** A pilot on foot who is climbing into a mech, or standing right by an empty one out in the field. */
  private aboutToBoard(world: World, p: Pilot): boolean {
    if (p.boarding) return true;
    for (const m of world.mechs) {
      if (!m.alive || m.pilotId !== null || world.isParkedInHangar(m)) continue;
      if (Math.hypot(m.x - p.x, m.y - p.y) < m.def.radius + PILOT_NEAR_MECH) return true;
    }
    return false;
  }

  /** Aims at the middle of the target's body, a little ahead if it's moving, with a human-like wobble. */
  private aimAt(input: PlayerInput, x: number, y: number, e: Enemy, shotSpeed: number): void {
    const d = Math.hypot(e.x - x, e.y - y);
    const t = Math.min(1.2, d / Math.max(100, shotSpeed)) * this.opts.lead;
    const ax = e.x + e.vx * t;
    // Where it will stand, and the height of the middle of its body there.
    const ay = e.y + e.vy * t;
    input.aimAngle = Math.atan2(ay - y, ax - x) + this.wobble;
    input.aimDistance = Math.hypot(ax - x, ay - y);
    input.aimHeight = e.altitude + e.height * 0.5;
  }

  private nearestPod(world: World, x: number, y: number, range: number): Point | undefined {
    let best: Point | undefined;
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

  /** The nearest pickup within range that this bot can use (gear on foot, crates and cores in a mech). */
  private nearestPickup(world: World, me: Pilot, mech: Mech, x: number, y: number, range: number): Pickup | undefined {
    let best: Pickup | undefined;
    let bestD = range;
    for (const p of world.pickups) {
      if (!p.active) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD && world.canTake(p, mech, me)) {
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

  private randomRoamPoint(world: World): Point {
    const w = mapPixelWidth(world.map);
    const h = mapPixelHeight(world.map);
    return { x: this.rng.float(w * 0.2, w * 0.8), y: this.rng.float(h * 0.2, h * 0.8) };
  }
}
