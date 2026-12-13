import { describe, expect, it } from 'vitest';
import {
  EJECT_HP,
  MECH_COOLDOWN_SECONDS,
  MECHS,
  NO_INPUT,
  type PlayerInput,
  PropKind,
  SIDEARM,
  SIM_DT,
  Terrain,
  World,
  terrainAtPoint,
} from '../src/index.ts';
import { addProp, emptyMap } from './helpers.ts';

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

/** Press E for one tick, then keep running. */
const press = (world: World, pilotId: number) => world.step(SIM_DT, new Map([[pilotId, input({ interact: true })]]));

describe('pilot on foot', () => {
  it('moves with input', () => {
    const world = new World(openMap());
    const p = world.addPilot(0, 'P1');
    const x0 = p.x;
    run(world, new Map([[p.id, input({ moveX: 1 })]]), 1);
    expect(p.x - x0).toBeGreaterThan(80);
  });

  it('shoots a pilot dead in 3 hits, then respawns them', () => {
    const world = new World(openMap());
    const shooter = world.addPilot(0, 'A');
    const victim = world.addPilot(1, 'B');
    victim.x = shooter.x + 150;
    victim.y = shooter.y;
    run(world, new Map([[shooter.id, input({ fire: true })]]), SIDEARM.fireInterval * 3 + 0.4);
    expect(victim.alive).toBe(false);
    const events = world.drainEvents();
    expect(events.filter((e) => e.type === 'hit').length).toBe(3);
    run(world, new Map(), 6);
    expect(victim.alive).toBe(true);
  });

  it('bullets stop at tree trunks', () => {
    const map = openMap();
    const world = new World(map);
    const shooter = world.addPilot(0, 'A');
    const victim = world.addPilot(1, 'B');
    victim.x = shooter.x + 150;
    victim.y = shooter.y;
    addProp(map, PropKind.Tree, shooter.x + 60, shooter.y, 1);
    // two shots: not enough to bring this tree down
    run(world, new Map([[shooter.id, input({ fire: true })]]), SIDEARM.fireInterval * 1.5);
    run(world, new Map(), 1);
    expect(victim.hp).toBe(victim.maxHp);
    expect(world.drainEvents().some((e) => e.type === 'impact' && e.surface === 'tree')).toBe(true);
  });
});

describe('destructible trees', () => {
  it('a tree breaks after enough hits and then lets bullets and walkers through', () => {
    const map = openMap();
    const world = new World(map);
    const shooter = world.addPilot(0, 'A');
    const tree = addProp(map, PropKind.Tree, shooter.x + 80, shooter.y, 0.6);
    const hitsNeeded = Math.ceil(tree.maxHp / SIDEARM.damage);
    expect(hitsNeeded).toBe(2);
    run(world, new Map([[shooter.id, input({ fire: true })]]), SIDEARM.fireInterval * hitsNeeded + 0.3);
    expect(world.drainEvents().some((e) => e.type === 'propDestroyed' && e.propId === tree.id)).toBe(true);
    expect(map.props).not.toContain(tree);
    const x0 = shooter.x;
    run(world, new Map([[shooter.id, input({ moveX: 1 })]]), 1.2);
    expect(shooter.x).toBeGreaterThan(x0 + 100);
  });

  it('big trees take more hits, rocks never break', () => {
    const map = openMap();
    const world = new World(map);
    const big = addProp(map, PropKind.Tree, 300, 300, 1.7);
    const rock = addProp(map, PropKind.Rock, 400, 300, 1.2);
    expect(Math.ceil(big.maxHp / SIDEARM.damage)).toBeGreaterThanOrEqual(7);
    for (let i = 0; i < 100; i++) world.damageProp(rock, 1000, 0);
    expect(map.props).toContain(rock);
  });
});

describe('mechs and the hangar', () => {
  function setup() {
    const map = openMap();
    const world = new World(map);
    const pilot = world.addPilot(0, 'P1');
    const roster = world.addHangarRoster(0);
    return { map, world, pilot, roster };
  }

  it('parks all five mechs side by side in the hangar bays', () => {
    const { roster } = setup();
    expect(roster.map((m) => m.classId)).toEqual(['scout', 'striker', 'warden', 'breaker', 'titan']);
    for (let i = 1; i < roster.length; i++) {
      const gap = roster[i].x - roster[i - 1].x - roster[i].def.radius - roster[i - 1].def.radius;
      expect(gap).toBeGreaterThan(4);
    }
  });

  it('walk up, press E to climb in, press E to climb out', () => {
    const { world, pilot, roster } = setup();
    const warden = roster[2];
    pilot.x = warden.x;
    pilot.y = warden.y + warden.def.radius + 10;
    expect(world.boardableMech(pilot)).toBe(warden);
    press(world, pilot.id);
    expect(pilot.boarding).not.toBeNull();
    run(world, new Map(), 0.7);
    expect(pilot.mechId).toBe(warden.id);
    expect(warden.pilotId).toBe(pilot.id);
    press(world, pilot.id);
    expect(pilot.mechId).toBeNull();
    expect(warden.pilotId).toBeNull();
    expect(Math.hypot(pilot.x - warden.x, pilot.y - warden.y)).toBeGreaterThan(warden.def.radius);
  });

  it('cannot climb in from too far away', () => {
    const { world, pilot, roster } = setup();
    pilot.x = roster[0].x;
    pilot.y = roster[0].y + 80;
    expect(world.boardableMech(pilot)).toBeUndefined();
  });

  it('small mechs are faster than big ones', () => {
    const distances: number[] = [];
    for (const index of [0, 4]) {
      const { world, pilot, roster } = setup();
      const mech = roster[index];
      pilot.x = mech.x;
      pilot.y = mech.y + mech.def.radius + 8;
      press(world, pilot.id);
      run(world, new Map(), 0.7);
      const y0 = mech.y;
      run(world, new Map([[pilot.id, input({ moveY: 1 })]]), 1.5);
      distances.push(mech.y - y0);
    }
    expect(distances[0]).toBeGreaterThan(distances[1] * 2);
  });

  it('walking mechs cannot enter deep water, but the Scout can jetpack over it', () => {
    const { map, world, pilot, roster } = setup();
    // a river of deep water below the hangar
    for (let ty = 30; ty < 36; ty++) for (let tx = 0; tx < map.width; tx++) map.terrain[ty * map.width + tx] = Terrain.DeepWater;
    const titan = roster[4];
    const scout = roster[0];
    const board = (mech: typeof titan) => {
      pilot.x = mech.x;
      pilot.y = mech.y + mech.def.radius + 8;
      press(world, pilot.id);
      run(world, new Map(), 0.7);
      expect(pilot.mechId).toBe(mech.id);
    };
    board(titan);
    run(world, new Map([[pilot.id, input({ moveY: 1 })]]), 8);
    expect(terrainAtPoint(map, titan.x, titan.y)).not.toBe(Terrain.DeepWater);
    expect(titan.y).toBeLessThan(30 * 16);
    press(world, pilot.id);

    board(scout);
    run(world, new Map([[pilot.id, input({ moveY: 1, jet: true })]]), 2.4);
    expect(scout.y).toBeGreaterThan(36 * 16);
    expect(scout.altitude).toBeGreaterThan(0);
  });

  it('mech weapons wreck practice targets and trees; rockets explode', () => {
    const { map, world, pilot, roster } = setup();
    const titan = roster[4];
    pilot.x = titan.x;
    pilot.y = titan.y + titan.def.radius + 8;
    press(world, pilot.id);
    run(world, new Map(), 0.7);
    const tree = addProp(map, PropKind.Tree, titan.x, titan.y + 200, 1.6);
    run(world, new Map([[pilot.id, input({ aimAngle: Math.PI / 2, fire: true, aimDistance: 200 })]]), 5);
    const events = world.drainEvents();
    expect(events.some((e) => e.type === 'explosion')).toBe(true);
    expect(map.props).not.toContain(tree);
  });

  it('big mechs push trees over by walking into them; rocks stay', () => {
    const { map, world, pilot, roster } = setup();
    const breaker = roster[3];
    pilot.x = breaker.x;
    pilot.y = breaker.y + breaker.def.radius + 8;
    press(world, pilot.id);
    run(world, new Map(), 0.7);
    const tree = addProp(map, PropKind.Tree, breaker.x, breaker.y + 120, 1.2);
    run(world, new Map([[pilot.id, input({ moveY: 1 })]]), 3);
    expect(map.props).not.toContain(tree);
    expect(breaker.y).toBeGreaterThan(tree.y);
  });

  it('a pilot sidearm barely scratches a mech', () => {
    const { world, roster } = setup();
    const enemy = world.addPilot(1, 'B');
    const scout = roster[0];
    enemy.x = scout.x - 120;
    enemy.y = scout.y;
    run(world, new Map([[enemy.id, input({ fire: true })]]), 1.5);
    expect(scout.hp).toBeGreaterThan(scout.maxHp * 0.97);
    expect(scout.hp).toBeLessThan(scout.maxHp);
  });

  it('a destroyed mech throws its pilot out hurt, and returns to its bay after the cooldown', () => {
    const { world, pilot, roster } = setup();
    const striker = roster[1];
    pilot.x = striker.x;
    pilot.y = striker.y + striker.def.radius + 8;
    press(world, pilot.id);
    run(world, new Map(), 0.7);
    run(world, new Map([[pilot.id, input({ moveY: 1 })]]), 1);
    // an enemy Titan opens fire
    const enemy = world.addPilot(1, 'B');
    const titan = world.addMech('titan', 1, 4);
    titan.pilotId = enemy.id;
    enemy.mechId = titan.id;
    titan.x = striker.x + 250;
    titan.y = striker.y;
    const firing = new Map([[enemy.id, input({ aimAngle: Math.PI, fire: true, fire2: true, aimDistance: 250 })]]);
    for (let t = 0; t < 20 && striker.alive; t += SIM_DT) world.step(SIM_DT, firing);
    expect(striker.alive).toBe(false);
    expect(pilot.mechId).toBeNull();
    expect(pilot.hp).toBeLessThanOrEqual(EJECT_HP);
    expect(world.mechCooldown(striker)).toBeGreaterThan(MECH_COOLDOWN_SECONDS - 1);
    // can't pick it again until the cooldown is over
    run(world, new Map(), MECH_COOLDOWN_SECONDS);
    expect(striker.alive).toBe(true);
    expect(striker.hp).toBe(MECHS.striker.maxHp);
    const bay = world.bayPosition(0, 1);
    expect(striker.x).toBeCloseTo(bay.x);
  });

  it('anyone can take an empty mech, even from another hangar', () => {
    const { world, pilot } = setup();
    const other = world.addHangarRoster(1);
    pilot.x = other[0].x;
    pilot.y = other[0].y + other[0].def.radius + 8;
    press(world, pilot.id);
    run(world, new Map(), 0.7);
    expect(pilot.mechId).toBe(other[0].id);
  });
});
