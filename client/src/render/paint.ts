import { Rng, Terrain, TERRAIN_COUNT } from '@mech/shared';

/**
 * Ground tiles, painted in code with soft, layered brush strokes.
 * It gets replaced by real painted sprites in the polish phase. The tile indices stay the same,
 * so swapping the art doesn't change any game code.
 */
export const TILE = 16;
export const VARIANTS = 4;
const SLOT = TILE + 2; // each tile is extruded by 1px to avoid seams when zoomed
export const TILESET_COLUMNS = 8;
export const TILESET_ROWS = 4;

export const groundTileIndex = (terrain: number, variant: number) => terrain * VARIANTS + variant;

type Ctx = CanvasRenderingContext2D;

const GROUND_PALETTE: Record<number, { base: string; shades: string[] }> = {
  [Terrain.Grass]: { base: '#3f6b2a', shades: ['#4c7d31', '#355d24', '#5a8a3a', '#2f5420'] },
  [Terrain.Dirt]: { base: '#6b5434', shades: ['#7a6140', '#5c472b', '#836b47', '#4f3d25'] },
  [Terrain.ShallowWater]: { base: '#3c7f86', shades: ['#4a909a', '#356f76', '#5aa3a8', '#2f666d'] },
  [Terrain.DeepWater]: { base: '#1f4a6b', shades: ['#245578', '#1a3f5d', '#2c6188', '#173852'] },
  [Terrain.Mud]: { base: '#4a3a26', shades: ['#56442d', '#3e301f', '#5f4d35', '#352919'] },
  [Terrain.Sand]: { base: '#c9ad72', shades: ['#d4ba80', '#bb9f64', '#e0c78d', '#ad915a'] },
  [Terrain.Rock]: { base: '#6e6f6b', shades: ['#7a7b77', '#636460', '#858680', '#5a5b57'] },
};

function blot(ctx: Ctx, rng: Rng, color: string, count: number, minR: number, maxR: number, alpha: number) {
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = alpha * rng.float(0.5, 1);
    ctx.beginPath();
    ctx.ellipse(rng.float(-2, TILE + 2), rng.float(-2, TILE + 2), rng.float(minR, maxR), rng.float(minR, maxR), rng.float(0, Math.PI), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function paintGround(ctx: Ctx, terrain: number, variant: number) {
  const rng = new Rng(1000 + terrain * 31 + variant * 7);
  const pal = GROUND_PALETTE[terrain];
  ctx.fillStyle = pal.base;
  ctx.fillRect(0, 0, TILE, TILE);
  for (const shade of pal.shades) blot(ctx, rng, shade, 5, 1.5, 4.5, 0.45);
  if (terrain === Terrain.Grass) {
    ctx.strokeStyle = '#6f9e48';
    for (let i = 0; i < 6; i++) {
      const x = rng.float(1, 15);
      const y = rng.float(3, 15);
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + rng.float(-1, 1), y - rng.float(1.5, 3));
      ctx.stroke();
    }
  } else if (terrain === Terrain.ShallowWater || terrain === Terrain.DeepWater) {
    ctx.strokeStyle = terrain === Terrain.DeepWater ? '#3d77a0' : '#7cc0c2';
    for (let i = 0; i < 2; i++) {
      const y = rng.float(3, 13);
      const x = rng.float(0, 8);
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 3, y - 1.5, x + 6, y);
      ctx.stroke();
    }
  } else if (terrain === Terrain.Mud) {
    blot(ctx, rng, '#6c5a40', 2, 1, 2, 0.6); // wet sheen
  } else if (terrain === Terrain.Rock) {
    ctx.strokeStyle = '#4f504c';
    ctx.globalAlpha = 0.5;
    ctx.strokeRect(0.5, 0.5, TILE - 1, TILE - 1);
  }
  ctx.globalAlpha = 1;
}

/** Paints all ground tiles into one extruded tileset canvas. */
export function paintTileset(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TILESET_COLUMNS * SLOT;
  canvas.height = TILESET_ROWS * SLOT;
  const out = canvas.getContext('2d')!;
  const tile = document.createElement('canvas');
  tile.width = TILE;
  tile.height = TILE;
  const ctx = tile.getContext('2d')!;

  const place = (index: number) => {
    const sx = (index % TILESET_COLUMNS) * SLOT + 1;
    const sy = Math.floor(index / TILESET_COLUMNS) * SLOT + 1;
    out.drawImage(tile, sx, sy);
    // extrude edges by 1px
    out.drawImage(tile, 0, 0, TILE, 1, sx, sy - 1, TILE, 1);
    out.drawImage(tile, 0, TILE - 1, TILE, 1, sx, sy + TILE, TILE, 1);
    out.drawImage(tile, 0, 0, 1, TILE, sx - 1, sy, 1, TILE);
    out.drawImage(tile, TILE - 1, 0, 1, TILE, sx + TILE, sy, 1, TILE);
  };

  for (let t = 0; t < TERRAIN_COUNT; t++) {
    for (let v = 0; v < VARIANTS; v++) {
      ctx.clearRect(0, 0, TILE, TILE);
      paintGround(ctx, t, v);
      place(groundTileIndex(t, v));
    }
  }
  return canvas;
}

export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}
