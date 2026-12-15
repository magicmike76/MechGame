/** World units are pixels. Scale: 1 px ≈ 0.5 ft, so a 6 ft pilot is ~12 px tall. */
export const TILE_SIZE = 16;
export const DEFAULT_MAP_TILES = 200; // 200 x 200 tiles = 3200 x 3200 px

/** Fixed simulation rate shared by client and (later) server. */
export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;

/** Pilots in a match (teammates share a hangar). */
export const MAX_PLAYERS = 8;
/** Hangars on every map, one per team (so at most four teams). */
export const MAX_HANGARS = 4;

export const PILOT = {
  radius: 7,
  /** Drawn height (px): bullets hit anywhere from the feet up to the head. */
  height: 17,
  /** Height of the sidearm above the feet (px). */
  gunHeight: 15,
  maxHp: 100,
  speed: 165, // px per second on normal ground (as fast as the Scout)
  respawnSeconds: 5,
} as const;

/** The pilot's own small jetpack: hold Space on foot to hop over water, bushes and mud. */
export const PILOT_JETPACK = { maxAltitude: 26, fuel: 2.2, riseSpeed: 75, regenDelay: 0.8, regenRate: 0.8 } as const;

export const SIDEARM = {
  damage: 34, // 3 hits kill a pilot
  mechDamageScale: 0.01, // ~1% effect against mechs (used from Phase 2)
  fireInterval: 0.18, // seconds between shots
  bulletSpeed: 560,
  range: 420,
  spread: 0.035, // radians
  muzzleOffset: 11,
} as const;

export const TRAINING_TARGET = {
  radius: 7,
  maxHp: 100,
  respawnSeconds: 3,
} as const;

/** Repair rates on your own hangar pad (fraction of max health per second), after not being hit for a moment. */
/**
 * Ice (frozen lakes and rivers in the snow): you keep sliding the way you were going. Grip is how
 * quickly speed and direction follow the controls (per second); on normal ground pilots turn at
 * once and mechs use their own acceleration.
 */
export const ICE = { pilotGrip: 2.6, mechGrip: 0.22 };

export const HANGAR_REPAIR = {
  mechPerSecond: 0.12,
  pilotPerSecond: 0.25,
  /** The home base reaches this many tiles beyond the hangar pad. */
  marginTiles: 5,
} as const;

/** Capture the Flag. */
export const FLAG = {
  /** How close (beyond a mech's radius) you must get to touch a flag. */
  touch: 14,
  /** A mech carrying a flag moves at this fraction of its speed, and can't use a jetpack. */
  carrierSpeed: 0.9,
  /** A dropped flag goes home by itself after this many seconds. */
  returnSeconds: 30,
  /** The flag stands this many tiles from the hangar, toward the middle of the map. */
  standTiles: 16,
  /** Mechs flying higher than this can't grab a flag. */
  maxAltitude: 10,
} as const;

/** Health pods scattered around the map. */
export const HEALTH_POD = {
  /** Per 200 x 200 tile map (scaled with map area). */
  count: 10,
  radius: 8,
  /** Chance a pod is a full heal; otherwise it restores half of max health. */
  fullChance: 0.25,
  halfFraction: 0.5,
  respawnMin: 12,
  respawnMax: 30,
  /** Pods never spawn this close to a hangar (px). */
  hangarClearance: 260,
} as const;
