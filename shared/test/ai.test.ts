import { describe, expect, it } from 'vitest';
import {
  BotBrain,
  type BotDifficulty,
  NO_INPUT,
  NavGrid,
  PropKind,
  SIM_DT,
  Terrain,
  World,
  generateMap,
  mechMover,
  MECHS,
  pilotMover,
  removeProp,
} from '../src/index.ts';
import { addProp, emptyMap } from './helpers.ts';

function openMap(size = 80) {
  const map = emptyMap(size, size, 42);
  const a = Math.round(size * 0.25);
  const b = Math.round(size * 0.75);
  map.spawns = [{ tx: a, ty: a }, { tx: b, ty: a }, { tx: a, ty: b }, { tx: b, ty: b }];
  return map;
}

/** A wall of big rocks across the map at y = wallY, from x0 to x1. */
function rockWall(map: ReturnType<typeof emptyMap>, wallY: number, x0: number, x1: number) {
  for (let x = x0; x <= x1; x += 22) addProp(map, PropKind.Rock, x, wallY, 1.2);
}

describe('navigation', () => {
  it('finds a route around a wall instead of through it', () => {
    const map = emptyMap(60, 60);
    rockWall(map, 480, 0, 700); // leaves a gap on the right (map is 960 px wide)
    const grid = new NavGrid(map);
    const path = grid.findPath(200, 300, 200, 700, pilotMover())!;
    expect(path).not.toBeNull();
    const end = path[path.length - 1];
    expect(Math.hypot(end.x - 200, end.y - 700)).toBeLessThan(1);
    // It had to go round the right-hand end of the wall.
    expect(Math.max(...path.map((p) => p.x))).toBeGreaterThan(700);
    for (const p of path) expect(grid.clearance[grid.cellOf(p.x, p.y)]).toBeGreaterThan(0);
  });

  it('big mechs need wider gaps than pilots', () => {
    const map = emptyMap(60, 60);
    // A wall with a narrow gap (about 30 px) near x = 400, and a wide way round past x = 900.
    rockWall(map, 480, 0, 380);
    rockWall(map, 480, 430, 860);
    const grid = new NavGrid(map);
    const pilot = grid.findPath(400, 300, 400, 700, pilotMover())!;
    const titan = grid.findPath(400, 300, 400, 700, mechMover(MECHS.titan))!;
    expect(Math.max(...pilot.map((p) => p.x))).toBeLessThan(600); // squeezes through
    expect(Math.max(...titan.map((p) => p.x))).toBeGreaterThan(860); // goes the long way
  });

  it('avoids slow ground when there is a quick way round', () => {
    const map = emptyMap(60, 60);
    // A wide band of deep water across the middle, with a land bridge on the far left.
    for (let y = 22; y < 40; y++) for (let x = 6; x < 60; x++) map.terrain[y * 60 + x] = Terrain.DeepWater;
    const grid = new NavGrid(map);
    const path = grid.findPath(200, 300, 200, 700, pilotMover())!;
    expect(Math.min(...path.map((p) => p.x))).toBeLessThan(100);
    // But it will cross if there's no other way.
    for (let y = 22; y < 40; y++) for (let x = 0; x < 6; x++) map.terrain[y * 60 + x] = Terrain.DeepWater;
    const wet = grid.findPath(200, 300, 200, 700, pilotMover())!;
    expect(Math.hypot(wet[wet.length - 1].x - 200, wet[wet.length - 1].y - 700)).toBeLessThan(1);
  });

  it('opens up when a tree in the way is cut down', () => {
    const map = emptyMap(40, 40);
    const tree = addProp(map, PropKind.Tree, 328, 328, 1.6);
    const grid = new NavGrid(map);
    expect(grid.clearance[grid.cellOf(320, 320)]).toBe(0);
    map.props.splice(map.props.indexOf(tree), 1);
    map.propIndex.remove(tree);
    grid.refresh();
    expect(grid.clearance[grid.cellOf(320, 320)]).toBeGreaterThan(20);
  });

  it('plans routes quickly on a full-size generated map', () => {
    const map = generateMap('jungle', 3);
    const grid = new NavGrid(map);
    const [a, b] = map.spawns;
    const t0 = Date.now();
    for (let i = 0; i < 10; i++) grid.findPath(a.tx * 16, a.ty * 16 + 40, b.tx * 16, b.ty * 16 + 40, mechMover(MECHS.breaker));
    expect((Date.now() - t0) / 10).toBeLessThan(40);
  });
});

describe('bot behaviour', () => {
  it('walks round a rock wall to reach the mechs behind it', () => {
    const map = openMap(80);
    rockWall(map, 640, 0, 1000); // gap on the right (map is 1280 px wide)
    const world = new World(map);
    const bot = world.addPilot(0, 'Bot', { bot: true });
    const [scout] = world.addHangarRoster(0);
    bot.x = 330;
    bot.y = 900;
    scout.x = 330;
    scout.y = 420;
    scout.homeSlot = 0;
    const brain = new BotBrain(bot.id, 1);
    for (let t = 0; t < 25 && bot.mechId === null; t += SIM_DT) world.step(SIM_DT, new Map([[bot.id, brain.think(world, SIM_DT)]]));
    // Its whole hangar is on the far side of the wall: it got round and climbed into one.
    expect(bot.mechId).not.toBeNull();
    expect(world.mechById(bot.mechId)!.y).toBeLessThan(640);
  });

  it('pulls back to its hangar to repair when badly hurt', () => {
    const world = new World(openMap(100));
    const bot = world.addPilot(0, 'Bot', { bot: true });
    const roster = world.addHangarRoster(0);
    const warden = roster.find((m) => m.classId === 'warden')!;
    warden.x = 1000;
    warden.y = 1000;
    warden.pilotId = bot.id;
    bot.mechId = warden.id;
    warden.hp = warden.maxHp * 0.15;
    const brain = new BotBrain(bot.id, 2, 'normal');
    const states = new Set<string>();
    for (let t = 0; t < 30; t += SIM_DT) {
      world.step(SIM_DT, new Map([[bot.id, brain.think(world, SIM_DT)]]));
      states.add(brain.state);
    }
    expect(states.has('retreat')).toBe(true);
    expect(states.has('repair')).toBe(true);
    expect(warden.hp).toBeGreaterThan(warden.maxHp * 0.5);
  });

  it('hunts down an enemy it cannot see yet', () => {
    const world = new World(openMap(120));
    const bot = world.addPilot(0, 'Bot', { bot: true });
    const enemy = world.addPilot(1, 'E');
    const striker = world.addHangarRoster(0).find((m) => m.classId === 'striker')!;
    const titan = world.addHangarRoster(1).find((m) => m.classId === 'titan')!;
    striker.pilotId = bot.id;
    bot.mechId = striker.id;
    titan.pilotId = enemy.id;
    enemy.mechId = titan.id;
    striker.x = 300;
    striker.y = 1000;
    titan.x = 1500;
    titan.y = 1000;
    const brain = new BotBrain(bot.id, 3, 'hard');
    brain.think(world, SIM_DT);
    expect(brain.state).toBe('hunt');
    for (let t = 0; t < 15 && titan.hp === titan.maxHp; t += SIM_DT) world.step(SIM_DT, new Map([[bot.id, brain.think(world, SIM_DT)]]));
    expect(titan.hp).toBeLessThan(titan.maxHp);
  });

  it('harder bots deal more damage', () => {
    const damage = (difficulty: BotDifficulty) => {
      let total = 0;
      for (const seed of [1, 2]) {
        const world = new World(openMap(100));
        const bot = world.addPilot(0, 'Bot', { bot: true });
        const enemy = world.addPilot(1, 'E');
        const mine = world.addHangarRoster(0).find((m) => m.classId === 'warden')!;
        const target = world.addHangarRoster(1).find((m) => m.classId === 'striker')!;
        mine.pilotId = bot.id;
        bot.mechId = mine.id;
        target.pilotId = enemy.id;
        enemy.mechId = target.id;
        mine.x = 600;
        mine.y = 800;
        target.x = 950;
        target.y = 800;
        target.maxHp = target.hp = 1e6; // just measure
        const brain = new BotBrain(bot.id, seed, difficulty);
        // The target strafes up and down.
        for (let t = 0; t < 20; t += SIM_DT) {
          const dodge = { ...NO_INPUT, moveY: Math.sin(t * 1.5) > 0 ? 1 : -1, aimDistance: 200 };
          world.step(SIM_DT, new Map([[bot.id, brain.think(world, SIM_DT)], [enemy.id, dodge]]));
        }
        total += target.maxHp - target.hp;
      }
      return total;
    };
    const easy = damage('easy');
    const hard = damage('hard');
    expect(hard).toBeGreaterThan(easy * 1.3);
  });
});

describe('nav grid updates', () => {
  it('opening ground after props are destroyed gives the same result as building it fresh', () => {
    const map = generateMap('city', 7);
    const nav = new NavGrid(map);
    // Blow up some cars, a building and a few trees.
    const gone = [
      ...map.props.filter((p) => p.kind === PropKind.Car).slice(0, 12),
      ...map.props.filter((p) => p.kind === PropKind.Building).slice(0, 1),
      ...map.props.filter((p) => p.kind === PropKind.Tree).slice(0, 5),
    ];
    expect(gone.length).toBeGreaterThan(10);
    for (const p of gone) removeProp(map, p);
    nav.refresh();
    const fresh = new NavGrid(map);
    expect(Array.from(nav.clearance)).toEqual(Array.from(fresh.clearance));
  });
});
