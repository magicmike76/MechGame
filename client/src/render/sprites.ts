import { Rng } from '@mech/shared';

/**
 * Upright placeholder art for the three-quarter view, painted in code.
 * Every sprite records where its ground contact point ("base") is, so it can be placed at
 * its map position and depth-sorted. Real painted art replaces these in the polish phase.
 */
export interface SpriteArt {
  canvas: HTMLCanvasElement;
  /** Ground contact point inside the canvas, as a fraction (for setOrigin). */
  originX: number;
  originY: number;
}

type Ctx = CanvasRenderingContext2D;

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

export function groundShadow(ctx: Ctx, x: number, y: number, rx: number, ry: number, alpha = 0.32) {
  ctx.fillStyle = `rgba(10,20,8,${alpha})`;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

const LEAF_PALETTES = [
  ['#173f17', '#22551f', '#2f6c29', '#3f8434', '#6aa84f'], // deep jungle green
  ['#2a3f12', '#3a5418', '#4d6b20', '#62842b', '#93b04c'], // olive
  ['#123c2c', '#1b4f39', '#256449', '#33795a', '#5fa184'], // blue-green
];

/** Broadleaf jungle tree, standard size: canopy ~36 px wide, ~56 px tall. Base at the trunk foot. */
export function paintTree(variant: number): SpriteArt {
  if (variant === 3) return paintPalm();
  const W = 60;
  const H = 80;
  const bx = 30;
  const by = 74;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(5100 + variant * 17);
  const pal = LEAF_PALETTES[variant % LEAF_PALETTES.length];

  // Canopy shadow on the ground, falling toward the lower right.
  groundShadow(ctx, bx + 7, by - 1, 21, 7, 0.3);

  // Trunk with a slight flare at the base and a few roots.
  const trunk = ctx.createLinearGradient(bx - 4, 0, bx + 4, 0);
  trunk.addColorStop(0, '#3b2a1a');
  trunk.addColorStop(0.45, '#6e5134');
  trunk.addColorStop(1, '#2e2014');
  ctx.fillStyle = trunk;
  ctx.beginPath();
  ctx.moveTo(bx - 5, by);
  ctx.quadraticCurveTo(bx - 2.5, by - 8, bx - 2.6, by - 28);
  ctx.lineTo(bx + 2.6, by - 28);
  ctx.quadraticCurveTo(bx + 2.5, by - 8, bx + 5, by);
  ctx.closePath();
  ctx.fill();

  // Canopy: dark underside first, then lighter clumps toward the top-left (sunlight).
  const cx = bx;
  const cy = by - 38;
  ctx.fillStyle = pal[0];
  ctx.beginPath();
  ctx.ellipse(cx + 1, cy + 5, 21, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  for (let layer = 1; layer < pal.length; layer++) {
    ctx.fillStyle = pal[layer];
    const count = layer === pal.length - 1 ? 3 : 7;
    for (let i = 0; i < count; i++) {
      const spread = 17 - layer * 2.6;
      const a = rng.float(0, Math.PI * 2);
      const d = rng.float(0, spread);
      const x = cx + Math.cos(a) * d - layer * 1.3;
      const y = cy + Math.sin(a) * d * 0.75 - layer * 1.8;
      const r = (layer === pal.length - 1 ? 2.2 : 8.5 - layer * 1.3) * rng.float(0.8, 1.15);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Leaf texture speckles.
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = rng.chance(0.5) ? 'rgba(0,0,0,0.18)' : 'rgba(210,240,160,0.16)';
    const a = rng.float(0, Math.PI * 2);
    const d = rng.float(0, 16);
    ctx.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.75, 1.3, 1.3);
  }
  return { canvas: c, originX: bx / W, originY: by / H };
}

export function paintPalm(): SpriteArt {
  const W = 60;
  const H = 84;
  const bx = 30;
  const by = 78;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(5900);
  groundShadow(ctx, bx + 8, by - 1, 17, 5.5, 0.28);
  // Curved, ringed trunk.
  const topX = bx + 5;
  const topY = by - 50;
  ctx.strokeStyle = '#6b5236';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.quadraticCurveTo(bx - 3, by - 28, topX, topY);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(40,28,16,0.6)';
  ctx.lineWidth = 1;
  for (let t = 0.1; t < 1; t += 0.12) {
    const x = (1 - t) * (1 - t) * bx + 2 * (1 - t) * t * (bx - 3) + t * t * topX;
    const y = (1 - t) * (1 - t) * by + 2 * (1 - t) * t * (by - 28) + t * t * topY;
    ctx.beginPath();
    ctx.moveTo(x - 2, y);
    ctx.lineTo(x + 2, y);
    ctx.stroke();
  }
  // Fronds radiating from the crown.
  const fronds = 9;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rng.float(-0.2, 0.2);
    const len = rng.float(15, 21);
    const ex = topX + Math.cos(a) * len;
    const ey = topY + Math.sin(a) * len * 0.6 + 4;
    const mx = topX + Math.cos(a) * len * 0.5;
    const my = topY + Math.sin(a) * len * 0.3 - 5;
    ctx.strokeStyle = f % 2 ? '#3f7d2f' : '#2f6424';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(160,210,110,0.5)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  ctx.fillStyle = '#4a3a22';
  ctx.beginPath();
  ctx.arc(topX, topY, 2.5, 0, Math.PI * 2);
  ctx.fill();
  return { canvas: c, originX: bx / W, originY: by / H };
}

/** Rock, standard size: ~32 px wide, ~20 px tall. Lit from the top-left; some have moss. */
export interface RockStyle {
  /** Light, mid and dark tone per variant. */
  tones: string[][];
  /** Which variants get moss on top: 'even', 'all' or 'none'. */
  moss: 'even' | 'all' | 'none';
  mossColors?: [string, string];
  /** Horizontal rock layers (sandstone). */
  strata?: boolean;
}

const JUNGLE_ROCK: RockStyle = {
  tones: [
    ['#b3b0a6', '#86837a', '#57544e'],
    ['#a8a196', '#7d7568', '#514a40'],
    ['#9ea3a0', '#737977', '#4a4f4d'],
    ['#b0a99a', '#857d6d', '#585143'],
  ],
  moss: 'even',
};

export function paintRock(variant: number, style: RockStyle = JUNGLE_ROCK): SpriteArt {
  const W = 44;
  const H = 40;
  const bx = 22;
  const by = 30;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(6100 + variant * 13);
  groundShadow(ctx, bx + 4, by + 2, 18, 6, 0.38);

  // Irregular outline: wide footprint, rounded top.
  const pts: [number, number][] = [];
  const n = 11;
  for (let i = 0; i < n; i++) {
    const a = Math.PI + (i / (n - 1)) * Math.PI; // left -> top -> right
    const rx = 16 * rng.float(0.85, 1.05);
    const ry = 20 * rng.float(0.75, 1.05);
    pts.push([bx + Math.cos(a) * rx, by - 2 + Math.sin(a) * ry]);
  }
  pts.push([bx + 15, by + 3], [bx + 5, by + 6], [bx - 7, by + 5.5], [bx - 15, by + 3]);
  const path = () => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  };
  const body = ctx.createLinearGradient(bx - 12, by - 20, bx + 10, by + 6);
  const tones = style.tones[variant % style.tones.length];
  body.addColorStop(0, tones[0]);
  body.addColorStop(0.55, tones[1]);
  body.addColorStop(1, tones[2]);
  ctx.fillStyle = body;
  path();
  ctx.fill();
  ctx.strokeStyle = 'rgba(30,28,24,0.55)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // Top face highlight and facet lines.
  ctx.save();
  path();
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,240,0.16)';
  ctx.beginPath();
  ctx.ellipse(bx - 4, by - 15, 10, 5, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(bx - 20, by - 1, 40, 10); // shaded front face
  ctx.strokeStyle = 'rgba(40,38,34,0.55)';
  for (let k = 0; k < 2; k++) {
    ctx.beginPath();
    const x = bx + rng.float(-8, 8);
    ctx.moveTo(x, by - rng.float(12, 18));
    ctx.lineTo(x + rng.float(-4, 4), by - rng.float(4, 8));
    ctx.lineTo(x + rng.float(-3, 3), by + 2);
    ctx.stroke();
  }
  if (style.strata) {
    // Sandstone layers.
    for (let k = 0; k < 4; k++) {
      const y = by - 17 + k * 5 + rng.float(-1, 1);
      ctx.strokeStyle = k % 2 ? 'rgba(90,40,20,0.35)' : 'rgba(255,230,190,0.25)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(bx - 20, y);
      ctx.quadraticCurveTo(bx, y + rng.float(-2, 2), bx + 20, y + rng.float(-1, 1));
      ctx.stroke();
    }
  }
  if (style.moss === 'all' || (style.moss === 'even' && variant % 2 === 0)) {
    const [m1, m2] = style.mossColors ?? ['rgba(76,120,46,0.8)', 'rgba(110,150,60,0.7)'];
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = rng.chance(0.5) ? m1 : m2;
      ctx.beginPath();
      ctx.arc(bx + rng.float(-11, 9), by - 16 + rng.float(-3, 4), rng.float(1, 2.4), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  return { canvas: c, originX: bx / W, originY: by / H };
}

/** Bush, standard size: ~16 px wide, ~12 px tall. */
const JUNGLE_BUSH = [
  ['#2c5a22', '#3d732d', '#548f3b', '#7bb259'],
  ['#3a5520', '#4d6d29', '#668a35', '#91ad55'],
  ['#24513a', '#306a4a', '#43855e', '#6eae84'],
  ['#335a1f', '#467a2a', '#5c9638', '#86bd5a'],
];

export function paintBush(variant: number, palettes: string[][] = JUNGLE_BUSH, flowers = true): SpriteArt {
  const W = 26;
  const H = 22;
  const bx = 13;
  const by = 17;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(7100 + variant * 7);
  groundShadow(ctx, bx + 2, by, 9, 3.2, 0.3);
  const pal = palettes[variant % palettes.length];
  pal.forEach((col, layer) => {
    ctx.fillStyle = col;
    const count = layer === 3 ? 3 : 6;
    for (let i = 0; i < count; i++) {
      const x = bx + rng.float(-6, 6) - layer * 0.6;
      const y = by - 5 + rng.float(-3, 3) - layer * 1.3;
      ctx.beginPath();
      ctx.arc(x, y, (layer === 3 ? 1.4 : 4 - layer * 0.7) * rng.float(0.8, 1.2), 0, Math.PI * 2);
      ctx.fill();
    }
  });
  if (flowers && variant === 1) {
    // a few flowers
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = rng.chance(0.5) ? '#e8c547' : '#e86a8a';
      ctx.fillRect(bx + rng.float(-6, 5), by - rng.float(5, 11), 1.5, 1.5);
    }
  }
  return { canvas: c, originX: bx / W, originY: by / H };
}

export const TEAM_COLORS = ['#3d8bfd', '#e5484d', '#f5a524', '#30a46c'];

/**
 * Standing pilot seen from the three-quarter view, facing right (the game mirrors it to face left).
 * ~12 px tall (6 ft). frame 0/1 alternate the legs for walking.
 */
export function paintPilot(teamColor: string, frame: number): SpriteArt {
  const W = 18;
  const H = 24;
  const bx = 9;
  const by = 22;
  const [c, ctx] = makeCanvas(W, H);
  groundShadow(ctx, bx + 1, by, 5, 1.8, 0.4);
  // legs
  ctx.fillStyle = '#3a3d2e';
  const stride = frame === 0 ? 0 : 1.6;
  ctx.fillRect(bx - 2.6 - stride * 0.5, by - 7, 2.2, 7);
  ctx.fillRect(bx + 0.4 + stride * 0.5, by - 7, 2.2, 7);
  ctx.fillStyle = '#1e1f18';
  ctx.fillRect(bx - 2.8 - stride * 0.5, by - 1.2, 2.8, 1.4);
  ctx.fillRect(bx + 0.4 + stride * 0.5, by - 1.2, 2.8, 1.4);
  // backpack
  ctx.fillStyle = '#4a4a3c';
  ctx.fillRect(bx - 5, by - 14, 2.6, 6);
  // torso
  const torso = ctx.createLinearGradient(bx - 4, by - 15, bx + 4, by - 7);
  torso.addColorStop(0, shade(teamColor, 1.25));
  torso.addColorStop(1, shade(teamColor, 0.7));
  ctx.fillStyle = torso;
  ctx.beginPath();
  ctx.roundRect(bx - 3.6, by - 15, 7.2, 8.6, 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 0.7;
  ctx.stroke();
  // belt
  ctx.fillStyle = '#2b2a22';
  ctx.fillRect(bx - 3.6, by - 8.2, 7.2, 1.2);
  // head + helmet
  ctx.fillStyle = '#c9a27e';
  ctx.beginPath();
  ctx.arc(bx + 0.6, by - 17.4, 2.6, 0, Math.PI * 2);
  ctx.fill();
  const helmet = ctx.createRadialGradient(bx - 0.5, by - 19.5, 0.4, bx, by - 18.5, 3.4);
  helmet.addColorStop(0, '#e8e2d0');
  helmet.addColorStop(1, '#6f6a5e');
  ctx.fillStyle = helmet;
  ctx.beginPath();
  ctx.arc(bx + 0.2, by - 18.4, 3.1, Math.PI * 0.95, Math.PI * 2.1);
  ctx.fill();
  ctx.fillStyle = '#1d3a4f';
  ctx.fillRect(bx + 1.8, by - 18.2, 1.6, 1.6); // visor
  return { canvas: c, originX: bx / W, originY: by / H };
}

/** Sidearm held at the shoulder, pointing right; the game rotates it toward the mouse. */
export function paintGun(): SpriteArt {
  const [c, ctx] = makeCanvas(14, 6);
  ctx.fillStyle = '#c9a27e';
  ctx.fillRect(1, 2, 4, 2); // forearm/hand
  ctx.fillStyle = '#26261f';
  ctx.fillRect(4, 1.6, 8.5, 2.4);
  ctx.fillRect(5, 3.4, 1.8, 2);
  ctx.fillStyle = '#5a5a50';
  ctx.fillRect(4, 1.6, 8.5, 0.8);
  return { canvas: c, originX: 1.5 / 14, originY: 0.5 };
}

/** Practice target: a bullseye board on a short post, facing the viewer. */
export function paintTarget(): SpriteArt {
  const W = 20;
  const H = 30;
  const bx = 10;
  const by = 27;
  const [c, ctx] = makeCanvas(W, H);
  groundShadow(ctx, bx + 2, by, 7, 2.4, 0.4);
  ctx.fillStyle = '#5b3e22';
  ctx.fillRect(bx - 1, by - 8, 2, 8);
  const cy = by - 12;
  const rings = ['#6b4526', '#e8e0cc', '#c0392b', '#e8e0cc', '#c0392b'];
  rings.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.ellipse(bx, cy, 7.5 - i * 1.55, 8.2 - i * 1.7, 0, 0, Math.PI * 2);
    ctx.fill();
  });
  return { canvas: c, originX: bx / W, originY: by / H };
}

export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

/** What's left after a tree is shot down. Standard size matches a scale-1 tree. */
export function paintStump(): SpriteArt {
  const W = 20;
  const H = 16;
  const bx = 10;
  const by = 12;
  const [c, ctx] = makeCanvas(W, H);
  groundShadow(ctx, bx + 2, by, 7, 2.5, 0.35);
  const side = ctx.createLinearGradient(bx - 4, 0, bx + 4, 0);
  side.addColorStop(0, '#3b2a1a');
  side.addColorStop(0.5, '#6e5134');
  side.addColorStop(1, '#2e2014');
  ctx.fillStyle = side;
  ctx.beginPath();
  ctx.moveTo(bx - 5, by);
  ctx.lineTo(bx - 3.6, by - 5);
  ctx.lineTo(bx + 3.6, by - 6);
  ctx.lineTo(bx + 5, by);
  ctx.closePath();
  ctx.fill();
  // splintered top showing light wood
  ctx.fillStyle = '#c9a777';
  ctx.beginPath();
  ctx.ellipse(bx, by - 5.5, 3.6, 1.4, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e2c79b';
  ctx.beginPath();
  ctx.moveTo(bx - 2, by - 6);
  ctx.lineTo(bx - 0.5, by - 9);
  ctx.lineTo(bx + 0.8, by - 6.2);
  ctx.closePath();
  ctx.fill();
  return { canvas: c, originX: bx / W, originY: by / H };
}

/** Reeds growing at the water's edge. */
export function paintReeds(variant: number): SpriteArt {
  const W = 16;
  const H = 22;
  const bx = 8;
  const by = 20;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(8100 + variant);
  const stems = rng.int(5, 8);
  for (let i = 0; i < stems; i++) {
    const x = bx + rng.float(-4, 4);
    const h = rng.float(9, 17);
    const lean = rng.float(-2.5, 2.5);
    const g = ctx.createLinearGradient(0, by, 0, by - h);
    g.addColorStop(0, '#2f4a25');
    g.addColorStop(1, '#9db35e');
    ctx.strokeStyle = g;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, by);
    ctx.quadraticCurveTo(x + lean * 0.2, by - h * 0.6, x + lean, by - h);
    ctx.stroke();
    if (rng.chance(0.4)) {
      ctx.fillStyle = '#6b4a2a';
      ctx.fillRect(x + lean - 0.8, by - h - 1, 1.6, 3.5); // cattail
    }
  }
  return { canvas: c, originX: bx / W, originY: by / H };
}

/** Low fern for the jungle floor. */
export function paintFern(variant: number): SpriteArt {
  const W = 22;
  const H = 14;
  const bx = 11;
  const by = 12;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(8300 + variant);
  groundShadow(ctx, bx + 1, by, 7, 2, 0.28);
  const fronds = rng.int(5, 7);
  for (let f = 0; f < fronds; f++) {
    const a = Math.PI + (f / (fronds - 1)) * Math.PI + rng.float(-0.15, 0.15);
    const len = rng.float(6, 9);
    const ex = bx + Math.cos(a) * len;
    const ey = by + Math.sin(a) * len * 0.75;
    ctx.strokeStyle = f % 2 ? '#3d7a2e' : '#4f9139';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo((bx + ex) / 2, Math.min(by, ey) - 3, ex, ey);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(170,215,120,0.5)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }
  return { canvas: c, originX: bx / W, originY: by / H };
}

/** A small clump of wild flowers. */
export function paintFlowers(variant: number): SpriteArt {
  const W = 14;
  const H = 12;
  const bx = 7;
  const by = 10;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(8500 + variant);
  const colors = [['#f2d04b', '#f7e98a'], ['#e8607d', '#f6a3b5'], ['#f2f2f2', '#ffffff'], ['#b07be0', '#d3b2f2']][variant % 4];
  for (let i = 0; i < 5; i++) {
    const x = bx + rng.float(-4.5, 4.5);
    const h = rng.float(3, 7);
    ctx.strokeStyle = '#3e6a2a';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x, by);
    ctx.lineTo(x + rng.float(-1, 1), by - h);
    ctx.stroke();
    ctx.fillStyle = colors[0];
    ctx.beginPath();
    ctx.arc(x, by - h, 1.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = colors[1];
    ctx.fillRect(x - 0.5, by - h - 0.6, 0.8, 0.8);
  }
  return { canvas: c, originX: bx / W, originY: by / H };
}
