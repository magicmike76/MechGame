import { describe, expect, it } from 'vitest';
import {
  HANGAR_PAD,
  MECH_COOLDOWN_SECONDS,
  MECHS,
  NO_INPUT,
  type PlayerInput,
  PropKind,
  SIDEARM,
  SIM_DT,
  Terrain,
  BotBrain,
  HANGAR_REPAIR,
  HEALTH_POD,
  PILOT,
  PILOT_JETPACK,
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
    run(world, new Map(), 0.9);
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
      run(world, new Map(), 0.9);
      const y0 = mech.y;
      run(world, new Map([[pilot.id, input({ moveY: 1 })]]), 1.5);
      distances.push(mech.y - y0);
    }
    expect(distances[0]).toBeGreaterThan(distances[1] * 2);
  });

  it('every mech can wade through deep water (slowly); the Scout can also jetpack over it', () => {
    const { map, world, pilot, roster } = setup();
    // a river of deep water below the hangar
    for (let ty = 30; ty < 36; ty++) for (let tx = 0; tx < map.width; tx++) map.terrain[ty * map.width + tx] = Terrain.DeepWater;
    const board = (mech: (typeof roster)[number]) => {
      pilot.x = mech.x;
      pilot.y = mech.y + mech.def.radius + 8;
      press(world, pilot.id);
      run(world, new Map(), 0.9);
      expect(pilot.mechId).toBe(mech.id);
    };
    const titan = roster[4];
    board(titan);
    let inWater = 0;
    for (let t = 0; t < 25 && titan.y < 37 * 16; t += SIM_DT) {
      world.step(SIM_DT, new Map([[pilot.id, input({ moveY: 1 })]]));
      if (terrainAtPoint(map, titan.x, titan.y) === Terrain.DeepWater) inWater += SIM_DT;
    }
    expect(titan.y).toBeGreaterThan(37 * 16); // made it across
    const wadeSpeed = (6 * 16) / inWater;
    expect(wadeSpeed).toBeLessThan(MECHS.titan.speed * 0.65);
    expect(wadeSpeed).toBeGreaterThan(10);
    press(world, pilot.id);

    const scout = roster[0];
    board(scout);
    run(world, new Map([[pilot.id, input({ moveY: 1, jet: true })]]), 2.4);
    expect(scout.y).toBeGreaterThan(36 * 16);
    expect(scout.altitude).toBeGreaterThan(0);
  });

  it('Scout rocket pods hit harder than its machine guns but run out of ammo, then reload', () => {
    const { world, pilot, roster } = setup();
    const scout = roster[0];
    pilot.x = scout.x;
    pilot.y = scout.y + scout.def.radius + 8;
    press(world, pilot.id);
    run(world, new Map(), 0.9);
    const pods = MECHS.scout.secondary!;
    expect(pods.damage).toBeGreaterThan(MECHS.scout.primary.damage * 3);
    expect(scout.secondaryAmmo).toBe(pods.ammo!.max);
    world.drainEvents();
    run(world, new Map([[pilot.id, input({ fire2: true, aimAngle: Math.PI / 2, aimDistance: 150 })]]), 3);
    const shots = world.drainEvents().filter((e) => e.type === 'shot' && e.kind === 'rocket').length;
    expect(shots).toBe(pods.ammo!.max + 1); // one round reloaded while the trigger was held
    expect(scout.secondaryAmmo).toBe(0);
    run(world, new Map(), pods.ammo!.delay + pods.ammo!.reload * pods.ammo!.max + 0.5);
    expect(scout.secondaryAmmo).toBe(pods.ammo!.max);
  });

  it('Breaker and Titan got their speed boosts (Breaker +10% twice, Titan +10% then +20%)', () => {
    expect(MECHS.breaker.speed).toBeCloseTo(85 * 1.1 * 1.1, -0.5);
    expect(MECHS.titan.speed).toBeCloseTo(62 * 1.1 * 1.2, -0.5);
  });

  it('heavy mechs have ground thrusters: faster while held, stay on the ground, use fuel', () => {
    for (const index of [2, 3, 4]) {
      const { world, pilot, roster } = setup();
      const mech = roster[index];
      expect(mech.def.thrusters).toBeDefined();
      expect(mech.def.jetpack).toBeUndefined();
      pilot.x = mech.x;
      pilot.y = mech.y + mech.def.radius + 8;
      press(world, pilot.id);
      run(world, new Map(), 0.9);
      const y0 = mech.y;
      run(world, new Map([[pilot.id, input({ moveY: 1, jet: true })]]), 1.5);
      const boosted = mech.y - y0;
      expect(mech.altitude).toBe(0);
      expect(mech.fuel).toBeLessThan(mech.def.thrusters!.fuel);
      // same run without thrusters
      const b = setup();
      const plain = b.roster[index];
      b.pilot.x = plain.x;
      b.pilot.y = plain.y + plain.def.radius + 8;
      press(b.world, b.pilot.id);
      run(b.world, new Map(), 0.9);
      const y1 = plain.y;
      run(b.world, new Map([[b.pilot.id, input({ moveY: 1 })]]), 1.5);
      expect(boosted).toBeGreaterThan((plain.y - y1) * 1.35);
    }
  });

  it('mech weapons wreck practice targets and trees; rockets explode', () => {
    const { map, world, pilot, roster } = setup();
    const titan = roster[4];
    pilot.x = titan.x;
    pilot.y = titan.y + titan.def.radius + 8;
    press(world, pilot.id);
    run(world, new Map(), 0.9);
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
    run(world, new Map(), 0.9);
    const tree = addProp(map, PropKind.Tree, breaker.x, breaker.y + 120, 1.2);
    run(world, new Map([[pilot.id, input({ moveY: 1 })]]), 3);
    expect(map.props).not.toContain(tree);
    expect(breaker.y).toBeGreaterThan(tree.y);
  });

  it('a pilot sidearm barely scratches a mech', () => {
    const { world, roster } = setup();
    const enemy = world.addPilot(1, 'B');
    const scout = roster[0];
    scout.y += 260; // parked mechs inside a hangar can't be damaged, so move it out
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
    run(world, new Map(), 0.9);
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
    expect(pilot.hp).toBe(pilot.maxHp); // thrown out at full health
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
    run(world, new Map(), 0.9);
    expect(pilot.mechId).toBe(other[0].id);
  });
});

describe('combat', () => {
  function arena() {
    const world = new World(openMap(100));
    const a = world.addPilot(0, 'A');
    const b = world.addPilot(1, 'B');
    return { world, a, b };
  }

  function putInMech(world: World, pilot: ReturnType<World['addPilot']>, classId: Parameters<World['addMech']>[0], x: number, y: number) {
    const m = world.addMech(classId, pilot.slot, 0);
    m.x = x;
    m.y = y;
    m.pilotId = pilot.id;
    pilot.mechId = m.id;
    return m;
  }

  it('teammates cannot hurt each other', () => {
    const { world, a, b } = arena();
    b.team = a.team;
    b.x = a.x + 100;
    b.y = a.y;
    run(world, new Map([[a.id, input({ fire: true })]]), 1.5);
    expect(b.hp).toBe(b.maxHp);
  });

  it('a destroyed piloted mech is a kill for the shooter and a death for its pilot; pilots on foot do not count', () => {
    const { world, a, b } = arena();
    const titan = putInMech(world, a, 'titan', 800, 800);
    const scout = putInMech(world, b, 'scout', 1000, 800);
    const firing = new Map([[a.id, input({ aimAngle: 0, aimDistance: 200, fire: true, fire2: true })]]);
    for (let t = 0; t < 20 && scout.alive; t += SIM_DT) world.step(SIM_DT, firing);
    expect(scout.alive).toBe(false);
    expect(world.statsFor(a.id).kills).toBe(1);
    expect(world.statsFor(a.id).mechsDestroyed).toBe(1);
    expect(world.statsFor(b.id).deaths).toBe(1);
    const destroyed = world.drainEvents().find((e) => e.type === 'mechDestroyed');
    expect(destroyed && destroyed.type === 'mechDestroyed' && destroyed.killerId).toBe(a.id);
    // keep shooting the ejected pilot
    b.x = 1000;
    b.y = 800;
    for (let t = 0; t < 10 && b.alive; t += SIM_DT) world.step(SIM_DT, firing);
    expect(b.alive).toBe(false);
    expect(world.statsFor(a.id).kills).toBe(1);
    expect(world.statsFor(b.id).deaths).toBe(1);
    expect(titan.alive).toBe(true);
  });

  it('respawned pilots are briefly protected', () => {
    const { world, a, b } = arena();
    b.hp = 1;
    b.x = a.x + 100;
    b.y = a.y;
    run(world, new Map([[a.id, input({ fire: true })]]), 0.5);
    expect(b.alive).toBe(false);
    run(world, new Map(), 5.1);
    expect(b.alive).toBe(true);
    b.x = a.x + 100;
    b.y = a.y;
    run(world, new Map([[a.id, input({ fire: true })]]), 1);
    expect(b.hp).toBe(b.maxHp);
  });

  it('pilots on foot are safe on their own hangar pad', () => {
    const { world, a, b } = arena();
    const spawn = world.spawnPoint(b.slot);
    b.x = spawn.x;
    b.y = spawn.y;
    a.x = spawn.x - 150;
    a.y = spawn.y;
    run(world, new Map([[a.id, input({ fire: true })]]), 1.5);
    expect(b.hp).toBe(b.maxHp);
    b.x = spawn.x + 300; // out in the open
    a.x = b.x - 150;
    run(world, new Map([[a.id, input({ fire: true })]]), 1.5);
    expect(b.alive).toBe(false);
  });

  it('empty mechs parked in a hangar cannot be damaged', () => {
    const { world, a } = arena();
    const roster = world.addHangarRoster(1);
    const titan = putInMech(world, a, 'titan', roster[2].x, roster[2].y + 200);
    run(world, new Map([[a.id, input({ aimAngle: -Math.PI / 2, aimDistance: 200, fire: true, fire2: true })]]), 4);
    expect(titan.alive).toBe(true);
    expect(roster.every((m) => m.hp === m.maxHp)).toBe(true);
  });
});

describe('bots', () => {
  it('a bot climbs into a mech from its hangar and goes after an enemy', () => {
    const world = new World(openMap(100));
    const human = world.addPilot(0, 'Human');
    const bot = world.addPilot(1, 'Bot', { bot: true });
    world.addHangarRoster(1);
    const brain = new BotBrain(bot.id, 7);
    // the human waits in a Warden in the middle of the map
    const warden = world.addMech('warden', 0, 2);
    warden.x = 800;
    warden.y = 800;
    warden.pilotId = human.id;
    human.mechId = warden.id;
    let boarded = false;
    for (let t = 0; t < 40 && warden.hp === warden.maxHp; t += SIM_DT) {
      world.step(SIM_DT, new Map([[bot.id, brain.think(world, SIM_DT)]]));
      if (bot.mechId !== null) boarded = true;
    }
    expect(boarded).toBe(true);
    expect(warden.hp).toBeLessThan(warden.maxHp);
  });
});

describe('getting home and healing', () => {
  it('Home (double-tapped R) takes the pilot straight back to their hangar', () => {
    const world = new World(openMap(100));
    const p = world.addPilot(0, 'P');
    p.x = 1200;
    p.y = 1200;
    world.step(SIM_DT, new Map([[p.id, input({ home: true })]]));
    expect(world.onHangarPad(p.slot, p.x, p.y)).toBe(true);
  });

  it('mechs repair on their own hangar pad', () => {
    const world = new World(openMap(100));
    const p = world.addPilot(0, 'P');
    const [scout] = world.addHangarRoster(0);
    scout.pilotId = p.id;
    p.mechId = scout.id;
    scout.hp = 50;
    run(world, new Map(), 1);
    expect(scout.hp).toBeGreaterThan(50);
    run(world, new Map(), 12);
    expect(scout.hp).toBe(scout.maxHp);
    // but not on someone else's pad
    const other = world.addMech('scout', 1, 0);
    other.pilotId = p.id;
    other.hp = 50;
    const spawn = world.spawnPoint(0);
    other.x = spawn.x;
    other.y = spawn.y + 40;
    run(world, new Map(), 5);
    expect(other.hp).toBe(50);
  });

  it('home base repairs keep going while moving, flying and under fire', () => {
    const world = new World(openMap(100));
    const p = world.addPilot(0, 'P');
    const scout = world.addHangarRoster(0)[0];
    scout.pilotId = p.id;
    p.mechId = scout.id;
    const spawn = world.spawnPoint(0);
    // Just off the pad, still inside the home base.
    scout.x = spawn.x;
    scout.y = spawn.y + (HANGAR_PAD.halfHeight + 1.5) * world.map.tileSize;
    expect(world.onHangarPad(0, scout.x, scout.y)).toBe(false);
    expect(world.inHomeBase(0, scout.x, scout.y)).toBe(true);
    scout.hp = 50;
    for (let i = 0; i < 60; i++) {
      scout.lastHitAgo = 0; // being shot at
      world.step(SIM_DT, new Map([[p.id, input({ moveX: i % 30 < 15 ? 1 : -1, jet: true })]]));
    }
    expect(scout.altitude).toBeGreaterThan(2);
    expect(scout.hp).toBeGreaterThan(50 + scout.maxHp * HANGAR_REPAIR.mechPerSecond * 0.8);
  });

  it('health pods heal half or full, then reappear somewhere else', () => {
    const world = new World(openMap(100));
    world.addHealthPods(12);
    expect(world.pods.length).toBeGreaterThan(6);
    const fulls = world.pods.filter((p) => p.full).length;
    expect(fulls).toBeLessThan(world.pods.length);
    const p = world.addPilot(0, 'P');
    const pod = world.pods[0];
    p.hp = 10;
    p.x = pod.x;
    p.y = pod.y;
    world.step(SIM_DT, new Map());
    expect(pod.active).toBe(false);
    expect(p.hp).toBe(pod.full ? p.maxHp : 10 + p.maxHp * HEALTH_POD.halfFraction);
    const before = { x: pod.x, y: pod.y };
    run(world, new Map(), HEALTH_POD.respawnMax + 1);
    expect(pod.active).toBe(true);
    expect(pod.x !== before.x || pod.y !== before.y).toBe(true);
  });

  it('roughly a quarter of pods are full heals', () => {
    let full = 0;
    let total = 0;
    for (let seed = 1; seed < 30; seed++) {
      const map = openMap(100);
      map.seed = seed;
      const world = new World(map);
      world.addHealthPods(10);
      full += world.pods.filter((p) => p.full).length;
      total += world.pods.length;
    }
    expect(full / total).toBeGreaterThan(0.15);
    expect(full / total).toBeLessThan(0.35);
  });

  it('healthy players leave pods alone', () => {
    const world = new World(openMap(100));
    world.addHealthPods(5);
    const p = world.addPilot(0, 'P');
    p.x = world.pods[0].x;
    p.y = world.pods[0].y;
    world.step(SIM_DT, new Map());
    expect(world.pods[0].active).toBe(true);
  });

  it('the Breaker has a long-range machine gun now, and destroyed mechs return after 10 s', () => {
    expect(MECHS.breaker.primary.kind).toBe('bullet');
    expect(MECHS.breaker.primary.range).toBeGreaterThan(500);
    expect(MECH_COOLDOWN_SECONDS).toBe(10);
  });
});

describe('pilot on foot', () => {
  it('runs as fast as the Scout', () => {
    expect(PILOT.speed).toBe(MECHS.scout.speed);
  });

  it('has a jetpack: rises while Space is held, runs out of fuel, refills on the ground', () => {
    const world = new World(openMap(100));
    const p = world.addPilot(0, 'P');
    p.x = 900;
    p.y = 900;
    run(world, new Map([[p.id, input({ jet: true })]]), 0.5);
    expect(p.altitude).toBeGreaterThan(20);
    run(world, new Map([[p.id, input({ jet: true })]]), PILOT_JETPACK.fuel);
    expect(p.fuel).toBe(0);
    run(world, new Map(), 3);
    expect(p.altitude).toBe(0);
    expect(p.fuel).toBeGreaterThan(1);
  });
});

describe('hit areas', () => {
  it('a shot at the upper body of a mech hits it, not just a shot at the feet', () => {
    for (const classId of ['scout', 'titan'] as const) {
      const world = new World(openMap(100));
      const shooter = world.addPilot(0, 'S');
      world.addPilot(1, 'E');
      const roster = world.addHangarRoster(1);
      const mech = roster.find((m) => m.classId === classId)!;
      mech.x = 1500;
      mech.y = 1500;
      shooter.x = 1250;
      // Aim level with the mech's chest: well above (north of) its feet.
      shooter.y = mech.y - mech.def.height * 0.7;
      run(world, new Map([[shooter.id, input({ fire: true, aimAngle: 0, aimDistance: 250 })]]), 1);
      expect(mech.hp).toBeLessThan(mech.maxHp);
    }
  });

  it('a shot that passes clearly above the head misses', () => {
    const world = new World(openMap(100));
    const shooter = world.addPilot(0, 'S');
    world.addPilot(1, 'E');
    const mech = world.addHangarRoster(1).find((m) => m.classId === 'scout')!;
    mech.x = 1500;
    mech.y = 1500;
    shooter.x = 1250;
    shooter.y = mech.y - mech.def.height - 25;
    run(world, new Map([[shooter.id, input({ fire: true, aimAngle: 0, aimDistance: 250 })]]), 1);
    expect(mech.hp).toBe(mech.maxHp);
  });
});

describe('fair shots', () => {
  // The view is three-quarter: a hovering mech is drawn higher up the screen than where it stands.
  // Aiming at it on the screen must work the same from above it as from below it.
  it('a hovering mech takes the same damage shot at from above and from below', () => {
    const damageFrom = (above: boolean) => {
      const world = new World(openMap());
      const a = world.addPilot(0, 'A', { team: 0 });
      const b = world.addPilot(1, 'B', { team: 1 });
      world.addHangarRoster(0);
      world.addHangarRoster(1);
      const cx = 40 * 16;
      const cy = 40 * 16;
      const put = (p: typeof a, slot: number, y: number) => {
        const m = world.mechs.find((m) => m.homeSlot === slot && m.classId === 'scout')!;
        Object.assign(m, { x: cx, y, pilotId: p.id });
        Object.assign(p, { mechId: m.id, x: cx, y, spawnShield: 0 });
        return m;
      };
      const shooter = put(a, 0, above ? cy - 220 : cy + 220);
      const target = put(b, 1, cy);
      target.maxHp = target.hp = 1e9;
      let dealt = 0;
      for (let t = 0; t < 3; t += SIM_DT) {
        shooter.altitude = 40;
        target.altitude = 60;
        // The cursor sits on the middle of the target as drawn.
        const cursorGroundY = target.y - target.altitude - target.def.height * 0.5 + 12;
        const aim = input({ fire: true, aimAngle: Math.atan2(cursorGroundY - shooter.y, 0), aimDistance: Math.abs(cursorGroundY - shooter.y) });
        const before = target.hp;
        world.step(SIM_DT, new Map([[a.id, aim]]));
        dealt += before - target.hp;
      }
      return dealt;
    };
    const fromAbove = damageFrom(true);
    const fromBelow = damageFrom(false);
    expect(fromAbove).toBeGreaterThan(0);
    expect(Math.abs(fromAbove - fromBelow) / fromAbove).toBeLessThan(0.05);
  });
});

describe('ice', () => {
  const icyWorld = () => {
    const map = openMap();
    for (let y = 30; y < 60; y++) for (let x = 10; x < 70; x++) map.terrain[y * map.width + x] = Terrain.Ice;
    const world = new World(map);
    const p = world.addPilot(0, 'A');
    return { world, p };
  };

  it('a pilot slides on after letting go of the keys, and stops at once on snow', () => {
    const slide = (ice: boolean) => {
      const { world, p } = icyWorld();
      Object.assign(p, { x: 20 * 16, y: (ice ? 45 : 70) * 16, spawnShield: 0 });
      run(world, new Map([[p.id, input({ moveX: 1 })]]), 1);
      const x = p.x;
      run(world, new Map([[p.id, input()]]), 0.4);
      return p.x - x;
    };
    expect(slide(true)).toBeGreaterThan(25);
    expect(slide(false)).toBeLessThan(1);
  });

  it('a mech is slow to turn and stop on ice', () => {
    const { world, p } = icyWorld();
    world.addHangarRoster(0);
    const m = world.mechs.find((m) => m.classId === 'warden')!;
    const drive = (y: number) => {
      Object.assign(m, { x: 20 * 16, y, vx: 0, vy: 0, pilotId: p.id, altitude: 0 });
      Object.assign(p, { mechId: m.id, x: m.x, y: m.y });
      run(world, new Map([[p.id, input({ moveX: 1 })]]), 1.5);
      const before = Math.hypot(m.vx, m.vy);
      run(world, new Map([[p.id, input()]]), 0.5);
      // Share of its speed still left half a second after letting go.
      return Math.hypot(m.vx, m.vy) / before;
    };
    expect(drive(45 * 16)).toBeGreaterThan(0.5);
    expect(drive(70 * 16)).toBeLessThan(0.2);
  });
});

describe('city objects', () => {
  const cityWorld = () => {
    const map = openMap();
    map.environment = 'city';
    const world = new World(map);
    const p = world.addPilot(0, 'A');
    p.spawnShield = 0;
    return { world, map, p };
  };
  const building = (map: ReturnType<typeof openMap>, x: number, y: number, hw = 48, hd = 40) => {
    const b = addProp(map, PropKind.Building, x, y);
    // Make it a box (addProp gives a round default).
    map.propIndex.remove(b);
    Object.assign(b, { box: { hw, hd }, radius: Math.hypot(hw, hd), spread: hw, maxHp: 1000, height: 80 });
    map.propIndex.add(b);
    return b;
  };

  it('a building is a solid box: you walk round it, not through it', () => {
    const { world, map, p } = cityWorld();
    const b = building(map, 40 * 16, 40 * 16);
    Object.assign(p, { x: b.x - 120, y: b.y });
    run(world, new Map([[p.id, input({ moveX: 1 })]]), 2);
    expect(p.x).toBeLessThan(b.x - b.box!.hw);
    // Walking past its corner, just clear of the box, is fine.
    Object.assign(p, { x: b.x - 120, y: b.y - b.box!.hd - 12 });
    run(world, new Map([[p.id, input({ moveX: 1 })]]), 2);
    expect(p.x).toBeGreaterThan(b.x + b.box!.hw);
  });

  it('a building stops bullets, shrugs off gunfire and crumbles under rockets', () => {
    const { world, map, p } = cityWorld();
    world.addHangarRoster(0);
    const b = building(map, 40 * 16, 40 * 16);
    const target = world.addPilot(1, 'B', { team: 1 });
    Object.assign(target, { x: b.x + b.box!.hw + 60, y: b.y, spawnShield: 0 });
    // A pilot's sidearm from the far side: the bullets hit the wall, not the pilot behind it.
    Object.assign(p, { x: b.x - b.box!.hw - 60, y: b.y });
    run(world, new Map([[p.id, input({ fire: true, aimAngle: 0, aimDistance: 400 })]]), 2);
    expect(target.hp).toBe(target.maxHp);
    const chipped = b.maxHp - world.propHealth(b);
    expect(chipped).toBeGreaterThan(0);
    expect(chipped).toBeLessThan(b.maxHp * 0.1);
    // A Titan's rockets and cannon bring it down.
    const titan = world.mechs.find((m) => m.classId === 'titan')!;
    Object.assign(titan, { x: b.x - b.box!.hw - 90, y: b.y, pilotId: p.id });
    Object.assign(p, { mechId: titan.id, x: titan.x, y: titan.y });
    let destroyed = false;
    for (let t = 0; t < 40 && !destroyed; t += SIM_DT) {
      world.step(SIM_DT, new Map([[p.id, input({ fire: true, fire2: true, aimAngle: 0, aimDistance: 80 })]]));
      destroyed = world.drainEvents().some((e) => e.type === 'propDestroyed' && e.propId === b.id);
    }
    expect(destroyed).toBe(true);
    expect(world.map.props).not.toContain(b);
  });

  it('a parked car blows up when shot, hurting whoever stands next to it', () => {
    const { world, map, p } = cityWorld();
    const car = addProp(map, PropKind.Car, 40 * 16, 40 * 16);
    map.propIndex.remove(car);
    Object.assign(car, { box: { hw: 13, hd: 7 }, radius: 15, maxHp: 90 });
    map.propIndex.add(car);
    const bystander = world.addPilot(1, 'B', { team: 1 });
    Object.assign(bystander, { x: car.x, y: car.y + 30, spawnShield: 0 });
    Object.assign(p, { x: car.x - 200, y: car.y });
    const events: string[] = [];
    for (let t = 0; t < 6 && map.props.includes(car); t += SIM_DT) {
      world.step(SIM_DT, new Map([[p.id, input({ fire: true, aimAngle: 0, aimDistance: 200 })]]));
      for (const e of world.drainEvents()) events.push(e.type);
    }
    expect(map.props).not.toContain(car);
    expect(events).toContain('explosion');
    expect(bystander.hp).toBeLessThan(bystander.maxHp - 20);
  });
});
