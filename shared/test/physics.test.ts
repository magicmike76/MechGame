import { describe, expect, it } from 'vitest';
import { type GameMap, Obstacle, Terrain, circleHitsSolid, moveCircle, pilotSpeedFactor, segmentCircleHit } from '../src/index.ts';

function emptyMap(w = 20, h = 20): GameMap {
  return {
    seed: 0,
    environment: 'jungle',
    width: w,
    height: h,
    tileSize: 16,
    terrain: new Uint8Array(w * h),
    obstacle: new Uint8Array(w * h),
    variant: new Uint8Array(w * h),
    spawns: [{ tx: 2, ty: 2 }],
  };
}

describe('moveCircle', () => {
  it('moves freely on open ground', () => {
    const p = moveCircle(emptyMap(), 100, 100, 6, 10, 0);
    expect(p.x).toBeCloseTo(110);
    expect(p.y).toBeCloseTo(100);
  });

  it('stops at a boulder and slides along it', () => {
    const map = emptyMap();
    map.obstacle[5 * 20 + 8] = Obstacle.Boulder; // tile (8,5) spans x 128..144, y 80..96
    const p = moveCircle(map, 110, 88, 6, 40, 0);
    expect(p.x).toBeLessThanOrEqual(128 - 6 + 1e-6);
    expect(circleHitsSolid(map, p.x, p.y, 6)).toBe(false);
    const slide = moveCircle(map, 121, 88, 6, 0, 30);
    expect(slide.y).toBeCloseTo(118);
  });

  it('never tunnels through a wall even with a huge move', () => {
    const map = emptyMap();
    for (let y = 0; y < 20; y++) map.obstacle[y * 20 + 10] = Obstacle.Tree;
    const p = moveCircle(map, 100, 100, 6, 500, 0);
    expect(p.x).toBeLessThan(160);
  });

  it('keeps the circle inside the map', () => {
    const p = moveCircle(emptyMap(), 10, 10, 6, -100, -100);
    expect(p.x).toBe(6);
    expect(p.y).toBe(6);
  });
});

describe('terrain speed', () => {
  it('slows pilots in water and mud', () => {
    const map = emptyMap();
    map.terrain[0] = Terrain.DeepWater;
    map.terrain[1] = Terrain.Mud;
    expect(pilotSpeedFactor(map, 8, 8)).toBeLessThan(0.5);
    expect(pilotSpeedFactor(map, 24, 8)).toBeLessThan(1);
    expect(pilotSpeedFactor(map, 100, 100)).toBe(1);
  });
});

describe('segmentCircleHit', () => {
  it('detects a hit and a miss', () => {
    expect(segmentCircleHit(0, 0, 100, 0, 50, 0, 5)).toBeCloseTo(0.45);
    expect(segmentCircleHit(0, 0, 100, 0, 50, 20, 5)).toBe(-1);
  });
});
