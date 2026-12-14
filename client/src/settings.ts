import {
  BOT_DIFFICULTIES,
  type BotDifficulty,
  CAPTURE_LIMITS,
  ENVIRONMENTS,
  type Environment,
  MATCH_MINUTES,
  MATCH_MODES,
  type MatchMode,
  TEAM_SETUPS,
  type TeamSetupId,
  WILDLIFE_LEVELS,
  type WildlifeLevel,
  hasBases,
  teamSetupsFor,
} from '@mech/shared';

/** What the lobby sets up. Remembered in the browser between visits. */
export interface GameSettings {
  mode: MatchMode;
  environment: Environment | 'random';
  minutes: number;
  teams: TeamSetupId;
  difficulty: BotDifficulty;
  /** Capture the Flag: captures to win. */
  captures: number;
  /** Tigers, scorpions or alligators (by environment): none, a few dens or many. */
  wildlife: WildlifeLevel;
}

export const DEFAULT_SETTINGS: GameSettings = { mode: 'deathmatch', environment: 'random', minutes: 10, teams: 'ffa', difficulty: 'easy', captures: 3, wildlife: 'few' };

const KEY = 'mech-arena-settings';

export function loadSettings(): GameSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<GameSettings>;
    const s = { ...DEFAULT_SETTINGS, ...raw };
    // Ignore anything stale or invalid.
    if (!MATCH_MODES.includes(s.mode)) s.mode = DEFAULT_SETTINGS.mode;
    if (s.environment !== 'random' && !ENVIRONMENTS.includes(s.environment)) s.environment = 'random';
    if (!(MATCH_MINUTES as readonly number[]).includes(s.minutes)) s.minutes = DEFAULT_SETTINGS.minutes;
    if (!(s.teams in TEAM_SETUPS)) s.teams = 'ffa';
    fitTeamsToMode(s);
    if (!(CAPTURE_LIMITS as readonly number[]).includes(s.captures)) s.captures = DEFAULT_SETTINGS.captures;
    if (!BOT_DIFFICULTIES.includes(s.difficulty)) s.difficulty = 'easy';
    if (!WILDLIFE_LEVELS.includes(s.wildlife)) s.wildlife = DEFAULT_SETTINGS.wildlife;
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
export const WILDLIFE_NAMES: Record<WildlifeLevel, string> = { off: 'Off', few: 'A few dens', many: 'Lots of dens' };
export const MODE_NAMES: Record<MatchMode, string> = { deathmatch: 'Deathmatch', ctf: 'Capture the Flag', base: 'Base Defense', practice: 'Practice (no timer)' };

/** Capture the Flag and Base Defense have their own two-team layouts: switch to a matching one when the mode changes. */
export function fitTeamsToMode(s: GameSettings): void {
  const allowed = teamSetupsFor(s.mode);
  if (allowed.includes(s.teams)) return;
  const twin = (hasBases(s.mode) ? `ctf${s.teams}` : s.teams.replace(/^ctf/, '')) as TeamSetupId;
  s.teams = allowed.includes(twin) ? twin : hasBases(s.mode) ? 'ctf2v2' : 'ffa';
}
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
