import { describe, expect, it } from 'vitest';
import { Obstacle, Terrain, generateJungle, isSolidTile, reachableFrom, tileIndex } from '../src/index.ts';

describe('jungle map generator', () => {
  it('produces the same map for the same seed', () => {
    const a = generateJungle(1234);
    const b = generateJungle(1234);
    expect(a.terrain).toEqual(b.terrain);
    expect(a.obstacle).toEqual(b.obstacle);
    expect(a.spawns).toEqual(b.spawns);
  });

  it('produces different maps for different seeds', () => {
    const a = generateJungle(1);
    const b = generateJungle(2);
    expect(a.obstacle).not.toEqual(b.obstacle);
  });

  it('is bigger than a screen and has 4 hangars', () => {
    const map = generateJungle(99);
    expect(map.width * map.tileSize).toBeGreaterThanOrEqual(3200);
    expect(map.spawns).toHaveLength(4);
  });

  it('has a mix of trees, boulders, bushes and water', () => {
    const map = generateJungle(7);
    const count = (arr: Uint8Array, v: number) => arr.reduce((n, x) => n + (x === v ? 1 : 0), 0);
    const n = map.width * map.height;
    expect(count(map.obstacle, Obstacle.Tree) / n).toBeGreaterThan(0.05);
    expect(count(map.obstacle, Obstacle.Boulder)).toBeGreaterThan(20);
    expect(count(map.obstacle, Obstacle.Bush)).toBeGreaterThan(100);
    expect((count(map.terrain, Terrain.DeepWater) + count(map.terrain, Terrain.ShallowWater)) / n).toBeGreaterThan(0.02);
  });

  it('keeps hangars clear and connects every hangar to every other, across many seeds', () => {
    for (let seed = 0; seed < 40; seed++) {
      const map = generateJungle(seed * 7919 + 3);
      for (const s of map.spawns) {
        for (let oy = -4; oy <= 4; oy++) {
          for (let ox = -4; ox <= 4; ox++) expect(isSolidTile(map, s.tx + ox, s.ty + oy)).toBe(false);
        }
      }
      const reach = reachableFrom(map, map.spawns[0]);
      for (const s of map.spawns) expect(reach[tileIndex(map, s.tx, s.ty)]).toBe(1);
    }
  });
});
