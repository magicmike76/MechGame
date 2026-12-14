import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  type MatchStart,
  NO_INPUT,
  type NetState,
  type Plain,
  type ServerMessage,
  applyPatch,
  captureState,
  clonePlain,
  createMatch,
  restoreState,
} from '../../shared/src/index.ts';
import { type Clock, type Conn, Lobby } from '../src/rooms.ts';
import { StatsStore } from '../src/stats.ts';

/** A pretend browser: keeps what the server sent. */
class Browser implements Conn {
  readonly id: string;
  inbox: ServerMessage[] = [];
  state: NetState | null = null;
  start: MatchStart | null = null;
  constructor(id: string) {
    this.id = id;
  }
  send(msg: ServerMessage): void {
    this.inbox.push(JSON.parse(JSON.stringify(msg)) as ServerMessage);
    if (msg.type === 'start') this.start = msg.start;
    if (msg.type === 'snap') {
      if (msg.snap.full) this.state = clonePlain(msg.snap.full as Plain) as NetState;
      else if (msg.snap.patch && this.state) applyPatch(this.state, msg.snap.patch);
    }
  }
  last<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }> | undefined {
    return [...this.inbox].reverse().find((m) => m.type === type) as Extract<ServerMessage, { type: T }> | undefined;
  }
}

/** A clock the test moves by hand. */
function fakeClock() {
  let t = 0;
  const tasks: (() => void)[] = [];
  const clock: Clock = {
    now: () => t,
    every(_ms, fn) {
      tasks.push(fn);
      return () => tasks.splice(tasks.indexOf(fn), 1);
    },
  };
  const advance = (seconds: number) => {
    for (let i = 0; i < seconds * 100; i++) {
      t += 10;
      for (const f of [...tasks]) f();
    }
  };
  return { clock, advance };
}

describe('multiplayer rooms', () => {
  it('a host creates a room, a friend joins by code, they play, and the browsers keep up', () => {
    const { clock, advance } = fakeClock();
    const stats = new StatsStore(join(mkdtempSync(join(tmpdir(), 'mech-')), 'stats.json'));
    const lobby = new Lobby({ clock, stats });
    const ann = new Browser('a');
    const bo = new Browser('b');
    lobby.handle(ann, { type: 'create', name: 'Ann', save: true, settings: { ...DEFAULT_SETTINGS, mode: 'deathmatch', teams: '2v2', minutes: 5 } });
    const code = ann.last('joined')!.room.code;
    expect(code).toMatch(/^[A-Z]{4}$/);
    lobby.handle(bo, { type: 'join', code: code.toLowerCase(), name: 'Ann', save: false });
    let room = bo.last('room')!.room;
    expect(room.players.map((p) => p.name)).toEqual(['Ann', 'Ann 2']);
    expect(room.players.map((p) => p.slot)).toEqual([0, 1]);
    // Bo moves to the other team's slot; only the host can change the settings or start.
    lobby.handle(bo, { type: 'slot', slot: 2 });
    lobby.handle(bo, { type: 'start' });
    expect(lobby.room(code)!.phase).toBe('lobby');
    lobby.handle(ann, { type: 'start' });
    room = bo.last('room')!.room;
    expect(room.phase).toBe('playing');
    const start = bo.start!;
    expect(start.slots.map((s) => s.bot)).toEqual([false, true, false, true]);
    expect(start.slots[1].name).toBe('Blue Bot');

    // Bo holds "move right" for a second; the server uses the inputs and says so.
    const game = lobby.room(code)!.game!;
    const boPilot = game.pilotOf('b')!;
    const x0 = game.world.pilotById(boPilot)!.x;
    for (let seq = 1; seq <= 60; seq++) lobby.handle(bo, { type: 'input', seq, input: { ...NO_INPUT, moveX: 1 } });
    advance(5);
    expect(game.world.pilotById(boPilot)!.x).toBeGreaterThan(x0 + 50);
    const snap = bo.last('snap')!.snap;
    expect(snap.acks[boPilot]).toBe(60);

    // The browsers' copies, built from the start message and the snapshots, match the server.
    expect(bo.state).toEqual(captureState(game.world, game.match));
    const copy = createMatch(start.settings, start.environment, start.seed, start.slots);
    restoreState(copy.world, copy.match, bo.state!);
    expect(copy.world.pilotById(boPilot)!.x).toBeCloseTo(game.world.pilotById(boPilot)!.x, 2);

    // Bo drops out: a bot stands in; Bo comes back with the rejoin key and catches up.
    const key = bo.last('joined')!.rejoinKey;
    lobby.disconnected(bo);
    advance(2);
    const bo2 = new Browser('b2');
    lobby.handle(bo2, { type: 'join', code, name: 'x', save: false, rejoin: key });
    expect(bo2.start?.seed).toBe(start.seed);
    advance(1);
    expect(bo2.state).toEqual(captureState(game.world, game.match));

    // The clock runs out (Ann a kill ahead): results are saved for Ann (who asked), not for Bo.
    game.world.statsFor(game.pilotOf(ann.id)!).kills += 1;
    game.match.timeLeft = 0.2;
    advance(0.5);
    expect(game.match.phase).toBe('over');
    expect(game.match.endReason).toBe('time');
    expect(ann.last('over')!.saved).toBe(true);
    expect(stats.top().map((r) => r.name)).toEqual(['Ann']);
    lobby.handle(ann, { type: 'toLobby' });
    expect(bo2.last('room')!.room.phase).toBe('lobby');

    // Everyone leaves: the room closes.
    lobby.handle(ann, { type: 'leave' });
    expect(bo2.last('room')!.room.players.find((p) => p.host)?.name).toBe('Ann 2');
    lobby.handle(bo2, { type: 'leave' });
    expect(lobby.roomCount).toBe(0);
  });

  it('rejects bad codes, full rooms and impossible team setups', () => {
    const lobby = new Lobby({ clock: fakeClock().clock });
    const a = new Browser('a');
    lobby.handle(a, { type: 'create', name: '', save: false, settings: { ...DEFAULT_SETTINGS, teams: 'ffa' } });
    const code = a.last('joined')!.room.code;
    expect(a.last('joined')!.room.players[0].name).toBe('Pilot');
    const x = new Browser('x');
    lobby.handle(x, { type: 'join', code: 'ZZZZ', name: 'X', save: false });
    expect(x.last('error')!.message).toMatch(/No room/);
    const others = ['b', 'c', 'd', 'e'].map((id) => new Browser(id));
    for (const o of others) lobby.handle(o, { type: 'join', code, name: o.id, save: false });
    expect(others[3].last('error')!.message).toMatch(/full/);
    lobby.handle(a, { type: 'settings', settings: { ...DEFAULT_SETTINGS, mode: 'ctf', teams: 'ctf1v1' } });
    expect(a.last('error')!.message).toMatch(/Too many players/);
    // Junk is ignored.
    lobby.handle(a, { type: 'input', seq: 1, input: { moveX: 'lots' } } as never);
    lobby.handle(a, null);
    lobby.handle(a, { type: 'nonsense' });
  });

  it('turns away new rooms when the server is full', () => {
    const lobby = new Lobby({ clock: fakeClock().clock, maxRooms: 2 });
    const hosts = ['a', 'b', 'c'].map((id) => new Browser(id));
    for (const h of hosts) lobby.handle(h, { type: 'create', name: h.id, save: false, settings: DEFAULT_SETTINGS });
    expect(lobby.roomCount).toBe(2);
    expect(hosts[2].last('error')!.message).toMatch(/full/);
    lobby.handle(hosts[0], { type: 'leave' });
    lobby.handle(hosts[2], { type: 'create', name: 'c', save: false, settings: DEFAULT_SETTINGS });
    expect(hosts[2].last('joined')).toBeDefined();
  });

  it("doesn't save matches the host ended early", () => {
    const dir = mkdtempSync(join(tmpdir(), 'mech-stats-'));
    const stats = new StatsStore(join(dir, 'stats.json'));
    const { clock, advance } = fakeClock();
    const lobby = new Lobby({ clock, stats });
    const ann = new Browser('a');
    lobby.handle(ann, { type: 'create', name: 'Ann', save: true, settings: { ...DEFAULT_SETTINGS, mode: 'deathmatch', teams: 'ffa' } });
    lobby.handle(ann, { type: 'start' });
    advance(1);
    lobby.handle(ann, { type: 'end' });
    advance(0.5);
    expect(ann.last('over')!.saved).toBe(false);
    expect(stats.top()).toEqual([]);
  });
});
