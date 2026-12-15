import type { MechClassId, MechDef, ProjectileKind, WeaponDef } from '../mechs/defs.ts';
import type { Species } from '../wildlife/defs.ts';
import type { CoreUpgrade, StructureKind } from '../base/defs.ts';
import type { DefenseId, PerkId, PickupItem, PickupKind, SpecialWeaponId, UpgradeId } from '../pickups/defs.ts';

/** What a player wants to do this tick. Produced by keyboard/mouse (or gamepad, or AI). */
export interface PlayerInput {
  /** Movement direction, each axis -1..1. */
  moveX: number;
  moveY: number;
  /** Aim direction on the ground, in radians (0 = right, clockwise in screen space). */
  aimAngle: number;
  /** Distance on the ground to the aim point (lobbed grenades land there). */
  aimDistance: number;
  /**
   * How high above that ground point the shot should arrive. Left out by players: the cursor
   * points at a spot on the screen, and the game works out the body (or ground) under it. Bots
   * and turrets set it, as they aim at a body directly.
   */
  aimHeight?: number;
  fire: boolean;
  /** Secondary weapon (right mouse button). */
  fire2: boolean;
  /** Jetpack (Scout, Striker) or ground thrusters (Warden, Breaker, Titan), held. */
  jet: boolean;
  /** Enter / exit a mech. True only on the tick the key was pressed. */
  interact: boolean;
  /** Return to the home hangar at once (the client sends it on a double-tap of R or Home). True only on that tick. */
  home: boolean;
  /** Use the mech's defence (force field or smoke screen), G. True only on the tick the key was pressed. */
  throw: boolean;
  /** Pick perk 1..3 from the oldest pending offer (0 = none). */
  perk: number;
  /**
   * Base Defense, at a build spot or the core terminal (0 = none). At an empty spot: build
   * item 1..7 of the build menu. At a built spot: 1 upgrade, 2 sell. At the terminal: 1 armour,
   * 2 shield. True only on the tick the key was pressed.
   */
  build: number;
}

export const NO_INPUT: PlayerInput = { moveX: 0, moveY: 0, aimAngle: 0, aimDistance: 0, fire: false, fire2: false, jet: false, interact: false, home: false, throw: false, perk: 0, build: 0 };

export interface Pilot {
  id: number;
  slot: number;
  /** Pilots on the same team can't hurt each other. In free-for-all everyone has their own team. */
  team: number;
  /** The hangar (map corner) this pilot's team shares: where they spawn, repair and find mechs. */
  hangar: number;
  name: string;
  /** Controlled by the computer. */
  bot: boolean;
  x: number;
  y: number;
  angle: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  fireCooldown: number;
  /** True while the pilot is moving (used for the walk animation). */
  moving: boolean;
  /** Current walking velocity (px/s): it only lags behind the controls on ice. */
  vx: number;
  vy: number;
  /** The mech this pilot is driving, if any. */
  mechId: number | null;
  /** Brief protection after respawning (seconds left). */
  spawnShield: number;
  /** Jetpack height above the ground (px), fuel left (seconds) and the wait before it refills. */
  altitude: number;
  fuel: number;
  fuelRegenWait: number;
  /** Jetpack firing this tick (for the flame effect). */
  jetting: boolean;
  /** Seconds since the pilot last took damage. */
  lastHitAgo: number;
  /** Climbing into a mech: which one and how long is left. */
  boarding: { mechId: number; remaining: number } | null;
  /** Progression for this match. */
  xp: number;
  level: number;
  perks: PerkId[];
  /** Level-ups waiting for a perk choice (each a list of PERK_CHOICES perks). */
  perkOffers: PerkId[][];
  /** Wildlife: seconds left poisoned (slowed) by a scorpion, and held in an alligator's jaws. */
  poisoned: number;
  held: number;
  /** Base Defense: credits to spend on turrets, traps, walls and core upgrades. */
  credits: number;
}

export interface Mech {
  id: number;
  classId: MechClassId;
  def: MechDef;
  /** Hangar this mech belongs to, and which bay it parks in. */
  homeSlot: number;
  bay: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Direction the legs face (follows movement). */
  facing: number;
  /** Direction the weapons point. */
  aim: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  pilotId: number | null;
  /** A pilot is climbing in. */
  reservedBy: number | null;
  /** Height above the ground while using the jetpack. */
  altitude: number;
  /** Jetpack or thruster fuel, in seconds of thrust. */
  fuel: number;
  fuelRegenWait: number;
  /** Ground thrusters firing this tick. */
  boosting: boolean;
  /** Rounds left in a limited-ammo secondary weapon. */
  secondaryAmmo: number;
  ammoRegenWait: number;
  /** Seconds since the mech last took damage (for smoke and hit flashes). */
  lastHitAgo: number;
  /** Being repaired on its home hangar pad this tick. */
  repairing: boolean;
  primaryCooldown: number;
  secondaryCooldown: number;
  /** Remaining shots of salvos in progress. */
  salvos: { weapon: WeaponDef; remaining: number; timer: number; aimDistance: number; aimHeight: number }[];
  moving: boolean;
  /** Walk cycle distance, for leg animation. */
  stride: number;
  /** Special weapon from a crate, replacing the secondary until its shots run out. */
  special: { id: SpecialWeaponId; shots: number } | null;
  /** Upgrade core levels (0..3), lost when the mech is destroyed. */
  upgrades: Record<UpgradeId, number>;
  /** Seconds left knocked out by an EMP (no weapons or thrusters, slow). */
  empTimer: number;
  /** Mech gear (lost when the mech is destroyed): overdrive core, repair kits, defence charges. */
  overdrive: boolean;
  repairKits: number;
  defense: DefenseId | null;
  defenseCharges: number;
  defenseCooldown: number;
  /** Force field: seconds left and damage it can still soak up. */
  shieldTime: number;
  shieldHp: number;
  /** Extra max health from its pilot's Heavy frame perk (0 if none), taken off when they leave. */
  frameBonus: number;
}

/** A smoke screen cloud: nothing inside it can be targeted (by bots, turrets or homing missiles). */
export interface Smoke {
  id: number;
  x: number;
  y: number;
  radius: number;
  /** Seconds left, out of `duration`. */
  life: number;
  duration: number;
}

export interface Bullet {
  id: number;
  /** Pilot who fired it. */
  ownerId: number;
  /** Team of the shooter: it can't hurt anyone on that team. */
  ownerTeam: number;
  weapon: string;
  /** Mech that fired it (it can't hit itself). */
  ownerMechId: number | null;
  kind: ProjectileKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  damage: number;
  splash: number;
  /** Damage multiplier against trees and against mechs. */
  treeMultiplier: number;
  mechMultiplier: number;
  /** Drawn height: starts at the barrel and drops toward the aim point. */
  startHeight: number;
  aimDistance: number;
  /** Height above the ground at the aim point (the middle of a body, or AIM_HEIGHT over open ground). */
  endHeight: number;
  traveled: number;
  /** Steers toward enemy mechs. */
  homing: boolean;
  /** EMP seconds applied to mechs in the blast. */
  emp: number;
  /** Mines: seconds until armed. */
  fuse: number;
}

/** A pickup lying on the map. It reappears somewhere else (with a new random item) after being taken. */
export interface Pickup {
  id: number;
  kind: PickupKind;
  item: PickupItem;
  x: number;
  y: number;
  active: boolean;
  respawnTimer: number;
}

/** A health pod lying on the map. Touch it to heal (half or full). It reappears somewhere else later. */
export interface HealthPod {
  id: number;
  x: number;
  y: number;
  full: boolean;
  active: boolean;
  respawnTimer: number;
}

/** Where a pack of wild creatures lives. */
export interface Den {
  id: number;
  species: Species;
  x: number;
  y: number;
}

/** A wild creature: attacks pilots and mechs of every team. */
export interface Creature {
  id: number;
  species: Species;
  denId: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  height: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  /**
   * idle: wandering near the den; hunt: going for targetId (a pilot or mech id); return: going
   * home; raid (Base Defense): marching on a team's base core, attacking what's in the way.
   */
  state: 'idle' | 'hunt' | 'return' | 'raid';
  /** The team whose base a raiding creature is going for. */
  raidTeam: number;
  targetId: number | null;
  facing: number;
  moving: boolean;
  /** Walk cycle distance, for the leg animation. */
  stride: number;
  attackCooldown: number;
  /** Seconds left of the attack animation. */
  attacking: number;
  /** Tiger leap: seconds left, and wait before the next one. */
  pounce: number;
  pounceCooldown: number;
  spitCooldown: number;
  /** Alligator lying still under deep water (hard to see). */
  submerged: boolean;
  lastHitAgo: number;
  wanderX: number;
  wanderY: number;
  wanderTimer: number;
}

/**
 * Base Defense: a team's base core, or something built at a build spot (turret, trap or wall).
 * Traps (mines, tar pits, EMP plates) can't be damaged; everything else can.
 */
export interface Structure {
  id: number;
  kind: StructureKind;
  team: number;
  /** The pilot who built it (credited for its kills); null for the core. */
  ownerId: number | null;
  /** The build spot it stands on (null for the core). */
  spotId: number | null;
  x: number;
  y: number;
  /** 1..3. */
  level: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  radius: number;
  /** Drawn height (bullets hit anywhere up to it). */
  height: number;
  /** Turret head direction, current target and the wait before the next shot. */
  aim: number;
  cooldown: number;
  targetId: number | null;
  /** Seconds since it last fired (for the muzzle flash) and since it was last hit. */
  firedAgo: number;
  lastHitAgo: number;
  /** Credits spent on it so far (selling refunds a share). */
  spent: number;
  /** Mine field: seconds until missing mines are re-laid. EMP plate: seconds until it can fire again. */
  timer: number;
  /** Mine field: ids of its mines (bullets of kind 'mine'). */
  mineIds: number[];
  /** Wall: the blocks it is made of (each a circle of `radius`). Other structures: just (x, y). */
  blocks: { x: number; y: number }[];
  /** Core only: upgrade levels, and the shield's charge and capacity. */
  armor: number;
  shieldLevel: number;
  shield: number;
  shieldMax: number;
}

/** A place near a base core where its team can build. */
export interface BuildSpot {
  id: number;
  team: number;
  x: number;
  y: number;
  /** Outward from the hangar pad: turrets start looking this way and walls run across it. */
  facing: number;
  structureId: number | null;
}

/** Base Defense: one per team. */
export interface Base {
  team: number;
  /** The hangar slot it belongs to. */
  slot: number;
  coreId: number;
  /** The core terminal (sells core upgrades). */
  terminalX: number;
  terminalY: number;
  spots: BuildSpot[];
}

/** Practice dummy near the hangar so shooting can be tried before there are enemies. */
export interface TrainingTarget {
  id: number;
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
}

export type GameEvent =
  | { type: 'shot'; ownerId: number; x: number; y: number; angle: number; kind: ProjectileKind; height: number }
  | { type: 'impact'; x: number; y: number; surface: 'tree' | 'rock' | 'edge' | 'water' | 'ground' | 'mech'; height: number }
  | { type: 'hit'; targetId: number; x: number; y: number; damage: number; attackerId: number | null }
  | { type: 'destroyed'; targetId: number; x: number; y: number }
  | { type: 'respawn'; targetId: number }
  | { type: 'explosion'; x: number; y: number; radius: number }
  | { type: 'propHit'; propId: number; x: number; y: number }
  /** A tree was shot down or a bush flattened. angle = direction it falls (away from the cause). */
  | { type: 'propDestroyed'; propId: number; x: number; y: number; angle: number }
  | { type: 'boarded'; pilotId: number; mechId: number }
  | { type: 'exited'; pilotId: number; mechId: number }
  | { type: 'mechDestroyed'; mechId: number; x: number; y: number; pilotId: number | null; killerId: number | null; weapon: string }
  /** A pilot was killed. killerId is the pilot who did it (null if nobody, e.g. the map). */
  | { type: 'killed'; victimId: number; killerId: number | null; weapon: string; x: number; y: number }
  | { type: 'mechReady'; mechId: number }
  | { type: 'recalled'; pilotId: number; fromX: number; fromY: number }
  | { type: 'podTaken'; podId: number; x: number; y: number; full: boolean; targetId: number; amount: number }
  | { type: 'podSpawned'; podId: number }
  /** takerId: the pilot who took it (for a mech pickup, the mech's pilot). */
  | { type: 'pickupTaken'; pickupId: number; kind: PickupKind; item: PickupItem; x: number; y: number; takerId: number; mechId: number | null }
  | { type: 'pickupSpawned'; pickupId: number }
  | { type: 'repairKitUsed'; mechId: number; pilotId: number | null; amount: number }
  | { type: 'forceField'; mechId: number; up: boolean }
  | { type: 'shieldHit'; mechId: number; x: number; y: number }
  | { type: 'smoke'; smokeId: number; mechId: number; x: number; y: number }
  | { type: 'emp'; mechId: number; seconds: number }
  | { type: 'specialEmpty'; mechId: number }
  | { type: 'levelUp'; pilotId: number; level: number }
  | { type: 'perkChosen'; pilotId: number; perk: PerkId }
  /** Flag events: team = whose flag it is; pilotId = who did it (null for an automatic return). */
  | { type: 'flagTaken'; team: number; pilotId: number; x: number; y: number }
  | { type: 'flagDropped'; team: number; pilotId: number | null; x: number; y: number }
  | { type: 'flagReturned'; team: number; pilotId: number | null; x: number; y: number }
  | { type: 'flagCaptured'; team: number; pilotId: number; x: number; y: number }
  /** Wildlife: a creature bit/clawed/stung something (targetId: pilot or mech id). */
  | { type: 'creatureAttack'; creatureId: number; species: Species; targetId: number; x: number; y: number }
  | { type: 'creatureKilled'; creatureId: number; species: Species; killerId: number | null; x: number; y: number }
  | { type: 'creatureSpawned'; creatureId: number }
  /** Base Defense. */
  | { type: 'structureBuilt'; structureId: number; kind: StructureKind; team: number; pilotId: number; x: number; y: number }
  | { type: 'structureUpgraded'; structureId: number; level: number; pilotId: number; x: number; y: number }
  | { type: 'structureSold'; structureId: number; kind: StructureKind; pilotId: number; refund: number; x: number; y: number }
  | { type: 'structureDestroyed'; structureId: number; kind: StructureKind; team: number; killerId: number | null; x: number; y: number }
  | { type: 'coreUpgraded'; team: number; upgrade: CoreUpgrade; level: number; pilotId: number }
  | { type: 'coreHit'; team: number; x: number; y: number }
  /** A tesla coil fired: the arc goes from the coil through each point in turn. */
  | { type: 'tesla'; structureId: number; points: { x: number; y: number }[] }
  | { type: 'buildFailed'; pilotId: number; reason: string }
  | { type: 'credits'; pilotId: number; amount: number; reason: string }
  /** Wildlife set off to attack a team's core. */
  | { type: 'raid'; team: number; count: number; species: Species }

/** Score for one pilot in the current match. */
export interface PilotStats {
  /** Piloted mechs this pilot destroyed (pilots taken down on foot don't count). */
  kills: number;
  /** Times this pilot's mech was destroyed with them inside. */
  deaths: number;
  /** Same as kills (kept for saved stats). */
  mechsDestroyed: number;
  damageDealt: number;
  /** Capture the Flag: enemy flags brought home, own flags returned. */
  captures: number;
  flagReturns: number;
  /** Base Defense: damage done to enemy structures (the core counted separately), and things built. */
  coreDamage: number;
  structureDamage: number;
  built: number;
}

/**
 * Capture the Flag: each team's flag stands at its base. Only mechs can carry a flag.
 * home → carried (an enemy mech touched it) → dropped (carrier destroyed or pilot climbed out)
 * → home again (a teammate touched it, or 30 s passed) or captured (the carrier reached its own
 * flag while that was at home).
 */
export interface Flag {
  team: number;
  /** Where the flag stands at its base. */
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  state: 'home' | 'carried' | 'dropped';
  /** The mech carrying it, and its pilot. */
  carrierId: number | null;
  carrierPilotId: number | null;
  /** Seconds until a dropped flag returns home by itself. */
  returnTimer: number;
}
