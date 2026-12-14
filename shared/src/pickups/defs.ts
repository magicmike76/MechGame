import type { WeaponDef } from '../mechs/defs.ts';

/**
 * Pickups, mech upgrades and pilot progression (Phase 7).
 *
 * Pickups lie around the map and come back somewhere else a while after being taken:
 *  - Weapon crates (mechs): a special weapon in the right-click slot with a fixed number of shots.
 *    When it runs dry the mech's own secondary weapon comes back. Lost if the mech is destroyed.
 *  - Upgrade cores (mechs): +armour, +speed, +damage or +fuel, up to level 3 each, on that mech
 *    until it is destroyed.
 *  - Pilot gear (on foot): a burst rifle (better sidearm), med kits (used automatically when
 *    badly hurt), sticky bombs (thrown with G, they stick to a mech and blow up).
 *  - Repair: the health pods from Phase 4 heal pilots and repair mechs.
 *
 * Pilots earn XP for damage, kills and pickups. Each level offers a choice of three perks, which
 * last for the whole match.
 */

export type PickupKind = 'weapon' | 'upgrade' | 'gear';
export type SpecialWeaponId = 'railgun' | 'plasma' | 'homing' | 'mines' | 'emp';
export type UpgradeId = 'armor' | 'speed' | 'damage' | 'fuel';
export type GearId = 'rifle' | 'medkit' | 'sticky';
export type PickupItem = SpecialWeaponId | UpgradeId | GearId;

/** A special weapon from a crate: a normal weapon plus the number of shots in the crate. */
export interface SpecialWeaponDef extends WeaponDef {
  id: SpecialWeaponId;
  /** Trigger pulls in a crate. */
  shots: number;
  /** One-line description for the HUD. */
  blurb: string;
}

const special = (w: Omit<SpecialWeaponDef, 'spread' | 'splash' | 'pellets' | 'salvo' | 'salvoGap' | 'treeMultiplier' | 'mount'> & Partial<WeaponDef>): SpecialWeaponDef => ({
  spread: 0.02,
  splash: 0,
  pellets: 1,
  salvo: 1,
  salvoGap: 0,
  treeMultiplier: 1,
  // The real mount is taken from the mech's own secondary weapon when fired.
  mount: { forward: 10, height: 30 },
  ...w,
});

export const SPECIAL_WEAPONS: Record<SpecialWeaponId, SpecialWeaponDef> = {
  railgun: special({ id: 'railgun', name: 'Railgun', kind: 'rail', damage: 120, interval: 1.1, speed: 1900, range: 780, spread: 0.004, shots: 6, blurb: 'Hypersonic slug, huge damage, long range' }),
  plasma: special({ id: 'plasma', name: 'Plasma cannon', kind: 'plasma', damage: 85, interval: 0.85, speed: 320, range: 540, splash: 40, treeMultiplier: 3, shots: 8, blurb: 'Slow ball of plasma, big blast' }),
  homing: special({ id: 'homing', name: 'Homing missiles', kind: 'rocket', damage: 38, interval: 1, speed: 330, range: 720, splash: 16, salvo: 3, salvoGap: 0.12, homing: true, shots: 6, blurb: 'Three missiles that steer into enemy mechs' }),
  mines: special({ id: 'mines', name: 'Mine layer', kind: 'mine', damage: 150, interval: 0.7, speed: 1, range: 1, splash: 34, shots: 6, blurb: 'Drops mines behind you that blow up enemies' }),
  emp: special({ id: 'emp', name: 'EMP launcher', kind: 'emp', damage: 20, interval: 1.4, speed: 430, range: 520, splash: 48, empSeconds: 4, shots: 4, blurb: 'Knocks out a mech\'s weapons and thrusters for 4 s' }),
};
export const SPECIAL_WEAPON_IDS = Object.keys(SPECIAL_WEAPONS) as SpecialWeaponId[];

/** Mines: how long they last, how soon they arm, how close an enemy must step. */
export const MINE = { life: 45, armSeconds: 1, trigger: 14 } as const;

/** Each upgrade core adds one level (max 3). Effects per level. */
export const UPGRADE_MAX = 3;
export const UPGRADES: Record<UpgradeId, { name: string; perLevel: number; blurb: string }> = {
  armor: { name: 'Armour', perLevel: 0.15, blurb: '+15% armour' },
  speed: { name: 'Speed', perLevel: 0.07, blurb: '+7% speed' },
  damage: { name: 'Damage', perLevel: 0.12, blurb: '+12% weapon damage' },
  fuel: { name: 'Fuel', perLevel: 0.3, blurb: '+30% jet fuel and refuel' },
};
export const UPGRADE_IDS = Object.keys(UPGRADES) as UpgradeId[];

/** Pilot gear. */
export const RIFLE = {
  name: 'Burst rifle',
  damage: 26,
  fireInterval: 0.1,
  bulletSpeed: 720,
  range: 540,
  spread: 0.02,
  mechDamageScale: 0.025,
} as const;
export const MEDKIT = { max: 2, heal: 60, /** Used automatically at or below this much health. */ useBelow: 35 } as const;
export const STICKY = {
  max: 3,
  perPickup: 2,
  damage: 170,
  splash: 26,
  speed: 300,
  range: 220,
  /** Seconds from the throw until it blows up (stuck to a mech or lying on the ground). */
  fuse: 2,
  throwInterval: 0.8,
} as const;

export const GEAR: Record<GearId, { name: string; blurb: string }> = {
  rifle: { name: RIFLE.name, blurb: 'Better sidearm until you die' },
  medkit: { name: 'Med kit', blurb: `Heals ${MEDKIT.heal} automatically when you are badly hurt` },
  sticky: { name: 'Sticky bombs', blurb: 'G to throw: sticks to a mech and explodes' },
};
export const GEAR_IDS = Object.keys(GEAR) as GearId[];

export const PICKUPS = {
  /** Per 200 x 200 tile map (scaled with map area), split between the three kinds. */
  count: 14,
  radius: 9,
  respawnMin: 18,
  respawnMax: 40,
  hangarClearance: 300,
  /** Share of each kind. */
  mix: { weapon: 0.36, upgrade: 0.32, gear: 0.32 } as Record<PickupKind, number>,
} as const;

export function pickupName(item: PickupItem): string {
  if (item in SPECIAL_WEAPONS) return SPECIAL_WEAPONS[item as SpecialWeaponId].name;
  if (item in UPGRADES) return `${UPGRADES[item as UpgradeId].name} core`;
  return GEAR[item as GearId].name;
}

// ───────────────────────────── XP & perks ─────────────────────────────

export const XP = {
  /** Per point of damage dealt to pilots and mechs. */
  perDamage: 0.04,
  mechDestroyed: 50,
  pilotKilled: 25,
  pickup: 10,
  flagCaptured: 150,
  flagReturned: 30,
  flagTaken: 20,
  creatureKilled: 25,
} as const;

/** Total XP needed for each level (level 1 at 0 XP). */
export const LEVEL_XP = [0, 150, 350, 600, 900, 1300, 1800, 2400] as const;
export const MAX_LEVEL = LEVEL_XP.length;

export function levelForXp(xp: number): number {
  let level = 1;
  while (level < MAX_LEVEL && xp >= LEVEL_XP[level]) level++;
  return level;
}

export type PerkId =
  | 'quickEntry'
  | 'plating'
  | 'jetTuning'
  | 'marksman'
  | 'tough'
  | 'quickRespawn'
  | 'gunner'
  | 'sprinter'
  | 'scavenger'
  | 'mechanic'
  | 'quickReturn';

export const PERKS: Record<PerkId, { name: string; blurb: string }> = {
  quickEntry: { name: 'Quick entry', blurb: 'Climb into mechs twice as fast' },
  plating: { name: 'Reinforced plating', blurb: 'Your mech takes 12% less damage' },
  jetTuning: { name: 'Jet tuning', blurb: 'Jetpacks and thrusters refuel 60% faster' },
  marksman: { name: 'Marksman', blurb: 'Sidearm and rifle do 35% more damage' },
  tough: { name: 'Tough', blurb: '+30 pilot health' },
  quickRespawn: { name: 'Quick respawn', blurb: 'Respawn in 2.5 s instead of 5' },
  gunner: { name: 'Gunner', blurb: 'Mech weapons do 10% more damage' },
  sprinter: { name: 'Sprinter', blurb: '12% faster on foot' },
  scavenger: { name: 'Scavenger', blurb: '+50% shots from weapon crates, +1 sticky bomb' },
  mechanic: { name: 'Mechanic', blurb: 'Your hangar repairs twice as fast' },
  quickReturn: { name: 'Quick return', blurb: 'Your destroyed mechs come back 5 s sooner' },
};
export const PERK_IDS = Object.keys(PERKS) as PerkId[];
/** Perks offered at each level up. */
export const PERK_CHOICES = 3;
