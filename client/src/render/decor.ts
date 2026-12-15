import { type GameMap, HANGAR_CLEAR_TILES, PropKind, Rng, Terrain, terrainAtPoint, tileCenter } from '@mech/shared';

/**
 * Purely visual plants (reeds, ferns, flowers) that stand upright and add depth.
 * They don't affect gameplay, so they live only in the browser. Placement is
 * deterministic from the map seed, so every player sees the same scenery.
 */
export interface DecorItem {
  key: string;
  x: number;
  y: number;
  scale: number;
  /** Lies flat on the ground or water (lily pads): drawn under everything standing. */
  flat?: boolean;
}

const isWater = (t: number) => t === Terrain.ShallowWater || t === Terrain.DeepWater;

export function placeDecor(map: GameMap): DecorItem[] {
  const rng = new Rng(map.seed ^ 0x2545f491);
  const out: DecorItem[] = [];
  const ts = map.tileSize;
  const W = map.width * ts;
  const H = map.height * ts;
  const nearHangar = (x: number, y: number) =>
    map.spawns.some((s) => Math.hypot(x - tileCenter(s.tx, ts), y - tileCenter(s.ty, ts)) < HANGAR_CLEAR_TILES * ts);
  const nearTrunk = (x: number, y: number) => {
    let near = false;
    map.propIndex.forEachIn(x - 12, y - 12, x + 12, y + 12, (p) => {
      if (p.kind !== PropKind.Bush && Math.hypot(x - p.x, y - p.y) < p.radius + 8) near = true;
    });
    return near;
  };

  const env = map.environment;
  const reedChance = env === 'swamp' ? 0.65 : env === 'desert' ? 0.5 : env === 'snow' ? 0 : env === 'city' ? 0.25 : 0.4;

  // Reeds along shorelines, in the shallows.
  for (let ty = 1; ty < map.height - 1; ty++) {
    for (let tx = 1; tx < map.width - 1; tx++) {
      const t = map.terrain[ty * map.width + tx];
      if (t !== Terrain.ShallowWater) continue;
      const shore =
        !isWater(map.terrain[ty * map.width + tx - 1]) ||
        !isWater(map.terrain[ty * map.width + tx + 1]) ||
        !isWater(map.terrain[(ty - 1) * map.width + tx]) ||
        !isWater(map.terrain[(ty + 1) * map.width + tx]);
      if (!shore || !rng.chance(reedChance)) continue;
      const x = tileCenter(tx, ts) + rng.float(-7, 7);
      const y = tileCenter(ty, ts) + rng.float(-7, 7);
      if (terrainAtPoint(map, x, y) !== Terrain.ShallowWater) continue;
      out.push({ key: `reeds${rng.int(0, 3)}`, x, y, scale: rng.float(0.8, 1.25) });
    }
  }

  const area = (W * H) / (3200 * 3200);

  // Lily pads floating in swamp water.
  if (env === 'swamp') {
    for (let i = 0; i < Math.round(700 * area); i++) {
      const x = rng.float(10, W - 10);
      const y = rng.float(10, H - 10);
      if (!isWater(terrainAtPoint(map, x, y))) continue;
      out.push({ key: `lily${rng.int(0, 3)}`, x, y, scale: rng.float(0.8, 1.3), flat: true });
    }
  }

  // Ground plants: ferns and flowers in the jungle, dry grass and agave in the desert,
  // ferns and mushrooms in the swamp. A little more of them near trees.
  const tries = Math.round((env === 'desert' ? 1000 : 1400) * area);
  for (let i = 0; i < tries; i++) {
    const x = rng.float(10, W - 10);
    const y = rng.float(10, H - 10);
    const t = terrainAtPoint(map, x, y);
    if (nearHangar(x, y) || nearTrunk(x, y)) continue;
    const v = rng.int(0, 3);
    const scale = rng.float(0.75, 1.25);
    if (env === 'city') {
      // Flowers in the parks, litter on the pavements, manhole covers in the roads.
      if (t === Terrain.Grass) {
        if (rng.chance(0.4)) out.push({ key: `flowers${v}`, x, y, scale });
      } else if (t === Terrain.Dirt) {
        if (rng.chance(0.3)) out.push({ key: `litter${v}`, x, y, scale, flat: true });
      } else if (t === Terrain.Rock && rng.chance(0.12)) out.push({ key: 'manhole', x, y, scale: 1, flat: true });
    } else if (env === 'snow') {
      if (t !== Terrain.Grass && t !== Terrain.Dirt && t !== Terrain.Sand) continue;
      if (rng.chance(0.55)) continue; // snowfields are mostly bare
      out.push({ key: t === Terrain.Dirt || rng.chance(0.4) ? `drygrass${v}` : `twigs${v}`, x, y, scale });
    } else if (env === 'desert') {
      if (t !== Terrain.Dirt && t !== Terrain.Sand && t !== Terrain.Grass) continue;
      if (t === Terrain.Sand && rng.chance(0.6)) continue; // dunes are mostly bare
      out.push({ key: rng.chance(0.78) ? `drygrass${v}` : `agave${v}`, x, y, scale });
    } else if (env === 'swamp') {
      if (t !== Terrain.Grass && t !== Terrain.Mud) continue;
      out.push({ key: rng.chance(0.7) ? `fern${v}` : `shroom${v}`, x, y, scale });
    } else {
      if (t !== Terrain.Grass && t !== Terrain.Mud) continue;
      out.push({ key: rng.chance(0.75) ? `fern${v}` : `flowers${v}`, x, y, scale });
    }
  }
  return out;
}
