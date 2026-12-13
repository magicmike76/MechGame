import { type GameMap, type Prop, PROP_SHAPES, PropIndex, type PropKindId } from '../src/index.ts';

export function emptyMap(w = 20, h = 20, seed = 0): GameMap {
  return {
    seed,
    environment: 'jungle',
    width: w,
    height: h,
    tileSize: 16,
    terrain: new Uint8Array(w * h),
    variant: new Uint8Array(w * h),
    elevation: new Float32Array(w * h),
    warp: { cell: 8, cols: 2, rows: 2, dx: new Float32Array(4), dy: new Float32Array(4) },
    props: [],
    propIndex: new PropIndex(w * 16, h * 16),
    spawns: [{ tx: 2, ty: 2 }],
  };
}

let nextId = 1000;
export function addProp(map: GameMap, kind: PropKindId, x: number, y: number, scale = 1): Prop {
  const shape = PROP_SHAPES[kind];
  const prop: Prop = {
    id: nextId++,
    kind,
    x,
    y,
    scale,
    radius: shape.radius(scale),
    spread: shape.spread * scale,
    height: shape.height * scale,
    maxHp: shape.hp(scale),
    variant: 0,
  };
  map.props.push(prop);
  map.propIndex.add(prop);
  return prop;
}
