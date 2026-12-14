import { BOT_DIFFICULTIES, type BotDifficulty, ENVIRONMENTS, type Environment, MATCH_MINUTES, type MatchMode, TEAM_SETUPS, type TeamSetupId } from '@mech/shared';

/** What the lobby sets up. Remembered in the browser between visits. */
export interface GameSettings {
  mode: MatchMode;
  environment: Environment | 'random';
  minutes: number;
  teams: TeamSetupId;
  difficulty: BotDifficulty;
}

export const DEFAULT_SETTINGS: GameSettings = { mode: 'deathmatch', environment: 'random', minutes: 10, teams: 'ffa', difficulty: 'easy' };

const KEY = 'mech-arena-settings';

export function loadSettings(): GameSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<GameSettings>;
    const s = { ...DEFAULT_SETTINGS, ...raw };
    // Ignore anything stale or invalid.
    if (s.mode !== 'deathmatch' && s.mode !== 'practice') s.mode = DEFAULT_SETTINGS.mode;
    if (s.environment !== 'random' && !ENVIRONMENTS.includes(s.environment)) s.environment = 'random';
    if (!(MATCH_MINUTES as readonly number[]).includes(s.minutes)) s.minutes = DEFAULT_SETTINGS.minutes;
    if (!(s.teams in TEAM_SETUPS)) s.teams = 'ffa';
    if (!BOT_DIFFICULTIES.includes(s.difficulty)) s.difficulty = 'easy';
    return s;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: GameSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // private browsing: fine, just not remembered
  }
}

export const ENV_NAMES: Record<Environment, string> = { jungle: 'Jungle', desert: 'Desert', swamp: 'Swamp' };
export const DIFFICULTY_NAMES: Record<BotDifficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
export const MODE_NAMES: Record<MatchMode, string> = { deathmatch: 'Deathmatch', practice: 'Practice (no timer)' };
export const TEAM_NAMES = ['Blue', 'Red', 'Yellow', 'Green'];
export { TEAM_COLORS } from './render/sprites.ts';

/** Picks the environment for a new map. */
export function resolveEnvironment(s: GameSettings): Environment {
  return s.environment === 'random' ? ENVIRONMENTS[Math.floor(Math.random() * ENVIRONMENTS.length)] : s.environment;
}

/** Name for the pilot in a slot: "You", or a bot named after its team ("Red Bot", or "Red Bot 2" if the team has two bots). */
export function pilotName(slot: number, teams: readonly number[]): string {
  if (slot === 0) return 'You';
  const team = teams[slot];
  const botsOnTeam = teams.map((t, i) => ({ t, i })).filter((x) => x.i !== 0 && x.t === team);
  const color = TEAM_NAMES[team % TEAM_NAMES.length];
  if (botsOnTeam.length <= 1) return `${color} Bot`;
  return `${color} Bot ${botsOnTeam.findIndex((x) => x.i === slot) + 1}`;
}
