import { removeProp } from '../map/connectivity.ts';
import { type Match } from '../match/match.ts';
import { MECHS } from '../mechs/defs.ts';
import type { Rng } from '../rng.ts';
import type { GameMap } from '../map/types.ts';
import type { Base, Bullet, Creature, Den, Flag, HealthPod, Mech, Pickup, Pilot, PilotStats, Smoke, Structure, TrainingTarget } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import { type Plain, clonePlain } from './diff.ts';

/**
 * The whole changing state of a match as plain data, for the multiplayer server to send and for
 * browsers to load into their own copy of the world. Lists of things with ids are keyed by id
 * (they are always in id order in the world, so the order survives). The map itself isn't sent:
 * every browser generates it from the seed; only the trees knocked down since are.
 */
export type NetState = Record<string, Plain>;

/** The private parts of World and Match the snapshot needs. */
interface WorldInternals {
  map: GameMap;
  time: number;
  raidTimer: number;
  pilots: Pilot[];
  mechs: Mech[];
  bullets: Bullet[];
  smokes: Smoke[];
  targets: TrainingTarget[];
  pods: HealthPod[];
  pickups: Pickup[];
  dens: Den[];
  creatures: Creature[];
  structures: Structure[];
  flags: Flag[];
  bases: Base[];
  nextId: number;
  rng: Rng;
  raidSize: number;
  raids: number;
  events: unknown[];
  propHp: Map<number, number>;
  cooldowns: Map<number, number>;
  creaturePaths: Map<number, unknown>;
  padBacks: Map<number, number>;
  felled: Set<number>;
  stats: Map<number, PilotStats>;
}
interface MatchInternals {
  phase: string;
  countdownLeft: number;
  timeLeft: number;
  endReason: string | null;
  lastScores: Map<number, number>;
  events: unknown[];
}

/** Numbers are kept to 3 decimals: plenty for positions and timers, and it keeps the deltas small. */
function toPlain(v: unknown): Plain {
  if (typeof v === 'number') {
    const r = Number.isInteger(v) ? v : Math.round(v * 1000) / 1000;
    return r === 0 ? 0 : r; // no -0 (JSON can't carry it)
  }
  if (typeof v !== 'object' || v === null) return v as Plain;
  if (Array.isArray(v)) return v.map(toPlain);
  const out: Record<string, Plain> = {};
  for (const k in v) {
    const x = (v as Record<string, unknown>)[k];
    if (x !== undefined && typeof x !== 'function') out[k] = toPlain(x);
  }
  return out;
}

function keyed<T extends { id: number }>(list: readonly T[], skip?: string): Record<string, Plain> {
  const out: Record<string, Plain> = {};
  for (const e of list) {
    const p = toPlain(e) as Record<string, Plain>;
    if (skip) delete p[skip];
    out[e.id] = p;
  }
  return out;
}

function mapToPlain<V>(m: Map<number, V>): Record<string, Plain> {
  const out: Record<string, Plain> = {};
  for (const [k, v] of m) out[k] = toPlain(v);
  return out;
}

export function captureState(world: World, match: Match): NetState {
  const w = world as unknown as WorldInternals;
  const m = match as unknown as MatchInternals;
  const felled: Record<string, Plain> = {};
  for (const id of w.felled) felled[id] = 1;
  return {
    time: toPlain(w.time),
    nextId: w.nextId,
    rng: (w.rng as unknown as { state: number }).state,
    raidTimer: toPlain(w.raidTimer),
    raidSize: w.raidSize,
    raids: w.raids,
    pilots: keyed(w.pilots),
    mechs: keyed(w.mechs, 'def'),
    bullets: keyed(w.bullets),
    smokes: keyed(w.smokes),
    targets: keyed(w.targets),
    pods: keyed(w.pods),
    pickups: keyed(w.pickups),
    dens: keyed(w.dens),
    creatures: keyed(w.creatures),
    structures: keyed(w.structures),
    flags: toPlain(w.flags),
    bases: toPlain(w.bases),
    stats: mapToPlain(w.stats),
    propHp: mapToPlain(w.propHp),
    cooldowns: mapToPlain(w.cooldowns),
    paths: mapToPlain(w.creaturePaths),
    padBacks: mapToPlain(w.padBacks),
    felled,
    match: {
      phase: m.phase,
      countdownLeft: toPlain(m.countdownLeft),
      timeLeft: toPlain(m.timeLeft),
      endReason: m.endReason,
      lastScores: mapToPlain(m.lastScores),
    },
  };
}

/** Copies plain data onto an existing object, so things that hold on to it (views, the player) stay valid. */
function assignInto(target: Record<string, unknown>, data: Record<string, Plain>, keep?: string): void {
  for (const k in target) if (!(k in data) && k !== keep) delete target[k];
  for (const k in data) target[k] = clonePlain(data[k]);
}

/** Rebuilds a list in place from id-keyed data: existing objects are updated, new ones made, missing ones dropped. */
function restoreList<T extends { id: number }>(list: T[], data: Plain, fix?: (e: T) => void): void {
  const byId = new Map<number, T>();
  for (const e of list) byId.set(e.id, e);
  const rows = data as Record<string, Record<string, Plain>>;
  const ids = Object.keys(rows)
    .map(Number)
    .sort((a, b) => a - b);
  list.length = 0;
  for (const id of ids) {
    let e = byId.get(id);
    if (e) assignInto(e as unknown as Record<string, unknown>, rows[id], 'def');
    else e = clonePlain(rows[id]) as unknown as T;
    fix?.(e);
    list.push(e);
  }
}

function restoreArray<T>(list: T[], data: Plain): void {
  const rows = data as Record<string, Plain>[];
  list.length = Math.min(list.length, rows.length);
  rows.forEach((row, i) => {
    if (list[i]) assignInto(list[i] as unknown as Record<string, unknown>, row);
    else list[i] = clonePlain(row) as unknown as T;
  });
}

function restoreMap<V>(m: Map<number, V>, data: Plain, inPlace = false): void {
  const rows = data as Record<string, Plain>;
  for (const k of [...m.keys()]) if (!(k in rows)) m.delete(k);
  for (const k in rows) {
    const id = Number(k);
    const old = m.get(id);
    if (inPlace && old && typeof old === 'object') assignInto(old as Record<string, unknown>, rows[k] as Record<string, Plain>);
    else m.set(id, clonePlain(rows[k]) as V);
  }
}

/** Loads a snapshot into a world and match built by createMatch from the same settings, seed and slots. */
export function restoreState(world: World, match: Match, s: NetState): void {
  const w = world as unknown as WorldInternals;
  const m = match as unknown as MatchInternals;
  w.time = s.time as number;
  w.nextId = s.nextId as number;
  (w.rng as unknown as { state: number }).state = s.rng as number;
  w.raidTimer = s.raidTimer as number;
  w.raidSize = s.raidSize as number;
  w.raids = s.raids as number;
  restoreList(w.pilots, s.pilots);
  restoreList(w.mechs, s.mechs, (mech) => (mech.def = MECHS[mech.classId]));
  restoreList(w.bullets, s.bullets);
  restoreList(w.smokes, s.smokes ?? {});
  restoreList(w.targets, s.targets);
  restoreList(w.pods, s.pods);
  restoreList(w.pickups, s.pickups);
  restoreList(w.dens, s.dens);
  restoreList(w.creatures, s.creatures);
  restoreList(w.structures, s.structures);
  restoreArray(w.flags, s.flags);
  restoreArray(w.bases, s.bases);
  restoreMap(w.stats, s.stats, true);
  restoreMap(w.propHp, s.propHp);
  restoreMap(w.cooldowns, s.cooldowns);
  restoreMap(w.creaturePaths, s.paths);
  restoreMap(w.padBacks, s.padBacks);
  for (const k in s.felled as Record<string, Plain>) {
    const id = Number(k);
    if (w.felled.has(id)) continue;
    w.felled.add(id);
    const prop = w.map.props.find((p) => p.id === id);
    if (prop) removeProp(w.map, prop);
  }
  w.events.length = 0;
  const ms = s.match as Record<string, Plain>;
  m.phase = ms.phase as string;
  m.countdownLeft = ms.countdownLeft as number;
  m.timeLeft = ms.timeLeft as number;
  m.endReason = ms.endReason as string | null;
  restoreMap(m.lastScores, ms.lastScores);
  m.events.length = 0;
}
