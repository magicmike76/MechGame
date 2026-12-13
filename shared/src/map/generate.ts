import { generateJungle } from './jungle.ts';
import { type Environment, type GameMap } from './types.ts';

/** Entry point for map creation. Desert and swamp generators arrive in Phase 4. */
export function generateMap(environment: Environment, seed: number): GameMap {
  switch (environment) {
    case 'jungle':
      return generateJungle(seed);
    default:
      // Until the other generators exist, fall back to jungle.
      return generateJungle(seed);
  }
}
