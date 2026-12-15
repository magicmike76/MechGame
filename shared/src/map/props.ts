import type { PropKindId } from './types.ts';
import { PropKind } from './types.ts';

/**
 * Size rules for props. "scale" is the visual size multiplier; everything else derives from it,
 * so the art, collision and depth effects stay consistent.
 *
 * Scale reference: 1 px ≈ 0.5 ft. A 6 ft pilot is ~12 px tall.
 */
export const PROP_SHAPES: Record<
  PropKindId,
  { spread: number; height: number; radius: (scale: number) => number; hp: (scale: number) => number }
> = {
  // Tree at scale 1: canopy 40 px wide (20 ft), 52 px tall (26 ft). Only the trunk blocks.
  // Trees can be shot down: a small tree takes 2 pistol hits, a big one about 8.
  [PropKind.Tree]: { spread: 20, height: 52, radius: (s) => 2.2 + 2.6 * s, hp: (s) => Math.round(120 * Math.pow(s, 1.5)) },
  // Rock at scale 1: 32 px wide (16 ft). Tiny pebbles (scale < 0.35) don't block.
  // Rocks can never be destroyed.
  [PropKind.Rock]: { spread: 16, height: 18, radius: (s) => (s < 0.35 ? 0 : 13.5 * s), hp: () => 0 },
  // Bushes slow pilots down but never block.
  [PropKind.Bush]: { spread: 8, height: 10, radius: () => 0, hp: () => 0 },
  // Buildings and cars get their box, height and health from the city generator; these are defaults.
  [PropKind.Building]: { spread: 64, height: 84, radius: (s) => 64 * s, hp: (s) => Math.round(1800 * s) },
  [PropKind.Car]: { spread: 14, height: 14, radius: () => 14, hp: () => 90 },
};

export const VARIANTS_PER_PROP = 4;
