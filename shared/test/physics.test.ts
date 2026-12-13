import { describe, expect, it } from 'vitest';
import { PropKind, Terrain, circleHitsSolid, moveCircle, pilotSpeedFactor, segmentCircleHit, traceProps } from '../src/index.ts';
import { addProp, emptyMap } from './helpers.ts';

describe('moveCircle', () => {
  it('moves freely on open ground', () => {
    const p = moveCircle(emptyMap(), 100, 100, 6, 10, 0);
    expect(p.x).toBeCloseTo(110);
    expect(p.y).toBeCloseTo(100);
  });

  it('stops at a rock and slides around it', () => {
    const map = emptyMap();
    const rock = addProp(map, PropKind.Rock, 150, 100, 1);
    const p = moveCircle(map, 100, 100, 6, 60, 0);
    expect(p.x).toBeLessThanOrEqual(150 - rock.radius - 6 + 1e-6);
    expect(circleHitsSolid(map, p.x, p.y, 6)).toBe(false);
    // approaching slightly off-centre slides around the rock
    const slide = moveCircle(map, 100, 104, 6, 100, 0);
    expect(slide.x).toBeGreaterThan(150);
  });

  it('only the trunk of a tree blocks, not the canopy', () => {
    const map = emptyMap();
    const tree = addProp(map, PropKind.Tree, 150, 100, 1.5);
    expect(tree.spread).toBeGreaterThan(tree.radius * 3);
    const p = moveCircle(map, 150, 100 + tree.radius + 7, 6, 0, -2);
    expect(circleHitsSolid(map, p.x, p.y, 6)).toBe(false);
    expect(Math.hypot(p.x - 150, p.y - 100)).toBeLessThan(tree.spread);
  });

  it('never tunnels through a row of rocks even with a huge move', () => {
    const map = emptyMap();
    for (let y = 0; y <= 320; y += 20) addProp(map, PropKind.Rock, 200, y, 1);
    const p = moveCircle(map, 100, 100, 6, 500, 0);
    expect(p.x).toBeLessThan(200);
  });

  it('bushes and pebbles do not block', () => {
    const map = emptyMap();
    addProp(map, PropKind.Bush, 130, 100, 1.2);
    addProp(map, PropKind.Rock, 160, 100, 0.25);
    const p = moveCircle(map, 100, 100, 6, 100, 0);
    expect(p.x).toBeCloseTo(200);
  });

  it('keeps the circle inside the map', () => {
    const p = moveCircle(emptyMap(), 10, 10, 6, -100, -100);
    expect(p.x).toBe(6);
    expect(p.y).toBe(6);
  });
});

describe('terrain speed', () => {
  it('slows pilots in water, mud and bushes', () => {
    const map = emptyMap();
    map.terrain[0] = Terrain.DeepWater;
    map.terrain[1] = Terrain.Mud;
    addProp(map, PropKind.Bush, 200, 200, 1);
    expect(pilotSpeedFactor(map, 8, 8)).toBeLessThan(0.5);
    expect(pilotSpeedFactor(map, 24, 8)).toBeLessThan(1);
    expect(pilotSpeedFactor(map, 200, 200)).toBeLessThan(1);
    expect(pilotSpeedFactor(map, 100, 100)).toBe(1);
  });
});

describe('traces', () => {
  it('segmentCircleHit detects a hit and a miss', () => {
    expect(segmentCircleHit(0, 0, 100, 0, 50, 0, 5)).toBeCloseTo(0.45);
    expect(segmentCircleHit(0, 0, 100, 0, 50, 20, 5)).toBe(-1);
  });

  it('traceProps finds the nearest solid prop', () => {
    const map = emptyMap();
    addProp(map, PropKind.Rock, 200, 100, 1);
    const near = addProp(map, PropKind.Tree, 120, 100, 1);
    addProp(map, PropKind.Bush, 110, 100, 1);
    expect(traceProps(map, 50, 100, 250, 100)?.prop).toBe(near);
  });
});
