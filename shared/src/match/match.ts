import type { World } from '../sim/world.ts';

/**
 * Match rules on top of the simulation: phases, the clock, scores and the winner.
 *
 * Deathmatch: destroy a mech with a pilot inside for 100 points, kill a pilot for 25. A team's
 * score is the sum of its members'. When the clock runs out, the highest score wins; a tie goes to
 * sudden death (the next point scored wins). The player can also end the match at any time.
 * Capture the Flag: two teams; a team's score is its captures. First to the capture limit wins,
 * or the most captures when the clock runs out (a tie goes to sudden death: next capture wins).
 * Base Defense: two teams, each with a base core. Destroy the enemy core to win. No clock; a
 * team's score is the damage it has done to the enemy core.
 * Practice: no clock and no winner, just play.
 */
export type MatchMode = 'deathmatch' | 'ctf' | 'base' | 'practice';
export const MATCH_MODES: readonly MatchMode[] = ['deathmatch', 'ctf', 'base', 'practice'];
export const CAPTURE_LIMITS = [1, 3, 5] as const;
export type MatchPhase = 'countdown' | 'playing' | 'suddenDeath' | 'over';

export const SCORE = { mechDestroyed: 100 } as const;
export const MATCH_MINUTES = [5, 10, 15, 20] as const;
export const COUNTDOWN_SECONDS = 3;
/** Sudden death lasts at most this long; still tied after that, the match is a draw. */
export const SUDDEN_DEATH_SECONDS = 180;

export interface MatchOptions {
  mode: MatchMode;
  /** Length of a timed match in minutes. */
  minutes: number;
  /** Capture the Flag: captures needed to win (default 3). */
  captureLimit?: number;
  /** Seconds of "3, 2, 1" before play starts (0 to skip). */
  countdown?: number;
}

export interface TeamStanding {
  team: number;
  score: number;
  /** Pilot ids, best score first. */
  pilots: number[];
}

export type EndReason = 'time' | 'suddenDeath' | 'captures' | 'core' | 'ended';

export type MatchEvent = { type: 'phase'; phase: MatchPhase } | { type: 'scored'; pilotId: number; points: number };

export class Match {
  readonly mode: MatchMode;
  readonly duration: number;
  phase: MatchPhase;
  /** Seconds left in the countdown, then on the clock (in sudden death: of the sudden death). */
  countdownLeft: number;
  timeLeft: number;
  /** Why it ended: the clock, sudden death, or the player stopped it. */
  endReason: EndReason | null = null;
  readonly captureLimit: number;
  private readonly world: World;
  private readonly events: MatchEvent[] = [];
  private lastScores = new Map<number, number>();

  constructor(world: World, options: MatchOptions) {
    this.world = world;
    this.mode = options.mode;
    this.captureLimit = options.captureLimit ?? 3;
    this.duration = options.minutes * 60;
    this.timeLeft = this.duration;
    this.countdownLeft = options.countdown ?? COUNTDOWN_SECONDS;
    this.phase = this.countdownLeft > 0 ? 'countdown' : 'playing';
  }

  /** Should the world be simulated (and inputs accepted) right now? */
  get running(): boolean {
    return this.phase === 'playing' || this.phase === 'suddenDeath';
  }

  /** Has a clock (Base Defense and practice don't). */
  get timed(): boolean {
    return this.mode !== 'practice' && this.mode !== 'base';
  }

  /** Can be won (everything but practice). */
  get competitive(): boolean {
    return this.mode !== 'practice';
  }

  update(dt: number): void {
    if (this.phase === 'countdown') {
      this.countdownLeft -= dt;
      if (this.countdownLeft <= 0) this.setPhase('playing');
      return;
    }
    if (!this.running) return;
    this.noteScores();
    if (this.mode === 'base') {
      if (this.world.bases.some((b) => !this.world.structureById(b.coreId)?.alive)) this.finish('core');
      return;
    }
    if (!this.timed) return;
    if (this.mode === 'ctf' && this.standings().some((t) => t.score >= this.captureLimit)) {
      this.finish('captures');
      return;
    }
    if (this.phase === 'playing') {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (this.timeLeft > 0) return;
      if (this.leaders().length === 1) this.finish('time');
      else {
        // The clock now counts down the sudden death.
        this.timeLeft = SUDDEN_DEATH_SECONDS;
        this.setPhase('suddenDeath');
      }
    } else if (this.leaders().length === 1) {
      this.finish('suddenDeath');
    } else {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (this.timeLeft <= 0) this.finish('time');
    }
  }

  /** The player ends the match now (results are shown as they stand). */
  end(): void {
    if (this.phase !== 'over') this.finish('ended');
  }

  scoreOf(pilotId: number): number {
    const s = this.world.statsFor(pilotId);
    if (this.mode === 'ctf') return s.captures;
    if (this.mode === 'base') return Math.round(s.coreDamage);
    return s.kills * SCORE.mechDestroyed;
  }

  /** Teams, best first (ties broken by fewer deaths, then by slot). */
  standings(): TeamStanding[] {
    const teams = new Map<number, TeamStanding>();
    for (const p of this.world.pilots) {
      let t = teams.get(p.team);
      if (!t) {
        t = { team: p.team, score: 0, pilots: [] };
        teams.set(p.team, t);
      }
      t.score += this.scoreOf(p.id);
      t.pilots.push(p.id);
    }
    const deaths = (t: TeamStanding) => t.pilots.reduce((n, id) => n + this.world.statsFor(id).deaths, 0);
    for (const t of teams.values()) t.pilots.sort((a, b) => this.scoreOf(b) - this.scoreOf(a));
    return [...teams.values()].sort((a, b) => b.score - a.score || deaths(a) - deaths(b) || a.team - b.team);
  }

  /** Teams sharing the top score. */
  leaders(): number[] {
    const s = this.standings();
    if (s.length === 0) return [];
    return s.filter((t) => t.score === s[0].score).map((t) => t.team);
  }

  /** The winning team, once the match is over (null for a draw or practice). */
  winner(): number | null {
    if (this.phase !== 'over' || !this.competitive) return null;
    if (this.mode === 'base') {
      // Only a destroyed core decides it; stopping early is a draw.
      if (this.endReason !== 'core') return null;
      const standing = this.world.bases.filter((b) => this.world.structureById(b.coreId)?.alive);
      return standing.length === 1 ? standing[0].team : null;
    }
    const top = this.leaders();
    return top.length === 1 ? top[0] : null;
  }

  /** 1-based place of a team (teams with equal scores share a place). */
  placeOf(team: number): number {
    const s = this.standings();
    const mine = s.find((t) => t.team === team);
    if (!mine) return s.length;
    return 1 + s.filter((t) => t.score > mine.score).length;
  }

  drainEvents(): MatchEvent[] {
    return this.events.splice(0);
  }

  private noteScores(): void {
    for (const p of this.world.pilots) {
      const now = this.scoreOf(p.id);
      const before = this.lastScores.get(p.id) ?? 0;
      if (now > before) this.events.push({ type: 'scored', pilotId: p.id, points: now - before });
      this.lastScores.set(p.id, now);
    }
  }

  private finish(reason: EndReason): void {
    this.endReason = reason;
    this.setPhase('over');
  }

  private setPhase(phase: MatchPhase): void {
    this.phase = phase;
    this.events.push({ type: 'phase', phase });
  }
}

/**
 * Team layouts (slot 0 is the human). Each entry is the team of each slot; there are as many
 * pilots as entries (up to 8). Teams are numbered 0, 1, 2, 3 and each team has one hangar, which
 * its pilots share: team 0 top-left, 1 bottom-right, 2 top-right, 3 bottom-left (so two teams are
 * in opposite corners and no hangar stands empty). A team of 3 or 4 gets a bigger hangar with two
 * of each mech. Capture the Flag and Base Defense need exactly two teams.
 */
export const TEAM_SETUPS = {
  ffa: { name: 'Free-for-all  (4 pilots)', teams: [0, 1, 2, 3], ctf: false },
  ffa3: { name: 'Free-for-all  (3 pilots)', teams: [0, 1, 2], ctf: false },
  '1v1': { name: '1 v 1  (you vs a bot)', teams: [0, 1], ctf: false },
  '2v2': { name: '2 v 2  (you + a bot vs 2 bots)', teams: [0, 0, 1, 1], ctf: false },
  '1v3': { name: '1 v 3  (you alone vs 3 bots)', teams: [0, 1, 1, 1], ctf: false },
  '3v1': { name: '3 v 1  (you + 2 bots vs 1 bot)', teams: [0, 0, 0, 1], ctf: false },
  '2v1v1': { name: '2 v 1 v 1  (you + a bot vs 2 lone bots)', teams: [0, 0, 1, 2], ctf: false },
  '3v3': { name: '3 v 3', teams: [0, 0, 0, 1, 1, 1], ctf: false },
  '4v4': { name: '4 v 4', teams: [0, 0, 0, 0, 1, 1, 1, 1], ctf: false },
  '2v2v2': { name: '2 v 2 v 2', teams: [0, 0, 1, 1, 2, 2], ctf: false },
  '2v2v2v2': { name: '2 v 2 v 2 v 2', teams: [0, 0, 1, 1, 2, 2, 3, 3], ctf: false },
  ctf1v1: { name: '1 v 1  (you vs a bot)', teams: [0, 1], ctf: true },
  ctf2v2: { name: '2 v 2  (you + a bot vs 2 bots)', teams: [0, 0, 1, 1], ctf: true },
  ctf1v3: { name: '1 v 3  (you alone vs 3 bots)', teams: [0, 1, 1, 1], ctf: true },
  ctf3v1: { name: '3 v 1  (you + 2 bots vs 1 bot)', teams: [0, 0, 0, 1], ctf: true },
  ctf3v3: { name: '3 v 3', teams: [0, 0, 0, 1, 1, 1], ctf: true },
  ctf4v4: { name: '4 v 4', teams: [0, 0, 0, 0, 1, 1, 1, 1], ctf: true },
} as const;
export type TeamSetupId = keyof typeof TEAM_SETUPS;

/** Modes played by two teams with a base each (they use the two-team layouts). */
export function hasBases(mode: MatchMode): boolean {
  return mode === 'ctf' || mode === 'base';
}

/** The team setups offered for a mode (Capture the Flag and Base Defense have their own two-team layouts). */
export function teamSetupsFor(mode: MatchMode): TeamSetupId[] {
  return (Object.keys(TEAM_SETUPS) as TeamSetupId[]).filter((id) => TEAM_SETUPS[id].ctf === hasBases(mode));
}

/** The hangar a team uses (its pilots share it). */
export function hangarOfTeam(team: number): number {
  return team;
}

/** Hangars in use and whether each is a big one (a team of 3 or more: two of each mech). */
export function hangarsFor(teams: readonly number[]): { hangar: number; team: number; big: boolean }[] {
  const out: { hangar: number; team: number; big: boolean }[] = [];
  for (const team of new Set(teams)) out.push({ hangar: hangarOfTeam(team), team, big: teams.filter((t) => t === team).length >= BIG_HANGAR_PILOTS });
  return out.sort((a, b) => a.hangar - b.hangar);
}

/** Teams this big or bigger get a big hangar. */
export const BIG_HANGAR_PILOTS = 3;

/** Team bases (Capture the Flag flags, Base Defense cores): each at its team's hangar. */
export function flagBases(teams: readonly number[]): { team: number; slot: number }[] {
  return hangarsFor(teams).map((h) => ({ team: h.team, slot: h.hangar }));
}
