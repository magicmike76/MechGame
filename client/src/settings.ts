import {
  type BotDifficulty,
  DEFAULT_SETTINGS,
  type Environment,
  type GameSettings,
  type MatchMode,
  TEAM_NAMES,
  type WildlifeLevel,
  resolveEnvironment as resolveSharedEnvironment,
  sanitizeSettings,
} from '@mech/shared';

export type { GameSettings } from '@mech/shared';
export { DEFAULT_SETTINGS, TEAM_NAMES, fitTeamsToMode } from '@mech/shared';

const KEY = 'mech-arena-settings';

export function loadSettings(): GameSettings {
  try {
    return sanitizeSettings(JSON.parse(localStorage.getItem(KEY) ?? '{}'));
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

export const ENV_NAMES: Record<Environment, string> = { jungle: 'Jungle', desert: 'Desert', swamp: 'Swamp', snow: 'Snow', city: 'City' };
export const DIFFICULTY_NAMES: Record<BotDifficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
export const WILDLIFE_NAMES: Record<WildlifeLevel, string> = { off: 'Off', few: 'A few dens', many: 'Lots of dens' };
export const MODE_NAMES: Record<MatchMode, string> = { deathmatch: 'Deathmatch', ctf: 'Capture the Flag', base: 'Base Defense', practice: 'Practice (no timer)' };

export { TEAM_COLORS } from './render/sprites.ts';

/** Picks the environment for a new map. */
export function resolveEnvironment(s: GameSettings): Environment {
  return resolveSharedEnvironment(s, Math.random());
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
