import { describe, expect, it } from 'vitest';
import {
  LEVEL_XP,
  MEDKIT,
  MECHS,
  MINE,
  NO_INPUT,
  type Mech,
  type Pickup,
  type PickupItem,
  type PickupKind,
  type Pilot,
  type PlayerInput,
  RIFLE,
  SIM_DT,
  SPECIAL_WEAPONS,
  STICKY,
  UPGRADES,
  World,
  levelForXp,
} from '../src/index.ts';
import { emptyMap } from './helpers.ts';

function openMap(size = 80) {
  const map = emptyMap(size, size, 42);
  const a = Math.round(size * 0.25);
  const b = Math.round(size * 0.75);
  map.spawns = [{ tx: a, ty: a }, { tx: b, ty: a }, { tx: a, ty: b }, { tx: b, ty: b }];
  return map;
}

const input = (over: Partial<PlayerInput> = {}): PlayerInput => ({ ...NO_INPUT, aimDistance: 200, ...over });
const run = (world: World, inputs: Map<number, PlayerInput>, seconds: number) => {
  for (let t = 0; t < seconds; t += SIM_DT) world.step(SIM_DT, inputs);
};
const CENTER = 640; // middle of the 80-tile test map, well away from every hangar

/** A pilot sitting in a mech of the given class, placed at (x, y). */
function driver(world: World, slot: number, classId: keyof typeof MECHS, x: number, y: number): { pilot: Pilot; mech: Mech } {
  const pilot = world.addPilot(slot, `P${slot}`);
  const mech = world.addMech(classId, slot, 0);
  mech.x = x;
  mech.y = y;
  mech.pilotId = pilot.id;
  pilot.mechId = mech.id;
  pilot.x = x;
  pilot.y = y;
  return { pilot, mech };
}

function dropPickup(world: World, kind: PickupKind, item: PickupItem, x: number, y: number): Pickup {
  const p: Pickup = { id: 9000 + world.pickups.length, kind, item, x, y, active: true, respawnTimer: 0 };
  world.pickups.push(p);
  return p;
}

describe('pickups', () => {
  it('scatters crates, cores and gear around the map, away from hangars', () => {
    const world = new World(openMap(120));
    world.addPickups();
    expect(world.pickups.length).toBeGreaterThan(3);
    const kinds = new Set(world.pickups.map((p) => p.kind));
    expect(kinds).toEqual(new Set(['weapon', 'upgrade', 'gear']));
    for (const p of world.pickups) {
      for (let slot = 0; slot < 4; slot++) {
        const s = world.spawnPoint(slot);
        expect(Math.hypot(s.x - p.x, s.y - p.y)).toBeGreaterThan(250);
      }
    }
  });

  it('a weapon crate gives a mech a special weapon that runs out and gives the secondary back', () => {
    const world = new World(openMap());
    const { pilot, mech } = driver(world, 0, 'striker', CENTER, CENTER);
    const crate = dropPickup(world, 'weapon', 'railgun', CENTER + 5, CENTER);
    world.step(SIM_DT, new Map());
    expect(crate.active).toBe(false);
    expect(mech.special).toEqual({ id: 'railgun', shots: SPECIAL_WEAPONS.railgun.shots });
    const taken = world.drainEvents().find((e) => e.type === 'pickupTaken');
    expect(taken).toMatchObject({ takerId: pilot.id, mechId: mech.id, item: 'railgun' });
    // Fire every shot (aiming at empty ground).
    run(world, new Map([[pilot.id, input({ fire2: true, aimAngle: 0 })]]), SPECIAL_WEAPONS.railgun.interval * SPECIAL_WEAPONS.railgun.shots + 0.5);
    expect(mech.special).toBeNull();
    expect(world.drainEvents().some((e) => e.type === 'shot' && e.kind === 'rail')).toBe(true);
    // The pickup comes back later, somewhere else.
    run(world, new Map(), 45);
    expect(crate.active).toBe(true);
  });

  it('pilots on foot cannot take mech pickups, and mechs cannot take pilot gear', () => {
    const world = new World(openMap());
    const pilot = world.addPilot(0, 'A');
    pilot.x = CENTER;
    pilot.y = CENTER;
    const crate = dropPickup(world, 'weapon', 'plasma', CENTER, CENTER);
    const { mech } = driver(world, 1, 'scout', CENTER + 300, CENTER);
    const gear = dropPickup(world, 'gear', 'rifle', CENTER + 300, CENTER);
    world.step(SIM_DT, new Map());
    expect(crate.active).toBe(true);
    expect(gear.active).toBe(true);
    expect(mech.special).toBeNull();
  });

  it('upgrade cores stack to level 3 and are lost when the mech is destroyed', () => {
    const world = new World(openMap());
    const { mech } = driver(world, 0, 'warden', CENTER, CENTER);
    for (let i = 0; i < 4; i++) {
      dropPickup(world, 'upgrade', 'armor', CENTER, CENTER);
      world.step(SIM_DT, new Map());
    }
    expect(mech.upgrades.armor).toBe(3);
    expect(world.pickups.filter((p) => p.active)).toHaveLength(1); // the 4th wasn't needed
    expect(mech.maxHp).toBeCloseTo(MECHS.warden.maxHp * (1 + 3 * UPGRADES.armor.perLevel));
    // Speed core: faster on open ground.
    dropPickup(world, 'upgrade', 'speed', CENTER, CENTER);
    world.step(SIM_DT, new Map());
    expect(mech.upgrades.speed).toBe(1);
    // Destroyed: back to stock.
    (world as unknown as { damage: (e: Mech, a: number, x: number, y: number, s: unknown) => void }).damage(mech, 99999, mech.x, mech.y, { pilotId: null, weapon: 'test' });
    expect(mech.upgrades).toEqual({ armor: 0, speed: 0, damage: 0, fuel: 0 });
    expect(mech.maxHp).toBe(MECHS.warden.maxHp);
  });

  it('a damage core makes mech shots hit harder', () => {
    const world = new World(openMap());
    const { pilot, mech } = driver(world, 0, 'warden', CENTER, CENTER);
    mech.upgrades.damage = 2;
    world.step(SIM_DT, new Map([[pilot.id, input({ fire: true, aimAngle: 0 })]]));
    world.step(SIM_DT, new Map());
    const shell = world.bullets.find((b) => b.ownerId === pilot.id)!;
    expect(shell.damage).toBeCloseTo(MECHS.warden.primary.damage * (1 + 2 * UPGRADES.damage.perLevel));
  });
});

describe('pilot gear', () => {
  it('the rifle replaces the sidearm until the pilot dies', () => {
    const world = new World(openMap());
    const pilot = world.addPilot(0, 'A');
    pilot.x = CENTER;
    pilot.y = CENTER;
    dropPickup(world, 'gear', 'rifle', CENTER, CENTER);
    world.step(SIM_DT, new Map());
    expect(pilot.rifle).toBe(true);
    world.step(SIM_DT, new Map([[pilot.id, input({ fire: true })]]));
    expect(world.bullets.at(-1)!.weapon).toBe(RIFLE.name);
    (world as unknown as { damage: (e: Pilot, a: number, x: number, y: number, s: unknown) => void }).damage(pilot, 999, pilot.x, pilot.y, { pilotId: null, weapon: 'test' });
    expect(pilot.rifle).toBe(false);
  });

  it('a med kit is used automatically when badly hurt', () => {
    const world = new World(openMap());
    const pilot = world.addPilot(0, 'A');
    pilot.x = CENTER;
    pilot.y = CENTER;
    pilot.medkits = 1;
    pilot.hp = 20;
    world.step(SIM_DT, new Map());
    expect(pilot.hp).toBe(20 + MEDKIT.heal);
    expect(pilot.medkits).toBe(0);
    expect(world.drainEvents().some((e) => e.type === 'medkitUsed')).toBe(true);
  });

  it('a sticky bomb sticks to an enemy mech and blows up for big damage', () => {
    const world = new World(openMap());
    const thrower = world.addPilot(0, 'A');
    thrower.x = CENTER;
    thrower.y = CENTER;
    thrower.stickies = 1;
    const { mech } = driver(world, 1, 'titan', CENTER + 100, CENTER);
    world.step(SIM_DT, new Map([[thrower.id, input({ throw: true, aimAngle: 0, aimDistance: 100 })]]));
    expect(thrower.stickies).toBe(0);
    run(world, new Map(), 0.8);
    const bomb = world.bullets.find((b) => b.kind === 'sticky')!;
    expect(bomb.stuckTo).toBe(mech.id);
    // The mech walks away; the bomb goes with it.
    run(world, new Map([[mech.pilotId!, input({ moveY: 1 })]]), 0.5);
    expect(Math.hypot(bomb.x - mech.x, bomb.y - mech.y)).toBeLessThan(1);
    const before = mech.hp;
    run(world, new Map(), STICKY.fuse);
    expect(world.bullets.some((b) => b.kind === 'sticky')).toBe(false);
    expect(before - mech.hp).toBeGreaterThan(STICKY.damage * 0.9);
  });
});

describe('special weapons', () => {
  it('mines arm, then blow up under an enemy mech', () => {
    const world = new World(openMap());
    const { pilot, mech } = driver(world, 0, 'breaker', CENTER, CENTER);
    mech.special = { id: 'mines', shots: 1 };
    world.step(SIM_DT, new Map([[pilot.id, input({ fire2: true })]]));
    world.step(SIM_DT, new Map());
    const mine = world.bullets.find((b) => b.kind === 'mine')!;
    expect(mine).toBeDefined();
    expect(mech.special).toBeNull();
    // Walk away; the owner doesn't set it off.
    run(world, new Map([[pilot.id, input({ moveX: 1 })]]), 1);
    expect(world.bullets.includes(mine)).toBe(true);
    // An enemy walks onto it once it's armed.
    const enemy = driver(world, 1, 'scout', mine.x - 80, mine.y);
    run(world, new Map([[enemy.pilot.id, input({ moveX: 1 })]]), 1);
    expect(world.bullets.includes(mine)).toBe(false);
    expect(enemy.mech.hp).toBeLessThan(enemy.mech.maxHp - 100);
    expect(MINE.life).toBeGreaterThan(10);
  });

  it('homing missiles curve into an enemy mech off to the side', () => {
    const world = new World(openMap());
    const { pilot, mech } = driver(world, 0, 'striker', CENTER - 200, CENTER);
    mech.special = { id: 'homing', shots: 1 };
    const target = driver(world, 1, 'titan', CENTER + 150, CENTER + 160);
    // Fire straight right: the target is ~45° off to the side.
    world.step(SIM_DT, new Map([[pilot.id, input({ fire2: true, aimAngle: 0, aimDistance: 400 })]]));
    run(world, new Map(), 2);
    expect(target.mech.hp).toBeLessThan(target.mech.maxHp);
  });

  it('an EMP knocks out an enemy mech\'s weapons and thrusters', () => {
    const world = new World(openMap());
    const { pilot, mech } = driver(world, 0, 'warden', CENTER - 150, CENTER);
    mech.special = { id: 'emp', shots: 1 };
    const target = driver(world, 1, 'warden', CENTER + 50, CENTER);
    world.step(SIM_DT, new Map([[pilot.id, input({ fire2: true, aimAngle: 0, aimDistance: 200 })]]));
    run(world, new Map(), 1);
    expect(target.mech.empTimer).toBeGreaterThan(2);
    // It can't shoot or boost while knocked out.
    world.drainEvents();
    run(world, new Map([[target.pilot.id, input({ fire: true, jet: true, moveX: 1 })]]), 0.5);
    expect(target.mech.boosting).toBe(false);
    expect(world.drainEvents().some((e) => e.type === 'shot' && e.ownerId === target.pilot.id)).toBe(false);
  });
});

describe('XP and perks', () => {
  it('levels come from XP thresholds', () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(LEVEL_XP[1])).toBe(2);
    expect(levelForXp(LEVEL_XP[2] - 1)).toBe(2);
    expect(levelForXp(1e9)).toBe(LEVEL_XP.length);
  });

  it('destroying a piloted mech earns XP and a perk choice; choosing applies it', () => {
    const world = new World(openMap());
    const hunter = world.addPilot(0, 'A');
    const { mech } = driver(world, 1, 'scout', CENTER, CENTER);
    (world as unknown as { damage: (e: Mech, a: number, x: number, y: number, s: unknown) => void }).damage(mech, 99999, mech.x, mech.y, { pilotId: hunter.id, weapon: 'test' });
    expect(hunter.xp).toBeGreaterThanOrEqual(50);
    world.gainXp(hunter.id, LEVEL_XP[1]);
    expect(hunter.level).toBeGreaterThanOrEqual(2);
    expect(hunter.perkOffers.length).toBe(hunter.level - 1);
    expect(hunter.perkOffers[0]).toHaveLength(3);
    // Make "tough" the first choice and pick it.
    hunter.perkOffers[0][0] = 'tough';
    world.step(SIM_DT, new Map([[hunter.id, input({ perk: 1 })]]));
    expect(hunter.perks).toContain('tough');
    expect(hunter.maxHp).toBe(130);
    expect(world.drainEvents().some((e) => e.type === 'perkChosen')).toBe(true);
  });

  it('bots choose their perks straight away, and never the same one twice', () => {
    const world = new World(openMap());
    const bot = world.addPilot(1, 'Bot', { bot: true });
    world.gainXp(bot.id, 1e6);
    expect(bot.perkOffers).toHaveLength(0);
    expect(bot.perks.length).toBe(bot.level - 1);
    expect(new Set(bot.perks).size).toBe(bot.perks.length);
  });

  it('sprinter makes the pilot faster', () => {
    const world = new World(openMap());
    const p = world.addPilot(0, 'A');
    p.perks.push('sprinter');
    p.x = CENTER;
    p.y = CENTER;
    const x0 = p.x;
    run(world, new Map([[p.id, input({ moveX: 1 })]]), 1);
    expect(p.x - x0).toBeGreaterThan(165 * 1.1);
  });
});
