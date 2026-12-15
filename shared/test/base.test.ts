import { describe, expect, it } from 'vitest';
import {
  BotBrain,
  BUILD_MENU,
  CORE_SHIELD,
  CREDITS,
  EMP_PLATE,
  type GameEvent,
  MINE_FIELD,
  Match,
  NO_INPUT,
  type Pilot,
  type PlayerInput,
  RAIDS,
  SIM_DT,
  STRUCTURES,
  type Structure,
  Terrain,
  World,
  flagBases,
  generateMap,
} from '../src/index.ts';
import { emptyMap } from './helpers.ts';

function openMap(size = 140) {
  const map = emptyMap(size, size, 7);
  const a = Math.round(size * 0.12);
  const b = Math.round(size * 0.88);
  map.spawns = [{ tx: a, ty: a }, { tx: b, ty: b }, { tx: b, ty: a }, { tx: a, ty: b }];
  return map;
}

/** Two pilots on two teams, with bases. */
function baseWorld() {
  const world = new World(openMap());
  const a = world.addPilot(0, 'A', { team: 0 });
  const b = world.addPilot(1, 'B', { team: 1 });
  world.addHangarRoster(0);
  world.addHangarRoster(1);
  world.addBases(flagBases([0, 1]));
  return { world, a, b };
}

const run = (world: World, inputs: Map<number, PlayerInput>, seconds: number, onEvents?: (e: GameEvent[]) => void) => {
  for (let t = 0; t < seconds; t += SIM_DT) {
    world.step(SIM_DT, inputs);
    onEvents?.(world.drainEvents());
  }
};

/** Presses a number key at a spot (or the terminal) for one tick. */
function press(world: World, pilot: Pilot, key: number, at: { x: number; y: number }): GameEvent[] {
  Object.assign(pilot, { x: at.x, y: at.y + 4, altitude: 0 });
  world.step(SIM_DT, new Map([[pilot.id, { ...NO_INPUT, build: key }]]));
  return world.drainEvents();
}

const core = (world: World, team: number) => world.coreOf(team)!;

describe('base defense', () => {
  it('puts a core, a terminal and build spots in front of each hangar, on open dry ground', () => {
    for (const env of ['jungle', 'desert', 'swamp'] as const) {
      const map = generateMap(env, 4242);
      const world = new World(map);
      world.addPilot(0, 'A', { team: 0 });
      world.addPilot(1, 'B', { team: 1 });
      world.addBases(flagBases([0, 1]));
      expect(world.bases).toHaveLength(2);
      for (const base of world.bases) {
        const c = world.structureById(base.coreId)!;
        expect(c.kind).toBe('core');
        expect(c.alive).toBe(true);
        expect(base.spots.length).toBeGreaterThanOrEqual(6);
        const hangar = world.spawnPoint(base.slot);
        // Closer to its own hangar than to the other one.
        const other = world.spawnPoint(world.bases.find((o) => o !== base)!.slot);
        expect(Math.hypot(c.x - hangar.x, c.y - hangar.y)).toBeLessThan(Math.hypot(c.x - other.x, c.y - other.y));
        for (const p of map.props) expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeGreaterThan(140);
        for (const s of base.spots) {
          expect(world.onHangarPad(base.slot, s.x, s.y)).toBe(false);
          const t = Terrain;
          const ground = map.terrain[Math.floor(s.y / 16) * map.width + Math.floor(s.x / 16)];
          expect([t.DeepWater, t.ShallowWater, t.Mud]).not.toContain(ground);
        }
      }
      for (const p of world.pilots) expect(p.credits).toBe(CREDITS.start);
    }
  });

  it('builds, upgrades and sells at a spot for credits', () => {
    const { world, a } = baseWorld();
    const spot = world.baseOf(0)!.spots[0];
    expect(world.buildTargetFor(Object.assign(a, { x: spot.x, y: spot.y }))?.spot).toBe(spot);

    const before = a.credits;
    let events = press(world, a, 1, spot);
    const built = events.find((e) => e.type === 'structureBuilt');
    expect(built).toBeTruthy();
    const turret = world.structureById(spot.structureId)!;
    expect(turret.kind).toBe(BUILD_MENU[0]);
    expect(a.credits).toBeCloseTo(before - STRUCTURES.mgTurret.cost, 0);
    expect(world.statsFor(a.id).built).toBe(1);

    // Too poor to upgrade.
    a.credits = 10;
    events = press(world, a, 1, spot);
    expect(events.some((e) => e.type === 'buildFailed')).toBe(true);
    expect(turret.level).toBe(1);

    a.credits = 1000;
    press(world, a, 1, spot);
    expect(turret.level).toBe(2);
    expect(turret.maxHp).toBe(STRUCTURES.mgTurret.hp[1]);
    press(world, a, 1, spot);
    expect(turret.level).toBe(3);
    events = press(world, a, 1, spot);
    expect(events.some((e) => e.type === 'buildFailed')).toBe(true);

    const credits = a.credits;
    events = press(world, a, 2, spot);
    const sold = events.find((e) => e.type === 'structureSold');
    expect(sold && sold.type === 'structureSold' && sold.refund).toBe(Math.floor(turret.spent * CREDITS.refund));
    expect(a.credits).toBeGreaterThan(credits);
    expect(spot.structureId).toBeNull();
    expect(world.structures.includes(turret)).toBe(false);
  });

  it("can't build at the other team's spots; can from a mech on the ground", () => {
    const { world, a } = baseWorld();
    const theirs = world.baseOf(1)!.spots[0];
    press(world, a, 1, theirs);
    expect(theirs.structureId).toBeNull();
    const mine = world.baseOf(0)!.spots[0];
    const mech = world.mechs.find((m) => m.homeSlot === 0)!;
    Object.assign(mech, { x: mine.x, y: mine.y, pilotId: a.id });
    a.mechId = mech.id;
    mech.altitude = 30;
    world.step(SIM_DT, new Map([[a.id, { ...NO_INPUT, build: 1 }]]));
    expect(mine.structureId).toBeNull();
    mech.altitude = 0;
    world.step(SIM_DT, new Map([[a.id, { ...NO_INPUT, build: 1 }]]));
    expect(mine.structureId).not.toBeNull();
  });

  it('earns credits over time', () => {
    const { world, a } = baseWorld();
    const start = a.credits;
    run(world, new Map(), 10);
    expect(a.credits).toBeCloseTo(start + CREDITS.perSecond * 10, 0);
  });

  it('turrets shoot enemies in range and credit the builder', () => {
    const { world, a, b } = baseWorld();
    const spot = world.baseOf(0)!.spots[0];
    a.credits = 1000;
    press(world, a, 1, spot);
    Object.assign(a, { x: world.spawnPoint(0).x, y: world.spawnPoint(0).y });
    const turret = world.structureById(spot.structureId)!;
    // Enemy pilot walks up close.
    Object.assign(b, { x: turret.x + 150, y: turret.y, spawnShield: 0 });
    let shots = 0;
    run(world, new Map(), 4, (ev) => (shots += ev.filter((e) => e.type === 'shot' && e.ownerId === turret.id).length));
    expect(shots).toBeGreaterThan(3);
    // Pilots on foot aren't kills, but the builder still gets the credits.
    expect(world.statsFor(a.id).kills).toBe(0);
    expect(a.credits).toBeGreaterThan(1000 - STRUCTURES.mgTurret.cost + CREDITS.pilotKilled - 1);
  });

  it('flak goes for things in the air, and shoots at the ground for less damage when nothing flies', () => {
    const { world, a, b } = baseWorld();
    const spot = world.baseOf(0)!.spots[0];
    a.credits = 1000;
    press(world, a, 3, spot);
    Object.assign(a, { x: world.spawnPoint(0).x, y: world.spawnPoint(0).y });
    const flak = world.structureById(spot.structureId)!;
    expect(flak.kind).toBe('flakTurret');
    Object.assign(b, { x: flak.x + 200, y: flak.y, spawnShield: 0, maxHp: 1e6, hp: 1e6 });
    const hits = () => {
      const out: number[] = [];
      return { out, take: (ev: GameEvent[]) => ev.forEach((e) => e.type === 'hit' && e.targetId === b.id && out.push(e.damage)) };
    };
    const ground = hits();
    run(world, new Map(), 3, ground.take);
    expect(ground.out.length).toBeGreaterThan(0);
    // Hovering on the jetpack: full damage.
    const air = hits();
    run(world, new Map([[b.id, { ...NO_INPUT, jet: true }]]), 3, air.take);
    expect(air.out.length).toBeGreaterThan(0);
    expect(Math.max(...air.out)).toBeGreaterThan(Math.max(...ground.out) * 2);
  });

  it('the tesla coil chains to several targets and knocks out mechs', () => {
    const { world, a, b } = baseWorld();
    const spot = world.baseOf(0)!.spots[0];
    a.credits = 1000;
    press(world, a, 4, spot);
    Object.assign(a, { x: world.spawnPoint(0).x, y: world.spawnPoint(0).y });
    const coil = world.structureById(spot.structureId)!;
    const mechs = world.mechs.filter((m) => m.homeSlot === 1).slice(0, 2);
    const third = world.addPilot(2, 'C', { team: 1 });
    mechs.forEach((m, i) => Object.assign(m, { x: coil.x + 90, y: coil.y - 40 + i * 70, pilotId: i === 0 ? b.id : third.id }));
    b.mechId = mechs[0].id;
    third.mechId = mechs[1].id;
    let arc: GameEvent | undefined;
    run(world, new Map(), 2, (ev) => (arc ??= ev.find((e) => e.type === 'tesla')));
    expect(arc && arc.type === 'tesla' && arc.points.length).toBe(2);
    expect(mechs.every((m) => m.hp < m.maxHp)).toBe(true);
  });

  it('mine fields lay their mines and re-lay them after they go off', () => {
    const { world, a, b } = baseWorld();
    const spot = world.baseOf(0)!.spots[0];
    a.credits = 1000;
    press(world, a, 5, spot);
    const field = world.structureById(spot.structureId)!;
    expect(field.mineIds).toHaveLength(MINE_FIELD.mines[0]);
    Object.assign(a, { x: world.spawnPoint(0).x, y: world.spawnPoint(0).y });
    run(world, new Map(), 1.5);
    // An enemy walks over them.
    const mine = world.bullets.find((x) => x.id === field.mineIds[0])!;
    Object.assign(b, { x: mine.x, y: mine.y, spawnShield: 0 });
    run(world, new Map(), 0.2);
    expect(field.mineIds.length).toBeLessThan(MINE_FIELD.mines[0]);
    run(world, new Map(), MINE_FIELD.relaySeconds + 1);
    expect(field.mineIds.length).toBeGreaterThan(0);
  });

  it('tar pits slow enemies but not friends; EMP plates stop enemy mechs', () => {
    const { world, a, b } = baseWorld();
    const [s1, s2] = world.baseOf(0)!.spots;
    a.credits = 1000;
    press(world, a, 6, s1);
    press(world, a, 7, s2);
    expect(world.tarSlow(s1.x, s1.y, 1)).toBeLessThan(1);
    expect(world.tarSlow(s1.x, s1.y, 0)).toBe(1);
    const mech = world.mechs.find((m) => m.homeSlot === 1)!;
    Object.assign(mech, { x: s2.x + 20, y: s2.y, pilotId: b.id });
    b.mechId = mech.id;
    world.step(SIM_DT, new Map());
    expect(mech.empTimer).toBeCloseTo(EMP_PLATE.seconds[0], 1);
  });

  it('walls are not in the build menu for now', () => {
    const { world, a } = baseWorld();
    expect(BUILD_MENU).not.toContain('wall');
    const spot = world.baseOf(0)!.spots[2];
    a.credits = 1000;
    press(world, a, 8, spot);
    expect(world.structureById(spot.structureId)).toBeUndefined();
    expect(a.credits).toBeGreaterThanOrEqual(1000); // nothing spent (credits trickle in over time)
  });

  it('the core shield soaks damage and recharges; armour cuts damage', () => {
    const { world, a, b } = baseWorld();
    const c = core(world, 0);
    const base = world.baseOf(0)!;
    a.credits = 2000;
    press(world, a, 2, { x: base.terminalX, y: base.terminalY });
    expect(c.shieldMax).toBe(CORE_SHIELD.capacity[1]);
    press(world, a, 1, { x: base.terminalX, y: base.terminalY });
    expect(c.armor).toBe(1);
    const hit = (amount: number) =>
      (world as unknown as { damage: (e: unknown, a: number, x: number, y: number, s: unknown) => void }).damage(c, amount, c.x, c.y, { pilotId: b.id, weapon: 'test' });
    hit(300);
    expect(c.hp).toBe(c.maxHp);
    expect(c.shield).toBeCloseTo(CORE_SHIELD.capacity[1] - 300 * 0.9, 0);
    hit(1000);
    expect(c.shield).toBe(0);
    expect(c.hp).toBeLessThan(c.maxHp);
    expect(world.statsFor(b.id).coreDamage).toBeCloseTo(1300 * 0.9, 0);
    run(world, new Map(), CORE_SHIELD.calmSeconds + 2);
    expect(c.shield).toBeGreaterThan(0);
  });

  it('enemy bullets hit structures; friendly ones pass through', () => {
    const { world, a, b } = baseWorld();
    const c = core(world, 0);
    const shoot = (p: Pilot) => {
      Object.assign(p, { x: c.x + 200, y: c.y + 10, spawnShield: 0, mechId: null });
      run(world, new Map([[p.id, { ...NO_INPUT, fire: true, aimAngle: Math.PI, aimDistance: 150 }]]), 0.5);
    };
    shoot(a);
    expect(c.hp).toBe(c.maxHp);
    shoot(b);
    expect(c.hp).toBeLessThan(c.maxHp);
    // A sidearm barely scratches it.
    expect(c.maxHp - c.hp).toBeLessThan(5);
  });

  it('destroying the enemy core wins a Base Defense match', () => {
    const { world, b } = baseWorld();
    const match = new Match(world, { mode: 'base', minutes: 10, countdown: 0 });
    expect(match.timed).toBe(false);
    const c = core(world, 0);
    (world as unknown as { damage: (e: unknown, a: number, x: number, y: number, s: unknown) => void }).damage(c, 99999, c.x, c.y, { pilotId: b.id, weapon: 'test' });
    expect(c.alive).toBe(false);
    match.update(SIM_DT);
    expect(match.phase).toBe('over');
    expect(match.endReason).toBe('core');
    expect(match.winner()).toBe(1);
    // Ending early is a draw.
    const other = baseWorld();
    const m2 = new Match(other.world, { mode: 'base', minutes: 10, countdown: 0 });
    m2.end();
    expect(m2.winner()).toBeNull();
  });

  it('wildlife raids march on a core and attack it', () => {
    const map = openMap(140);
    map.environment = 'jungle';
    const world = new World(map);
    world.addPilot(0, 'A', { team: 0 });
    world.addPilot(1, 'B', { team: 1 });
    world.addBases(flagBases([0, 1]));
    world.addWildlife('many');
    expect(world.dens.length).toBeGreaterThan(0);
    // Keep the pilots out of the way, on their pads.
    let raid: GameEvent | undefined;
    world.raidTimer = 1;
    run(world, new Map(), 2, (ev) => (raid ??= ev.find((e) => e.type === 'raid')));
    expect(raid).toBeTruthy();
    expect(world.creatures.filter((c) => c.state === 'raid').length).toBe(Math.min(RAIDS.size.many, world.creatures.length));
    const team = raid!.type === 'raid' ? raid!.team : -1;
    const target = core(world, team);
    run(world, new Map(), 60);
    expect(target.hp).toBeLessThan(target.maxHp);
  });
});

describe('base defense bots', () => {
  it('build defences, then attack the enemy base', () => {
    const map = generateMap('jungle', 777);
    const world = new World(map);
    const teams = [0, 1, 1, 0];
    const brains = teams.map((team, slot) => {
      const p = world.addPilot(slot, `B${slot}`, { team, bot: true });
      return new BotBrain(p.id, 100 + slot, 'normal');
    });
    for (let slot = 0; slot < teams.length; slot++) world.addHangarRoster(slot);
    world.addBases(flagBases(teams));
    brains.forEach((b, i) => (b.ctfRole = i < 2 ? 'attack' : 'defend'));
    const states = new Set<string>();
    for (let t = 0; t < 240; t += SIM_DT) {
      const inputs = new Map<number, PlayerInput>();
      for (const b of brains) {
        inputs.set(b.pilotId, b.think(world, SIM_DT));
        states.add(b.state);
      }
      world.step(SIM_DT, inputs);
      world.drainEvents();
    }
    const built = world.structures.filter((s) => s.kind !== 'core');
    expect(built.length).toBeGreaterThanOrEqual(2);
    expect(new Set(built.map((s) => s.team)).size).toBe(2);
    expect(states.has('build')).toBe(true);
    expect(states.has('attackBase')).toBe(true);
    const damage = world.pilots.reduce((n, p) => n + world.statsFor(p.id).coreDamage + world.statsFor(p.id).structureDamage, 0);
    expect(damage).toBeGreaterThan(0);
  }, 30000);
});

// Keep the type import used.
export type { Structure };
