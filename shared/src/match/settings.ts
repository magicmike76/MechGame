import { BOT_DIFFICULTIES, type BotDifficulty } from '../ai/bot.ts';
import { ENVIRONMENTS } from '../map/generate.ts';
import type { Environment } from '../map/types.ts';
import { WILDLIFE_LEVELS, type WildlifeLevel } from '../wildlife/defs.ts';
import { CAPTURE_LIMITS, MATCH_MINUTES, MATCH_MODES, type MatchMode, TEAM_SETUPS, type TeamSetupId, hasBases, teamSetupsFor } from './match.ts';

/** What the lobby sets up (single player and online rooms alike). */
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

/** Fills in and corrects settings from an untrusted source (saved in the browser, or sent to the server). */
export function sanitizeSettings(raw: unknown): GameSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof GameSettings, unknown>>;
  const s = { ...DEFAULT_SETTINGS } as GameSettings;
  if (MATCH_MODES.includes(r.mode as MatchMode)) s.mode = r.mode as MatchMode;
  if (r.environment === 'random' || ENVIRONMENTS.includes(r.environment as Environment)) s.environment = r.environment as Environment | 'random';
  if ((MATCH_MINUTES as readonly unknown[]).includes(r.minutes)) s.minutes = r.minutes as number;
  if (typeof r.teams === 'string' && r.teams in TEAM_SETUPS) s.teams = r.teams as TeamSetupId;
  if ((CAPTURE_LIMITS as readonly unknown[]).includes(r.captures)) s.captures = r.captures as number;
  if (BOT_DIFFICULTIES.includes(r.difficulty as BotDifficulty)) s.difficulty = r.difficulty as BotDifficulty;
  if (WILDLIFE_LEVELS.includes(r.wildlife as WildlifeLevel)) s.wildlife = r.wildlife as WildlifeLevel;
  fitTeamsToMode(s);
  return s;
}

/** Capture the Flag and Base Defense have their own two-team layouts: switch to a matching one when the mode changes. */
export function fitTeamsToMode(s: GameSettings): void {
  const allowed = teamSetupsFor(s.mode);
  if (allowed.includes(s.teams)) return;
  const twin = (hasBases(s.mode) ? `ctf${s.teams}` : s.teams.replace(/^ctf/, '')) as TeamSetupId;
  s.teams = allowed.includes(twin) ? twin : hasBases(s.mode) ? 'ctf2v2' : 'ffa';
}

/** Picks the environment for a new map (`random` is a number in [0, 1)). */
export function resolveEnvironment(s: GameSettings, random: number): Environment {
  return s.environment === 'random' ? ENVIRONMENTS[Math.floor(random * ENVIRONMENTS.length)] : s.environment;
}

export const TEAM_NAMES = ['Blue', 'Red', 'Yellow', 'Green'];

/** Name for a bot in a slot, after its team ("Red Bot", or "Red Bot 2" when the team has two). `bots` marks which slots are bots. */
export function botName(slot: number, teams: readonly number[], bots: readonly boolean[]): string {
  const team = teams[slot];
  const onTeam = teams.map((_, i) => i).filter((i) => bots[i] && teams[i] === team);
  const color = TEAM_NAMES[team % TEAM_NAMES.length];
  if (onTeam.length <= 1) return `${color} Bot`;
  return `${color} Bot ${onTeam.indexOf(slot) + 1}`;
}
