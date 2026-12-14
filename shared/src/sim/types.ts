import type { MechClassId, MechDef, ProjectileKind, WeaponDef } from '../mechs/defs.ts';
import type { Species } from '../wildlife/defs.ts';
import type { PerkId, PickupItem, PickupKind, SpecialWeaponId, UpgradeId } from '../pickups/defs.ts';

/** What a player wants to do this tick. Produced by keyboard/mouse (or gamepad, or AI). */
export interface PlayerInput {
  /** Movement direction, each axis -1..1. */
  moveX: number;
  moveY: number;
  /** Aim direction on the ground, in radians (0 = right, clockwise in screen space). */
  aimAngle: number;
  /** Distance on the ground to the aim point (lobbed grenades land there). */
  aimDistance: number;
  fire: boolean;
  /** Secondary weapon (right mouse button). */
  fire2: boolean;
  /** Jetpack (Scout, Striker) or ground thrusters (Warden, Breaker, Titan), held. */
  jet: boolean;
  /** Enter / exit a mech. True only on the tick the key was pressed. */
  interact: boolean;
  /** Return to the home hangar at once (the client sends it on a double-tap of R or Home). True only on that tick. */
  home: boolean;
  /** Throw a sticky bomb (on foot). True only on the tick the key was pressed. */
  throw: boolean;
  /** Pick perk 1..3 from the oldest pending offer (0 = none). */
  perk: number;
}

export const NO_INPUT: PlayerInput = { moveX: 0, moveY: 0, aimAngle: 0, aimDistance: 0, fire: false, fire2: false, jet: false, interact: false, home: false, throw: false, perk: 0 };

export interface Pilot {
  id: number;
  slot: number;
  /** Pilots on the same team can't hurt each other. In free-for-all everyone has their own team. */
  team: number;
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
  /** Gear picked up on foot. The rifle and bombs are lost on death; med kits too. */
  rifle: boolean;
  medkits: number;
  stickies: number;
  throwCooldown: number;
  /** Progression for this match. */
  xp: number;
  level: number;
  perks: PerkId[];
  /** Level-ups waiting for a perk choice (each a list of PERK_CHOICES perks). */
  perkOffers: PerkId[][];
  /** Wildlife: seconds left poisoned (slowed) by a scorpion, and held in an alligator's jaws. */
  poisoned: number;
  held: number;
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
  salvos: { weapon: WeaponDef; remaining: number; timer: number; aimDistance: number }[];
  moving: boolean;
  /** Walk cycle distance, for leg animation. */
  stride: number;
  /** Special weapon from a crate, replacing the secondary until its shots run out. */
  special: { id: SpecialWeaponId; shots: number } | null;
  /** Upgrade core levels (0..3), lost when the mech is destroyed. */
  upgrades: Record<UpgradeId, number>;
  /** Seconds left knocked out by an EMP (no weapons or thrusters, slow). */
  empTimer: number;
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
  traveled: number;
  /** Steers toward enemy mechs. */
  homing: boolean;
  /** EMP seconds applied to mechs in the blast. */
  emp: number;
  /** Mines and sticky bombs: seconds until armed (mine) or until it blows (sticky). */
  fuse: number;
  /** Sticky bomb stuck to this mech (null = flying or on the ground). */
  stuckTo: number | null;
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
  /** idle: wandering near the den; hunt: going for targetId (a pilot or mech id); return: going home. */
  state: 'idle' | 'hunt' | 'return';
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
  | { type: 'medkitUsed'; pilotId: number; amount: number }
  | { type: 'stuck'; bulletId: number; mechId: number }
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

/** Score for one pilot in the current match. */
export interface PilotStats {
  kills: number;
  deaths: number;
  mechsDestroyed: number;
  damageDealt: number;
  /** Capture the Flag: enemy flags brought home, own flags returned. */
  captures: number;
  flagReturns: number;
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
