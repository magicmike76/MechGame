import type { GameSettings } from '../match/settings.ts';
import type { Environment } from '../map/types.ts';
import type { GameEvent, PlayerInput } from '../sim/types.ts';
import type { MatchEvent } from '../match/match.ts';
import type { Patch } from './diff.ts';
import type { NetState } from './state.ts';

/** Simulation ticks per snapshot (60 Hz simulation, 20 snapshots a second). */
export const SNAPSHOT_TICKS = 3;
/** Room codes: 4 letters, no I or O. */
export const ROOM_CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 4;
export const NICKNAME_MAX = 16;

/** Someone in a room's lobby. */
export interface RoomPlayer {
  id: string;
  name: string;
  /** Slot (hangar) they'll play in. */
  slot: number | null;
  host: boolean;
  /** Connected right now (a player who dropped out of a match has a little while to come back). */
  online: boolean;
}

export interface RoomInfo {
  code: string;
  settings: GameSettings;
  players: RoomPlayer[];
  /** lobby: picking slots and settings; playing: a match is on. */
  phase: 'lobby' | 'playing';
}

/** Everything a browser needs to build the same match as the server. */
export interface MatchStart {
  settings: GameSettings;
  environment: Environment;
  seed: number;
  /** Per slot: the name, and whether a bot plays it. */
  slots: { name: string; bot: boolean; playerId: string | null }[];
}

export interface Snapshot {
  tick: number;
  /** The whole state (first snapshot, or after rejoining), or what changed since the previous one. */
  full?: NetState;
  patch?: Patch | null;
  /** What happened since the previous snapshot. */
  events: GameEvent[];
  matchEvents: MatchEvent[];
  /** Per pilot id: the last input the server used (held keys only), and for people the last input number it used. */
  inputs: Record<string, PlayerInput>;
  acks: Record<string, number>;
}

export interface LeaderboardRow {
  name: string;
  matches: number;
  wins: number;
  kills: number;
  deaths: number;
  mechsDestroyed: number;
  captures: number;
  hangarsDestroyed: number;
  score: number;
}

/** Browser → server. */
export type ClientMessage =
  | { type: 'create'; name: string; save: boolean; settings: GameSettings }
  | { type: 'join'; code: string; name: string; save: boolean; rejoin?: string }
  | { type: 'leave' }
  | { type: 'slot'; slot: number }
  | { type: 'settings'; settings: GameSettings }
  | { type: 'start' }
  | { type: 'end' }
  | { type: 'toLobby' }
  | { type: 'input'; seq: number; input: PlayerInput }
  | { type: 'ping'; t: number };

/** Server → browser. */
export type ServerMessage =
  | { type: 'joined'; you: string; rejoinKey: string; room: RoomInfo }
  | { type: 'room'; room: RoomInfo }
  | { type: 'error'; message: string }
  | { type: 'start'; start: MatchStart }
  | { type: 'snap'; snap: Snapshot }
  | { type: 'over'; saved: boolean }
  | { type: 'pong'; t: number };

const num = (v: unknown, min: number, max: number, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
const int = (v: unknown, max: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : 0);

/** An input from a browser, checked and cleaned (the server never trusts what it's sent). */
export function sanitizeInput(raw: unknown): PlayerInput {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    moveX: num(r.moveX, -1, 1),
    moveY: num(r.moveY, -1, 1),
    aimAngle: num(r.aimAngle, -100, 100),
    aimDistance: num(r.aimDistance, 0, 5000),
    ...(typeof r.aimHeight === 'number' ? { aimHeight: num(r.aimHeight, 0, 400) } : {}),
    fire: r.fire === true,
    fire2: r.fire2 === true,
    jet: r.jet === true,
    interact: r.interact === true,
    home: r.home === true,
    throw: r.throw === true,
    perk: int(r.perk, 3),
    build: int(r.build, 8),
  };
}

/** The keys held in an input, without the one-tick presses (used to guess what someone keeps doing). */
export function heldInput(input: PlayerInput): PlayerInput {
  return { ...input, interact: false, home: false, throw: false, perk: 0, build: 0 };
}

/** Merges the one-tick presses of `from` into `into` (so a press isn't lost when inputs are skipped). */
export function keepPresses(into: PlayerInput, from: PlayerInput): PlayerInput {
  return {
    ...into,
    interact: into.interact || from.interact,
    home: into.home || from.home,
    throw: into.throw || from.throw,
    perk: into.perk || from.perk,
    build: into.build || from.build,
  };
}

/** A cleaned-up nickname (letters, digits, spaces and a few symbols), or '' if nothing usable is left. */
export function cleanNickname(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[^\p{L}\p{N} _\-.'!]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NICKNAME_MAX);
}
