import { Rng, Terrain, TERRAIN_COUNT } from '@mech/shared';

/**
 * Placeholder art painted in code with soft, layered brush strokes.
 * It gets replaced by real painted sprites in the polish phase. The tile indices stay the same,
 * so swapping the art doesn't change any game code.
 */
export const TILE = 16;
export const VARIANTS = 4;
const SLOT = TILE + 2; // each tile is extruded by 1px to avoid seams when zoomed
export const TILESET_COLUMNS = 8;
export const TILESET_ROWS = 6;

export const groundTileIndex = (terrain: number, variant: number) => terrain * VARIANTS + variant;
export const OBSTACLE_TILE_BASE = 32;
/** obstacle id 1 = tree, 2 = boulder, 3 = bush */
export const obstacleTileIndex = (obstacle: number, variant: number) =>
  OBSTACLE_TILE_BASE + (obstacle - 1) * VARIANTS + variant;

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

function paintTree(ctx: Ctx, variant: number) {
  const rng = new Rng(5000 + variant);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(9.5, 10, 7, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();
  const greens = ['#1f4d1c', '#2a6024', '#33702b', '#3f8233'];
  for (let layer = 0; layer < greens.length; layer++) {
    ctx.fillStyle = greens[layer];
    const count = 4 - Math.floor(layer / 2);
    for (let i = 0; i < count; i++) {
      const r = 4.5 - layer * 0.8 + rng.float(-0.5, 0.5);
      const cx = 8 - layer * 0.6 + rng.float(-2.5, 2.5);
      const cy = 8 - layer * 0.6 + rng.float(-2.5, 2.5);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = 'rgba(190,230,140,0.35)';
  ctx.beginPath();
  ctx.arc(6 + rng.float(-1, 1), 5.5 + rng.float(-1, 1), 1.8, 0, Math.PI * 2);
  ctx.fill();
}

function paintBoulder(ctx: Ctx, variant: number) {
  const rng = new Rng(6000 + variant);
  const points: [number, number][] = [];
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = rng.float(5.2, 7.2);
    points.push([8 + Math.cos(a) * r, 8 + Math.sin(a) * r]);
  }
  const path = (dx: number, dy: number) => {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x + dx, y + dy) : ctx.moveTo(x + dx, y + dy)));
    ctx.closePath();
  };
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  path(1.5, 1.5);
  ctx.fill();
  const g = ctx.createLinearGradient(2, 2, 14, 14);
  g.addColorStop(0, '#a6a49c');
  g.addColorStop(0.5, '#7d7b74');
  g.addColorStop(1, '#55534e');
  ctx.fillStyle = g;
  path(0, 0);
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,40,36,0.6)';
  ctx.stroke();
  ctx.strokeStyle = 'rgba(60,60,55,0.7)';
  ctx.beginPath();
  ctx.moveTo(rng.float(5, 8), rng.float(5, 8));
  ctx.lineTo(rng.float(8, 11), rng.float(9, 12));
  ctx.stroke();
}

function paintBush(ctx: Ctx, variant: number) {
  const rng = new Rng(7000 + variant);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(9, 9.5, 5.5, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  const greens = ['#3b6f2a', '#4c8535', '#5f9a40'];
  greens.forEach((c, layer) => {
    ctx.fillStyle = c;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(8 + rng.float(-3, 3) - layer * 0.4, 8 + rng.float(-3, 3) - layer * 0.4, 2.6 - layer * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/** Paints all ground and obstacle tiles into one extruded tileset canvas. */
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
  const painters = [paintTree, paintBoulder, paintBush];
  painters.forEach((paint, k) => {
    for (let v = 0; v < VARIANTS; v++) {
      ctx.clearRect(0, 0, TILE, TILE);
      paint(ctx, v);
      place(obstacleTileIndex(k + 1, v));
    }
  });
  return canvas;
}

export const TEAM_COLORS = ['#3d8bfd', '#e5484d', '#f5a524', '#30a46c'];

/** Top-down pilot: shadow, shoulders in team colour, helmet, and a sidearm pointing right (+x). */
export function paintPilot(teamColor: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 28;
  c.height = 28;
  const ctx = c.getContext('2d')!;
  const cx = 12;
  const cy = 14;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(cx + 1.5, cy + 1.5, 6, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  // arm + gun
  ctx.fillStyle = '#c9a27e';
  ctx.fillRect(cx + 2, cy + 1, 5, 2.2);
  ctx.fillStyle = '#2a2a2a';
  ctx.fillRect(cx + 6, cy + 0.6, 8, 2.6);
  ctx.fillStyle = '#555';
  ctx.fillRect(cx + 6, cy + 0.6, 8, 0.9);
  // shoulders / body
  const body = ctx.createLinearGradient(cx - 5, cy - 6, cx + 5, cy + 6);
  body.addColorStop(0, shade(teamColor, 1.25));
  body.addColorStop(1, shade(teamColor, 0.7));
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 4.5, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // helmet
  const helmet = ctx.createRadialGradient(cx - 1, cy - 1, 0.5, cx, cy, 3.6);
  helmet.addColorStop(0, '#e8e2d0');
  helmet.addColorStop(1, '#7d776a');
  ctx.fillStyle = helmet;
  ctx.beginPath();
  ctx.arc(cx + 0.5, cy, 3.3, 0, Math.PI * 2);
  ctx.fill();
  // visor
  ctx.fillStyle = '#1d3a4f';
  ctx.fillRect(cx + 2.2, cy - 1.6, 1.4, 3.2);
  return c;
}

export function paintTarget(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 20;
  c.height = 20;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.arc(11.5, 11.5, 7.5, 0, Math.PI * 2);
  ctx.fill();
  const rings = ['#7a4e2a', '#e8e0cc', '#c0392b', '#e8e0cc', '#c0392b'];
  rings.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(10, 10, 7.5 - i * 1.6, 0, Math.PI * 2);
    ctx.fill();
  });
  return c;
}

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}
