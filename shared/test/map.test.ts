import { describe, expect, it } from 'vitest';
import { ALL_ENVIRONMENTS, type Environment, PropKind, Terrain, blockedTiles, generateMap, propGap, reachableFrom, terrainAtPoint, tileCenter, tileIndex } from '../src/index.ts';

describe.each(ALL_ENVIRONMENTS.map((env) => [env]))('%s map generator', (env: Environment) => {
  const generateJungle = (seed: number) => generateMap(env, seed);

  it('produces the same map for the same seed', () => {
    const a = generateJungle(1234);
    const b = generateJungle(1234);
    expect(a.terrain).toEqual(b.terrain);
    expect(a.props).toEqual(b.props);
    expect(a.spawns).toEqual(b.spawns);
  });

  it('produces different maps for different seeds', () => {
    const a = generateJungle(1);
    const b = generateJungle(2);
    expect(a.props.map((p) => [p.x, p.y])).not.toEqual(b.props.map((p) => [p.x, p.y]));
  });

  it('is bigger than a screen and has 4 hangars', () => {
    const map = generateJungle(99);
    expect(map.width * map.tileSize).toBeGreaterThanOrEqual(3200);
    expect(map.spawns).toHaveLength(4);
  });

  // The city is built rather than grown (see its own tests below).
  it.skipIf(env === 'city')('has trees, rocks and bushes in many different sizes', () => {
    const map = generateJungle(7);
    for (const kind of [PropKind.Tree, PropKind.Rock, PropKind.Bush]) {
      const scales = map.props.filter((p) => p.kind === kind).map((p) => p.scale);
      expect(scales.length).toBeGreaterThan(40);
      expect(Math.max(...scales) / Math.min(...scales)).toBeGreaterThan(1.8);
    }
  });

  // The city is built rather than grown (see its own tests below).
  it.skipIf(env === 'city')('leaves most of the map walkable', () => {
    for (const seed of [1, 7, 12345]) {
      const map = generateJungle(seed);
      const blocked = blockedTiles(map);
      const fraction = blocked.reduce((n, b) => n + b, 0) / blocked.length;
      expect(fraction).toBeLessThan(0.06);
    }
  });

  // The city is built rather than grown (see its own tests below).
  it.skipIf(env === 'city')('groups trees together instead of spreading them evenly', () => {
    const map = generateJungle(42);
    const trees = map.props.filter((p) => p.kind === PropKind.Tree);
    const nearest = trees.map((t) => Math.min(...trees.filter((u) => u !== t).map((u) => Math.hypot(t.x - u.x, t.y - u.y))));
    const average = nearest.reduce((a, b) => a + b, 0) / nearest.length;
    // For randomly scattered points the expected nearest-neighbour distance is 0.5 / sqrt(density).
    const area = (map.width * map.tileSize) ** 2;
    const randomExpectation = 0.5 / Math.sqrt(trees.length / area);
    // Desert cacti are deliberately more scattered than jungle or swamp groves.
    expect(average).toBeLessThan(randomExpectation * (env === 'desert' ? 0.8 : 0.6));
  });

  it('keeps hangars clear and connects every hangar to every other, across many seeds', () => {
    for (let seed = 0; seed < 30; seed++) {
      const map = generateJungle(seed * 7919 + 3);
      for (const s of map.spawns) {
        const cx = tileCenter(s.tx, map.tileSize);
        const cy = tileCenter(s.ty, map.tileSize);
        for (const p of map.props) expect(Math.hypot(p.x - cx, p.y - cy)).toBeGreaterThan(120);
      }
      const reach = reachableFrom(map, map.spawns[0]);
      for (const s of map.spawns) expect(reach[tileIndex(map, s.tx, s.ty)]).toBe(1);
    }
  });

  it('records its environment', () => {
    expect(generateJungle(5).environment).toBe(env);
  });
});

describe('environments look and play differently', () => {
  const share = (env: Environment, t: number) => {
    let total = 0;
    for (const seed of [1, 2, 3]) {
      const m = generateMap(env, seed);
      total += m.terrain.filter((x) => x === t).length / m.terrain.length;
    }
    return total / 3;
  };
  const water = (env: Environment) => share(env, Terrain.ShallowWater) + share(env, Terrain.DeepWater);

  it('desert has sand dunes and only small oases', () => {
    expect(share('desert', Terrain.Sand)).toBeGreaterThan(0.12);
    expect(water('desert')).toBeLessThan(water('jungle'));
  });

  it('swamp is the wettest and muddiest', () => {
    expect(water('swamp')).toBeGreaterThan(water('jungle') * 1.4);
    expect(share('swamp', Terrain.Mud)).toBeGreaterThan(share('jungle', Terrain.Mud) * 2);
  });

  it('snow has frozen lakes (no open water) and drifts of deep snow', () => {
    expect(water('snow')).toBe(0);
    expect(share('snow', Terrain.Ice)).toBeGreaterThan(0.05);
    expect(share('snow', Terrain.Sand)).toBeGreaterThan(0.08);
  });

  it('swamp trees can stand in shallow water, jungle trees cannot', () => {
    const inShallows = (env: Environment) => {
      const m = generateMap(env, 4);
      return m.props.filter((p) => p.kind === PropKind.Tree && terrainAtPoint(m, p.x, p.y) === Terrain.ShallowWater).length;
    };
    expect(inShallows('swamp')).toBeGreaterThan(5);
    expect(inShallows('jungle')).toBe(0);
  });
});

describe('city', () => {
  it('has a street grid, buildings, parked cars, parks and trees', () => {
    const map = generateMap('city', 3);
    expect(map.roads!.length).toBeGreaterThanOrEqual(8);
    const count = (k: number) => map.props.filter((p) => p.kind === k).length;
    expect(count(PropKind.Building)).toBeGreaterThan(30);
    expect(count(PropKind.Car)).toBeGreaterThan(40);
    expect(count(PropKind.Tree)).toBeGreaterThan(30);
    expect(map.terrain.filter((t) => t === Terrain.Grass).length).toBeGreaterThan(500);
    for (const b of map.props.filter((p) => p.kind === PropKind.Building)) {
      expect(b.box).toBeDefined();
      expect(b.maxHp).toBeGreaterThan(0);
      // Never standing on a road.
      expect(terrainAtPoint(map, b.x, b.y)).not.toBe(Terrain.Rock);
    }
  });

  it('keeps the roads and hangars open, and every hangar reachable', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const map = generateMap('city', seed);
      const reach = reachableFrom(map, map.spawns[0]);
      for (const s of map.spawns) expect(reach[tileIndex(map, s.tx, s.ty)]).toBe(1);
      for (const s of map.spawns) {
        const cx = tileCenter(s.tx, map.tileSize);
        const cy = tileCenter(s.ty, map.tileSize);
        for (const p of map.props) if (p.radius > 0) expect(propGap(p, cx, cy)).toBeGreaterThan(150);
      }
      const blocked = blockedTiles(map);
      expect(blocked.reduce((n, b) => n + b, 0) / blocked.length).toBeLessThan(0.4);
    }
  });
});
