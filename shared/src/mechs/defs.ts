import { Terrain } from '../map/types.ts';

/**
 * The five mechs, smallest/fastest to largest/toughest.
 * Scale: 1 px ≈ 0.5 ft, so a 20 ft mech is 40 px tall. "radius" is the footprint on the ground.
 */
export type MechClassId = 'scout' | 'striker' | 'warden' | 'breaker' | 'titan';

export type ProjectileKind = 'bullet' | 'shell' | 'rocket' | 'flame' | 'grenade' | 'rail' | 'plasma' | 'emp' | 'mine' | 'sticky' | 'venom';

export interface WeaponDef {
  name: string;
  kind: ProjectileKind;
  damage: number;
  /** Seconds between trigger pulls (between salvos). */
  interval: number;
  speed: number;
  range: number;
  /** Random spread in radians. */
  spread: number;
  /** Explosion radius (0 = no explosion). */
  splash: number;
  /** Projectiles per shot (shotgun pellets, flame puffs). */
  pellets: number;
  /** Shots per trigger pull, fired one after another (rocket salvos). */
  salvo: number;
  salvoGap: number;
  /** Extra damage against trees (flames burn them quickly). */
  treeMultiplier: number;
  /** Where the barrel is: distance in front of the mech, and height above the ground (px). */
  mount: { forward: number; height: number };
  /**
   * Limited ammo (optional): the weapon holds this many rounds and reloads one round every
   * `reload` seconds once it hasn't fired for `delay` seconds. Hard-hitting but runs dry quickly.
   */
  ammo?: { max: number; reload: number; delay: number };
  /** Steers toward enemy mechs (homing missiles). */
  homing?: boolean;
  /** Knocks out the weapons and thrusters of mechs caught in the blast for this many seconds. */
  empSeconds?: number;
}

export interface JetpackDef {
  maxAltitude: number; // px
  fuel: number; // seconds of thrust
  riseSpeed: number; // px/s
  regenDelay: number; // seconds on the ground before refuelling starts
  regenRate: number; // fuel seconds regained per second
}

/** Ground thrusters for mechs without a jetpack: a burst of speed that keeps the feet on the ground. */
export interface ThrusterDef {
  speedMultiplier: number;
  fuel: number; // seconds of thrust
  regenDelay: number;
  regenRate: number;
}

export interface MechDef {
  id: MechClassId;
  name: string;
  role: string;
  heightFt: number;
  /** Visual height in px. */
  height: number;
  radius: number;
  maxHp: number;
  speed: number;
  /** How quickly it reaches full speed (higher = snappier). */
  acceleration: number;
  /** Damage per second dealt to a tree it walks into: big mechs push trees over. */
  crush: number;
  /** Walks over bushes, flattening them. */
  flattensBushes: boolean;
  mudImmune: boolean;
  jetpack?: JetpackDef;
  thrusters?: ThrusterDef;
  primary: WeaponDef;
  secondary?: WeaponDef;
  /** Camera zoom while piloting (bigger mechs see more of the map). */
  zoom: number;
}

const weapon = (w: Partial<WeaponDef> & Pick<WeaponDef, 'name' | 'kind' | 'damage' | 'interval' | 'speed' | 'range' | 'mount'>): WeaponDef => ({
  spread: 0.03,
  splash: 0,
  pellets: 1,
  salvo: 1,
  salvoGap: 0,
  treeMultiplier: 1,
  ...w,
});

export const MECHS: Record<MechClassId, MechDef> = {
  scout: {
    id: 'scout',
    name: 'Scout',
    role: 'Fast and light. Twin machine guns, rocket pods and a jetpack.',
    heightFt: 20,
    height: 40,
    radius: 10,
    maxHp: 300,
    speed: 165,
    acceleration: 7,
    crush: 10,
    flattensBushes: false,
    mudImmune: false,
    jetpack: { maxAltitude: 34, fuel: 3, riseSpeed: 70, regenDelay: 1, regenRate: 0.6 },
    primary: weapon({ name: 'Twin machine guns', kind: 'bullet', damage: 7, interval: 0.075, speed: 720, range: 480, spread: 0.05, mount: { forward: 10, height: 24 } }),
    secondary: weapon({
      name: 'Rocket pods',
      kind: 'rocket',
      damage: 27,
      interval: 0.16,
      speed: 520,
      range: 560,
      spread: 0.05,
      splash: 14,
      ammo: { max: 8, reload: 0.9, delay: 1 },
      mount: { forward: -2, height: 38 },
    }),
    zoom: 2.0,
  },
  striker: {
    id: 'striker',
    name: 'Striker',
    role: 'Quick skirmisher. Heavy machine gun, missile pod, short jetpack.',
    heightFt: 28,
    height: 56,
    radius: 13,
    maxHp: 500,
    speed: 135,
    acceleration: 5.5,
    crush: 20,
    flattensBushes: false,
    mudImmune: false,
    jetpack: { maxAltitude: 26, fuel: 2, riseSpeed: 55, regenDelay: 1.2, regenRate: 0.45 },
    primary: weapon({ name: 'Heavy machine gun', kind: 'bullet', damage: 14, interval: 0.1, speed: 700, range: 520, spread: 0.04, mount: { forward: 12, height: 32 } }),
    secondary: weapon({ name: 'Light missiles', kind: 'rocket', damage: 34, interval: 1.5, speed: 380, range: 620, spread: 0.06, splash: 28, salvo: 2, salvoGap: 0.15, mount: { forward: 4, height: 48 } }),
    zoom: 1.8,
  },
  warden: {
    id: 'warden',
    name: 'Warden',
    role: 'Balanced all-rounder. Rotary machine gun, close-range shotgun and ground thrusters.',
    heightFt: 35,
    height: 70,
    radius: 16,
    maxHp: 720,
    speed: 116, // +10% (was 105)
    acceleration: 4,
    crush: 60,
    flattensBushes: true,
    mudImmune: false,
    thrusters: { speedMultiplier: 1.7, fuel: 2.5, regenDelay: 1.2, regenRate: 0.5 },
    primary: weapon({ name: 'Rotary machine gun', kind: 'bullet', damage: 12, interval: 0.07, speed: 760, range: 600, spread: 0.05, mount: { forward: 16, height: 40 } }),
    secondary: weapon({ name: 'Shotgun burst', kind: 'bullet', damage: 11, interval: 1, speed: 640, range: 300, spread: 0.2, pellets: 8, mount: { forward: 16, height: 40 } }),
    zoom: 1.6,
  },
  breaker: {
    id: 'breaker',
    name: 'Breaker',
    role: 'Heavy brawler. Rotary machine gun, grenade launcher and ground thrusters. Pushes trees over.',
    heightFt: 34,
    height: 67, // 20% smaller than first drawn
    radius: 16,
    maxHp: 820,
    speed: 103, // +10% again (was 94)
    acceleration: 3,
    crush: 160,
    flattensBushes: true,
    mudImmune: false,
    thrusters: { speedMultiplier: 1.75, fuel: 2.2, regenDelay: 1.3, regenRate: 0.45 },
    // A heavier, shorter-ranged version of the Warden's gun: it sprays more.
    primary: weapon({ name: 'Heavy rotary gun', kind: 'bullet', damage: 13, interval: 0.075, speed: 740, range: 560, spread: 0.065, mount: { forward: 18, height: 38 } }),
    secondary: weapon({ name: 'Grenade launcher', kind: 'grenade', damage: 70, interval: 1.4, speed: 330, range: 420, spread: 0.02, splash: 42, mount: { forward: 5, height: 56 } }),
    zoom: 1.45,
  },
  titan: {
    id: 'titan',
    name: 'Titan',
    role: 'Walking fortress on tracked feet. Rocket salvos, heavy cannon and ground thrusters. Crushes trees, ignores mud.',
    heightFt: 40,
    height: 80, // 20% smaller than first drawn
    radius: 20,
    maxHp: 1050,
    speed: 82, // +20% (was 68)
    acceleration: 2.2,
    crush: 500,
    flattensBushes: true,
    mudImmune: true,
    thrusters: { speedMultiplier: 1.8, fuel: 2, regenDelay: 1.5, regenRate: 0.4 },
    primary: weapon({ name: 'Rocket salvo', kind: 'rocket', damage: 42, interval: 2.4, speed: 400, range: 720, spread: 0.07, splash: 36, salvo: 4, salvoGap: 0.12, mount: { forward: 6, height: 67 } }),
    secondary: weapon({ name: 'Heavy cannon', kind: 'shell', damage: 85, interval: 1.6, speed: 780, range: 680, spread: 0.005, splash: 24, mount: { forward: 21, height: 45 } }),
    zoom: 1.3,
  },
};

/** Hangar bay order, left to right. */
export const MECH_ORDER: MechClassId[] = ['scout', 'striker', 'warden', 'breaker', 'titan'];

/** A destroyed mech can be picked again by that player after this many seconds (same for every type). */
export const MECH_COOLDOWN_SECONDS = 10;

/** Time to climb into a mech. */
export const BOARDING_SECONDS = 0.8;

/** How close a pilot must be to a mech's edge to climb in. */
export const BOARD_REACH = 16;

/** HP a pilot has after their mech is destroyed and they're thrown out. */
export const EJECT_HP = 25;

/** Movement speed multipliers for mechs. Mechs are tall enough to wade through deep water, slowly. */
export const TERRAIN_SPEED_MECH: Record<number, number> = {
  [Terrain.Grass]: 1,
  [Terrain.Dirt]: 1,
  [Terrain.Rock]: 1.05,
  [Terrain.ShallowWater]: 0.75,
  [Terrain.DeepWater]: 0.5,
  [Terrain.Mud]: 0.6,
  [Terrain.Sand]: 0.65,
  [Terrain.Ice]: 1,
};
