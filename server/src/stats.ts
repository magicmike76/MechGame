import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { LeaderboardRow } from '../../shared/src/index.ts';

/**
 * Saved stats per nickname (only for players who tick "save my stats"). Nicknames aren't accounts:
 * anyone can type any name. Kept in a small JSON file.
 */
export class StatsStore {
  private readonly file: string;
  private rows = new Map<string, LeaderboardRow>();

  constructor(file: string) {
    this.file = file;
    try {
      const data = JSON.parse(readFileSync(file, 'utf8')) as LeaderboardRow[];
      for (const r of data) if (r && typeof r.name === 'string') this.rows.set(r.name.toLowerCase(), r);
    } catch {
      // No file yet (or unreadable): start empty.
    }
  }

  /** Adds one match to a nickname's totals. */
  record(name: string, result: Omit<LeaderboardRow, 'name' | 'matches'>): void {
    const key = name.toLowerCase();
    const row = this.rows.get(key) ?? { name, matches: 0, wins: 0, kills: 0, deaths: 0, mechsDestroyed: 0, captures: 0, hangarsDestroyed: 0, score: 0 };
    row.name = name;
    row.matches++;
    row.wins += result.wins;
    row.kills += result.kills;
    row.deaths += result.deaths;
    row.mechsDestroyed += result.mechsDestroyed;
    row.captures += result.captures;
    row.hangarsDestroyed += result.hangarsDestroyed;
    row.score += result.score;
    this.rows.set(key, row);
    this.save();
  }

  /** Best first: most wins, then most kills, then fewest deaths. */
  top(n = 10): LeaderboardRow[] {
    return [...this.rows.values()].sort((a, b) => b.wins - a.wins || b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name)).slice(0, n);
  }

  private save(): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify([...this.rows.values()], null, 1));
      renameSync(tmp, this.file);
    } catch (err) {
      console.error('Could not save stats:', err);
    }
  }
}
