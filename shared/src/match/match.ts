import type { World } from '../sim/world.ts';

/**
 * Match rules on top of the simulation: phases, the clock, scores and the winner.
 *
 * Deathmatch: destroy a mech with a pilot inside for 100 points, kill a pilot for 25. A team's
 * score is the sum of its members'. When the clock runs out, the highest score wins; a tie goes to
 * sudden death (the next point scored wins). The player can also end the match at any time.
 * Practice: no clock and no winner, just play.
 */
export type MatchMode = 'deathmatch' | 'practice';
export type MatchPhase = 'countdown' | 'playing' | 'suddenDeath' | 'over';

export const SCORE = { mechDestroyed: 100, pilotKilled: 25 } as const;
export const MATCH_MINUTES = [5, 10, 15, 20] as const;
export const COUNTDOWN_SECONDS = 3;

export interface MatchOptions {
  mode: MatchMode;
  /** Length of a deathmatch in minutes. */
  minutes: number;
  /** Seconds of "3, 2, 1" before play starts (0 to skip). */
  countdown?: number;
}

export interface TeamStanding {
  team: number;
  score: number;
  /** Pilot ids, best score first. */
  pilots: number[];
}

export type MatchEvent = { type: 'phase'; phase: MatchPhase } | { type: 'scored'; pilotId: number; points: number };

export class Match {
  readonly mode: MatchMode;
  readonly duration: number;
  phase: MatchPhase;
  /** Seconds left in the countdown, then on the clock. */
  countdownLeft: number;
  timeLeft: number;
  /** Why it ended: the clock, sudden death, or the player stopped it. */
  endReason: 'time' | 'suddenDeath' | 'ended' | null = null;
  private readonly world: World;
  private readonly events: MatchEvent[] = [];
  private lastScores = new Map<number, number>();

  constructor(world: World, options: MatchOptions) {
    this.world = world;
    this.mode = options.mode;
    this.duration = options.minutes * 60;
    this.timeLeft = this.duration;
    this.countdownLeft = options.countdown ?? COUNTDOWN_SECONDS;
    this.phase = this.countdownLeft > 0 ? 'countdown' : 'playing';
  }

  /** Should the world be simulated (and inputs accepted) right now? */
  get running(): boolean {
    return this.phase === 'playing' || this.phase === 'suddenDeath';
  }

  get timed(): boolean {
    return this.mode === 'deathmatch';
  }

  update(dt: number): void {
    if (this.phase === 'countdown') {
      this.countdownLeft -= dt;
      if (this.countdownLeft <= 0) this.setPhase('playing');
      return;
    }
    if (!this.running) return;
    this.noteScores();
    if (!this.timed) return;
    if (this.phase === 'playing') {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (this.timeLeft > 0) return;
      if (this.leaders().length === 1) this.finish('time');
      else this.setPhase('suddenDeath');
    } else if (this.leaders().length === 1) {
      this.finish('suddenDeath');
    }
  }

  /** The player ends the match now (results are shown as they stand). */
  end(): void {
    if (this.phase !== 'over') this.finish('ended');
  }

  scoreOf(pilotId: number): number {
    const s = this.world.statsFor(pilotId);
    return s.mechsDestroyed * SCORE.mechDestroyed + s.kills * SCORE.pilotKilled;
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
    if (this.phase !== 'over' || !this.timed) return null;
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

  private finish(reason: 'time' | 'suddenDeath' | 'ended'): void {
    this.endReason = reason;
    this.setPhase('over');
  }

  private setPhase(phase: MatchPhase): void {
    this.phase = phase;
    this.events.push({ type: 'phase', phase });
  }
}

/** Team layouts for the 4 slots (slot 0 is the human). Each entry is the team of each slot. */
export const TEAM_SETUPS = {
  ffa: { name: 'Free-for-all', teams: [0, 1, 2, 3] },
  '2v2': { name: '2 v 2  (you + a bot vs 2 bots)', teams: [0, 0, 1, 1] },
  '1v3': { name: '1 v 3  (you alone vs 3 bots)', teams: [0, 1, 1, 1] },
  '3v1': { name: '3 v 1  (you + 2 bots vs 1 bot)', teams: [0, 0, 0, 1] },
  '2v1v1': { name: '2 v 1 v 1  (you + a bot vs 2 lone bots)', teams: [0, 0, 1, 2] },
} as const;
export type TeamSetupId = keyof typeof TEAM_SETUPS;
