import type { WeaponDef } from '../mechs/defs.ts';

/**
 * Pickups, mech upgrades and pilot progression (Phase 7).
 *
 * Pickups lie around the map and come back somewhere else a while after being taken:
 *  - Weapon crates (mechs): a special weapon in the right-click slot with a fixed number of shots.
 *    When it runs dry the mech's own secondary weapon comes back. Lost if the mech is destroyed.
 *  - Upgrade cores (mechs): +armour, +speed, +damage or +fuel, up to level 3 each, on that mech
 *    until it is destroyed.
 *  - Mech gear: an overdrive core (fires faster), repair kits (used automatically when badly
 *    damaged), and defences used with G: a force field (soaks up damage for a few seconds) or a
 *    smoke screen (a cloud nothing can target into). Lost when the mech is destroyed.
 *  - Pilots on foot pick nothing up.
 *  - Repair: the health pods from Phase 4 heal pilots and repair mechs.
 *
 * Pilots earn XP for damage, kills and pickups. Each level offers a choice of three perks, which
 * last for the whole match.
 */

export type PickupKind = 'weapon' | 'upgrade' | 'gear';
export type SpecialWeaponId = 'railgun' | 'plasma' | 'homing' | 'mines' | 'emp';
export type UpgradeId = 'armor' | 'speed' | 'damage' | 'fuel';
export type GearId = 'overdrive' | 'repair' | DefenseId;
/** Defensive gear, used with G from a mech. */
export type DefenseId = 'shield' | 'smoke';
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

/** Mech gear. */
/** Overdrive core: the mech's weapons fire this much faster until it is destroyed. */
export const OVERDRIVE = { rate: 1.2 } as const;
/** Repair kits: used automatically at or below `useBelow` of max health, each repairing `heal` of it. */
export const REPAIR_KIT = { max: 2, heal: 0.35, useBelow: 0.3 } as const;
/** Defences (G): a pickup fills the mech's charges of that kind (a different kind replaces them). */
export const DEFENSE = { charges: 2, cooldown: 1 } as const;
/** Force field: soaks up damage (a share of the mech's max health) for a few seconds. */
export const FORCE_FIELD = { seconds: 4, absorb: 0.4 } as const;
/** Smoke screen: a cloud left where the mech stood; nothing can target anything inside it. */
export const SMOKE = { seconds: 8, radius: 95 } as const;

export const GEAR: Record<GearId, { name: string; blurb: string }> = {
  overdrive: { name: 'Overdrive core', blurb: 'Your mech fires 20% faster' },
  repair: { name: 'Repair kit', blurb: `Repairs ${REPAIR_KIT.heal * 100}% automatically when badly damaged` },
  shield: { name: 'Force field', blurb: 'G: a bubble that soaks up damage for 4 s' },
  smoke: { name: 'Smoke screen', blurb: 'G: a cloud enemies can\'t target you in' },
};
export const GEAR_IDS = Object.keys(GEAR) as GearId[];

export const PICKUPS = {
  /** Per 200 x 200 tile map (scaled with map area), split between the three kinds (all for mechs). */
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
  /** Per point of damage dealt to piloted mechs. */
  perDamage: 0.04,
  mechDestroyed: 50,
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
  | 'rapidCycling'
  | 'heavyFrame'
  | 'quickRespawn'
  | 'gunner'
  | 'servoTuning'
  | 'scavenger'
  | 'mechanic'
  | 'quickReturn';

export const PERKS: Record<PerkId, { name: string; blurb: string }> = {
  quickEntry: { name: 'Quick entry', blurb: 'Climb into mechs twice as fast' },
  plating: { name: 'Reinforced plating', blurb: 'Your mech takes 12% less damage' },
  jetTuning: { name: 'Jet tuning', blurb: 'Jetpacks and thrusters refuel 60% faster' },
  rapidCycling: { name: 'Rapid cycling', blurb: 'Mech weapons reload and cool down 15% faster' },
  heavyFrame: { name: 'Heavy frame', blurb: 'Your mechs get +10% max health' },
  quickRespawn: { name: 'Quick respawn', blurb: 'Respawn in 2.5 s instead of 5' },
  gunner: { name: 'Gunner', blurb: 'Mech weapons do 10% more damage' },
  servoTuning: { name: 'Servo tuning', blurb: 'Your mechs move 8% faster' },
  scavenger: { name: 'Scavenger', blurb: '+50% shots from weapon crates, +1 defence charge' },
  mechanic: { name: 'Mechanic', blurb: 'Your hangar repairs twice as fast' },
  quickReturn: { name: 'Quick return', blurb: 'Your destroyed mechs come back 5 s sooner' },
};
export const PERK_IDS = Object.keys(PERKS) as PerkId[];
/** Perks offered at each level up. */
export const PERK_CHOICES = 3;
