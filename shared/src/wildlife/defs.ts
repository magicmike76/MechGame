import type { Environment } from '../map/types.ts';
import { Terrain } from '../map/types.ts';
import { XP } from '../pickups/defs.ts';

/**
 * Wildlife: creatures native to each environment that attack everyone, whatever their team.
 * They live in dens, wander near home, hunt whatever comes close (pilots on foot first),
 * give up when the prey gets too far from the den, and come back a while after being killed.
 */

export type Species = 'tiger' | 'scorpion' | 'alligator' | 'wolf' | 'rat';
export const SPECIES_IDS: readonly Species[] = ['tiger', 'scorpion', 'alligator', 'wolf', 'rat'];

export type WildlifeLevel = 'off' | 'few' | 'many';
export const WILDLIFE_LEVELS: readonly WildlifeLevel[] = ['off', 'few', 'many'];

export interface CreatureDef {
  species: Species;
  name: string;
  maxHp: number;
  /** Body radius on the ground and height of the drawn body (px), for collisions and hits. */
  radius: number;
  height: number;
  /** px per second on normal ground. */
  speed: number;
  /** Speed multiplier per ground type. */
  terrainSpeed: Partial<Record<number, number>>;
  /** Route cost per ground type for path finding (higher = avoid). */
  terrainCost: Partial<Record<number, number>>;
  /** How far it notices prey (px); a pilot hidden in a bush is only seen up close. */
  sight: number;
  /** How far from its den it will chase (px). */
  leash: number;
  /** Melee attack: reach beyond touching (px), damage, seconds between attacks. */
  reach: number;
  damage: number;
  interval: number;
  /** Damage multiplier against mechs (their armour shrugs most of it off). */
  mechScale: number;
  /** How much more it wants to go for pilots on foot than for mechs (distance multiplier for mechs). */
  mechReluctance: number;
  /** Tiger: a fast leap at prey within this range. */
  pounce?: { range: number; speed: number; seconds: number; cooldown: number };
  /** Scorpion: poison that slows a pilot for a few seconds. */
  poison?: { seconds: number; slow: number };
  /** Scorpion: spits venom from range. */
  spit?: { range: number; damage: number; interval: number; speed: number };
  /** Alligator: grabs a pilot and holds it in place for a moment. */
  grab?: { seconds: number };
  /** Wolf: when one of the pack goes for something (or is hurt), the rest of its den join in. */
  packHunt?: boolean;
  /** Share of the usual XP and credits for a kill (rats are small game). Default 1. */
  reward?: number;
  /** Creatures per den for each lobby setting. */
  pack: Record<Exclude<WildlifeLevel, 'off'>, number>;
  /** Where its den goes. */
  den: 'grove' | 'sand' | 'water' | 'alley';
  respawnSeconds: number;
}

const W = Terrain;

export const CREATURES: Record<Species, CreatureDef> = {
  tiger: {
    species: 'tiger',
    name: 'Tiger',
    maxHp: 100,
    radius: 13,
    height: 24,
    speed: 150,
    terrainSpeed: { [W.ShallowWater]: 0.7, [W.DeepWater]: 0.45, [W.Mud]: 0.75, [W.Sand]: 0.9 },
    terrainCost: { [W.ShallowWater]: 1.8, [W.DeepWater]: 6, [W.Mud]: 1.4 },
    sight: 360,
    leash: 760,
    reach: 10,
    damage: 9,
    interval: 0.8,
    mechScale: 0.8,
    mechReluctance: 1.8,
    pounce: { range: 130, speed: 3, seconds: 0.32, cooldown: 3.5 },
    pack: { few: 2, many: 3 },
    den: 'grove',
    respawnSeconds: 60,
  },
  scorpion: {
    species: 'scorpion',
    name: 'Scorpion',
    maxHp: 140,
    radius: 15,
    height: 16,
    speed: 100,
    terrainSpeed: { [W.ShallowWater]: 0.5, [W.DeepWater]: 0.3, [W.Mud]: 0.6, [W.Sand]: 1.1 },
    terrainCost: { [W.ShallowWater]: 2.5, [W.DeepWater]: 8, [W.Mud]: 1.6 },
    sight: 320,
    leash: 640,
    reach: 12,
    damage: 8,
    interval: 1,
    mechScale: 0.8,
    mechReluctance: 1.4,
    poison: { seconds: 3, slow: 0.55 },
    spit: { range: 220, damage: 6, interval: 2.4, speed: 300 },
    pack: { few: 3, many: 4 },
    den: 'sand',
    respawnSeconds: 60,
  },
  alligator: {
    species: 'alligator',
    name: 'Alligator',
    maxHp: 180,
    radius: 17,
    height: 13,
    speed: 80,
    terrainSpeed: { [W.ShallowWater]: 1.6, [W.DeepWater]: 2, [W.Mud]: 1.3 },
    terrainCost: { [W.ShallowWater]: 0.6, [W.DeepWater]: 0.5, [W.Mud]: 0.8 },
    sight: 280,
    leash: 560,
    reach: 14,
    damage: 22,
    interval: 1.8,
    mechScale: 0.8,
    mechReluctance: 1.3,
    grab: { seconds: 1 },
    pack: { few: 2, many: 3 },
    den: 'water',
    respawnSeconds: 60,
  },
  wolf: {
    species: 'wolf',
    name: 'Wolf',
    maxHp: 80,
    radius: 11,
    height: 19,
    speed: 165,
    terrainSpeed: { [W.Sand]: 0.85, [W.Ice]: 0.9 },
    terrainCost: { [W.Sand]: 1.2, [W.Ice]: 1.1 },
    sight: 380,
    leash: 820,
    reach: 9,
    damage: 7,
    interval: 0.75,
    mechScale: 0.8,
    mechReluctance: 1.6,
    pounce: { range: 100, speed: 2.6, seconds: 0.25, cooldown: 3 },
    packHunt: true,
    // Always a pack of three ("lots" makes more packs, not bigger ones).
    pack: { few: 3, many: 3 },
    den: 'grove',
    respawnSeconds: 60,
  },
  rat: {
    species: 'rat',
    name: 'Rat',
    maxHp: 22,
    radius: 6,
    height: 7,
    // Quick, darting, and weak: a nuisance in numbers rather than a threat.
    speed: 205,
    terrainSpeed: { [W.ShallowWater]: 0.6, [W.DeepWater]: 0.4 },
    terrainCost: { [W.ShallowWater]: 2, [W.DeepWater]: 6 },
    sight: 300,
    leash: 700,
    reach: 6,
    damage: 3,
    interval: 0.55,
    mechScale: 0.4,
    mechReluctance: 2.5,
    reward: 0.35,
    pack: { few: 5, many: 6 },
    den: 'alley',
    respawnSeconds: 45,
  },
};

export const SPECIES_FOR: Record<Environment, Species> = {
  jungle: 'tiger',
  desert: 'scorpion',
  swamp: 'alligator',
  snow: 'wolf',
  city: 'rat',
};

export const WILDLIFE = {
  /** Dens on a 200 x 200 tile map (scaled by map area). */
  dens: { few: 4, many: 7 } as Record<Exclude<WildlifeLevel, 'off'>, number>,
  /** Dens keep this far (px) from hangars, flags and each other. */
  hangarClearance: 30 * 16,
  flagClearance: 14 * 16,
  denSpacing: 30 * 16,
  /** A creature doesn't come back while someone is this close to its den. */
  respawnClearance: 380,
  /** Health regained per second while resting at the den (fraction of max). */
  regen: 0.06,
  /** Pilots (or mechs) this high on a jetpack are out of reach. */
  maxAltitude: 18,
  /** A pilot hidden in a bush is only noticed this close. */
  bushSight: 110,
  /** Wandering around the den: radius (px) and speed multiplier. */
  wander: 110,
  wanderSpeed: 0.35,
};

/** XP for killing a creature (less for small game such as rats). */
export function creatureXp(species: Species): number {
  return Math.max(1, Math.round(XP.creatureKilled * (CREATURES[species].reward ?? 1)));
}
