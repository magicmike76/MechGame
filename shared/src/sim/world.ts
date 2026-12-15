import { FLAG, HANGAR_REPAIR, ICE, HEALTH_POD, PILOT, PILOT_JETPACK, SIDEARM, TRAINING_TARGET } from '../constants.ts';
import { removeProp } from '../map/connectivity.ts';
import { BIG_HANGAR_PAD, BIOMES, HANGAR_PAD, enlargeHangarPad } from '../map/biomes.ts';
import {
  AIR_ALTITUDE,
  BASE_LAYOUT,
  BUILD_MENU,
  CORE_ARMOR_PER_LEVEL,
  CORE_MENU,
  CORE_SHIELD,
  CORE_UPGRADES,
  CREDITS,
  EMP_PLATE,
  BUILD_SPOTS,
  STRUCTURE_MAX_LEVEL,
  MINE_FIELD,
  RAIDS,
  STRUCTURE_HEIGHT,
  STRUCTURE_XP,
  STRUCTURES,
  type StructureKind,
  TAR_PIT,
  type TurretDef,
  WALL,
  levelScale,
  siegeScale,
  upgradeCost,
} from '../base/defs.ts';
import { type GameMap, type Prop, PropKind, TERRAIN_COUNT, Terrain, inBounds, mapPixelHeight, mapPixelWidth, propGap, terrainAtPoint, tileCenter, tileIndex } from '../map/types.ts';
import {
  BOARD_REACH,
  BOARDING_SECONDS,
  MECH_COOLDOWN_SECONDS,
  MECH_ORDER,
  MECHS,
  type MechClassId,
  TERRAIN_SPEED_MECH,
  type WeaponDef,
} from '../mechs/defs.ts';
import { circleHitsSolid, inBush, moveCircle, pilotSpeedFactor, segmentCircleHit, traceProps } from '../physics.ts';
import {
  DEFENSE,
  FORCE_FIELD,
  GEAR_IDS,
  type GearId,
  MINE,
  OVERDRIVE,
  PERK_CHOICES,
  PERK_IDS,
  PICKUPS,
  type PerkId,
  type PickupKind,
  type PickupItem,
  REPAIR_KIT,
  SMOKE,
  SPECIAL_WEAPON_IDS,
  SPECIAL_WEAPONS,
  type SpecialWeaponId,
  UPGRADE_IDS,
  UPGRADE_MAX,
  UPGRADES,
  type UpgradeId,
  XP,
  levelForXp,
} from '../pickups/defs.ts';
import { Rng } from '../rng.ts';
import { CREATURES, type CreatureDef, SPECIES_FOR, creatureXp, type Species, WILDLIFE, type WildlifeLevel } from '../wildlife/defs.ts';
import { type Mover, navGridFor } from '../ai/nav.ts';
import type { Base, BuildSpot, Bullet, Creature, Den, Flag, GameEvent, HealthPod, Mech, Pickup, Pilot, PilotStats, PlayerInput, Smoke, Structure, TrainingTarget } from './types.ts';
import { AIM_HEIGHT, bulletHeight } from './flight.ts';

type Surface = 'tree' | 'rock' | 'edge' | 'mech';
type Damageable = Pilot | Mech | TrainingTarget | Creature | Structure;

/** How hard buildings are to knock down: bullets barely chip them, blasts do extra. */
const CITY_DAMAGE = { buildingBullet: 0.2, buildingBlast: 1.5 };

/** A parked car blowing up: a blast that hurts everyone (it belongs to no team). */
const CAR_BLAST_BULLET: Bullet = {
  id: 0,
  ownerId: -1,
  ownerTeam: -1, // NO_TEAM
  weapon: 'Car explosion',
  ownerMechId: null,
  kind: 'shell',
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  life: 0,
  damage: 55,
  splash: 64,
  treeMultiplier: 1,
  mechMultiplier: 1,
  startHeight: 8,
  aimDistance: 1,
  endHeight: 8,
  traveled: 0,
  homing: false,
  emp: 0,
  fuse: 0,
};

/** Who caused some damage: the pilot (for kill credit) and the weapon (for the kill feed). */
interface DamageSource {
  pilotId: number | null;
  weapon: string;
}

/** Team id of things nobody owns (empty mechs, practice targets): anyone can hit them. */
export const NO_TEAM = -1;

/** Team of wild creatures' venom: hurts every pilot and mech. */
export const WILD_TEAM = -2;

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
  /** Smoke screen clouds. */
  readonly smokes: Smoke[] = [];
  readonly targets: TrainingTarget[] = [];
  readonly pods: HealthPod[] = [];
  readonly pickups: Pickup[] = [];
  /** Capture the Flag only: one flag per team. */
  readonly flags: Flag[] = [];
  /** Wildlife: dens and the creatures living in them. */
  readonly dens: Den[] = [];
  readonly creatures: Creature[] = [];
  /** Base Defense: one base per team, and every core, turret, trap and wall standing. */
  readonly bases: Base[] = [];
  readonly structures: Structure[] = [];
  /** Base Defense: seconds until the next wildlife raid, and how many creatures go. */
  raidTimer = 0;
  private raidSize = 0;
  private raids = 0;
  /** Kills, deaths etc. per pilot id. */
  readonly stats = new Map<number, PilotStats>();
  time = 0;

  private events: GameEvent[] = [];
  private nextId = 1;
  private readonly rng: Rng;
  /** Remaining health of damaged trees (undamaged trees aren't listed). */
  private readonly propHp = new Map<number, number>();
  /** Trees knocked down during the match (by prop id). */
  private readonly felled = new Set<number>();
  /** Hangars that are big (a team of 3 or 4). Set when the match is built, the same everywhere. */
  private readonly bigHangars = new Set<number>();
  /** Which edge of each hangar pad is its back (+1 = the bottom edge), by slot. Base Defense turns some around. */
  private readonly padBacks = new Map<number, number>();
  /** Seconds until a destroyed mech returns to its hangar bay, keyed by mech id. */
  private readonly cooldowns = new Map<number, number>();
  /** Planned routes of creatures, keyed by creature id. */
  private readonly creaturePaths = new Map<number, { pts: { x: number; y: number }[]; age: number; gx: number; gy: number }>();

  constructor(map: GameMap) {
    this.map = map;
    this.rng = new Rng(map.seed ^ 0x5bd1e995);
  }

  // ───────────────────────────── setup ─────────────────────────────

  /**
   * A pilot in a player slot (0..7). Pilots on a team share its hangar (`opts.hangar`, by default
   * the team's), and start and respawn side by side in front of it.
   */
  addPilot(slot: number, name: string, opts: { team?: number; bot?: boolean; hangar?: number } = {}): Pilot {
    const team = opts.team ?? slot;
    const hangar = opts.hangar ?? team;
    const spawn = this.homePoint(hangar);
    const pilot: Pilot = {
      id: this.nextId++,
      slot,
      team,
      hangar,
      name,
      bot: opts.bot ?? false,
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
      vx: 0,
      vy: 0,
      mechId: null,
      spawnShield: 0,
      altitude: 0,
      fuel: PILOT_JETPACK.fuel,
      fuelRegenWait: 0,
      jetting: false,
      lastHitAgo: 99,
      boarding: null,
      xp: 0,
      level: 1,
      perks: [],
      perkOffers: [],
      poisoned: 0,
      held: 0,
      credits: 0,
    };
    this.pilots.push(pilot);
    this.stats.set(pilot.id, emptyStats());
    for (const p of this.pilots) if (p.hangar === hangar) Object.assign(p, this.pilotHome(p));
    return pilot;
  }

  /** Where a pilot starts and respawns: in front of their hangar, side by side with teammates. */
  pilotHome(pilot: Pilot): { x: number; y: number } {
    const mates = this.pilots.filter((p) => p.hangar === pilot.hangar);
    const i = Math.max(0, mates.indexOf(pilot));
    const h = this.homePoint(pilot.hangar);
    // Every other one a step forward, so name tags don't overlap.
    return { x: h.x + (i - (mates.length - 1) / 2) * 34, y: h.y - this.padBack(pilot.hangar) * (i % 2) * 30 };
  }

  /**
   * Makes a hangar big (for a team of 3 or 4): a deeper pad with two of each mech in two rows.
   * Call before its roster is added and before the map is drawn.
   */
  setBigHangar(hangar: number): void {
    this.bigHangars.add(hangar);
    enlargeHangarPad(this.map, this.map.spawns[hangar % this.map.spawns.length]);
  }

  isBigHangar(hangar: number): boolean {
    return this.bigHangars.has(hangar);
  }

  /** Half the size of a hangar's pad, in tiles. */
  padHalf(hangar: number): { halfWidth: number; halfHeight: number } {
    return this.bigHangars.has(hangar) ? BIG_HANGAR_PAD : HANGAR_PAD;
  }

  /** Parks one of each of the five mechs in a hangar's bays (two of each in a big hangar). */
  addHangarRoster(hangar: number): Mech[] {
    const classes = this.bigHangars.has(hangar) ? [...MECH_ORDER, ...MECH_ORDER] : MECH_ORDER;
    return classes.map((classId, bay) => this.addMech(classId, hangar, bay));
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
      special: null,
      upgrades: { armor: 0, speed: 0, damage: 0, fuel: 0 },
      empTimer: 0,
      overdrive: false,
      repairKits: 0,
      defense: null,
      defenseCharges: 0,
      defenseCooldown: 0,
      shieldTime: 0,
      shieldHp: 0,
      frameBonus: 0,
    };
    this.mechs.push(mech);
    return mech;
  }

  /** Where a bay is: rows of five across the back half of the hangar pad (a big hangar has a second row further back). */
  bayPosition(slot: number, bay: number): { x: number; y: number } {
    const spawn = this.spawnPoint(slot);
    const ts = this.map.tileSize;
    const per = MECH_ORDER.length;
    const spacing = ((this.padHalf(slot).halfWidth * 2 + 1) * ts) / per;
    const col = bay % per;
    const row = Math.floor(bay / per);
    return { x: spawn.x + (col - (per - 1) / 2) * spacing, y: spawn.y + this.padBack(slot) * (row === 0 ? 2.5 : 7.3) * ts };
  }

  /** Which edge of a hangar pad is its back, where the bays are: -1 the top edge (usual), +1 the bottom. */
  padBack(slot: number): number {
    return this.padBacks.get(slot) ?? -1;
  }

  /** Where a pilot appears on its hangar pad: in front of the bays. */
  homePoint(slot: number): { x: number; y: number } {
    const spawn = this.spawnPoint(slot);
    return { x: spawn.x, y: spawn.y - this.padBack(slot) * 30 };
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
    const spot = this.openSpot(HEALTH_POD.radius + 4, HEALTH_POD.hangarClearance, (x, y) => this.pods.some((o) => o !== pod && o.active && Math.hypot(o.x - x, o.y - y) < 220));
    if (!spot) return false;
    pod.x = spot.x;
    pod.y = spot.y;
    pod.full = this.rng.chance(HEALTH_POD.fullChance);
    pod.active = true;
    return true;
  }

  /** A random dry, open spot away from the hangars (and not rejected by tooClose). */
  private openSpot(radius: number, hangarClearance: number, tooClose: (x: number, y: number) => boolean): { x: number; y: number } | null {
    const W = mapPixelWidth(this.map);
    const H = mapPixelHeight(this.map);
    for (let attempt = 0; attempt < 80; attempt++) {
      const x = this.rng.float(40, W - 40);
      const y = this.rng.float(40, H - 40);
      const t = terrainAtPoint(this.map, x, y);
      if (t === Terrain.DeepWater || t === Terrain.ShallowWater) continue;
      if (circleHitsSolid(this.map, x, y, radius)) continue;
      if (this.map.spawns.some((_, slot) => {
        const s = this.spawnPoint(slot);
        return Math.hypot(s.x - x, s.y - y) < hangarClearance;
      })) continue;
      if (tooClose(x, y)) continue;
      return { x, y };
    }
    return null;
  }

  /** Scatters weapon crates, upgrade cores and pilot gear around the map (count scales with map size). */
  addPickups(count = Math.round((PICKUPS.count * this.map.width * this.map.height) / (200 * 200))): void {
    const kinds: PickupKind[] = [];
    for (const kind of ['weapon', 'upgrade', 'gear'] as const) for (let i = 0; i < Math.round(count * PICKUPS.mix[kind]); i++) kinds.push(kind);
    for (const kind of kinds) {
      const pickup: Pickup = { id: this.nextId++, kind, item: 'railgun', x: 0, y: 0, active: false, respawnTimer: 0 };
      if (this.placePickup(pickup)) this.pickups.push(pickup);
    }
  }

  /** Places a pickup on an open spot with a new random item of its kind. */
  private placePickup(pickup: Pickup): boolean {
    const spot = this.openSpot(PICKUPS.radius + 4, PICKUPS.hangarClearance, (x, y) =>
      this.pickups.some((o) => o !== pickup && o.active && Math.hypot(o.x - x, o.y - y) < 260) || this.pods.some((o) => o.active && Math.hypot(o.x - x, o.y - y) < 60),
    );
    if (!spot) return false;
    pickup.x = spot.x;
    pickup.y = spot.y;
    pickup.item = this.rollItem(pickup.kind);
    pickup.active = true;
    return true;
  }

  private rollItem(kind: PickupKind): PickupItem {
    return this.rng.pick<PickupItem>(kind === 'weapon' ? SPECIAL_WEAPON_IDS : kind === 'upgrade' ? UPGRADE_IDS : GEAR_IDS);
  }

  /**
   * Capture the Flag: a flag stand for each team, in front of that team's base hangar
   * (toward the middle of the map).
   */
  addFlags(bases: readonly { team: number; slot: number }[]): void {
    const cx = mapPixelWidth(this.map) / 2;
    const cy = mapPixelHeight(this.map) / 2;
    const ts = this.map.tileSize;
    for (const { team, slot } of bases) {
      const s = this.spawnPoint(slot);
      const a = Math.atan2(cy - s.y, cx - s.x);
      let x = s.x + Math.cos(a) * FLAG.standTiles * ts;
      let y = s.y + Math.sin(a) * FLAG.standTiles * ts;
      if (circleHitsSolid(this.map, x, y, 10) || terrainAtPoint(this.map, x, y) === Terrain.DeepWater) ({ x, y } = this.freeSpotAround(x, y, 12, 10, a + Math.PI));
      this.flags.push({ team, homeX: x, homeY: y, x, y, state: 'home', carrierId: null, carrierPilotId: null, returnTimer: 0 });
    }
  }

  flagOf(team: number): Flag | undefined {
    return this.flags.find((f) => f.team === team);
  }

  /** The flag a mech is carrying, if any. */
  flagCarriedBy(mechId: number | null): Flag | undefined {
    return mechId === null ? undefined : this.flags.find((f) => f.carrierId === mechId);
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
    const pad = this.padHalf(slot);
    return Math.abs(x - spawn.x) <= (pad.halfWidth + 0.5) * ts && Math.abs(y - spawn.y) <= (pad.halfHeight + 0.5) * ts;
  }

  /** Inside a slot's home base (its hangar pad and a little around it), where repairs happen. */
  inHomeBase(slot: number, x: number, y: number): boolean {
    const r = this.homeBaseRect(slot);
    return x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
  }

  /** The home base area (where repairs happen), in pixels. */
  homeBaseRect(slot: number): { x0: number; y0: number; x1: number; y1: number } {
    const spawn = this.spawnPoint(slot);
    const ts = this.map.tileSize;
    const m = HANGAR_REPAIR.marginTiles;
    const pad = this.padHalf(slot);
    const hw = (pad.halfWidth + 0.5 + m) * ts;
    const hh = (pad.halfHeight + 0.5 + m) * ts;
    return { x0: spawn.x - hw, y0: spawn.y - hh, x1: spawn.x + hw, y1: spawn.y + hh };
  }

  /** A pilot on foot on their own hangar pad is safe (no spawn camping). */
  isSafeInHangar(pilot: Pilot): boolean {
    return pilot.mechId === null && this.onHangarPad(pilot.hangar, pilot.x, pilot.y);
  }

  statsFor(pilotId: number): PilotStats {
    let s = this.stats.get(pilotId);
    if (!s) {
      s = emptyStats();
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
    inputs = this.resolveAims(inputs);
    for (const pilot of this.pilots) this.updatePilot(pilot, inputs.get(pilot.id), dt);
    for (const mech of this.mechs) {
      if (!mech.alive) continue;
      const input = mech.pilotId !== null ? inputs.get(mech.pilotId) : undefined;
      this.updateMech(mech, input, dt);
    }
    this.updateBullets(dt);
    this.updateSmokes(dt);
    this.updateTargets(dt);
    this.updatePods(dt);
    this.updatePickups(dt);
    this.updateFlags(dt);
    this.updateCreatures(dt);
    if (this.bases.length > 0) this.updateBases(dt);
    this.updateCooldowns(dt);
  }

  /**
   * Players aim at a point on the screen. In the three-quarter view that point is drawn over a
   * whole line of ground spots at different heights, so it is turned into a real target here: the
   * body drawn under the cursor (its ground spot, at the height the cursor points to on it), or
   * else the ground at chest height. Aiming at the body's own ground spot keeps a fight fair from
   * every side: a hovering mech is drawn higher on the screen, and treating it as a spot further
   * up the map made it closer to shooters above it and further from those below.
   */
  private resolveAims(inputs: ReadonlyMap<number, PlayerInput>): ReadonlyMap<number, PlayerInput> {
    let out: Map<number, PlayerInput> | null = null;
    for (const [id, input] of inputs) {
      if (input.aimHeight !== undefined || !(input.fire || input.fire2)) continue;
      const pilot = this.pilotById(id);
      if (!pilot?.alive) continue;
      const from = this.mechById(pilot.mechId) ?? pilot;
      const aim = this.aimOnScreen(pilot.team, from.x, from.y, input.aimAngle, input.aimDistance);
      out ??= new Map(inputs);
      out.set(id, { ...input, ...aim });
    }
    return out ?? inputs;
  }

  /** The target under a cursor aimed from (ox, oy) by angle and distance (see resolveAims). */
  aimOnScreen(team: number, ox: number, oy: number, angle: number, distance: number): { aimAngle: number; aimDistance: number; aimHeight: number } {
    const cx = ox + Math.cos(angle) * distance;
    const groundY = oy + Math.sin(angle) * distance;
    const sy = groundY - AIM_HEIGHT;
    let best: { y: number; height: number } | null = null;
    const check = (x: number, y: number, alt: number, r: number, height: number) => {
      if (Math.abs(cx - x) > r + 3) return;
      const feet = y - alt;
      if (sy > feet + r || sy < feet - height - 3) return;
      // Bodies further down the screen are drawn in front.
      if (best && y <= best.y) return;
      best = { y, height: alt + Math.max(2, Math.min(height - 2, feet - sy)) };
    };
    for (const p of this.pilots) if (p.alive && p.mechId === null && !this.sameTeam(team, p.team)) check(p.x, p.y, p.altitude, p.radius, PILOT.height);
    for (const m of this.mechs) {
      if (!m.alive || this.sameTeam(team, this.mechTeam(m))) continue;
      // In Base Defense shots fly past the empty mechs parked in front of a hangar.
      if (this.bases.length > 0 && this.isParkedInHangar(m)) continue;
      check(m.x, m.y, m.altitude, m.def.radius, m.def.height);
    }
    for (const c of this.creatures) if (c.alive) check(c.x, c.y, 0, c.radius, c.submerged ? c.radius : c.height);
    for (const st of this.structures) {
      if (!st.alive || st.maxHp <= 0 || this.sameTeam(team, st.team)) continue;
      for (const k of st.blocks) check(k.x, k.y, 0, st.radius, st.height);
    }
    const hit = best as { y: number; height: number } | null;
    if (!hit || Math.abs(hit.y - oy) + Math.abs(cx - ox) < 4) return { aimAngle: angle, aimDistance: distance, aimHeight: AIM_HEIGHT };
    return { aimAngle: Math.atan2(hit.y - oy, cx - ox), aimDistance: Math.hypot(cx - ox, hit.y - oy), aimHeight: hit.height };
  }

  /** Returns and clears the events that happened since the last call (for sounds/effects). */
  drainEvents(): GameEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  private updatePilot(pilot: Pilot, input: PlayerInput | undefined, dt: number): void {
    if (input?.perk) this.choosePerk(pilot, input.perk - 1);
    if (!pilot.alive) {
      pilot.respawnTimer -= dt;
      if (pilot.respawnTimer <= 0) {
        const spawn = this.pilotHome(pilot);
        Object.assign(pilot, { x: spawn.x, y: spawn.y, hp: pilot.maxHp, alive: true, spawnShield: SPAWN_SHIELD_SECONDS, altitude: 0, fuel: PILOT_JETPACK.fuel, jetting: false });
        this.events.push({ type: 'respawn', targetId: pilot.id });
      }
      return;
    }

    pilot.spawnShield = Math.max(0, pilot.spawnShield - dt);
    pilot.lastHitAgo += dt;
    pilot.poisoned = Math.max(0, pilot.poisoned - dt);
    pilot.held = Math.max(0, pilot.held - dt);

    // Inside a mech: the pilot rides along; the mech handles the input.
    const mech = this.mechById(pilot.mechId);
    if (mech) {
      pilot.x = mech.x;
      pilot.y = mech.y;
      pilot.moving = false;
      pilot.vx = 0;
      pilot.vy = 0;
      if (input?.interact && mech.altitude <= 2) this.exitMech(pilot, mech);
      else if (input?.build) this.useBuildKey(pilot, input.build);
      return;
    }

    // Climbing in.
    if (pilot.boarding) {
      const target = this.mechById(pilot.boarding.mechId);
      pilot.boarding.remaining -= dt;
      pilot.moving = false;
      pilot.vx = 0;
      pilot.vy = 0;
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
        this.fitFrame(target);
        this.events.push({ type: 'boarded', pilotId: pilot.id, mechId: target.id });
      }
      return;
    }

    pilot.fireCooldown = Math.max(0, pilot.fireCooldown - dt);
    // Your home base always heals you.
    if (this.inHomeBase(pilot.hangar, pilot.x, pilot.y)) {
      pilot.hp = Math.min(pilot.maxHp, pilot.hp + pilot.maxHp * HANGAR_REPAIR.pilotPerSecond * (this.hasPerk(pilot, 'mechanic') ? 2 : 1) * dt);
    }
    this.updateRecall(pilot, input);
    this.updatePilotJetpack(pilot, input, dt);
    if (!input) {
      pilot.moving = false;
      pilot.vx = 0;
      pilot.vy = 0;
      return;
    }

    if (input.build) this.useBuildKey(pilot, input.build);

    if (input.interact && pilot.altitude <= 2) {
      const mech = this.boardableMech(pilot);
      if (mech) {
        pilot.boarding = { mechId: mech.id, remaining: BOARDING_SECONDS * (this.hasPerk(pilot, 'quickEntry') ? 0.5 : 1) };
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
    // In an alligator's jaws: no moving.
    if (pilot.held > 0) {
      mx = 0;
      my = 0;
    }
    pilot.angle = input.aimAngle;
    // Flying over the ground ignores mud, water and bushes.
    const poison = pilot.poisoned > 0 ? (CREATURES.scorpion.poison?.slow ?? 1) : 1;
    const ground = pilot.altitude > 4 ? 1.1 : pilotSpeedFactor(this.map, pilot.x, pilot.y) * this.tarSlow(pilot.x, pilot.y, pilot.team);
    const speed = PILOT.speed * poison * ground;
    // On ice your feet slip: you keep sliding and only slowly change course or stop.
    const icy = pilot.altitude <= 4 && terrainAtPoint(this.map, pilot.x, pilot.y) === Terrain.Ice;
    const k = icy ? Math.min(1, ICE.pilotGrip * dt) : 1;
    pilot.vx += (mx * speed - pilot.vx) * k;
    pilot.vy += (my * speed - pilot.vy) * k;
    pilot.moving = Math.hypot(pilot.vx, pilot.vy) > 3;
    if (pilot.moving) {
      const p = moveCircle(this.map, pilot.x, pilot.y, pilot.radius, pilot.vx * dt, pilot.vy * dt);
      // Bumping into something stops the slide.
      if (dt > 0) {
        pilot.vx = (p.x - pilot.x) / dt;
        pilot.vy = (p.y - pilot.y) / dt;
      }
      pilot.x = p.x;
      pilot.y = p.y;
    } else {
      pilot.vx = 0;
      pilot.vy = 0;
    }
    if (this.structures.length > 0) this.pushOutOfStructures(pilot, pilot.radius, pilot.team, pilot.altitude);
    this.pushOutOfMechs(pilot);

    if (input.fire && pilot.fireCooldown <= 0) {
      const gun = SIDEARM;
      pilot.fireCooldown = gun.fireInterval;
      const angle = pilot.angle + this.rng.float(-gun.spread, gun.spread);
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
        speed: gun.bulletSpeed,
        range: gun.range,
        damage: gun.damage,
        splash: 0,
        treeMultiplier: 1,
        mechMultiplier: gun.mechDamageScale,
        startHeight: PILOT.gunHeight,
        aimDistance: input.aimDistance,
        endHeight: input.aimHeight,
      });
      this.events.push({ type: 'shot', ownerId: pilot.id, x, y, angle, kind: 'bullet', height: PILOT.gunHeight });
    }
  }

  // ───────────────────────────── pickups, XP & perks ─────────────────────────────

  hasPerk(pilot: Pilot | undefined, perk: PerkId): boolean {
    return !!pilot && pilot.perks.includes(perk);
  }

  /** XP for a pilot; each new level offers a choice of perks (bots choose straight away). */
  gainXp(pilotId: number | null, amount: number): void {
    const pilot = this.pilotById(pilotId);
    if (!pilot || amount <= 0) return;
    pilot.xp += amount;
    const level = levelForXp(pilot.xp);
    while (pilot.level < level) {
      pilot.level++;
      const taken = new Set<PerkId>([...pilot.perks, ...pilot.perkOffers.flat()]);
      const pool = PERK_IDS.filter((p) => !taken.has(p));
      const offer: PerkId[] = [];
      while (offer.length < PERK_CHOICES && pool.length > 0) offer.push(pool.splice(this.rng.int(0, pool.length - 1), 1)[0]);
      if (offer.length > 0) pilot.perkOffers.push(offer);
      this.events.push({ type: 'levelUp', pilotId: pilot.id, level: pilot.level });
      if (pilot.bot && offer.length > 0) this.choosePerk(pilot, this.rng.int(0, offer.length - 1));
    }
  }

  /** Takes perk number `index` from the oldest waiting offer. */
  choosePerk(pilot: Pilot, index: number): void {
    const offer = pilot.perkOffers[0];
    if (!offer || index < 0 || index >= offer.length) return;
    pilot.perkOffers.shift();
    const perk = offer[index];
    pilot.perks.push(perk);
    if (perk === 'heavyFrame') {
      const mech = this.mechById(pilot.mechId);
      if (mech) this.fitFrame(mech);
    }
    this.events.push({ type: 'perkChosen', pilotId: pilot.id, perk });
  }

  // ───────────────────────────── capture the flag ─────────────────────────────

  private updateFlags(dt: number): void {
    for (const flag of this.flags) {
      if (flag.state === 'carried') {
        const carrier = this.mechById(flag.carrierId);
        if (!carrier || !carrier.alive || carrier.pilotId === null) {
          // Carrier destroyed, or its pilot climbed out: the flag falls where it was.
          this.dropFlag(flag);
          continue;
        }
        flag.x = carrier.x;
        flag.y = carrier.y;
        // Capture: reach your own flag while it's at home.
        const team = this.mechTeam(carrier);
        const own = this.flagOf(team);
        if (own && own.state === 'home' && Math.hypot(carrier.x - own.homeX, carrier.y - own.homeY) < carrier.def.radius + FLAG.touch) {
          const pilotId = carrier.pilotId;
          this.statsFor(pilotId).captures++;
          this.gainXp(pilotId, XP.flagCaptured);
          this.events.push({ type: 'flagCaptured', team: flag.team, pilotId, x: own.homeX, y: own.homeY });
          this.sendFlagHome(flag);
        }
        continue;
      }
      if (flag.state === 'dropped') {
        flag.returnTimer -= dt;
        if (flag.returnTimer <= 0) {
          this.events.push({ type: 'flagReturned', team: flag.team, pilotId: null, x: flag.x, y: flag.y });
          this.sendFlagHome(flag);
          continue;
        }
        // A teammate (on foot or in a mech) touching it sends it home.
        const returner = this.pilots.find((p) => {
          if (!p.alive || p.team !== flag.team) return false;
          const m = this.mechById(p.mechId);
          if (m) return m.altitude < FLAG.maxAltitude && Math.hypot(m.x - flag.x, m.y - flag.y) < m.def.radius + FLAG.touch;
          return p.altitude < FLAG.maxAltitude && Math.hypot(p.x - flag.x, p.y - flag.y) < p.radius + FLAG.touch;
        });
        if (returner) {
          this.statsFor(returner.id).flagReturns++;
          this.gainXp(returner.id, XP.flagReturned);
          this.events.push({ type: 'flagReturned', team: flag.team, pilotId: returner.id, x: flag.x, y: flag.y });
          this.sendFlagHome(flag);
          continue;
        }
      }
      // At home or dropped: an enemy mech touching it picks it up (pilots on foot can't carry flags).
      for (const m of this.mechs) {
        if (!m.alive || m.pilotId === null || m.altitude >= FLAG.maxAltitude) continue;
        const team = this.mechTeam(m);
        if (team === NO_TEAM || team === flag.team || this.flagCarriedBy(m.id)) continue;
        if (Math.hypot(m.x - flag.x, m.y - flag.y) >= m.def.radius + FLAG.touch) continue;
        flag.state = 'carried';
        flag.carrierId = m.id;
        flag.carrierPilotId = m.pilotId;
        this.gainXp(m.pilotId, XP.flagTaken);
        this.events.push({ type: 'flagTaken', team: flag.team, pilotId: m.pilotId, x: flag.x, y: flag.y });
        break;
      }
    }
  }

  private dropFlag(flag: Flag): void {
    const pilotId = flag.carrierPilotId;
    flag.state = 'dropped';
    flag.carrierId = null;
    flag.carrierPilotId = null;
    flag.returnTimer = FLAG.returnSeconds;
    this.events.push({ type: 'flagDropped', team: flag.team, pilotId, x: flag.x, y: flag.y });
  }

  private sendFlagHome(flag: Flag): void {
    Object.assign(flag, { state: 'home', x: flag.homeX, y: flag.homeY, carrierId: null, carrierPilotId: null, returnTimer: 0 });
  }

  /** Can this mech (or pilot on foot) use the pickup right now? */
  canTake(pickup: Pickup, mech: Mech | null, pilot: Pilot): boolean {
    if (pickup.kind === 'weapon') {
      if (!mech) return false;
      const w = SPECIAL_WEAPONS[pickup.item as SpecialWeaponId];
      return !(mech.special?.id === w.id && mech.special.shots >= this.crateShots(w.id, pilot));
    }
    if (pickup.kind === 'upgrade') return !!mech && mech.upgrades[pickup.item as UpgradeId] < UPGRADE_MAX;
    if (!mech) return false;
    const item = pickup.item as GearId;
    if (item === 'overdrive') return !mech.overdrive;
    if (item === 'repair') return mech.repairKits < REPAIR_KIT.max;
    // A defence of another kind replaces the charges; the same kind only tops them up.
    return mech.defense !== item || mech.defenseCharges < this.defenseCharges(pilot);
  }

  /** Charges a defence pickup gives (Scavenger: one more). */
  defenseCharges(pilot: Pilot | undefined): number {
    return DEFENSE.charges + (this.hasPerk(pilot, 'scavenger') ? 1 : 0);
  }

  private crateShots(id: SpecialWeaponId, pilot: Pilot | undefined): number {
    return Math.round(SPECIAL_WEAPONS[id].shots * (this.hasPerk(pilot, 'scavenger') ? 1.5 : 1));
  }

  private applyPickup(pickup: Pickup, mech: Mech | null, pilot: Pilot): void {
    if (pickup.kind === 'weapon' && mech) {
      const id = pickup.item as SpecialWeaponId;
      mech.special = { id, shots: this.crateShots(id, pilot) };
      mech.secondaryCooldown = 0;
    } else if (pickup.kind === 'upgrade' && mech) {
      const id = pickup.item as UpgradeId;
      mech.upgrades[id]++;
      if (id === 'armor') {
        const extra = mech.def.maxHp * UPGRADES.armor.perLevel;
        mech.maxHp += extra;
        mech.hp += extra;
      }
    } else if (mech) {
      const item = pickup.item as GearId;
      if (item === 'overdrive') mech.overdrive = true;
      else if (item === 'repair') mech.repairKits++;
      else {
        mech.defense = item;
        mech.defenseCharges = this.defenseCharges(pilot);
      }
    }
  }

  private updatePickups(dt: number): void {
    for (const pickup of this.pickups) {
      if (!pickup.active) {
        pickup.respawnTimer -= dt;
        if (pickup.respawnTimer <= 0 && this.placePickup(pickup)) this.events.push({ type: 'pickupSpawned', pickupId: pickup.id });
        continue;
      }
      // Everything is for mechs: pilots on foot walk past.
      let taker: { pilot: Pilot; mech: Mech | null } | null = null;
      for (const m of this.mechs) {
        const p = this.pilotById(m.pilotId);
        if (!m.alive || !p || m.altitude > 6) continue;
        if (Math.hypot(m.x - pickup.x, m.y - pickup.y) < m.def.radius + PICKUPS.radius && this.canTake(pickup, m, p)) taker = { pilot: p, mech: m };
      }
      if (!taker) continue;
      this.applyPickup(pickup, taker.mech, taker.pilot);
      pickup.active = false;
      pickup.respawnTimer = this.rng.float(PICKUPS.respawnMin, PICKUPS.respawnMax);
      this.events.push({ type: 'pickupTaken', pickupId: pickup.id, kind: pickup.kind, item: pickup.item, x: pickup.x, y: pickup.y, takerId: taker.pilot.id, mechId: taker.mech?.id ?? null });
      this.gainXp(taker.pilot.id, XP.pickup);
      this.giveCredits(taker.pilot.id, CREDITS.pickup, 'pickup');
    }
  }

  /** Double-tap R (or Home) on foot: straight back to your own hangar. */
  private updateRecall(pilot: Pilot, input: PlayerInput | undefined): void {
    if (!input?.home || this.onHangarPad(pilot.hangar, pilot.x, pilot.y)) return;
    const from = { x: pilot.x, y: pilot.y };
    const spawn = this.pilotHome(pilot);
    pilot.x = spawn.x;
    pilot.y = spawn.y;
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
        if (pilot.fuelRegenWait <= 0) pilot.fuel = Math.min(jet.fuel, pilot.fuel + jet.regenRate * (this.hasPerk(pilot, 'jetTuning') ? 1.6 : 1) * dt);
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
    this.fitFrame(mech);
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
    mech.empTimer = Math.max(0, mech.empTimer - dt);
    mech.defenseCooldown = Math.max(0, mech.defenseCooldown - dt);
    if (mech.shieldTime > 0) {
      mech.shieldTime = Math.max(0, mech.shieldTime - dt);
      if (mech.shieldTime === 0) this.dropShield(mech);
    }
    const stunned = mech.empTimer > 0;
    const carrying = this.flags.length > 0 && this.flags.some((f) => f.carrierId === mech.id);
    const driver = this.pilotById(mech.pilotId);
    this.reloadAmmo(mech, dt);
    // Always repairs in its own home base (moving, flying or under fire).
    mech.repairing = mech.hp < mech.maxHp && this.inHomeBase(mech.homeSlot, mech.x, mech.y);
    if (mech.repairing) mech.hp = Math.min(mech.maxHp, mech.hp + mech.maxHp * HANGAR_REPAIR.mechPerSecond * (this.hasPerk(driver, 'mechanic') ? 2 : 1) * dt);
    // A repair kit kicks in when badly damaged.
    if (mech.repairKits > 0 && mech.hp <= mech.maxHp * REPAIR_KIT.useBelow) {
      mech.repairKits--;
      const amount = Math.min(mech.maxHp * REPAIR_KIT.heal, mech.maxHp - mech.hp);
      mech.hp += amount;
      this.events.push({ type: 'repairKitUsed', mechId: mech.id, pilotId: mech.pilotId, amount });
    }
    if (input?.throw) this.useDefense(mech);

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
    const fuelBoost = 1 + mech.upgrades.fuel * UPGRADES.fuel.perLevel;
    if (jet) {
      if (input?.jet && mech.fuel > 0 && !stunned && !carrying) {
        mech.altitude = Math.min(jet.maxAltitude, mech.altitude + jet.riseSpeed * dt);
        burning = true;
      } else {
        mech.altitude = Math.max(0, mech.altitude - 45 * dt);
      }
    }
    mech.boosting = !!thr && !!input?.jet && mech.fuel > 0 && len > 0.1 && !stunned;
    if (mech.boosting) burning = true;
    const tank = this.fuelTank(mech);
    const regen = jet ?? thr;
    if (burning) {
      mech.fuel = Math.max(0, mech.fuel - dt);
      mech.fuelRegenWait = regen!.regenDelay;
    } else if (regen && mech.altitude === 0) {
      mech.fuelRegenWait -= dt;
      const rate = regen.regenRate * fuelBoost * (this.hasPerk(driver, 'jetTuning') ? 1.6 : 1);
      if (mech.fuelRegenWait <= 0) mech.fuel = Math.min(tank, mech.fuel + rate * dt);
    }
    const flying = mech.altitude > 4;

    // Movement: accelerate toward the desired velocity; heavier mechs respond more slowly.
    const ground = terrainAtPoint(this.map, mech.x, mech.y);
    let terrainFactor = TERRAIN_SPEED_MECH[ground] ?? 1;
    if (def.mudImmune && ground === Terrain.Mud) terrainFactor = 1;
    if (!flying && this.structures.length > 0) terrainFactor *= this.tarSlow(mech.x, mech.y, this.mechTeam(mech));
    let speed = def.speed * (1 + mech.upgrades.speed * UPGRADES.speed.perLevel) * (this.hasPerk(driver, 'servoTuning') ? 1.08 : 1) * (flying ? 1.15 : terrainFactor) * (stunned ? 0.6 : 1) * (carrying ? FLAG.carrierSpeed : 1);
    let accel = def.acceleration;
    // Ice: the legs slip, so a mech slides on and turns or stops only slowly.
    if (!flying && ground === Terrain.Ice) accel *= ICE.mechGrip;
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
      if (this.structures.length > 0) this.pushOutOfStructures(mech, def.radius, this.mechTeam(mech), mech.altitude);
      mech.stride += Math.hypot(mech.x - before.x, mech.y - before.y);
      // Thrusting heavies smash trees even harder.
      if (!flying) this.crushThings(mech, Math.atan2(dy, dx), dt * (mech.boosting ? 2 : 1));
    }

    // Weapons (none while knocked out by an EMP).
    if (input && !stunned) {
      if (input.fire && mech.primaryCooldown <= 0) {
        mech.primaryCooldown = def.primary.interval / this.fireRate(mech);
        this.startSalvo(mech, def.primary, input.aimDistance, input.aimHeight);
      }
      const sec = def.secondary;
      if (input.fire2 && mech.special && mech.secondaryCooldown <= 0) {
        // A special weapon from a crate replaces the secondary until it runs dry.
        const w = SPECIAL_WEAPONS[mech.special.id];
        const mount = sec?.mount ?? def.primary.mount;
        mech.secondaryCooldown = w.interval / this.fireRate(mech);
        this.startSalvo(mech, { ...w, mount }, input.aimDistance, input.aimHeight);
        mech.special.shots--;
        if (mech.special.shots <= 0) {
          mech.special = null;
          mech.secondaryCooldown = Math.max(mech.secondaryCooldown, 0.4);
          this.events.push({ type: 'specialEmpty', mechId: mech.id });
        }
      } else if (input.fire2 && !mech.special && sec && mech.secondaryCooldown <= 0 && (!sec.ammo || mech.secondaryAmmo > 0)) {
        mech.secondaryCooldown = sec.interval / this.fireRate(mech);
        if (sec.ammo) {
          mech.secondaryAmmo--;
          mech.ammoRegenWait = sec.ammo.delay / this.reloadRate(mech);
        }
        this.startSalvo(mech, sec, input.aimDistance, input.aimHeight);
      }
    }
    for (let i = mech.salvos.length - 1; i >= 0; i--) {
      const s = mech.salvos[i];
      if (stunned) {
        mech.salvos.splice(i, 1);
        continue;
      }
      s.timer -= dt;
      while (s.timer <= 0 && s.remaining > 0) {
        this.fireWeapon(mech, s.weapon, s.aimDistance, s.aimHeight);
        s.remaining--;
        s.timer += s.weapon.salvoGap;
      }
      if (s.remaining <= 0) mech.salvos.splice(i, 1);
    }
  }

  /** Jetpack / thruster tank size, including fuel upgrades. */
  fuelTank(mech: Mech): number {
    return (mech.def.jetpack?.fuel ?? mech.def.thrusters?.fuel ?? 0) * (1 + mech.upgrades.fuel * UPGRADES.fuel.perLevel);
  }

  /** Damage multiplier for a mech's weapons (damage cores, Gunner perk). */
  mechDamageMultiplier(mech: Mech): number {
    return (1 + mech.upgrades.damage * UPGRADES.damage.perLevel) * (this.hasPerk(this.pilotById(mech.pilotId), 'gunner') ? 1.1 : 1);
  }

  /** How much faster than normal a mech's weapons cycle (Overdrive core, Rapid cycling perk). */
  fireRate(mech: Mech): number {
    return (mech.overdrive ? OVERDRIVE.rate : 1) * this.reloadRate(mech);
  }

  /** Rapid cycling: reloads and cool-downs 15% faster. */
  private reloadRate(mech: Mech): number {
    return this.hasPerk(this.pilotById(mech.pilotId), 'rapidCycling') ? 1.15 : 1;
  }

  /** Heavy frame: +10% max health while a pilot with the perk drives the mech (taken off again when they leave). */
  private fitFrame(mech: Mech): void {
    const want = this.hasPerk(this.pilotById(mech.pilotId), 'heavyFrame') ? mech.def.maxHp * 0.1 : 0;
    const change = want - mech.frameBonus;
    if (change === 0) return;
    mech.frameBonus = want;
    mech.maxHp += change;
    mech.hp = Math.max(1, Math.min(mech.maxHp, mech.hp + Math.max(0, change)));
  }

  /** G in a mech: raise the force field or drop a smoke screen. */
  private useDefense(mech: Mech): void {
    if (!mech.defense || mech.defenseCharges <= 0 || mech.defenseCooldown > 0) return;
    if (mech.defense === 'shield') {
      if (mech.shieldTime > 0) return;
      mech.shieldTime = FORCE_FIELD.seconds;
      mech.shieldHp = mech.maxHp * FORCE_FIELD.absorb;
      this.events.push({ type: 'forceField', mechId: mech.id, up: true });
    } else {
      const smoke: Smoke = { id: this.nextId++, x: mech.x, y: mech.y, radius: SMOKE.radius, life: SMOKE.seconds, duration: SMOKE.seconds };
      this.smokes.push(smoke);
      this.events.push({ type: 'smoke', smokeId: smoke.id, mechId: mech.id, x: mech.x, y: mech.y });
    }
    mech.defenseCharges--;
    mech.defenseCooldown = DEFENSE.cooldown;
    if (mech.defenseCharges <= 0) mech.defense = null;
  }

  private dropShield(mech: Mech): void {
    const was = mech.shieldTime > 0 || mech.shieldHp > 0;
    mech.shieldTime = 0;
    mech.shieldHp = 0;
    if (was) this.events.push({ type: 'forceField', mechId: mech.id, up: false });
  }

  private updateSmokes(dt: number): void {
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.life -= dt;
      if (s.life <= 0) this.smokes.splice(i, 1);
    }
  }

  /** Inside a smoke screen: nothing can pick this spot as a target. */
  inSmoke(x: number, y: number): boolean {
    for (const s of this.smokes) if (Math.hypot(s.x - x, s.y - y) < s.radius) return true;
    return false;
  }

  /** Limited-ammo weapons reload one round at a time once they stop firing. */
  private reloadAmmo(mech: Mech, dt: number): void {
    const ammo = mech.def.secondary?.ammo;
    if (!ammo || mech.secondaryAmmo >= ammo.max) return;
    mech.ammoRegenWait -= dt;
    if (mech.ammoRegenWait <= 0) {
      mech.secondaryAmmo++;
      mech.ammoRegenWait = ammo.reload / this.reloadRate(mech);
    }
  }

  private startSalvo(mech: Mech, weapon: WeaponDef, aimDistance: number, aimHeight = AIM_HEIGHT): void {
    mech.salvos.push({ weapon, remaining: weapon.salvo, timer: 0, aimDistance, aimHeight });
  }

  private fireWeapon(mech: Mech, w: WeaponDef, aimDistance: number, aimHeight = AIM_HEIGHT): void {
    if (w.kind === 'mine') {
      // Mines drop on the ground behind the mech.
      const back = mech.facing + Math.PI;
      const mx = mech.x + Math.cos(back) * (mech.def.radius + 8);
      const my = mech.y + Math.sin(back) * (mech.def.radius + 8);
      this.spawnBullet({
        ownerId: mech.pilotId ?? mech.id,
        ownerTeam: this.mechTeam(mech),
        weapon: w.name,
        ownerMechId: mech.id,
        kind: 'mine',
        x: mx,
        y: my,
        angle: 0,
        speed: 0,
        range: 0,
        life: MINE.life,
        damage: w.damage * this.mechDamageMultiplier(mech),
        splash: w.splash,
        treeMultiplier: w.treeMultiplier,
        mechMultiplier: 1,
        startHeight: 0,
        aimDistance: 1,
        fuse: MINE.armSeconds,
      });
      this.events.push({ type: 'shot', ownerId: mech.pilotId ?? mech.id, x: mx, y: my, angle: back, kind: 'mine', height: 0 });
      return;
    }
    const height = w.mount.height + mech.altitude;
    const x = mech.x + Math.cos(mech.aim) * w.mount.forward;
    const y = mech.y + Math.sin(mech.aim) * w.mount.forward;
    const damage = w.damage * this.mechDamageMultiplier(mech);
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
        range: (w.kind === 'grenade' || w.kind === 'rocket') && !w.homing ? Math.max(40, Math.min(w.range, aimDistance)) : w.range,
        damage,
        splash: w.splash,
        treeMultiplier: w.treeMultiplier,
        mechMultiplier: 1,
        startHeight: height,
        aimDistance,
        endHeight: aimHeight,
        homing: w.homing,
        emp: w.empSeconds,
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
    /** Height at the aim point (default: chest height over the ground). */
    endHeight?: number;
    /** Lifetime in seconds (default: range / speed). */
    life?: number;
    homing?: boolean;
    emp?: number;
    fuse?: number;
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
      life: b.life ?? b.range / b.speed,
      damage: b.damage,
      splash: b.splash,
      treeMultiplier: b.treeMultiplier,
      mechMultiplier: b.mechMultiplier,
      startHeight: b.startHeight,
      aimDistance: Math.max(1, b.aimDistance),
      endHeight: b.endHeight ?? AIM_HEIGHT,
      traveled: 0,
      homing: b.homing ?? false,
      emp: b.emp ?? 0,
      fuse: b.fuse ?? 0,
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
      // Trees get pushed over; parked cars get crushed (and then blow up).
      if ((p.kind === PropKind.Tree || p.kind === PropKind.Car) && propGap(p, mech.x, mech.y) < r + 1.5) {
        const toward = Math.cos(Math.atan2(p.y - mech.y, p.x - mech.x) - direction);
        if (toward > 0.2) this.damageProp(p, mech.def.crush * dt * (p.kind === PropKind.Car ? 0.5 : 1), direction, mech.pilotId);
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
      if (b.kind === 'mine') {
        if (this.updateMine(b, dt)) this.bullets.splice(i, 1);
        continue;
      }
      if (b.homing) this.steer(b, dt);
      const step = Math.min(dt, b.life);
      const x0 = b.x;
      const y0 = b.y;
      const x1 = x0 + b.vx * step;
      const y1 = y0 + b.vy * step;
      // Shots fly in 3D: a spot on the ground plus a height. A body is hit when the shot passes
      // over its feet at a height between its feet and its head, which is the same from every
      // side (testing where things are drawn on the screen favoured one side when a body rose
      // or sank while a shot was on the way).
      const h0 = bulletHeight(b);
      b.life -= step;
      b.traveled += Math.hypot(x1 - x0, y1 - y0);
      const h1 = bulletHeight(b);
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
        // Pilots and mechs can be hit anywhere on their body (see bodyHit).
        for (const p of this.pilots) {
          if (!p.alive || p.mechId !== null || p.id === b.ownerId || this.sameTeam(b.ownerTeam, p.team)) continue;
          const t = bodyHit(x0, y0, h0, x1, y1, h1, p.x, p.y, p.radius, p.altitude, PILOT.height);
          if (t >= 0 && t < hitT) {
            hitT = t;
            victim = { entity: p, t };
          }
        }
        for (const m of this.mechs) {
          if (!m.alive || m.id === b.ownerMechId || this.sameTeam(b.ownerTeam, this.mechTeam(m))) continue;
          // In Base Defense shots fly past the empty mechs parked in front of a hangar (they can't be hurt anyway).
          if (this.bases.length > 0 && this.isParkedInHangar(m)) continue;
          const t = bodyHit(x0, y0, h0, x1, y1, h1, m.x, m.y, m.def.radius, m.altitude, m.def.height);
          if (t >= 0 && t < hitT) {
            hitT = t;
            victim = { entity: m, t };
          }
        }
        for (const t of this.targets) if (t.alive) consider(t, t.x, t.y, t.radius);
        if (b.kind !== 'venom') {
          for (const s of this.structures) {
            if (!s.alive || s.maxHp <= 0 || this.sameTeam(b.ownerTeam, s.team)) continue;
            for (const k of s.blocks) {
              const t = bodyHit(x0, y0, h0, x1, y1, h1, k.x, k.y, s.radius, 0, s.height);
              if (t >= 0 && t < hitT) {
                hitT = t;
                victim = { entity: s, t };
              }
            }
          }
        }
        if (b.kind !== 'venom') {
          for (const c of this.creatures) {
            if (!c.alive) continue;
            const t = bodyHit(x0, y0, h0, x1, y1, h1, c.x, c.y, c.radius, 0, c.submerged ? c.radius : c.height);
            if (t >= 0 && t < hitT) {
              hitT = t;
              victim = { entity: c, t };
            }
          }
        }
      }

      const hitVictim = victim as { entity: Damageable; t: number } | null;
      if (hitVictim) {
        const hx = x0 + (x1 - x0) * hitVictim.t;
        const hy = y0 + (y1 - y0) * hitVictim.t;
        // Structures are armoured like mechs (a pilot's sidearm barely scratches them).
        const isMech = 'def' in hitVictim.entity || 'blocks' in hitVictim.entity;
        this.damage(hitVictim.entity, b.damage * (isMech ? b.mechMultiplier : 1), hx, hy, { pilotId: this.shooterPilot(b), weapon: b.weapon });
        if (b.kind === 'venom' && 'slot' in hitVictim.entity) hitVictim.entity.poisoned = Math.max(hitVictim.entity.poisoned, CREATURES.scorpion.poison?.seconds ?? 0);
        if (isMech) this.events.push({ type: 'impact', x: hx, y: hy, surface: 'mech', height: IMPACT_HEIGHT + 10 });
        this.detonate(b, hx, hy, h0 + (h1 - h0) * hitVictim.t);
        this.bullets.splice(i, 1);
        continue;
      }
      if (wall) {
        if (b.splash <= 0) this.events.push({ type: 'impact', x: wall.x, y: wall.y, surface: wall.surface, height: IMPACT_HEIGHT });
        if (wall.prop) this.damageProp(wall.prop, b.damage * b.treeMultiplier, Math.atan2(b.vy, b.vx), this.shooterPilot(b), b.splash > 0);
        this.detonate(b, wall.x, wall.y, h0 + (h1 - h0) * wall.t);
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

  /** Homing missiles turn toward the nearest enemy mech roughly ahead of them. */
  private steer(b: Bullet, dt: number): void {
    const heading = Math.atan2(b.vy, b.vx);
    let best: Mech | null = null;
    let bestD = 460;
    for (const m of this.mechs) {
      if (!m.alive || m.pilotId === null || m.id === b.ownerMechId || this.sameTeam(b.ownerTeam, this.mechTeam(m)) || this.inSmoke(m.x, m.y)) continue;
      const d = Math.hypot(m.x - b.x, m.y - b.y);
      if (d >= bestD) continue;
      if (Math.abs(angleDiff(Math.atan2(m.y - b.y, m.x - b.x), heading)) > 1.1) continue;
      best = m;
      bestD = d;
    }
    if (!best) return;
    // Steer for the mech's own ground spot and rise or sink to the middle of its body.
    const want = Math.atan2(best.y - b.y, best.x - b.x);
    b.endHeight = best.altitude + best.def.height * 0.5;
    const turn = Math.max(-3.5 * dt, Math.min(3.5 * dt, angleDiff(want, heading)));
    const speed = Math.hypot(b.vx, b.vy);
    b.vx = Math.cos(heading + turn) * speed;
    b.vy = Math.sin(heading + turn) * speed;
  }

  /** A mine arms after a moment, then blows up when an enemy steps close. Returns true when it's gone. */
  private updateMine(b: Bullet, dt: number): boolean {
    b.life -= dt;
    b.fuse -= dt;
    if (b.life <= 0) return true;
    if (b.fuse > 0) return false;
    const near = (x: number, y: number, r: number) => Math.hypot(x - b.x, y - b.y) < MINE.trigger + r;
    const pilot = this.pilots.some((p) => p.alive && p.mechId === null && p.altitude < 4 && !this.sameTeam(b.ownerTeam, p.team) && p.id !== b.ownerId && near(p.x, p.y, p.radius));
    const mech = this.mechs.some((m) => m.alive && m.pilotId !== null && m.altitude < 4 && m.id !== b.ownerMechId && !this.sameTeam(b.ownerTeam, this.mechTeam(m)) && near(m.x, m.y, m.def.radius));
    if (!pilot && !mech) return false;
    this.detonate({ ...b, ownerMechId: null }, b.x, b.y);
    return true;
  }

  /** Explosive rounds damage everything in their blast radius (less at the edge). */
  /** A blast at ground point (x, y), h above the ground: bodies are measured from there in 3D. */
  private detonate(b: Bullet, x: number, y: number, h = bulletHeight(b)): void {
    if (b.splash <= 0) return;
    this.events.push({ type: 'explosion', x, y, radius: b.splash });
    const r = b.splash;
    const falloff = (d: number) => Math.max(0, 1 - d / r) * 0.75 + 0.25;
    const source = { pilotId: this.shooterPilot(b), weapon: b.weapon };
    for (const p of this.pilots) {
      if (!p.alive || p.mechId !== null || this.sameTeam(b.ownerTeam, p.team)) continue;
      const d = bodyDistance(x, y, h, p.x, p.y, p.altitude, PILOT.height);
      if (d < r + p.radius) this.damage(p, b.damage * falloff(d), p.x, p.y, source);
    }
    for (const m of this.mechs) {
      if (!m.alive || m.id === b.ownerMechId || this.sameTeam(b.ownerTeam, this.mechTeam(m))) continue;
      const d = bodyDistance(x, y, h, m.x, m.y, m.altitude, m.def.height);
      if (d >= r + m.def.radius) continue;
      this.damage(m, b.damage * b.mechMultiplier * falloff(Math.max(0, d - m.def.radius)), m.x, m.y, source);
      if (b.emp > 0 && m.alive && !this.isParkedInHangar(m)) {
        m.empTimer = Math.max(m.empTimer, b.emp);
        m.salvos = [];
        this.events.push({ type: 'emp', mechId: m.id, seconds: b.emp });
      }
    }
    for (const t of this.targets) {
      if (!t.alive) continue;
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < r + t.radius) this.damage(t, b.damage * falloff(d), t.x, t.y, source);
    }
    for (const c of this.creatures) {
      if (!c.alive) continue;
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < r + c.radius) this.damage(c, b.damage * falloff(Math.max(0, d - c.radius)), c.x, c.y, source);
    }
    for (const s of this.structures) {
      if (!s.alive || s.maxHp <= 0 || this.sameTeam(b.ownerTeam, s.team)) continue;
      const d = Math.min(...s.blocks.map((k) => bodyDistance(x, y, h, k.x, k.y, 0, s.height)));
      if (d < r + s.radius) this.damage(s, b.damage * b.mechMultiplier * falloff(Math.max(0, d - s.radius)), s.x, s.y, source);
    }
    const trees: Prop[] = [];
    this.map.propIndex.forEachIn(x - r, y - r, x + r, y + r, (p) => {
      if (p.maxHp > 0 && propGap(p, x, y) < r) trees.push(p);
    });
    for (const p of trees) this.damageProp(p, b.damage * b.treeMultiplier * falloff(Math.max(0, propGap(p, x, y))), Math.atan2(p.y - y, p.x - x), this.shooterPilot(b), true);
  }

  /** First trunk, rock or map edge hit along a bullet's path this tick. */
  private traceWall(x0: number, y0: number, x1: number, y1: number): { t: number; x: number; y: number; surface: Surface; prop?: Prop } | null {
    let best: { t: number; surface: Surface; prop?: Prop } | null = null;
    const hit = traceProps(this.map, x0, y0, x1, y1);
    if (hit) best = { t: hit.t, surface: hit.prop.kind === PropKind.Tree ? 'tree' : hit.prop.kind === PropKind.Car ? 'mech' : 'rock', prop: hit.prop };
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

  // ───────────────────────────── wildlife ─────────────────────────────

  /** Places dens for this map's environment (away from hangars and flags) and fills them with creatures. */
  addWildlife(level: WildlifeLevel): void {
    if (level === 'off') return;
    this.raidSize = RAIDS.size[level];
    this.raidTimer = RAIDS.firstAfter;
    const species = SPECIES_FOR[this.map.environment];
    const def = CREATURES[species];
    const count = Math.max(1, Math.round((WILDLIFE.dens[level] * this.map.width * this.map.height) / (200 * 200)));
    for (let i = 0; i < count; i++) {
      const spot = this.denSpot(def);
      if (!spot) continue;
      const den: Den = { id: this.nextId++, species, x: spot.x, y: spot.y };
      this.dens.push(den);
      for (let k = 0; k < def.pack[level]; k++) {
        const c: Creature = {
          id: this.nextId++,
          species,
          denId: den.id,
          x: den.x,
          y: den.y,
          vx: 0,
          vy: 0,
          radius: def.radius,
          height: def.height,
          hp: def.maxHp,
          maxHp: def.maxHp,
          alive: true,
          respawnTimer: 0,
          state: 'idle',
          targetId: null,
          facing: this.rng.float(0, Math.PI * 2),
          moving: false,
          stride: 0,
          attackCooldown: 0,
          attacking: 0,
          pounce: 0,
          pounceCooldown: 0,
          spitCooldown: 0,
          submerged: false,
          lastHitAgo: 99,
          wanderX: den.x,
          wanderY: den.y,
          wanderTimer: this.rng.float(0, 3),
          raidTeam: NO_TEAM,
        };
        this.placeAtDen(c, den);
        this.creatures.push(c);
      }
    }
  }

  /** A den spot that suits the species: a tree grove (tigers), open sand (scorpions) or a pool (alligators). */
  private denSpot(def: CreatureDef): { x: number; y: number } | null {
    const W = mapPixelWidth(this.map);
    const H = mapPixelHeight(this.map);
    const isWater = (t: number) => t === Terrain.DeepWater || t === Terrain.ShallowWater;
    for (let attempt = 0; attempt < 400; attempt++) {
      const strict = attempt < 250;
      const x = this.rng.float(80, W - 80);
      const y = this.rng.float(80, H - 80);
      const t = terrainAtPoint(this.map, x, y);
      if (def.den === 'water') {
        if (!isWater(t)) continue;
        // At the edge of the water, so there is land to ambush.
        const shore = [0, 1, 2, 3, 4, 5, 6, 7].some((k) => !isWater(terrainAtPoint(this.map, x + Math.cos(k * 0.785) * 110, y + Math.sin(k * 0.785) * 110)));
        if (strict && !shore) continue;
      } else {
        if (isWater(t) || t === Terrain.Rock) continue;
        if (def.den === 'sand' && strict && t !== Terrain.Sand && t !== Terrain.Dirt) continue;
        if (def.den === 'alley' && strict) {
          // Rats nest on the pavement right up against a building.
          if (t !== Terrain.Dirt) continue;
          let wall = false;
          this.map.propIndex.forEachIn(x - 40, y - 40, x + 40, y + 40, (p) => {
            if (p.kind === PropKind.Building && propGap(p, x, y) < 30) wall = true;
          });
          if (!wall) continue;
        }
        if (def.den === 'grove' && strict) {
          let trees = 0;
          this.map.propIndex.forEachIn(x - 170, y - 170, x + 170, y + 170, (p) => {
            if (p.kind === PropKind.Tree && Math.hypot(p.x - x, p.y - y) < 170) trees++;
          });
          if (trees < 3) continue;
        }
      }
      if (circleHitsSolid(this.map, x, y, def.radius + 12)) continue;
      if (this.map.spawns.some((_, slot) => {
        const sp = this.spawnPoint(slot);
        return Math.hypot(sp.x - x, sp.y - y) < WILDLIFE.hangarClearance;
      })) continue;
      if (this.flags.some((f) => Math.hypot(f.homeX - x, f.homeY - y) < WILDLIFE.flagClearance)) continue;
      if (this.structures.some((s) => s.kind === 'core' && Math.hypot(s.x - x, s.y - y) < WILDLIFE.flagClearance + 250)) continue;
      if (this.dens.some((d) => Math.hypot(d.x - x, d.y - y) < WILDLIFE.denSpacing)) continue;
      return { x, y };
    }
    return null;
  }

  /** Puts a creature on a free spot near its den. */
  private placeAtDen(c: Creature, den: Den): void {
    for (let i = 0; i < 12; i++) {
      const a = this.rng.float(0, Math.PI * 2);
      const d = this.rng.float(10, 60);
      const x = den.x + Math.cos(a) * d;
      const y = den.y + Math.sin(a) * d;
      if (!circleHitsSolid(this.map, x, y, c.radius)) {
        c.x = x;
        c.y = y;
        return;
      }
    }
    c.x = den.x;
    c.y = den.y;
  }

  /** True when (x, y) is on (or within margin of) any hangar pad (except those of team `letIn`): creatures never go there. */
  nearAnyPad(x: number, y: number, margin = 0, letIn = NO_TEAM): boolean {
    const ts = this.map.tileSize;
    return this.map.spawns.some((_, slot) => {
      if (letIn !== NO_TEAM && this.pilots.some((p) => p.hangar === slot && p.team === letIn)) return false;
      const sp = this.spawnPoint(slot);
      const pad = this.padHalf(slot);
      return Math.abs(x - sp.x) <= (pad.halfWidth + 0.5) * ts + margin && Math.abs(y - sp.y) <= (pad.halfHeight + 0.5) * ts + margin;
    });
  }

  private denOf(c: Creature): Den {
    return this.dens.find((d) => d.id === c.denId)!;
  }

  private updateCreatures(dt: number): void {
    for (const c of this.creatures) {
      const den = this.denOf(c);
      if (!c.alive) {
        c.respawnTimer -= dt;
        const watched = this.pilots.some((p) => p.alive && Math.hypot(p.x - den.x, p.y - den.y) < WILDLIFE.respawnClearance);
        if (c.respawnTimer <= 0 && !watched) {
          this.placeAtDen(c, den);
          Object.assign(c, { hp: c.maxHp, alive: true, state: 'idle', targetId: null, attacking: 0, pounce: 0, lastHitAgo: 99, vx: 0, vy: 0 });
          this.events.push({ type: 'creatureSpawned', creatureId: c.id });
        }
        continue;
      }
      this.updateCreature(c, den, CREATURES[c.species], dt);
    }
    // Keep them from stacking on top of each other.
    for (let i = 0; i < this.creatures.length; i++) {
      const a = this.creatures[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.creatures.length; j++) {
        const b = this.creatures[j];
        if (!b.alive) continue;
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        const overlap = a.radius + b.radius - d;
        if (overlap <= 0 || d < 0.01) continue;
        const nx = (b.x - a.x) / d;
        const ny = (b.y - a.y) / d;
        const pa = moveCircle(this.map, a.x, a.y, a.radius, -nx * overlap * 0.5, -ny * overlap * 0.5);
        const pb = moveCircle(this.map, b.x, b.y, b.radius, nx * overlap * 0.5, ny * overlap * 0.5);
        if (!this.nearAnyPad(pa.x, pa.y)) Object.assign(a, { x: pa.x, y: pa.y });
        if (!this.nearAnyPad(pb.x, pb.y)) Object.assign(b, { x: pb.x, y: pb.y });
      }
    }
  }

  /** The pilot (on foot) or piloted mech with this id, if a creature can still go for it. */
  private creaturePrey(id: number | null): { x: number; y: number; radius: number; altitude: number; entity: Pilot | Mech } | null {
    if (id === null) return null;
    const m = this.mechById(id);
    if (m) return m.alive && m.pilotId !== null ? { x: m.x, y: m.y, radius: m.def.radius, altitude: m.altitude, entity: m } : null;
    const p = this.pilotById(id);
    if (p) return p.alive && p.mechId === null && p.spawnShield <= 0 && !this.isSafeInHangar(p) ? { x: p.x, y: p.y, radius: p.radius, altitude: p.altitude, entity: p } : null;
    return null;
  }

  /** Nearest prey it can see: pilots on foot first; mechs only if nothing softer is around. */
  private findPrey(c: Creature, den: Den, def: CreatureDef): ReturnType<World['creaturePrey']> {
    let best: ReturnType<World['creaturePrey']> = null;
    let bestScore = def.sight;
    const consider = (id: number, score: number) => {
      if (score >= bestScore) return;
      const prey = this.creaturePrey(id);
      if (!prey || this.nearAnyPad(prey.x, prey.y) || Math.hypot(prey.x - den.x, prey.y - den.y) > def.leash) return;
      bestScore = score;
      best = prey;
    };
    for (const p of this.pilots) {
      if (!p.alive || p.mechId !== null) continue;
      const d = Math.hypot(p.x - c.x, p.y - c.y);
      if (d > def.sight || (inBush(this.map, p.x, p.y) && d > WILDLIFE.bushSight)) continue;
      consider(p.id, d);
    }
    for (const m of this.mechs) {
      if (!m.alive || m.pilotId === null) continue;
      const d = Math.hypot(m.x - c.x, m.y - c.y);
      if (d > def.sight) continue;
      // Alligators love anything wading through their water.
      const wet = terrainAtPoint(this.map, m.x, m.y);
      const wading = c.species === 'alligator' && (wet === Terrain.DeepWater || wet === Terrain.ShallowWater);
      consider(m.id, d * (wading ? 1 : def.mechReluctance));
    }
    return best;
  }

  /** A wolf calls its pack: the others from its den that aren't busy go for the same prey. */
  private rallyPack(c: Creature, targetId: number): void {
    for (const o of this.creatures) {
      if (o === c || !o.alive || o.denId !== c.denId || o.state === 'raid') continue;
      if (o.state === 'hunt' && o.targetId !== null && this.creaturePrey(o.targetId)) continue;
      if (o.targetId !== targetId) o.attackCooldown = Math.max(o.attackCooldown, 0.5);
      o.state = 'hunt';
      o.targetId = targetId;
    }
  }

  private updateCreature(c: Creature, den: Den, def: CreatureDef, dt: number): void {
    c.attackCooldown = Math.max(0, c.attackCooldown - dt);
    c.spitCooldown = Math.max(0, c.spitCooldown - dt);
    c.pounceCooldown = Math.max(0, c.pounceCooldown - dt);
    c.attacking = Math.max(0, c.attacking - dt);
    c.lastHitAgo += dt;
    c.wanderTimer -= dt;
    c.moving = false;
    c.vx = 0;
    c.vy = 0;
    if (c.state === 'raid') {
      this.updateRaider(c, def, dt);
      return;
    }

    let prey = c.state === 'hunt' ? this.creaturePrey(c.targetId) : null;
    // Once chasing it follows a bit beyond its usual range, but never onto a hangar pad.
    if (prey && (this.nearAnyPad(prey.x, prey.y) || Math.hypot(prey.x - den.x, prey.y - den.y) > def.leash * 1.25)) prey = null;
    if (!prey && c.state !== 'return') prey = this.findPrey(c, den, def);
    if (prey) {
      // A moment's wind-up before the first bite at new prey.
      if (c.targetId !== prey.entity.id) c.attackCooldown = Math.max(c.attackCooldown, 0.5);
      const fresh = c.targetId !== prey.entity.id;
      c.state = 'hunt';
      c.targetId = prey.entity.id;
      if (fresh && def.packHunt) this.rallyPack(c, prey.entity.id);
    } else if (c.state === 'hunt') {
      c.state = 'return';
      c.targetId = null;
    }
    const homeDist = Math.hypot(c.x - den.x, c.y - den.y);
    if (c.state === 'return' && homeDist < 60) c.state = 'idle';

    if (c.state === 'hunt' && prey) {
      const d = Math.hypot(prey.x - c.x, prey.y - c.y);
      const gap = d - prey.radius - c.radius;
      const reachable = prey.altitude <= WILDLIFE.maxAltitude;
      const toward = Math.atan2(prey.y - c.y, prey.x - c.x);
      if (def.pounce && c.pounce <= 0 && c.pounceCooldown <= 0 && reachable && gap < def.pounce.range && gap > def.reach + 12) {
        c.pounce = def.pounce.seconds;
        c.pounceCooldown = def.pounce.cooldown;
      }
      if (def.spit && c.spitCooldown <= 0 && gap > def.reach + 40 && d < def.spit.range && !traceProps(this.map, c.x, c.y, prey.x, prey.y)) {
        c.spitCooldown = def.spit.interval;
        c.attacking = 0.3;
        c.facing = toward;
        const height = c.height * 0.9;
        this.spawnBullet({
          ownerId: c.id,
          ownerTeam: WILD_TEAM,
          weapon: def.name,
          ownerMechId: null,
          kind: 'venom',
          x: c.x,
          y: c.y,
          angle: Math.atan2(prey.y - prey.altitude - c.y, prey.x - c.x),
          speed: def.spit.speed,
          range: def.spit.range * 1.1,
          damage: def.spit.damage,
          splash: 0,
          treeMultiplier: 0,
          mechMultiplier: def.mechScale,
          startHeight: height,
          aimDistance: d,
        });
        this.events.push({ type: 'shot', ownerId: c.id, x: c.x, y: c.y, angle: toward, kind: 'venom', height });
      }
      if (gap <= def.reach) {
        c.facing = toward;
        c.pounce = 0;
        if (c.attackCooldown <= 0 && reachable) this.creatureAttack(c, def, prey.entity, prey.x, prey.y);
      } else {
        this.creatureMove(c, def, prey.x, prey.y, c.pounce > 0 && def.pounce ? def.pounce.speed : 1, dt, gap + prey.radius + c.radius);
      }
    } else if (c.state === 'return') {
      this.creatureMove(c, def, den.x, den.y, 1, dt, homeDist);
    } else {
      // Resting near the den: heal up and wander about.
      if (c.lastHitAgo > 4) c.hp = Math.min(c.maxHp, c.hp + c.maxHp * WILDLIFE.regen * dt);
      if (c.wanderTimer <= 0) {
        c.wanderTimer = this.rng.float(2, 6);
        const a = this.rng.float(0, Math.PI * 2);
        const r = this.rng.float(0, WILDLIFE.wander);
        c.wanderX = den.x + Math.cos(a) * r;
        c.wanderY = den.y + Math.sin(a) * r;
      }
      const wd = Math.hypot(c.wanderX - c.x, c.wanderY - c.y);
      if (wd > 8) this.creatureMove(c, def, c.wanderX, c.wanderY, WILDLIFE.wanderSpeed, dt, wd);
    }
    c.pounce = Math.max(0, c.pounce - dt);
    const t = terrainAtPoint(this.map, c.x, c.y);
    c.submerged = c.species === 'alligator' && c.state === 'idle' && (t === Terrain.DeepWater || t === Terrain.ShallowWater);
  }

  private creatureAttack(c: Creature, def: CreatureDef, target: Pilot | Mech, x: number, y: number): void {
    const isMech = 'def' in target;
    c.attackCooldown = def.interval;
    c.attacking = 0.35;
    this.events.push({ type: 'creatureAttack', creatureId: c.id, species: c.species, targetId: target.id, x, y });
    if (!isMech) {
      if (def.poison) target.poisoned = Math.max(target.poisoned, def.poison.seconds);
      if (def.grab) target.held = Math.max(target.held, def.grab.seconds);
    }
    this.damage(target, def.damage * (isMech ? def.mechScale : 1), x, y, { pilotId: null, weapon: def.name });
  }

  /** Walks toward (tx, ty) along a planned route (around trees, rocks and ground it dislikes), never onto a hangar pad. */
  private creatureMove(c: Creature, def: CreatureDef, tx: number, ty: number, speedMul: number, dt: number, distance: number): void {
    let wx = tx;
    let wy = ty;
    if (distance > 70) {
      let path = this.creaturePaths.get(c.id);
      if (!path || path.age > 1.2 || Math.hypot(tx - path.gx, ty - path.gy) > Math.max(40, distance * 0.2)) {
        const pts = navGridFor(this.map).findPath(c.x, c.y, tx, ty, creatureMover(def), c.state === 'raid' ? 15000 : 5000) ?? [];
        path = { pts, age: this.rng.float(0, 0.4), gx: tx, gy: ty };
        this.creaturePaths.set(c.id, path);
      }
      path.age += dt;
      while (path.pts.length > 1 && Math.hypot(path.pts[0].x - c.x, path.pts[0].y - c.y) < 14) path.pts.shift();
      if (path.pts.length > 0) {
        wx = path.pts[0].x;
        wy = path.pts[0].y;
      }
    }
    const wd = Math.hypot(wx - c.x, wy - c.y);
    if (wd < 1) return;
    const speed = def.speed * (def.terrainSpeed[terrainAtPoint(this.map, c.x, c.y)] ?? 1) * speedMul * (this.structures.length > 0 ? this.tarSlow(c.x, c.y, WILD_TEAM) : 1);
    const step = Math.min(speed * dt, wd);
    const dx = ((wx - c.x) / wd) * step;
    const dy = ((wy - c.y) / wd) * step;
    let p = moveCircle(this.map, c.x, c.y, c.radius, dx, dy);
    // Raiders storm the hangar they're raiding.
    const letIn = c.state === 'raid' ? c.raidTeam : NO_TEAM;
    if (this.nearAnyPad(p.x, p.y, c.radius, letIn)) {
      // Slide along the edge of the pad instead of stepping on it.
      const sx = moveCircle(this.map, c.x, c.y, c.radius, dx, 0);
      const sy = moveCircle(this.map, c.x, c.y, c.radius, 0, dy);
      if (!this.nearAnyPad(sx.x, sx.y, c.radius, letIn)) p = sx;
      else if (!this.nearAnyPad(sy.x, sy.y, c.radius, letIn)) p = sy;
      else return;
    }
    // Mechs and structures are solid.
    for (const m of this.mechs) {
      if (!m.alive) continue;
      const d = Math.hypot(p.x - m.x, p.y - m.y);
      const overlap = m.def.radius + c.radius - d;
      if (overlap > 0 && d > 0.01) p = moveCircle(this.map, p.x, p.y, c.radius, ((p.x - m.x) / d) * overlap, ((p.y - m.y) / d) * overlap);
    }
    if (this.structures.length > 0) {
      const body = { x: p.x, y: p.y };
      this.pushOutOfStructures(body, c.radius, WILD_TEAM, 0);
      p = body;
    }
    const moved = Math.hypot(p.x - c.x, p.y - c.y);
    c.vx = (p.x - c.x) / dt;
    c.vy = (p.y - c.y) / dt;
    c.stride += moved;
    c.moving = moved > 0.05;
    if (c.moving) c.facing = Math.atan2(dy, dx);
    c.x = p.x;
    c.y = p.y;
  }

  private damageCreature(c: Creature, amount: number, x: number, y: number, source: DamageSource): void {
    const def = CREATURES[c.species];
    c.hp = Math.max(0, c.hp - amount);
    c.lastHitAgo = 0;
    c.submerged = false;
    this.events.push({ type: 'hit', targetId: c.id, x, y, damage: amount, attackerId: source.pilotId });
    // It goes for whoever hurt it (if they're not too far from its den).
    const attacker = this.pilotById(source.pilotId);
    if (attacker?.alive && c.hp > 0 && c.state !== 'raid') {
      const prey = this.creaturePrey(attacker.mechId ?? attacker.id);
      const den = this.denOf(c);
      if (prey && !this.nearAnyPad(prey.x, prey.y) && Math.hypot(prey.x - den.x, prey.y - den.y) < def.leash * 1.25) {
        c.state = 'hunt';
        c.targetId = prey.entity.id;
        if (def.packHunt) this.rallyPack(c, prey.entity.id);
      }
    }
    if (c.hp > 0) return;
    c.alive = false;
    c.respawnTimer = def.respawnSeconds;
    c.attacking = 0;
    c.pounce = 0;
    c.targetId = null;
    this.creaturePaths.delete(c.id);
    this.gainXp(source.pilotId, creatureXp(c.species));
    this.giveCredits(source.pilotId, Math.round(CREDITS.creatureKilled * (def.reward ?? 1)), c.species);
    this.events.push({ type: 'destroyed', targetId: c.id, x: c.x, y: c.y });
    this.events.push({ type: 'creatureKilled', creatureId: c.id, species: c.species, killerId: source.pilotId, x: c.x, y: c.y });
  }

  // ───────────────────────────── base defense ─────────────────────────────

  /**
   * Base Defense: each team's first hangar becomes its base. A hangar building (the "core" to
   * destroy) stands along the back edge of the pad, the edge away from the middle of the map, with
   * the mech bays in front of it; build spots ring the pad and the hangar terminal stands on its
   * open half. The area around it is cleared of trees and rocks and dried out. Every pilot gets
   * starting credits. Call after the hangar rosters and before the map is drawn.
   */
  addBases(bases: readonly { team: number; slot: number }[]): void {
    const cx = mapPixelWidth(this.map) / 2;
    const cy = mapPixelHeight(this.map) / 2;
    const ts = this.map.tileSize;
    const W = mapPixelWidth(this.map);
    const H = mapPixelHeight(this.map);
    for (const { team, slot } of bases) {
      const pad = this.padHalf(slot);
      const hx = (pad.halfWidth + 0.5) * ts;
      const hy = (pad.halfHeight + 0.5) * ts;
      const s = this.spawnPoint(slot);
      const side = cx >= s.x ? 1 : -1; // toward the middle, across
      const back = cy >= s.y ? -1 : 1; // away from the middle
      this.padBacks.set(slot, back);
      // Move what's already on the pad to the turned-around layout.
      for (const m of this.mechs) if (m.homeSlot === slot && m.pilotId === null) Object.assign(m, this.bayPosition(slot, m.bay));
      for (const p of this.pilots) if (p.hangar === slot && p.mechId === null) Object.assign(p, this.pilotHome(p));
      this.clearBaseArea(s.x, s.y, Math.hypot(hx, hy) + BASE_LAYOUT.spotMargin + 50);
      const core = this.makeStructure('core', team, null, null, s.x, s.y + back * hy, back > 0 ? Math.PI / 2 : -Math.PI / 2);
      const base: Base = {
        team,
        slot,
        coreId: core.id,
        terminalX: s.x - side * BASE_LAYOUT.terminalSide,
        terminalY: s.y - back * BASE_LAYOUT.terminalFront,
        spots: [],
      };
      const m = BASE_LAYOUT.spotMargin;
      for (const { u, v } of BUILD_SPOTS) {
        const sx = s.x + u * side * (hx + m);
        const sy = s.y - v * back * (hy + m);
        if (sx < 30 || sy < 30 || sx > W - 30 || sy > H - 30 || this.nearAnyPad(sx, sy, 24)) continue;
        // Outward from the pad: straight out along the sides, diagonally at the corners.
        const ox = Math.abs(u) >= 0.99 ? u * side : 0;
        const oy = Math.abs(v) >= 0.99 ? -Math.sign(v) * back : 0;
        base.spots.push({ id: this.nextId++, team, x: sx, y: sy, facing: Math.atan2(oy, ox), structureId: null });
      }
      this.bases.push(base);
    }
    for (const p of this.pilots) if (this.baseOf(p.team)) p.credits = CREDITS.start;
  }

  /** Open, dry ground around a base: no trees, rocks, bushes or water within radius. */
  private clearBaseArea(x: number, y: number, radius: number): void {
    const doomed: Prop[] = [];
    this.map.propIndex.forEachIn(x - radius, y - radius, x + radius, y + radius, (p) => {
      if (propGap(p, x, y) < radius) doomed.push(p);
    });
    for (const p of doomed) removeProp(this.map, p);
    const ts = this.map.tileSize;
    const clearing = BIOMES[this.map.environment].clearing;
    const r = Math.ceil(radius / ts) + 1;
    const ctx = Math.floor(x / ts);
    const cty = Math.floor(y / ts);
    for (let oy = -r; oy <= r; oy++) {
      for (let ox = -r; ox <= r; ox++) {
        const tx = ctx + ox;
        const ty = cty + oy;
        if (!inBounds(this.map, tx, ty) || Math.hypot(tileCenter(tx, ts) - x, tileCenter(ty, ts) - y) > radius + ts) continue;
        const i = tileIndex(this.map, tx, ty);
        const t = this.map.terrain[i];
        if (t === Terrain.DeepWater || t === Terrain.ShallowWater || t === Terrain.Mud) this.map.terrain[i] = clearing;
      }
    }
  }

  private makeStructure(kind: StructureKind, team: number, ownerId: number | null, spotId: number | null, x: number, y: number, facing: number): Structure {
    const def = STRUCTURES[kind];
    const blocks: { x: number; y: number }[] = [];
    // Walls and the hangar building are rows of blocks, across the way they face.
    const row = kind === 'wall' ? { n: WALL.blocks, gap: WALL.gap } : kind === 'core' ? { n: BASE_LAYOUT.hangarBlocks, gap: BASE_LAYOUT.hangarGap } : null;
    if (row) {
      const t = facing + Math.PI / 2;
      for (let i = 0; i < row.n; i++) {
        const o = (i - (row.n - 1) / 2) * row.gap;
        blocks.push({ x: x + Math.cos(t) * o, y: y + Math.sin(t) * o });
      }
    } else blocks.push({ x, y });
    const st: Structure = {
      id: this.nextId++,
      kind,
      team,
      ownerId,
      spotId,
      x,
      y,
      level: 1,
      hp: def.hp[0],
      maxHp: def.hp[0],
      alive: true,
      radius: def.radius,
      height: STRUCTURE_HEIGHT[kind],
      aim: facing,
      cooldown: 0.5,
      targetId: null,
      firedAgo: 99,
      lastHitAgo: 99,
      spent: def.cost,
      timer: 0,
      mineIds: [],
      blocks,
      armor: 0,
      shieldLevel: 0,
      shield: 0,
      shieldMax: 0,
    };
    this.structures.push(st);
    return st;
  }

  baseOf(team: number): Base | undefined {
    return this.bases.find((b) => b.team === team);
  }

  structureById(id: number | null): Structure | undefined {
    return id === null ? undefined : this.structures.find((s) => s.id === id);
  }

  /** A team's base core (alive or destroyed). */
  coreOf(team: number): Structure | undefined {
    const base = this.baseOf(team);
    return base ? this.structureById(base.coreId) : undefined;
  }

  /**
   * What a pilot (on foot or in a mech) can use with the number keys right now: a build spot of its
   * team, or its core terminal (within reach). Null when there's nothing there, or when flying.
   */
  buildTargetFor(pilot: Pilot): { base: Base; spot: BuildSpot | null; terminal: boolean } | null {
    if (!pilot.alive || pilot.boarding) return null;
    const mech = this.mechById(pilot.mechId);
    if ((mech ? mech.altitude : pilot.altitude) > 4) return null;
    const base = this.baseOf(pilot.team);
    if (!base) return null;
    const core = this.structureById(base.coreId);
    if (!core?.alive) return null;
    const reach = BASE_LAYOUT.reach + (mech ? mech.def.radius : pilot.radius);
    if (Math.hypot(base.terminalX - pilot.x, base.terminalY - pilot.y) < reach) return { base, spot: null, terminal: true };
    let best: BuildSpot | null = null;
    let bestD = reach;
    for (const spot of base.spots) {
      const d = Math.hypot(spot.x - pilot.x, spot.y - pilot.y);
      if (d < bestD) {
        bestD = d;
        best = spot;
      }
    }
    return best ? { base, spot: best, terminal: false } : null;
  }

  /** Number key: build, upgrade or sell at a spot, or buy a core upgrade at the terminal. */
  private useBuildKey(pilot: Pilot, key: number): void {
    const at = this.buildTargetFor(pilot);
    if (!at) return;
    const fail = (reason: string): void => {
      this.events.push({ type: 'buildFailed', pilotId: pilot.id, reason });
    };
    const pay = (cost: number): boolean => {
      if (pilot.credits < cost) {
        fail(`Not enough credits (${Math.ceil(cost - pilot.credits)} more needed)`);
        return false;
      }
      pilot.credits -= cost;
      return true;
    };
    const core = this.structureById(at.base.coreId)!;
    if (at.terminal) {
      const upgrade = CORE_MENU[key - 1];
      if (!upgrade) return;
      const level = upgrade === 'armor' ? core.armor : core.shieldLevel;
      if (level >= STRUCTURE_MAX_LEVEL) return fail(`${CORE_UPGRADES[upgrade].name} is at the top level`);
      if (!pay(CORE_UPGRADES[upgrade].cost[level])) return;
      if (upgrade === 'armor') core.armor++;
      else {
        core.shieldLevel++;
        core.shieldMax = CORE_SHIELD.capacity[core.shieldLevel];
        core.shield = core.shieldMax;
      }
      this.events.push({ type: 'coreUpgraded', team: core.team, upgrade, level: level + 1, pilotId: pilot.id });
      return;
    }
    const spot = at.spot!;
    const built = this.structureById(spot.structureId);
    if (!built) {
      const kind = BUILD_MENU[key - 1];
      if (!kind) return;
      if (!pay(STRUCTURES[kind].cost)) return;
      const st = this.makeStructure(kind, pilot.team, pilot.id, spot.id, spot.x, spot.y, spot.facing);
      spot.structureId = st.id;
      this.statsFor(pilot.id).built++;
      if (kind === 'mines') this.layMines(st, MINE_FIELD.mines[0]);
      this.events.push({ type: 'structureBuilt', structureId: st.id, kind, team: st.team, pilotId: pilot.id, x: st.x, y: st.y });
      return;
    }
    if (key === 1) {
      const cost = upgradeCost(built.kind as Exclude<StructureKind, 'core'>, built.level);
      if (cost === null) return fail(`${STRUCTURES[built.kind].name} is at the top level`);
      if (!pay(cost)) return;
      built.level++;
      built.spent += cost;
      const hp = STRUCTURES[built.kind].hp[built.level - 1];
      built.hp += hp - built.maxHp;
      built.maxHp = hp;
      if (built.kind === 'mines') built.timer = 0;
      this.events.push({ type: 'structureUpgraded', structureId: built.id, level: built.level, pilotId: pilot.id, x: built.x, y: built.y });
    } else if (key === 2) {
      // Sell: a share back, less for a damaged one.
      const health = built.maxHp > 0 ? built.hp / built.maxHp : 1;
      const refund = Math.floor(built.spent * CREDITS.refund * health);
      pilot.credits += refund;
      this.removeStructure(built);
      this.events.push({ type: 'structureSold', structureId: built.id, kind: built.kind, pilotId: pilot.id, refund, x: built.x, y: built.y });
    }
  }

  /** Credits for a pilot (Base Defense only). A reason makes the client show it. */
  private giveCredits(pilotId: number | null, amount: number, reason?: string): void {
    if (this.bases.length === 0) return;
    const pilot = this.pilotById(pilotId);
    if (!pilot || amount <= 0) return;
    pilot.credits += amount;
    if (reason) this.events.push({ type: 'credits', pilotId: pilot.id, amount: Math.round(amount), reason });
  }

  private removeStructure(st: Structure): void {
    st.alive = false;
    for (const id of st.mineIds) {
      const i = this.bullets.findIndex((b) => b.id === id);
      if (i >= 0) this.bullets.splice(i, 1);
    }
    st.mineIds = [];
    for (const base of this.bases) for (const spot of base.spots) if (spot.structureId === st.id) spot.structureId = null;
    if (st.kind !== 'core') {
      const i = this.structures.indexOf(st);
      if (i >= 0) this.structures.splice(i, 1);
    }
  }

  private damageStructure(st: Structure, amount: number, x: number, y: number, source: DamageSource): void {
    if (st.maxHp <= 0) return;
    let soaked = 0;
    if (st.kind === 'core') {
      amount *= (1 - st.armor * CORE_ARMOR_PER_LEVEL) * siegeScale(this.time);
      soaked = Math.min(st.shield, amount);
      st.shield -= soaked;
      amount -= soaked;
      this.events.push({ type: 'coreHit', team: st.team, x, y });
    }
    const dealt = Math.min(st.hp, amount);
    st.hp = Math.max(0, st.hp - amount);
    st.lastHitAgo = 0;
    const attacker = this.pilotById(source.pilotId);
    if (attacker && attacker.team !== st.team) {
      const stats = this.statsFor(attacker.id);
      if (st.kind === 'core') {
        stats.coreDamage += dealt + soaked;
        this.giveCredits(attacker.id, (dealt + soaked) * CREDITS.coreDamage);
      } else stats.structureDamage += dealt;
      this.gainXp(attacker.id, (dealt + soaked) * XP.perDamage * 0.5);
    }
    this.events.push({ type: 'hit', targetId: st.id, x, y, damage: dealt + soaked, attackerId: source.pilotId });
    if (st.hp > 0) return;
    const killer = attacker && attacker.team !== st.team ? attacker.id : null;
    this.removeStructure(st);
    if (killer !== null && st.kind !== 'core') {
      this.gainXp(killer, STRUCTURE_XP);
      this.giveCredits(killer, CREDITS.structureDestroyed, 'structure destroyed');
    }
    this.events.push({ type: 'destroyed', targetId: st.id, x: st.x, y: st.y });
    this.events.push({ type: 'explosion', x: st.x, y: st.y, radius: st.kind === 'core' ? 90 : 40 });
    this.events.push({ type: 'structureDestroyed', structureId: st.id, kind: st.kind, team: st.team, killerId: killer, x: st.x, y: st.y });
  }

  /** Speed factor for something of `team` standing at (x, y): enemy tar pits slow it down. */
  tarSlow(x: number, y: number, team: number): number {
    let f = 1;
    for (const st of this.structures) {
      if (st.kind !== 'tarPit' || !st.alive || this.sameTeam(team, st.team)) continue;
      if (Math.hypot(st.x - x, st.y - y) < TAR_PIT.radius[st.level - 1]) f = Math.min(f, TAR_PIT.slow[st.level - 1]);
    }
    return f;
  }

  /** Solid structures push bodies out (own walls let their team through; anything flying above passes over). */
  private pushOutOfStructures(body: { x: number; y: number }, radius: number, team: number, altitude: number): void {
    for (const st of this.structures) {
      if (!st.alive || !STRUCTURES[st.kind].solid || altitude > st.height) continue;
      if (st.kind === 'wall' && this.sameTeam(team, st.team)) continue;
      for (const k of st.blocks) {
        const min = st.radius + radius;
        const dx = body.x - k.x;
        const dy = body.y - k.y;
        if (Math.abs(dx) >= min || Math.abs(dy) >= min) continue;
        const d = Math.hypot(dx, dy);
        if (d >= min) continue;
        const nx = d > 1e-6 ? dx / d : 1;
        const ny = d > 1e-6 ? dy / d : 0;
        const p = moveCircle(this.map, body.x, body.y, radius, nx * (min - d), ny * (min - d));
        body.x = p.x;
        body.y = p.y;
      }
    }
  }

  private updateBases(dt: number): void {
    for (const p of this.pilots) if (this.baseOf(p.team)) p.credits += CREDITS.perSecond * dt;
    for (let i = this.structures.length - 1; i >= 0; i--) {
      const st = this.structures[i];
      if (!st.alive) continue;
      st.lastHitAgo += dt;
      st.firedAgo += dt;
      const def = STRUCTURES[st.kind];
      if (def.turret) this.updateTurret(st, def.turret, dt);
      else if (st.kind === 'mines') this.updateMineField(st, dt);
      else if (st.kind === 'empPlate') this.updateEmpPlate(st, dt);
      else if (st.kind === 'core' && st.shieldMax > 0 && st.lastHitAgo > CORE_SHIELD.calmSeconds) st.shield = Math.min(st.shieldMax, st.shield + CORE_SHIELD.regen * dt);
    }
    if (this.raidSize > 0 && this.dens.length > 0) {
      this.raidTimer -= dt;
      if (this.raidTimer <= 0) {
        this.raidTimer = RAIDS.every;
        this.startRaid();
      }
    }
  }

  /** Something a turret can shoot at. */
  private turretTargets(st: Structure, t: TurretDef, air = t.targets === 'air'): { id: number; x: number; y: number; vx: number; vy: number; altitude: number; height: number; radius: number; entity: Damageable }[] {
    const out: ReturnType<World['turretTargets']> = [];
    const fits = (altitude: number) => (air ? altitude > AIR_ALTITUDE : altitude <= AIR_ALTITUDE);
    for (const p of this.pilots) {
      if (!p.alive || p.mechId !== null || p.boarding || this.sameTeam(st.team, p.team) || p.spawnShield > 0 || this.isSafeInHangar(p) || !fits(p.altitude) || this.inSmoke(p.x, p.y)) continue;
      out.push({ id: p.id, x: p.x, y: p.y, vx: 0, vy: 0, altitude: p.altitude, height: PILOT.height, radius: p.radius, entity: p });
    }
    for (const m of this.mechs) {
      if (!m.alive || m.pilotId === null) continue;
      const team = this.mechTeam(m);
      if (team === NO_TEAM || this.sameTeam(st.team, team) || !fits(m.altitude) || this.inSmoke(m.x, m.y)) continue;
      out.push({ id: m.id, x: m.x, y: m.y, vx: m.vx, vy: m.vy, altitude: m.altitude, height: m.def.height, radius: m.def.radius, entity: m });
    }
    if (!air) {
      for (const c of this.creatures) {
        if (!c.alive || c.submerged) continue;
        out.push({ id: c.id, x: c.x, y: c.y, vx: c.vx, vy: c.vy, altitude: 0, height: c.height, radius: c.radius, entity: c });
      }
    }
    return out;
  }

  private updateTurret(st: Structure, t: TurretDef, dt: number): void {
    st.cooldown = Math.max(0, st.cooldown - dt);
    const range = t.range;
    let targets = this.turretTargets(st, t);
    const visible = (e: (typeof targets)[number]) => Math.hypot(e.x - st.x, e.y - st.y) < range + e.radius && !traceProps(this.map, st.x, st.y, e.x, e.y);
    // Keep the current target while it's in range; otherwise the nearest one.
    let target = targets.find((e) => e.id === st.targetId && visible(e));
    if (!target) {
      let bestD = Infinity;
      for (const e of targets) {
        const d = Math.hypot(e.x - st.x, e.y - st.y);
        if (d < bestD && visible(e)) {
          bestD = d;
          target = e;
        }
      }
    }
    // Flak: nothing flying in range, so take on the ground (for less damage).
    let scale = 1;
    if (!target && t.groundScale) {
      targets = this.turretTargets(st, t, false);
      let bestD = Infinity;
      for (const e of targets) {
        const d = Math.hypot(e.x - st.x, e.y - st.y);
        if (d < bestD && visible(e)) {
          bestD = d;
          target = e;
        }
      }
    }
    if (target && t.groundScale && target.altitude <= AIR_ALTITUDE) scale = t.groundScale;
    st.targetId = target?.id ?? null;
    if (!target) return;
    const dist = Math.hypot(target.x - st.x, target.y - st.y);
    const lead = t.speed > 0 ? Math.min(1, dist / t.speed) : 0;
    const ax = target.x + target.vx * lead;
    const ay = target.y + target.vy * lead;
    const want = Math.atan2(ay - st.y, ax - st.x);
    const diff = angleDiff(want, st.aim);
    st.aim += Math.max(-t.turn * dt, Math.min(t.turn * dt, diff));
    if (Math.abs(angleDiff(want, st.aim)) > 0.15 || st.cooldown > 0) return;
    st.cooldown = t.interval;
    st.firedAgo = 0;
    const damage = t.damage * levelScale(st.kind, st.level) * scale;
    const name = STRUCTURES[st.kind].name;
    if (t.projectile === 'tesla') {
      this.fireTesla(st, t, target, targets, damage, name);
      return;
    }
    // Shots leave the muzzle and fly at the middle of the target's body.
    const angle = Math.atan2(ay - st.y, ax - st.x) + this.rng.float(-t.spread, t.spread);
    const mx = st.x + Math.cos(st.aim) * st.radius;
    const my = st.y + Math.sin(st.aim) * st.radius;
    const aimDistance = Math.hypot(ax - st.x, ay - st.y);
    const kind = t.projectile === 'bullet' ? 'bullet' : t.projectile === 'rocket' ? 'rocket' : 'shell';
    this.spawnBullet({
      ownerId: st.ownerId ?? st.id,
      ownerTeam: st.team,
      weapon: name,
      ownerMechId: null,
      kind,
      x: mx,
      y: my,
      angle,
      speed: t.speed,
      range: kind === 'rocket' ? Math.max(60, aimDistance + 10) : range * 1.15,
      damage,
      splash: t.splash,
      treeMultiplier: 0.5,
      mechMultiplier: t.mechScale,
      startHeight: t.muzzle,
      aimDistance,
      endHeight: target.altitude + target.height * 0.5,
    });
    this.events.push({ type: 'shot', ownerId: st.id, x: mx, y: my, angle, kind, height: t.muzzle });
  }

  /** Lightning: hits the target, then jumps to the next nearest enemies; knocks out mechs briefly. */
  private fireTesla(st: Structure, t: TurretDef, first: ReturnType<World['turretTargets']>[number], all: ReturnType<World['turretTargets']>, damage: number, name: string): void {
    const hit = [first];
    let last = first;
    for (let i = 0; i < (t.chain ?? 0); i++) {
      let next: typeof first | undefined;
      let bestD = t.chainRange ?? 0;
      for (const e of all) {
        if (hit.includes(e)) continue;
        const d = Math.hypot(e.x - last.x, e.y - last.y);
        if (d < bestD && !traceProps(this.map, last.x, last.y, e.x, e.y)) {
          bestD = d;
          next = e;
        }
      }
      if (!next) break;
      hit.push(next);
      last = next;
    }
    const source = { pilotId: this.pilotById(st.ownerId) ? st.ownerId : null, weapon: name };
    this.events.push({ type: 'tesla', structureId: st.id, points: hit.map((e) => ({ x: e.x, y: e.y - e.altitude - e.height * 0.5 })) });
    hit.forEach((e, i) => {
      const isMech = 'def' in e.entity;
      this.damage(e.entity, damage * Math.pow(0.75, i) * (isMech ? t.mechScale : 1), e.x, e.y, source);
      if (isMech && t.emp && e.entity.alive) {
        const m = e.entity as Mech;
        m.empTimer = Math.max(m.empTimer, t.emp);
        m.salvos = [];
        this.events.push({ type: 'emp', mechId: m.id, seconds: t.emp });
      }
    });
  }

  /** Lays up to `count` mines around a mine field's spot. */
  private layMines(st: Structure, count: number): void {
    for (let n = 0; n < count; n++) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const a = this.rng.float(0, Math.PI * 2);
        const d = this.rng.float(8, MINE_FIELD.spread);
        const x = st.x + Math.cos(a) * d;
        const y = st.y + Math.sin(a) * d;
        if (circleHitsSolid(this.map, x, y, 4) || this.bullets.some((b) => st.mineIds.includes(b.id) && Math.hypot(b.x - x, b.y - y) < 14)) continue;
        this.spawnBullet({
          ownerId: st.ownerId ?? st.id,
          ownerTeam: st.team,
          weapon: STRUCTURES.mines.name,
          ownerMechId: null,
          kind: 'mine',
          x,
          y,
          angle: 0,
          speed: 0,
          range: 0,
          life: Infinity,
          damage: MINE_FIELD.damage * levelScale('mines', st.level),
          splash: MINE_FIELD.splash,
          treeMultiplier: 0,
          mechMultiplier: 1,
          startHeight: 0,
          aimDistance: 1,
          fuse: MINE.armSeconds,
        });
        st.mineIds.push(this.bullets[this.bullets.length - 1].id);
        break;
      }
    }
  }

  /** Mines that went off are re-laid one at a time. */
  private updateMineField(st: Structure, dt: number): void {
    st.mineIds = st.mineIds.filter((id) => this.bullets.some((b) => b.id === id));
    const want = MINE_FIELD.mines[st.level - 1];
    if (st.mineIds.length >= want) {
      st.timer = MINE_FIELD.relaySeconds;
      return;
    }
    st.timer -= dt;
    if (st.timer > 0) return;
    st.timer = MINE_FIELD.relaySeconds;
    this.layMines(st, 1);
  }

  /** An enemy mech stepping on a charged plate is knocked out; then it recharges. */
  private updateEmpPlate(st: Structure, dt: number): void {
    st.timer = Math.max(0, st.timer - dt);
    if (st.timer > 0) return;
    const victims = this.mechs.filter((m) => m.alive && m.pilotId !== null && m.altitude < 4 && !this.sameTeam(st.team, this.mechTeam(m)) && Math.hypot(m.x - st.x, m.y - st.y) < EMP_PLATE.radius + m.def.radius);
    if (victims.length === 0) return;
    const seconds = EMP_PLATE.seconds[st.level - 1];
    st.timer = EMP_PLATE.rearm[st.level - 1];
    st.firedAgo = 0;
    for (const m of victims) {
      m.empTimer = Math.max(m.empTimer, seconds);
      m.salvos = [];
      this.events.push({ type: 'emp', mechId: m.id, seconds });
    }
  }

  /** Some creatures leave their dens to attack a base (the bases take turns). */
  private startRaid(): void {
    const base = this.bases[this.raids++ % this.bases.length];
    const core = this.structureById(base.coreId);
    if (!core?.alive) return;
    const idle = this.creatures.filter((c) => c.alive && c.state === 'idle');
    idle.sort((a, b) => Math.hypot(a.x - core.x, a.y - core.y) - Math.hypot(b.x - core.x, b.y - core.y));
    const raiders = idle.slice(0, this.raidSize);
    if (raiders.length === 0) return;
    for (const c of raiders) {
      c.state = 'raid';
      c.raidTeam = base.team;
      c.targetId = null;
      this.creaturePaths.delete(c.id);
    }
    this.events.push({ type: 'raid', team: base.team, count: raiders.length, species: raiders[0].species });
  }

  /** A raider marches on the core, attacking pilots and mechs of that team that get close, and anything built in its way. */
  private updateRaider(c: Creature, def: CreatureDef, dt: number): void {
    const core = this.coreOf(c.raidTeam);
    if (!core?.alive) {
      c.state = 'return';
      return;
    }
    // Defenders close by come first.
    let prey: { x: number; y: number; radius: number; entity: Damageable } | null = null;
    let bestD = 110;
    for (const p of this.pilots) {
      if (p.team !== c.raidTeam) continue;
      const pr = this.creaturePrey(p.mechId ?? p.id);
      if (!pr || pr.altitude > WILDLIFE.maxAltitude) continue;
      const d = Math.hypot(pr.x - c.x, pr.y - c.y) - pr.radius;
      if (d < bestD) {
        bestD = d;
        prey = pr;
      }
    }
    // Otherwise whatever structure of theirs is closest (walls in the way included), or the core.
    if (!prey) {
      let best = Infinity;
      for (const k of core.blocks) {
        const d = Math.hypot(k.x - c.x, k.y - c.y) - core.radius;
        if (d < best) {
          best = d;
          prey = { x: k.x, y: k.y, radius: core.radius, entity: core };
        }
      }
      for (const st of this.structures) {
        if (!st.alive || st.maxHp <= 0 || st.team !== c.raidTeam) continue;
        for (const k of st.blocks) {
          const d = Math.hypot(k.x - c.x, k.y - c.y) - st.radius;
          if (d < Math.min(best, 40)) {
            best = d;
            prey = { x: k.x, y: k.y, radius: st.radius, entity: st };
          }
        }
      }
    }
    const target = prey!;
    const d = Math.hypot(target.x - c.x, target.y - c.y);
    const gap = d - target.radius - c.radius;
    c.targetId = target.entity.id;
    if (gap <= def.reach + 2) {
      c.facing = Math.atan2(target.y - c.y, target.x - c.x);
      if (c.attackCooldown <= 0) {
        if ('blocks' in target.entity) {
          c.attackCooldown = def.interval;
          c.attacking = 0.35;
          this.events.push({ type: 'creatureAttack', creatureId: c.id, species: c.species, targetId: target.entity.id, x: target.x, y: target.y });
          this.damage(target.entity, def.damage * def.mechScale * 1.5, target.x, target.y, { pilotId: null, weapon: def.name });
        } else this.creatureAttack(c, def, target.entity as Pilot | Mech, target.x, target.y);
      }
    } else this.creatureMove(c, def, target.x, target.y, 1, dt, d);
    c.submerged = false;
  }

  // ───────────────────────────── damage ─────────────────────────────

  /**
   * Damages a tree, building or car. Buildings shrug off bullets and take more from blasts. A car
   * that is destroyed blows up (hurting everyone near it, chain reactions included), credited to
   * whoever destroyed it.
   */
  damageProp(prop: Prop, damage: number, fromAngle: number, by: number | null = null, explosive = false): void {
    if (prop.maxHp <= 0 || !this.map.props.includes(prop)) return;
    if (prop.kind === PropKind.Building) damage *= explosive ? CITY_DAMAGE.buildingBlast : CITY_DAMAGE.buildingBullet;
    const hp = (this.propHp.get(prop.id) ?? prop.maxHp) - damage;
    if (hp > 0) {
      const before = this.propHp.get(prop.id) ?? prop.maxHp;
      this.propHp.set(prop.id, hp);
      // Don't flood events for tiny continuous damage (mechs leaning on a tree).
      if (damage >= 2 || Math.floor(before / 10) !== Math.floor(hp / 10)) this.events.push({ type: 'propHit', propId: prop.id, x: prop.x, y: prop.y });
      return;
    }
    this.propHp.delete(prop.id);
    this.felled.add(prop.id);
    removeProp(this.map, prop);
    this.events.push({ type: 'propDestroyed', propId: prop.id, x: prop.x, y: prop.y, angle: fromAngle });
    if (prop.kind === PropKind.Car) {
      const blast = {
        ...CAR_BLAST_BULLET,
        id: this.nextId++,
        ownerId: by ?? -1,
        x: prop.x,
        y: prop.y,
      };
      this.detonate(blast, prop.x, prop.y, 8);
    }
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
    if ('species' in entity) {
      this.damageCreature(entity, amount, x, y, source);
      return;
    }
    if ('blocks' in entity) {
      this.damageStructure(entity, amount, x, y, source);
      return;
    }
    const isMech = 'def' in entity;
    const isPilot = !isMech && 'slot' in entity;
    if (isMech && this.isParkedInHangar(entity)) return;
    if (isPilot && (entity.spawnShield > 0 || this.isSafeInHangar(entity))) return;
    if (isMech && this.hasPerk(this.pilotById(entity.pilotId), 'plating')) amount *= 0.88;
    // A force field soaks up damage until it gives out.
    if (isMech && entity.shieldTime > 0 && entity.shieldHp > 0) {
      const soaked = Math.min(entity.shieldHp, amount);
      entity.shieldHp -= soaked;
      amount -= soaked;
      this.events.push({ type: 'shieldHit', mechId: entity.id, x, y });
      if (entity.shieldHp <= 0) this.dropShield(entity);
      if (amount <= 0) return;
    }
    const dealt = Math.min(entity.hp, amount);
    entity.hp = Math.max(0, entity.hp - amount);
    if (isMech) entity.lastHitAgo = 0;
    if (isPilot) entity.lastHitAgo = 0;
    const attacker = source.pilotId;
    // Only damage to piloted mechs earns anything: not empty mechs (no farming parked ones), not pilots on foot.
    if (attacker !== null && isMech && entity.pilotId !== null) {
      this.statsFor(attacker).damageDealt += dealt;
      if (attacker !== entity.id && !(isMech && entity.pilotId === attacker)) this.gainXp(attacker, dealt * XP.perDamage);
    }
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
    pilot.poisoned = 0;
    pilot.held = 0;
    pilot.respawnTimer = this.hasPerk(pilot, 'quickRespawn') ? 2.5 : PILOT.respawnSeconds;
    pilot.boarding = null;
    // XP and perks stay for the match.
    pilot.altitude = 0;
    const res = this.mechs.find((m) => m.reservedBy === pilot.id);
    if (res) res.reservedBy = null;
    // Only mechs count: taking down a pilot on foot gives no kill, points, XP or credits.
    const killer = source.pilotId !== null && source.pilotId !== pilot.id ? source.pilotId : null;
    this.events.push({ type: 'destroyed', targetId: pilot.id, x: pilot.x, y: pilot.y });
    this.events.push({ type: 'killed', victimId: pilot.id, killerId: killer, weapon: source.weapon, x: pilot.x, y: pilot.y });
  }

  /** A destroyed mech explodes and throws its pilot out at full health. That mech type is on cooldown for its hangar. */
  private destroyMech(mech: Mech, source: DamageSource): void {
    const pilot = this.pilots.find((p) => p.id === mech.pilotId);
    if (pilot) {
      pilot.mechId = null;
      const spot = this.freeSpotAround(mech.x, mech.y, mech.def.radius + pilot.radius + 6, pilot.radius, this.rng.float(0, Math.PI * 2));
      pilot.x = spot.x;
      pilot.y = spot.y;
      pilot.hp = pilot.maxHp;
    }
    for (const p of this.pilots) if (p.boarding?.mechId === mech.id) p.boarding = null;
    // Only a mech with someone inside counts (no farming points off empty mechs).
    const killer = pilot && source.pilotId !== null && source.pilotId !== pilot.id ? source.pilotId : null;
    // A kill for whoever destroyed it, a death for whoever was inside (however it was destroyed).
    if (pilot) this.statsFor(pilot.id).deaths++;
    if (killer !== null) {
      this.statsFor(killer).kills++;
      this.statsFor(killer).mechsDestroyed++;
      this.gainXp(killer, XP.mechDestroyed);
      this.giveCredits(killer, CREDITS.mechDestroyed, 'mech destroyed');
    }
    mech.pilotId = null;
    mech.reservedBy = null;
    mech.salvos = [];
    mech.boosting = false;
    // Crate weapons and upgrade cores are lost with the mech.
    mech.special = null;
    mech.upgrades = { armor: 0, speed: 0, damage: 0, fuel: 0 };
    mech.maxHp = mech.def.maxHp;
    mech.empTimer = 0;
    // Mech gear is lost too.
    mech.overdrive = false;
    mech.repairKits = 0;
    mech.defense = null;
    mech.defenseCharges = 0;
    mech.defenseCooldown = 0;
    mech.shieldTime = 0;
    mech.shieldHp = 0;
    mech.frameBonus = 0;
    // Quick return: any pilot of that hangar with the perk brings its mechs back sooner.
    const quick = this.pilots.some((p) => p.hangar === mech.homeSlot && this.hasPerk(p, 'quickReturn'));
    this.cooldowns.set(mech.id, Math.max(1, MECH_COOLDOWN_SECONDS - (quick ? 5 : 0)));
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

/** How far a shot may pass above a head or below the feet and still count. */
const HIT_SLACK = 4;
/** How much deeper than wide a body's footprint is, as a share of its height (see bodyHit). */
const BODY_DEPTH = 0.4;

/**
 * When a shot moving from (x0, y0) at height h0 to (x1, y1) at height h1 passes through an upright
 * body: feet at (cx, cy), radius r, from alt up to alt + height. Returns the earliest moment along
 * the segment (0..1), or -1.
 */
function bodyHit(x0: number, y0: number, h0: number, x1: number, y1: number, h1: number, cx: number, cy: number, r: number, alt: number, height: number): number {
  // The footprint is an oval, deeper up and down the map than across: in this view a body stands
  // up over the ground behind it, so a shot passing just behind (or in front of) it looks like a hit.
  const squash = r / (r + height * BODY_DEPTH);
  const dx = x1 - x0;
  const dy = (y1 - y0) * squash;
  const fx = x0 - cx;
  const fy = (y0 - cy) * squash;
  const a = dx * dx + dy * dy;
  const c = fx * fx + fy * fy - r * r;
  let tIn = 0;
  let tOut = 1;
  if (a === 0) {
    if (c > 0) return -1;
  } else {
    const b = 2 * (fx * dx + fy * dy);
    const disc = b * b - 4 * a * c;
    if (disc < 0) return -1;
    const sq = Math.sqrt(disc);
    tIn = Math.max(0, (-b - sq) / (2 * a));
    tOut = Math.min(1, (-b + sq) / (2 * a));
    if (tIn > tOut) return -1;
  }
  const lo = alt - HIT_SLACK;
  const hi = alt + height + HIT_SLACK;
  const dh = h1 - h0;
  if (Math.abs(dh) < 1e-9) return h0 >= lo && h0 <= hi ? tIn : -1;
  let ta = (lo - h0) / dh;
  let tb = (hi - h0) / dh;
  if (ta > tb) [ta, tb] = [tb, ta];
  const start = Math.max(tIn, ta);
  return start <= Math.min(tOut, tb) ? start : -1;
}

const CREATURE_MOVERS = new Map<Species, Mover>();

/** Path-finding costs for a species: its body size and the ground it likes or avoids. */
function creatureMover(def: CreatureDef): Mover {
  let mover = CREATURE_MOVERS.get(def.species);
  if (!mover) {
    const cost = new Float32Array(TERRAIN_COUNT).fill(1);
    for (let t = 0; t < TERRAIN_COUNT; t++) cost[t] = def.terrainCost[t] ?? 1;
    mover = { radius: def.radius, cost };
    CREATURE_MOVERS.set(def.species, mover);
  }
  return mover;
}

function emptyStats(): PilotStats {
  return { kills: 0, deaths: 0, mechsDestroyed: 0, damageDealt: 0, captures: 0, flagReturns: 0, coreDamage: 0, structureDamage: 0, built: 0 };
}

/** Signed smallest difference between two angles (a - b), in -PI..PI. */
function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** 3D distance from a point (px, py) at height h to a body (feet at (cx, cy), from alt up to alt + height). */
function bodyDistance(px: number, py: number, h: number, cx: number, cy: number, alt: number, height: number): number {
  const top = alt + height * 0.85;
  const dz = h < alt ? alt - h : h > top ? h - top : 0;
  return Math.hypot(px - cx, py - cy, dz);
}
