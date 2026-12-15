/**
 * Base Defense: each team has a base core in front of its hangar. Destroy the enemy core to win.
 * Pilots earn credits (over time, and for kills and damage) and spend them at build spots
 * around their core: turrets and traps, each upgradable to level 3. The terminal next to
 * the core sells core upgrades (armour and a recharging shield).
 */

export type BuildKind = 'mgTurret' | 'rocketTurret' | 'flakTurret' | 'tesla' | 'mines' | 'tarPit' | 'empPlate' | 'wall';
export type StructureKind = 'core' | BuildKind;
export type CoreUpgrade = 'armor' | 'shield';

/**
 * What a build spot offers, in menu order (keys 1..7). Walls are left out for now (on fixed build
 * pads they didn't block much); their rules and art are kept for when they come back in another form.
 */
export const BUILD_MENU: readonly BuildKind[] = ['mgTurret', 'rocketTurret', 'flakTurret', 'tesla', 'mines', 'tarPit', 'empPlate'];
/** The core terminal's menu (keys 1..2). */
export const CORE_MENU: readonly CoreUpgrade[] = ['armor', 'shield'];

export const STRUCTURE_MAX_LEVEL = 3;

export interface TurretDef {
  range: number;
  damage: number;
  interval: number;
  /** Which targets: things on the ground, only things in the air, or both. */
  targets: 'ground' | 'air';
  projectile: 'bullet' | 'rocket' | 'shell' | 'tesla';
  speed: number;
  splash: number;
  spread: number;
  /** Turn rate of the head (radians per second). */
  turn: number;
  /** Height of the muzzle above the ground (px). */
  muzzle: number;
  /** Damage multiplier against mechs. */
  mechScale: number;
  /** Tesla: extra targets the arc jumps to, and how far each jump reaches; EMP seconds on mechs. */
  chain?: number;
  chainRange?: number;
  emp?: number;
  /** Air turrets: with nothing flying in range, shoot at ground targets for this share of the damage. */
  groundScale?: number;
}

export interface StructureDef {
  kind: StructureKind;
  name: string;
  /** One line for the build menu. */
  blurb: string;
  /** Price to build, then to upgrade to level 2 and 3. */
  cost: number;
  upgrade: [number, number];
  /** Health per level (0 = can't be damaged: traps). */
  hp: [number, number, number];
  /** Collision radius (px). Solid structures block movement and bullets. */
  radius: number;
  solid: boolean;
  /** Each level: damage x (1 + this * (level - 1)). */
  perLevel: number;
  turret?: TurretDef;
}

export const STRUCTURES: Record<StructureKind, StructureDef> = {
  core: {
    kind: 'core',
    name: 'Hangar',
    blurb: 'Destroy theirs to win. Protect yours.',
    cost: 0,
    upgrade: [0, 0],
    hp: [5000, 5000, 5000],
    radius: 20,
    solid: true,
    perLevel: 0,
  },
  mgTurret: {
    kind: 'mgTurret',
    name: 'Machine-gun turret',
    blurb: 'Fast bullets at anything on the ground',
    cost: 150,
    upgrade: [120, 180],
    hp: [400, 550, 700],
    radius: 10,
    solid: true,
    perLevel: 0.3,
    turret: { range: 400, damage: 6, interval: 0.12, targets: 'ground', projectile: 'bullet', speed: 700, splash: 0, spread: 0.05, turn: 5, muzzle: 16, mechScale: 1 },
  },
  rocketTurret: {
    kind: 'rocketTurret',
    name: 'Rocket turret',
    blurb: 'Slow, heavy rockets; long range',
    cost: 250,
    upgrade: [180, 260],
    hp: [450, 600, 800],
    radius: 12,
    solid: true,
    perLevel: 0.3,
    turret: { range: 560, damage: 40, interval: 2.2, targets: 'ground', projectile: 'rocket', speed: 380, splash: 30, spread: 0.03, turn: 2.5, muzzle: 18, mechScale: 1 },
  },
  flakTurret: {
    kind: 'flakTurret',
    name: 'Flak turret',
    blurb: 'Shoots down anything flying on a jetpack (and fires at the ground when nothing flies)',
    cost: 180,
    upgrade: [140, 200],
    hp: [400, 550, 700],
    radius: 11,
    solid: true,
    perLevel: 0.3,
    turret: { range: 500, damage: 28, interval: 0.6, targets: 'air', projectile: 'shell', speed: 760, splash: 26, spread: 0.02, turn: 4, muzzle: 18, mechScale: 1, groundScale: 0.4 },
  },
  tesla: {
    kind: 'tesla',
    name: 'Tesla coil',
    blurb: 'Short-range lightning that jumps between targets',
    cost: 300,
    upgrade: [220, 300],
    hp: [450, 600, 800],
    radius: 11,
    solid: true,
    perLevel: 0.3,
    turret: {
      range: 190,
      damage: 45,
      interval: 1.5,
      targets: 'ground',
      projectile: 'tesla',
      speed: 0,
      splash: 0,
      spread: 0,
      turn: 99,
      muzzle: 30,
      mechScale: 1,
      chain: 2,
      chainRange: 130,
      emp: 0.6,
    },
  },
  mines: {
    kind: 'mines',
    name: 'Mine field',
    blurb: 'Buried mines around the spot; re-laid over time',
    cost: 120,
    upgrade: [90, 130],
    hp: [0, 0, 0],
    radius: 0,
    solid: false,
    perLevel: 0.3,
  },
  tarPit: {
    kind: 'tarPit',
    name: 'Tar pit',
    blurb: 'Enemies wading through it are slowed down',
    cost: 100,
    upgrade: [80, 120],
    hp: [0, 0, 0],
    radius: 0,
    solid: false,
    perLevel: 0,
  },
  empPlate: {
    kind: 'empPlate',
    name: 'EMP plate',
    blurb: 'Knocks out an enemy mech that steps on it',
    cost: 160,
    upgrade: [120, 160],
    hp: [0, 0, 0],
    radius: 0,
    solid: false,
    perLevel: 0,
  },
  wall: {
    kind: 'wall',
    name: 'Wall',
    blurb: 'Stops enemy mechs, pilots and bullets (your side walks through)',
    cost: 80,
    upgrade: [60, 90],
    hp: [900, 1300, 1700],
    radius: 11,
    solid: true,
    perLevel: 0,
  },
};

/** Drawn height of each structure (px): bullets hit anywhere up to it. Traps lie flat. */
export const STRUCTURE_HEIGHT: Record<StructureKind, number> = {
  core: 52,
  mgTurret: 24,
  rocketTurret: 26,
  flakTurret: 28,
  tesla: 36,
  mines: 0,
  tarPit: 0,
  empPlate: 0,
  wall: 24,
};

/** Traps, by level (index 0 = level 1). */
export const MINE_FIELD = { mines: [4, 6, 8], spread: 46, relaySeconds: 15, damage: 90, splash: 34 };
export const TAR_PIT = { radius: [45, 55, 65], slow: [0.5, 0.42, 0.35] };
export const EMP_PLATE = { radius: 30, seconds: [2.5, 3.25, 4], rearm: [12, 10, 8] };
/** A wall is three blocks side by side, across the line from the core. */
export const WALL = { blocks: 3, gap: 20 };

export const CORE_UPGRADES: Record<CoreUpgrade, { name: string; blurb: string; cost: [number, number, number] }> = {
  armor: { name: 'Hangar armour', blurb: 'The hangar takes 10% less damage per level', cost: [200, 300, 400] },
  shield: { name: 'Hangar shield', blurb: 'A shield that soaks up damage and recharges', cost: [250, 350, 450] },
};
export const CORE_ARMOR_PER_LEVEL = 0.1;
export const CORE_SHIELD = { capacity: [0, 400, 800, 1200], regen: 20, calmSeconds: 6 };

export const CREDITS = {
  start: 300,
  perSecond: 2,
  pilotKilled: 40,
  mechDestroyed: 100,
  creatureKilled: 20,
  structureDestroyed: 60,
  /** Per point of damage to the enemy core. */
  coreDamage: 0.1,
  pickup: 15,
  /** Selling gives back this share of what was spent. */
  refund: 0.5,
};

export const BASE_LAYOUT = {
  /** The hangar building (the "core") is a row of this many blocks, this far apart, along the back edge of the pad. */
  hangarBlocks: 13,
  hangarGap: 20,
  /** Build spots around the hangar pad, this far outside its edge (px). */
  spotMargin: 36,
  /** Stand this close to a spot (or the hangar terminal) to use it. */
  reach: 26,
  /** The hangar terminal, on the open half of the pad: this far to the side of its centre and toward the front (px). */
  terminalSide: 100,
  terminalFront: 45,
};

/**
 * Build spots around a hangar pad, in pad units: u across (+1 = the side toward the middle of the map,
 * at the pad's edge plus the margin), v front to back (+1 = the front, away from the hangar building).
 * In the order bots fill them (with BOT_BUILD_PLAN), front first.
 */
export const BUILD_SPOTS: readonly { u: number; v: number }[] = [
  { u: 1, v: 1 },
  { u: -1, v: 1 },
  { u: 0.33, v: 1 },
  { u: -0.33, v: 1 },
  { u: 1, v: 0 },
  { u: -1, v: 0 },
  { u: 1, v: -1.15 },
  { u: -1, v: -1.15 },
  { u: 0.4, v: -1.3 },
  { u: -0.4, v: -1.3 },
];

/** Turrets shoot at things on the ground up to this height; flak shoots at anything higher. */
export const AIR_ALTITUDE = 10;

/** Upgrade price for going from `level` to level + 1 (null at the top level). */
export function upgradeCost(kind: BuildKind, level: number): number | null {
  return level >= STRUCTURE_MAX_LEVEL ? null : STRUCTURES[kind].upgrade[level - 1];
}

/** Damage multiplier for a structure's level. */
export function levelScale(kind: StructureKind, level: number): number {
  return 1 + STRUCTURES[kind].perLevel * (level - 1);
}

/** Wildlife raids in Base Defense: every so often some creatures leave their dens and go for a core. */
export const RAIDS = { firstAfter: 90, every: 75, size: { few: 2, many: 4 } as Record<'few' | 'many', number> };

/** Siege: from this many seconds into the match, cores take more damage (+perMinute for each minute after). */
export const SIEGE = { after: 360, perMinute: 0.35 };

/** How much extra damage cores take at a given match time (1 = none). */
export function siegeScale(time: number): number {
  return time <= SIEGE.after ? 1 : 1 + ((time - SIEGE.after) / 60) * SIEGE.perMinute;
}

/** XP for destroying an enemy structure (the core ends the match). */
export const STRUCTURE_XP = 30;
