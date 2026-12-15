import { randomBytes } from 'node:crypto';
import {
  type ClientMessage,
  type GameSettings,
  type MatchStart,
  ROOM_CODE_LENGTH,
  ROOM_CODE_LETTERS,
  type RoomInfo,
  SIM_DT,
  SNAPSHOT_TICKS,
  type ServerMessage,
  TEAM_SETUPS,
  botName,
  cleanNickname,
  randomSeed,
  resolveEnvironment,
  sanitizeInput,
  sanitizeSettings,
} from '../../shared/src/index.ts';
import { ServerGame } from './game.ts';
import type { StatsStore } from './stats.ts';

/** A browser connection (a WebSocket in the real server, a stub in tests). */
export interface Conn {
  readonly id: string;
  send(msg: ServerMessage): void;
}

interface Player {
  id: string;
  name: string;
  save: boolean;
  slot: number | null;
  conn: Conn | null;
  rejoinKey: string;
  /** When they dropped out (ms), while a match is on. */
  leftAt: number;
}

/** Someone who dropped out of a match can come back for this long. */
const REJOIN_MS = 120_000;
const MAX_PLAYERS = 8;

/** Ticks the room's clock: by default real time; tests drive it by hand. */
export interface Clock {
  now(): number;
  every(ms: number, fn: () => void): () => void;
}

export const realClock: Clock = {
  now: () => performance.now(),
  every(ms, fn) {
    const t = setInterval(fn, ms);
    return () => clearInterval(t);
  },
};

/**
 * A room: a lobby with a code where people gather, pick slots and settings (the host decides),
 * then play matches together. Bots fill the empty slots.
 */
export class Room {
  readonly code: string;
  settings: GameSettings;
  phase: 'lobby' | 'playing' = 'lobby';
  game: ServerGame | null = null;
  private readonly players: Player[] = [];
  private hostId: string;
  private stopLoop: (() => void) | null = null;
  private lastTickAt = 0;
  private accumulator = 0;
  private overSent = false;
  private readonly clock: Clock;
  private readonly stats: StatsStore | null;
  private readonly onEmpty: (room: Room) => void;

  constructor(code: string, host: Conn, name: string, save: boolean, settings: unknown, opts: { clock?: Clock; stats?: StatsStore | null; onEmpty: (room: Room) => void }) {
    this.code = code;
    this.settings = sanitizeSettings(settings);
    this.clock = opts.clock ?? realClock;
    this.stats = opts.stats ?? null;
    this.onEmpty = opts.onEmpty;
    this.hostId = host.id;
    this.addPlayer(host, name, save);
  }

  get playerCount(): number {
    return this.players.length;
  }

  private get slotCount(): number {
    return TEAM_SETUPS[this.settings.teams].teams.length;
  }

  info(): RoomInfo {
    return {
      code: this.code,
      settings: this.settings,
      phase: this.phase,
      players: this.players.map((p) => ({ id: p.id, name: p.name, slot: p.slot, host: p.id === this.hostId, online: p.conn !== null })),
    };
  }

  /** A new person in the room (only between matches). Returns an error message, or null. */
  join(conn: Conn, rawName: unknown, save: boolean): string | null {
    if (this.phase !== 'lobby') return 'That room is in the middle of a match. Try again when it ends.';
    // Room for as many people as the team setup has seats (up to 8; the host can pick a bigger setup).
    if (this.players.length >= Math.min(MAX_PLAYERS, this.slotCount)) return 'That room is full (the host can pick a team setup with more seats).';
    this.addPlayer(conn, rawName, save);
    this.broadcastRoom();
    return null;
  }

  /** Someone coming back after losing their connection. */
  rejoin(conn: Conn, key: string): boolean {
    const p = this.players.find((x) => x.rejoinKey === key);
    if (!p) return false;
    const old = p.conn;
    p.conn = conn;
    p.leftAt = 0;
    if (old && old !== conn) old.send({ type: 'error', message: 'You joined from somewhere else.' });
    conn.send({ type: 'joined', you: p.id, rejoinKey: p.rejoinKey, room: this.info() });
    if (this.phase === 'playing' && this.game) {
      this.game.setConnected(p.id, true);
      conn.send({ type: 'start', start: this.game.start });
      const snap = this.game.lastSent();
      if (snap) conn.send({ type: 'snap', snap });
      if (this.overSent) conn.send({ type: 'over', saved: false });
    }
    this.broadcastRoom();
    return true;
  }

  private addPlayer(conn: Conn, rawName: unknown, save: boolean): void {
    let name = cleanNickname(rawName) || 'Pilot';
    // Names are unique within a room.
    const base = name;
    for (let n = 2; this.players.some((p) => p.name.toLowerCase() === name.toLowerCase()); n++) name = `${base.slice(0, 13)} ${n}`;
    const taken = new Set(this.players.map((p) => p.slot));
    let slot: number | null = null;
    for (let s = 0; s < this.slotCount; s++) {
      if (!taken.has(s)) {
        slot = s;
        break;
      }
    }
    const player: Player = { id: conn.id, name, save, slot, conn, rejoinKey: randomBytes(12).toString('hex'), leftAt: 0 };
    this.players.push(player);
    conn.send({ type: 'joined', you: player.id, rejoinKey: player.rejoinKey, room: this.info() });
  }

  /** A message from someone in the room. */
  handle(conn: Conn, msg: ClientMessage): void {
    const p = this.players.find((x) => x.conn === conn);
    if (!p) return;
    const host = p.id === this.hostId;
    switch (msg.type) {
      case 'input':
        if (this.phase === 'playing' && typeof msg.seq === 'number') this.game?.input(p.id, msg.seq, sanitizeInput(msg.input));
        break;
      case 'slot': {
        if (this.phase !== 'lobby') return;
        const slot = msg.slot;
        if (slot === p.slot) return;
        if (Number.isInteger(slot) && slot !== null && slot >= 0 && slot < this.slotCount && !this.players.some((x) => x.slot === slot)) p.slot = slot;
        else return conn.send({ type: 'error', message: 'That slot is taken.' });
        this.broadcastRoom();
        break;
      }
      case 'settings': {
        if (!host || this.phase !== 'lobby') return;
        const next = sanitizeSettings(msg.settings);
        const slots = TEAM_SETUPS[next.teams].teams.length;
        if (this.players.length > slots) return conn.send({ type: 'error', message: `Too many players for ${TEAM_SETUPS[next.teams].name.split('(')[0].trim()}.` });
        this.settings = next;
        // People in slots that no longer exist move to free ones.
        for (const x of this.players) if (x.slot !== null && x.slot >= slots) x.slot = null;
        for (const x of this.players) {
          if (x.slot !== null) continue;
          for (let s = 0; s < slots; s++) {
            if (!this.players.some((y) => y.slot === s)) {
              x.slot = s;
              break;
            }
          }
        }
        this.broadcastRoom();
        break;
      }
      case 'start':
        if (host && this.phase === 'lobby') this.startMatch();
        break;
      case 'end':
        if (host && this.phase === 'playing' && this.game) this.game.match.end();
        break;
      case 'toLobby':
        if (host && this.phase === 'playing' && this.game?.match.phase === 'over') this.backToLobby();
        break;
      case 'leave':
        this.remove(p);
        break;
    }
  }

  /** The connection closed. Between matches they leave; during one they have a while to come back. */
  disconnected(conn: Conn): void {
    const p = this.players.find((x) => x.conn === conn);
    if (!p) return;
    if (this.phase === 'lobby') return this.remove(p);
    p.conn = null;
    p.leftAt = this.clock.now();
    this.game?.setConnected(p.id, false);
    this.broadcastRoom();
  }

  private remove(p: Player): void {
    const i = this.players.indexOf(p);
    if (i < 0) return;
    this.players.splice(i, 1);
    this.game?.setConnected(p.id, false);
    if (p.id === this.hostId) {
      const next = this.players.find((x) => x.conn) ?? this.players[0];
      if (next) this.hostId = next.id;
    }
    if (!this.players.some((x) => x.conn)) return this.close();
    this.broadcastRoom();
  }

  close(): void {
    this.stopLoop?.();
    this.stopLoop = null;
    this.game = null;
    this.onEmpty(this);
  }

  private startMatch(): void {
    const teams = TEAM_SETUPS[this.settings.teams].teams;
    const people = teams.map((_, slot) => this.players.find((p) => p.slot === slot && p.conn) ?? null);
    if (people.every((p) => p === null)) return;
    const bots = people.map((p) => p === null);
    const start: MatchStart = {
      settings: this.settings,
      environment: resolveEnvironment(this.settings, Math.random()),
      seed: randomSeed(),
      slots: people.map((p, slot) => (p ? { name: p.name, bot: false, playerId: p.id } : { name: botName(slot, teams, bots), bot: true, playerId: null })),
    };
    this.game = new ServerGame(start);
    this.phase = 'playing';
    this.overSent = false;
    for (const p of this.players) if (p.conn) p.conn.send({ type: 'start', start });
    this.broadcastRoom();
    // The first snapshot carries the whole state.
    this.sendSnapshot();
    this.lastTickAt = this.clock.now();
    this.accumulator = 0;
    this.stopLoop = this.clock.every(1000 / 120, () => this.loop());
  }

  /** Runs whole simulation ticks for the time that has passed, sending a snapshot every few ticks. */
  private loop(): void {
    const game = this.game;
    if (!game) return;
    const now = this.clock.now();
    this.accumulator = Math.min(this.accumulator + (now - this.lastTickAt) / 1000, 0.25);
    this.lastTickAt = now;
    while (this.accumulator >= SIM_DT) {
      this.accumulator -= SIM_DT;
      game.step();
      if (game.tick % SNAPSHOT_TICKS === 0) this.sendSnapshot();
    }
    if (game.match.phase === 'over' && !this.overSent) {
      this.sendSnapshot();
      this.overSent = true;
      const saved = this.recordStats(game);
      for (const p of this.players) p.conn?.send({ type: 'over', saved });
    }
    // Drop people who didn't come back in time; close the room when nobody is left.
    for (const p of [...this.players]) if (!p.conn && p.leftAt && now - p.leftAt > REJOIN_MS) this.remove(p);
  }

  private sendSnapshot(): void {
    if (!this.game) return;
    const { delta } = this.game.snapshot();
    for (const p of this.players) p.conn?.send({ type: 'snap', snap: delta });
  }

  private backToLobby(): void {
    this.stopLoop?.();
    this.stopLoop = null;
    this.game = null;
    this.phase = 'lobby';
    // Whoever never came back is gone now.
    for (const p of [...this.players]) if (!p.conn) this.remove(p);
    this.broadcastRoom();
  }

  /** Saves the match for everyone who asked to. Returns whether anything was saved. */
  private recordStats(game: ServerGame): boolean {
    const { world, match } = game;
    // Matches the host ended early don't count (no banking a win while ahead).
    if (!this.stats || !match.competitive || match.endReason === 'ended') return false;
    const winner = match.winner();
    let any = false;
    for (const { playerId, pilotId } of game.people()) {
      const p = this.players.find((x) => x.id === playerId);
      const pilot = world.pilotById(pilotId);
      if (!p?.save || !pilot) continue;
      const s = world.statsFor(pilotId);
      const won = winner !== null && winner === pilot.team;
      this.stats.record(p.name, {
        wins: won ? 1 : 0,
        kills: s.kills,
        deaths: s.deaths,
        mechsDestroyed: s.mechsDestroyed,
        captures: s.captures,
        hangarsDestroyed: won && match.endReason === 'core' ? 1 : 0,
        score: match.scoreOf(pilotId),
      });
      any = true;
    }
    return any;
  }

  private broadcastRoom(): void {
    const room = this.info();
    for (const p of this.players) p.conn?.send({ type: 'room', room });
  }
}

/** All the rooms on this server, by code. */
export class Lobby {
  private readonly rooms = new Map<string, Room>();
  private readonly byConn = new Map<Conn, Room>();
  private readonly stats: StatsStore | null;
  private readonly clock: Clock | undefined;
  /** Most rooms open at once (each running match costs CPU). */
  private readonly maxRooms: number;

  constructor(opts: { stats?: StatsStore | null; clock?: Clock; maxRooms?: number } = {}) {
    this.stats = opts.stats ?? null;
    this.clock = opts.clock;
    this.maxRooms = opts.maxRooms ?? 40;
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  room(code: string): Room | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  handle(conn: Conn, raw: unknown): void {
    if (!raw || typeof raw !== 'object' || typeof (raw as { type?: unknown }).type !== 'string') return;
    const msg = raw as ClientMessage;
    const current = this.byConn.get(conn);
    if (msg.type === 'ping') return conn.send({ type: 'pong', t: msg.t });
    if (msg.type === 'create') {
      if (current) return;
      if (this.rooms.size >= this.maxRooms) return conn.send({ type: 'error', message: 'The server is full right now. Try again in a few minutes.' });
      const code = this.newCode();
      const room = new Room(code, conn, msg.name, msg.save === true, msg.settings, { stats: this.stats, clock: this.clock, onEmpty: (r) => this.closed(r) });
      this.rooms.set(code, room);
      this.byConn.set(conn, room);
      return;
    }
    if (msg.type === 'join') {
      if (current) return;
      const room = typeof msg.code === 'string' ? this.room(msg.code.trim()) : undefined;
      if (!room) return conn.send({ type: 'error', message: 'No room with that code.' });
      if (typeof msg.rejoin === 'string' && room.rejoin(conn, msg.rejoin)) {
        this.byConn.set(conn, room);
        return;
      }
      const err = room.join(conn, msg.name, msg.save === true);
      if (err) return conn.send({ type: 'error', message: err });
      this.byConn.set(conn, room);
      return;
    }
    if (!current) return;
    current.handle(conn, msg);
    if (msg.type === 'leave') this.byConn.delete(conn);
  }

  disconnected(conn: Conn): void {
    const room = this.byConn.get(conn);
    this.byConn.delete(conn);
    room?.disconnected(conn);
  }

  private closed(room: Room): void {
    this.rooms.delete(room.code);
    for (const [c, r] of this.byConn) if (r === room) this.byConn.delete(c);
  }

  private newCode(): string {
    for (;;) {
      let code = '';
      const bytes = randomBytes(ROOM_CODE_LENGTH);
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_LETTERS[bytes[i] % ROOM_CODE_LETTERS.length];
      if (!this.rooms.has(code)) return code;
    }
  }
}
