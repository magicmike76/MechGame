import { BIOMES, generateBiome } from './biomes.ts';
import { generateCity } from './city.ts';
import { type Environment, type GameMap } from './types.ts';

export const ENVIRONMENTS: readonly Environment[] = ['jungle', 'desert', 'swamp', 'snow', 'city'];

/** Entry point for map creation. */
export function generateMap(environment: Environment, seed: number): GameMap {
  if (environment === 'city') return generateCity(seed);
  return generateBiome(BIOMES[environment] ?? BIOMES.jungle, seed);
}
