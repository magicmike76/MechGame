import { describe, expect, it } from 'vitest';
import { BIG_HANGAR_PAD, DEFAULT_SETTINGS, type GameSettings, MAX_PLAYERS, SIM_DT, TEAM_SETUPS, type TeamSetupId, Terrain, createMatch, terrainAtPoint } from '../src/index.ts';

function build(teams: TeamSetupId, mode: GameSettings['mode'] = 'deathmatch') {
  const settings: GameSettings = { ...DEFAULT_SETTINGS, mode, teams, wildlife: 'off' };
  const players = TEAM_SETUPS[teams].teams.map((_, i) => ({ name: `P${i}`, bot: i > 0 }));
  return createMatch(settings, 'jungle', 4242, players);
}

describe('shared hangars', () => {
  it('every team setup fits in four hangars and at most eight pilots, with teams numbered from 0', () => {
    for (const [id, setup] of Object.entries(TEAM_SETUPS)) {
      const teams = [...new Set(setup.teams)].sort();
      expect(setup.teams.length, id).toBeLessThanOrEqual(MAX_PLAYERS);
      expect(teams, id).toEqual(teams.map((_, i) => i));
      expect(teams.length, id).toBeLessThanOrEqual(4);
      if (setup.ctf) expect(teams.length, id).toBe(2);
    }
  });

  it('teammates share one hangar; there are only as many hangars as teams', () => {
    const { world } = build('2v2');
    expect(world.pilots.map((p) => p.hangar)).toEqual([0, 0, 1, 1]);
    const hangars = new Set(world.mechs.map((m) => m.homeSlot));
    expect(hangars).toEqual(new Set([0, 1]));
    // Five mechs each for a team of two.
    expect(world.mechs.filter((m) => m.homeSlot === 0)).toHaveLength(5);
    expect(world.isBigHangar(0)).toBe(false);
  });

  it('a team of three or four gets a big hangar with two of each mech', () => {
    const { world, map } = build('4v4');
    expect(world.pilots).toHaveLength(8);
    for (const h of [0, 1]) {
      expect(world.isBigHangar(h)).toBe(true);
      const mechs = world.mechs.filter((m) => m.homeSlot === h);
      expect(mechs).toHaveLength(10);
      // Every bay is on the (bigger) pad, and no two bays overlap.
      for (const m of mechs) expect(world.onHangarPad(h, m.x, m.y)).toBe(true);
      for (const a of mechs) for (const b of mechs) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(40);
      // The pad's rock floor reaches the big size.
      const s = world.spawnPoint(h);
      const back = world.padBack(h);
      expect(terrainAtPoint(map, s.x, s.y + back * BIG_HANGAR_PAD.halfHeight * map.tileSize)).toBe(Terrain.Rock);
    }
    const { world: small } = build('1v3');
    expect(small.mechs.filter((m) => m.homeSlot === 0)).toHaveLength(5);
    expect(small.mechs.filter((m) => m.homeSlot === 1)).toHaveLength(10);
  });

  it('teammates start side by side and are safe on their shared pad', () => {
    const { world } = build('2v2v2v2');
    expect(new Set(world.mechs.map((m) => m.homeSlot)).size).toBe(4);
    const [a, b] = world.pilots.filter((p) => p.hangar === 0);
    expect(Math.abs(a.x - b.x)).toBeGreaterThan(20);
    expect(world.isSafeInHangar(a) && world.isSafeInHangar(b)).toBe(true);
  });

  it('Capture the Flag and Base Defense put one base per team at its shared hangar', () => {
    const ctf = build('ctf4v4', 'ctf').world;
    expect(ctf.flags.map((f) => f.team)).toEqual([0, 1]);
    const base = build('ctf3v3', 'base').world;
    expect(base.bases.map((b) => b.team)).toEqual([0, 1]);
    // The parked mechs were moved to the turned-around layout and still sit on their pads.
    for (const m of base.mechs) expect(base.onHangarPad(m.homeSlot, m.x, m.y)).toBe(true);
  });

  it('an 8-bot 4v4 match runs without errors and bots take mechs from their shared hangars', () => {
    const { world, brains, match } = build('4v4');
    match.countdownLeft = 0;
    match.phase = 'playing';
    for (let t = 0; t < 20; t += SIM_DT) {
      const inputs = new Map();
      for (const b of brains) if (b) inputs.set(b.pilotId, b.think(world, SIM_DT));
      world.step(SIM_DT, inputs);
      match.update(SIM_DT);
    }
    const driving = world.pilots.filter((p) => p.bot && p.mechId !== null);
    expect(driving.length).toBeGreaterThanOrEqual(6);
    for (const p of driving) expect(world.mechById(p.mechId)!.homeSlot).toBe(p.hangar);
  });
});
