import { BIOMES, generateBiome } from './biomes.ts';
import { generateCity } from './city.ts';
import { type Environment, type GameMap } from './types.ts';

/** Every environment the generator can build, including ones not offered yet. */
export const ALL_ENVIRONMENTS: readonly Environment[] = ['jungle', 'desert', 'swamp', 'snow', 'city'];
/** The environments players can pick (and that random picks from). The city is held back until it plays well. */
export const ENVIRONMENTS: readonly Environment[] = ['jungle', 'desert', 'swamp', 'snow'];

/** Entry point for map creation. */
export function generateMap(environment: Environment, seed: number): GameMap {
  if (environment === 'city') return generateCity(seed);
  return generateBiome(BIOMES[environment] ?? BIOMES.jungle, seed);
}
