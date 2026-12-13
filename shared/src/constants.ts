/** World units are pixels. Scale: 1 px ≈ 0.5 ft, so a 6 ft pilot is ~12 px tall. */
export const TILE_SIZE = 16;
export const DEFAULT_MAP_TILES = 200; // 200 x 200 tiles = 3200 x 3200 px

/** Fixed simulation rate shared by client and (later) server. */
export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;

export const MAX_PLAYERS = 4;

export const PILOT = {
  radius: 6,
  maxHp: 100,
  speed: 95, // px per second on normal ground
  respawnSeconds: 5,
} as const;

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
