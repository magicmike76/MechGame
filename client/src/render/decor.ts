import { type GameMap, PropKind, Rng, Terrain, terrainAtPoint, tileCenter } from '@mech/shared';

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
}

const isWater = (t: number) => t === Terrain.ShallowWater || t === Terrain.DeepWater;

export function placeDecor(map: GameMap): DecorItem[] {
  const rng = new Rng(map.seed ^ 0x2545f491);
  const out: DecorItem[] = [];
  const ts = map.tileSize;
  const W = map.width * ts;
  const H = map.height * ts;
  const nearHangar = (x: number, y: number) =>
    map.spawns.some((s) => Math.hypot(x - tileCenter(s.tx, ts), y - tileCenter(s.ty, ts)) < 13 * ts);
  const nearTrunk = (x: number, y: number) => {
    let near = false;
    map.propIndex.forEachIn(x - 12, y - 12, x + 12, y + 12, (p) => {
      if (p.kind !== PropKind.Bush && Math.hypot(x - p.x, y - p.y) < p.radius + 8) near = true;
    });
    return near;
  };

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
      if (!shore || !rng.chance(0.4)) continue;
      const x = tileCenter(tx, ts) + rng.float(-7, 7);
      const y = tileCenter(ty, ts) + rng.float(-7, 7);
      if (terrainAtPoint(map, x, y) !== Terrain.ShallowWater) continue;
      out.push({ key: `reeds${rng.int(0, 3)}`, x, y, scale: rng.float(0.8, 1.25) });
    }
  }

  // Ferns and flowers on the jungle floor, a little more of them near trees.
  const area = (W * H) / (3200 * 3200);
  const tries = Math.round(1400 * area);
  for (let i = 0; i < tries; i++) {
    const x = rng.float(10, W - 10);
    const y = rng.float(10, H - 10);
    const t = terrainAtPoint(map, x, y);
    if (t !== Terrain.Grass && t !== Terrain.Mud) continue;
    if (nearHangar(x, y) || nearTrunk(x, y)) continue;
    if (rng.chance(0.75)) out.push({ key: `fern${rng.int(0, 3)}`, x, y, scale: rng.float(0.7, 1.3) });
    else out.push({ key: `flowers${rng.int(0, 3)}`, x, y, scale: rng.float(0.8, 1.2) });
  }
  return out;
}
