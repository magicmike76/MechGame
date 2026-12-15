import { describe, expect, it } from 'vitest';
import { COUNTDOWN_SECONDS, SUDDEN_DEATH_SECONDS, Match, SCORE, World } from '../src/index.ts';
import { emptyMap } from './helpers.ts';

function setup(teams = [0, 1, 2, 3], minutes = 5) {
  const map = emptyMap(60, 60);
  map.spawns = [{ tx: 10, ty: 10 }, { tx: 50, ty: 10 }, { tx: 10, ty: 50 }, { tx: 50, ty: 50 }];
  const world = new World(map);
  const pilots = teams.map((team, slot) => world.addPilot(slot, `P${slot}`, { team }));
  const match = new Match(world, { mode: 'deathmatch', minutes });
  return { world, pilots, match };
}

const tick = (match: Match, seconds: number, step = 0.25) => {
  for (let t = 0; t < seconds; t += step) match.update(step);
};

describe('deathmatch', () => {
  it('counts down, then plays, then ends when the clock runs out', () => {
    const { match, world, pilots } = setup();
    expect(match.phase).toBe('countdown');
    expect(match.running).toBe(false);
    tick(match, COUNTDOWN_SECONDS + 0.1);
    expect(match.phase).toBe('playing');
    world.statsFor(pilots[2].id).kills = 1;
    tick(match, 5 * 60 - 1);
    expect(match.phase).toBe('playing');
    tick(match, 2);
    expect(match.phase).toBe('over');
    expect(match.endReason).toBe('time');
    expect(match.winner()).toBe(2);
  });

  it('scores 100 for a mech and 25 for a pilot', () => {
    const { match, world, pilots } = setup();
    const s = world.statsFor(pilots[0].id);
    s.mechsDestroyed = 2;
    s.kills = 3;
    expect(match.scoreOf(pilots[0].id)).toBe(2 * SCORE.mechDestroyed + 3 * SCORE.pilotKilled);
  });

  it('adds up team scores and ranks teams', () => {
    const { match, world, pilots } = setup([0, 0, 1, 1]);
    world.statsFor(pilots[0].id).kills = 1; // 25
    world.statsFor(pilots[1].id).kills = 2; // 50
    world.statsFor(pilots[2].id).mechsDestroyed = 1; // 100
    const s = match.standings();
    expect(s.map((t) => [t.team, t.score])).toEqual([
      [1, 100],
      [0, 75],
    ]);
    expect(match.placeOf(0)).toBe(2);
    expect(s[1].pilots[0]).toBe(pilots[1].id); // best scorer listed first
  });

  it('a tie at the end goes to sudden death, and the next point wins', () => {
    const { match, world, pilots } = setup();
    tick(match, COUNTDOWN_SECONDS + 5 * 60 + 1);
    expect(match.phase).toBe('suddenDeath');
    expect(match.running).toBe(true);
    tick(match, 30);
    expect(match.phase).toBe('suddenDeath');
    world.statsFor(pilots[3].id).kills = 1;
    tick(match, 0.25);
    expect(match.phase).toBe('over');
    expect(match.endReason).toBe('suddenDeath');
    expect(match.winner()).toBe(3);
  });

  it('sudden death ends in a draw if still tied after its time', () => {
    const { match } = setup();
    tick(match, COUNTDOWN_SECONDS + 5 * 60 + 1);
    expect(match.phase).toBe('suddenDeath');
    tick(match, SUDDEN_DEATH_SECONDS - 3);
    expect(match.phase).toBe('suddenDeath');
    tick(match, 3);
    expect(match.phase).toBe('over');
    expect(match.endReason).toBe('time');
    expect(match.winner()).toBe(null);
  });

  it('the player can end the match early', () => {
    const { match } = setup();
    tick(match, COUNTDOWN_SECONDS + 10);
    match.end();
    expect(match.phase).toBe('over');
    expect(match.endReason).toBe('ended');
    expect(match.winner()).toBeNull(); // all 0: a draw
  });

  it('reports points as they are scored', () => {
    const { match, world, pilots } = setup();
    tick(match, COUNTDOWN_SECONDS + 1);
    match.drainEvents();
    world.statsFor(pilots[1].id).mechsDestroyed = 1;
    match.update(0.1);
    expect(match.drainEvents()).toContainEqual({ type: 'scored', pilotId: pilots[1].id, points: 100 });
  });

  it('practice has no clock', () => {
    const map = emptyMap(40, 40);
    const world = new World(map);
    world.addPilot(0, 'P');
    const match = new Match(world, { mode: 'practice', minutes: 1, countdown: 0 });
    expect(match.phase).toBe('playing');
    tick(match, 600);
    expect(match.phase).toBe('playing');
  });
});

describe('scoring rules in the simulation', () => {
  it('destroying an empty mech scores nothing', () => {
    const map = emptyMap(60, 60);
    map.spawns = [{ tx: 10, ty: 10 }, { tx: 50, ty: 50 }];
    const world = new World(map);
    const p = world.addPilot(0, 'P');
    world.addPilot(1, 'E');
    const [mech] = world.addHangarRoster(1);
    mech.x = 500;
    mech.y = 500;
    const hurt = world as unknown as { damage(e: unknown, n: number, x: number, y: number, s: { pilotId: number; weapon: string }): void };
    hurt.damage(mech, 1e6, mech.x, mech.y, { pilotId: p.id, weapon: 'test' });
    expect(mech.alive).toBe(false);
    expect(world.statsFor(p.id).mechsDestroyed).toBe(0);
  });
});
