import { describe, expect, it } from 'vitest';
import { PropKind, type PlayerInput, SIM_DT, SIDEARM, World } from '../src/index.ts';
import { addProp, emptyMap } from './helpers.ts';

function openMap() {
  const map = emptyMap(40, 40, 42);
  map.spawns = [{ tx: 5, ty: 5 }, { tx: 30, ty: 5 }, { tx: 5, ty: 30 }, { tx: 30, ty: 30 }];
  return map;
}

const run = (world: World, input: Map<number, PlayerInput>, seconds: number) => {
  for (let t = 0; t < seconds; t += SIM_DT) world.step(SIM_DT, input);
};

describe('World', () => {
  it('moves a pilot with input', () => {
    const world = new World(openMap());
    const p = world.addPilot(0, 'P1');
    const x0 = p.x;
    run(world, new Map([[p.id, { moveX: 1, moveY: 0, aimAngle: 0, fire: false }]]), 1);
    expect(p.x - x0).toBeGreaterThan(80);
  });

  it('shoots a pilot dead in 3 hits, then respawns them', () => {
    const world = new World(openMap());
    const shooter = world.addPilot(0, 'A');
    const victim = world.addPilot(1, 'B');
    victim.x = shooter.x + 150;
    victim.y = shooter.y;
    const input = new Map([[shooter.id, { moveX: 0, moveY: 0, aimAngle: 0, fire: true }]]);
    run(world, input, SIDEARM.fireInterval * 3 + 0.4);
    expect(victim.alive).toBe(false);
    const events = world.drainEvents();
    expect(events.filter((e) => e.type === 'hit').length).toBe(3);
    expect(events.some((e) => e.type === 'destroyed' && e.targetId === victim.id)).toBe(true);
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
    run(world, new Map([[shooter.id, { moveX: 0, moveY: 0, aimAngle: 0, fire: true }]]), 1);
    expect(victim.hp).toBe(victim.maxHp);
    expect(world.drainEvents().some((e) => e.type === 'impact' && e.surface === 'tree')).toBe(true);
  });
});
