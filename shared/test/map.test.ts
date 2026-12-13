import { describe, expect, it } from 'vitest';
import { PropKind, blockedTiles, generateJungle, reachableFrom, tileCenter, tileIndex } from '../src/index.ts';

describe('jungle map generator', () => {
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

  it('has trees, rocks and bushes in many different sizes', () => {
    const map = generateJungle(7);
    for (const kind of [PropKind.Tree, PropKind.Rock, PropKind.Bush]) {
      const scales = map.props.filter((p) => p.kind === kind).map((p) => p.scale);
      expect(scales.length).toBeGreaterThan(50);
      expect(Math.max(...scales) / Math.min(...scales)).toBeGreaterThan(1.8);
    }
  });

  it('leaves most of the map walkable', () => {
    for (const seed of [1, 7, 12345]) {
      const map = generateJungle(seed);
      const blocked = blockedTiles(map);
      const fraction = blocked.reduce((n, b) => n + b, 0) / blocked.length;
      expect(fraction).toBeLessThan(0.06);
    }
  });

  it('groups trees together instead of spreading them evenly', () => {
    const map = generateJungle(42);
    const trees = map.props.filter((p) => p.kind === PropKind.Tree);
    const nearest = trees.map((t) => Math.min(...trees.filter((u) => u !== t).map((u) => Math.hypot(t.x - u.x, t.y - u.y))));
    const average = nearest.reduce((a, b) => a + b, 0) / nearest.length;
    // For randomly scattered points the expected nearest-neighbour distance is 0.5 / sqrt(density).
    const area = (map.width * map.tileSize) ** 2;
    const randomExpectation = 0.5 / Math.sqrt(trees.length / area);
    expect(average).toBeLessThan(randomExpectation * 0.6);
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
});
