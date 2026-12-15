import { BIOMES, generateBiome } from './biomes.ts';
import { type Environment, type GameMap } from './types.ts';

export const ENVIRONMENTS: readonly Environment[] = ['jungle', 'desert', 'swamp', 'snow'];

/** Entry point for map creation. */
export function generateMap(environment: Environment, seed: number): GameMap {
  return generateBiome(BIOMES[environment] ?? BIOMES.jungle, seed);
}
