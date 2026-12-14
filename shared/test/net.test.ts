import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  type GameSettings,
  NO_INPUT,
  type PlayerInput,
  SIM_DT,
  type SlotPlayer,
  applyPatch,
  captureState,
  clonePlain,
  createMatch,
  diff,
  restoreState,
} from '../src/index.ts';

const players: SlotPlayer[] = [
  { name: 'Ann', bot: false },
  { name: 'Red Bot', bot: true },
  { name: 'Bo', bot: false },
  { name: 'Green Bot', bot: true },
];

function run(setup: ReturnType<typeof createMatch>, seconds: number, extra?: Map<number, PlayerInput>) {
  const { world, match, brains } = setup;
  for (let t = 0; t < seconds; t += SIM_DT) {
    const inputs = new Map(extra);
    for (const b of brains) if (b) inputs.set(b.pilotId, b.think(world, SIM_DT));
    match.update(SIM_DT);
    if (match.running) world.step(SIM_DT, inputs);
    world.drainEvents();
    match.drainEvents();
  }
}

describe('multiplayer state', () => {
  it('diff + applyPatch turns one snapshot into the next', () => {
    const a = { x: 1, list: { 1: { hp: 5, tags: [1, 2] }, 2: { hp: 3, tags: [] } }, gone: 4 };
    const b = { x: 2, list: { 1: { hp: 4, tags: [1, 2] }, 3: { hp: 9, tags: [7] } }, added: 'yes' };
    const patch = diff(a, b)!;
    const c = clonePlain(a);
    applyPatch(c, patch);
    expect(c).toEqual(b);
    expect(diff(b, b)).toBeNull();
  });

  for (const mode of ['deathmatch', 'ctf', 'base'] as const) {
    it(`a ${mode} snapshot loaded into a fresh copy plays on the same`, () => {
      const settings: GameSettings = { ...DEFAULT_SETTINGS, mode, teams: mode === 'deathmatch' ? 'ffa' : 'ctf2v2', wildlife: 'many', difficulty: 'hard' };
      const server = createMatch(settings, 'jungle', 1234, players);
      run(server, 40);
      const snap = captureState(server.world, server.match);
      // A browser builds the same match and loads the snapshot (through JSON, as it would arrive).
      const client = createMatch(settings, 'jungle', 1234, players);
      restoreState(client.world, client.match, JSON.parse(JSON.stringify(snap)));
      expect(captureState(client.world, client.match)).toEqual(snap);
      // Both carry on with the same inputs: they stay together (up to the rounding in the snapshot).
      const inputs = new Map<number, PlayerInput>([[1, { ...NO_INPUT, moveX: 1, fire: true, aimAngle: 0.5, aimDistance: 200 }]]);
      for (let i = 0; i < 30; i++) {
        for (const s of [server, client]) {
          s.world.step(SIM_DT, inputs);
          s.world.drainEvents();
        }
      }
      for (const p of server.world.pilots) {
        const q = client.world.pilotById(p.id)!;
        expect(Math.abs(p.x - q.x) + Math.abs(p.y - q.y)).toBeLessThan(0.5);
      }
      expect(client.world.bullets.map((b) => b.id)).toEqual(server.world.bullets.map((b) => b.id));
      expect(client.world.mechs.every((m) => m.def && m.def.primary)).toBe(true);
    });
  }

  it('a patch since the last snapshot is small and brings a copy up to date', () => {
    const settings: GameSettings = { ...DEFAULT_SETTINGS, mode: 'base', teams: 'ctf2v2', wildlife: 'few' };
    const server = createMatch(settings, 'desert', 77, players);
    run(server, 20);
    const before = captureState(server.world, server.match);
    const copy = clonePlain(before);
    run(server, 3 * SIM_DT);
    const after = captureState(server.world, server.match);
    const patch = diff(before, after)!;
    applyPatch(copy, patch);
    expect(copy).toEqual(after);
    expect(JSON.stringify(patch).length).toBeLessThan(JSON.stringify(after).length / 4);
  });
});
