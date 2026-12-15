import { BotBrain } from '../ai/bot.ts';
import { generateMap } from '../map/generate.ts';
import type { Environment, GameMap } from '../map/types.ts';
import { World } from '../sim/world.ts';
import { Match, TEAM_SETUPS, flagBases, hangarOfTeam, hangarsFor } from './match.ts';
import type { GameSettings } from './settings.ts';

/** Who plays in a slot: a person (by name) or a bot. */
export interface SlotPlayer {
  name: string;
  bot: boolean;
}

export interface MatchSetup {
  map: GameMap;
  world: World;
  match: Match;
  /** One per bot slot (index = slot); null for people. */
  brains: (BotBrain | null)[];
}

/**
 * Builds a match: the map, a pilot per slot (in slot order, so ids are the same everywhere),
 * hangars, bases or flags, pods, crates and wildlife. The multiplayer server and every browser
 * in the room build exactly the same world from the same settings, environment, seed and slots.
 */
export function createMatch(settings: GameSettings, environment: Environment, seed: number, players: readonly SlotPlayer[]): MatchSetup {
  const teams = TEAM_SETUPS[settings.teams].teams;
  const map = generateMap(environment, seed);
  const world = new World(map);
  const slots = Math.min(teams.length, players.length);
  const used = teams.slice(0, slots);
  // One hangar per team, shared by its pilots; a team of 3 or 4 gets a big one.
  const hangars = hangarsFor(used);
  for (const h of hangars) if (h.big) world.setBigHangar(h.hangar);
  const brains: (BotBrain | null)[] = [];
  for (let slot = 0; slot < slots; slot++) {
    const pilot = world.addPilot(slot, players[slot].name, { bot: players[slot].bot, team: teams[slot], hangar: hangarOfTeam(teams[slot]) });
    brains.push(players[slot].bot ? new BotBrain(pilot.id, seed * 31 + slot, settings.difficulty) : null);
  }
  const match = new Match(world, { mode: settings.mode, minutes: settings.minutes, captureLimit: settings.captures });
  for (const h of hangars) world.addHangarRoster(h.hangar);
  if (settings.mode === 'base') world.addBases(flagBases(used));
  if (settings.mode === 'ctf') world.addFlags(flagBases(used));
  if (settings.mode === 'ctf' || settings.mode === 'base') {
    // Roles: on a team with people the first bot guards (people are expected to attack); on an
    // all-bot team the second one does. In Base Defense guards and attackers then alternate; in
    // Capture the Flag one guard is enough and everyone else goes for the flag.
    const count = new Map<number, number>();
    for (let slot = 0; slot < slots; slot++) {
      const brain = brains[slot];
      if (!brain) continue;
      const team = teams[slot];
      const n = count.get(team) ?? 0;
      count.set(team, n + 1);
      const firstDefends = players.some((p, i) => i < slots && !p.bot && teams[i] === team);
      const guard = firstDefends ? 0 : 1;
      brain.ctfRole = (settings.mode === 'base' ? n % 2 === guard : n === guard) ? 'defend' : 'attack';
      // Alternate flanks, and send the two teams' first attackers round opposite sides.
      brain.lane = (n + team) % 2;
    }
  }
  if (settings.mode === 'practice') world.addTrainingTargets(0, 6);
  world.addHealthPods();
  world.addPickups();
  world.addWildlife(settings.wildlife);
  return { map, world, match, brains };
}
