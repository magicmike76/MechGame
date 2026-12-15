import { type Environment, Rng } from '@mech/shared';
import { type RockStyle, type SpriteArt, groundShadow, makeCanvas, paintBush, paintPalm, paintRock } from './sprites.ts';

/**
 * Environment-specific props and plants for the desert and swamp, painted in code like the
 * jungle art. The map generator only knows "tree", "rock" and "bush"; each environment draws
 * them its own way (a desert "tree" is a cactus, a swamp "tree" is a moss-hung cypress).
 */
/** Texture key prefix for an environment's props ('' for the jungle, which keeps the original keys). */
export function propPrefix(env: Environment): string {
  return env === 'jungle' ? '' : `${env}_`;
}

// ───────────────────────────── desert ─────────────────────────────

const DESERT_ROCK: RockStyle = {
  tones: [
    ['#d9a877', '#b07548', '#77452a'], // red sandstone
    ['#e0bb8a', '#b98d5c', '#7d5a38'], // tan sandstone
    ['#c99c78', '#9c6c4e', '#664231'],
    ['#d2b08c', '#a8835f', '#6e5239'],
  ],
  moss: 'none',
  strata: true,
};

const DESERT_SCRUB = [
  ['#5c5a3a', '#77744a', '#93905c', '#b5b07a'],
  ['#5a5238', '#776c48', '#958a5e', '#bdb083'],
  ['#4f5a40', '#68764f', '#839266', '#a9b88a'],
];

/** Saguaro cactus, standard size: ~10 px trunk, ~50 px tall, with arms. */
function paintSaguaro(variant: number): SpriteArt {
  const W = 60;
  const H = 80;
  const bx = 30;
  const by = 74;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(9100 + variant * 31);
  groundShadow(ctx, bx + 8, by, 15, 4.5, 0.32);
  const limb = (x: number, y0: number, y1: number, w: number) => {
    const g = ctx.createLinearGradient(x - w, 0, x + w, 0);
    g.addColorStop(0, '#6f9a54');
    g.addColorStop(0.45, '#4d7a3a');
    g.addColorStop(1, '#2d4c24');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - w, y0);
    ctx.lineTo(x - w, y1 + w);
    ctx.arc(x, y1 + w, w, Math.PI, 0);
    ctx.lineTo(x + w, y0);
    ctx.closePath();
    ctx.fill();
    // ribs
    ctx.strokeStyle = 'rgba(20,40,16,0.45)';
    ctx.lineWidth = 0.7;
    for (const k of [-0.45, 0.1, 0.6]) {
      ctx.beginPath();
      ctx.moveTo(x + w * k, y0);
      ctx.lineTo(x + w * k, y1 + w * 0.6);
      ctx.stroke();
    }
    // spines catching the light
    ctx.fillStyle = 'rgba(240,235,200,0.7)';
    for (let yy = y1 + w; yy < y0; yy += 3) ctx.fillRect(x + w * rng.float(-0.8, 0.6), yy, 0.7, 0.7);
  };
  const arm = (side: number, joinY: number, out: number, up: number, w: number) => {
    const x = bx + side * (5 + out);
    // elbow going sideways
    ctx.fillStyle = '#4d7a3a';
    ctx.beginPath();
    ctx.moveTo(bx, joinY - w);
    ctx.quadraticCurveTo(x, joinY - w, x - side * w * 0.2, joinY - w * 2.5);
    ctx.lineTo(x + side * w * 1.6, joinY - w * 2.5);
    ctx.quadraticCurveTo(x + side * w, joinY + w, bx, joinY + w);
    ctx.closePath();
    ctx.fill();
    limb(x + side * w * 0.7, joinY - w * 2, joinY - up, w);
  };
  const trunkH = 48 + rng.float(-6, 4);
  if (variant !== 1) arm(-1, by - 20 - rng.float(0, 6), 6, 34, 3.2);
  arm(1, by - 24 - rng.float(0, 6), 6, 30 + rng.float(-4, 6), 3.2);
  limb(bx, by, by - trunkH, 5);
  if (rng.chance(0.6)) {
    // flowers on top
    ctx.fillStyle = '#f0e4b8';
    for (let i = 0; i < 3; i++) ctx.fillRect(bx - 3 + i * 2.2, by - trunkH - 1.5, 1.6, 1.6);
  }
  return { canvas: c, originX: bx / W, originY: by / H };
}

/** Bare, sun-bleached dead tree. */
function paintDeadTree(): SpriteArt {
  const W = 60;
  const H = 80;
  const bx = 30;
  const by = 74;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(9300);
  groundShadow(ctx, bx + 8, by, 16, 4.5, 0.25);
  ctx.lineCap = 'round';
  const branch = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
    const ex = x + Math.cos(a) * len;
    const ey = y + Math.sin(a) * len;
    ctx.strokeStyle = depth === 0 ? '#7d6a55' : '#8e7b64';
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(235,220,195,0.45)';
    ctx.lineWidth = Math.max(0.5, w * 0.3);
    ctx.beginPath();
    ctx.moveTo(x - w * 0.25, y);
    ctx.lineTo(ex - w * 0.25, ey);
    ctx.stroke();
    if (depth >= 3 || len < 5) return;
    const kids = depth === 0 ? 3 : 2;
    for (let k = 0; k < kids; k++) branch(ex, ey, a + rng.float(-0.75, 0.75), len * rng.float(0.55, 0.75), w * 0.62, depth + 1);
  };
  branch(bx, by, -Math.PI / 2 + 0.05, 30, 5, 0);
  return { canvas: c, originX: bx / W, originY: by / H };
}

/** Dry desert scrub; variant 3 is a tumbleweed. */
function paintScrub(variant: number): SpriteArt {
  if (variant !== 3) return paintBush(variant, DESERT_SCRUB, false);
  const W = 26;
  const H = 22;
  const bx = 13;
  const by = 17;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(9500);
  groundShadow(ctx, bx + 2, by, 8, 2.6, 0.3);
  const cx = bx;
  const cy = by - 7;
  for (let i = 0; i < 40; i++) {
    const a = rng.float(0, Math.PI * 2);
    const b = a + rng.float(1, 3);
    const r = rng.float(3, 7);
    ctx.strokeStyle = rng.chance(0.5) ? '#8a7650' : '#b39d6e';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.9);
    ctx.quadraticCurveTo(cx, cy, cx + Math.cos(b) * r, cy + Math.sin(b) * r * 0.9);
    ctx.stroke();
  }
  return { canvas: c, originX: bx / W, originY: by / H };
}

/** Clump of dry, straw-coloured grass. */
function paintDryGrass(variant: number): SpriteArt {
  const W = 16;
  const H = 14;
  const bx = 8;
  const by = 12;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(9700 + variant);
  groundShadow(ctx, bx + 1, by, 5, 1.6, 0.25);
  const blades = rng.int(7, 11);
  for (let b = 0; b < blades; b++) {
    const x = bx + rng.float(-3, 3);
    const h = rng.float(4, 10);
    const lean = rng.float(-4, 4);
    const g = ctx.createLinearGradient(0, by, 0, by - h);
    g.addColorStop(0, '#7a6a3e');
    g.addColorStop(1, variant % 2 ? '#e2cf8f' : '#cdb874');
    ctx.strokeStyle = g;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(x, by);
    ctx.quadraticCurveTo(x + lean * 0.3, by - h * 0.6, x + lean, by - h);
    ctx.stroke();
  }
  return { canvas: c, originX: bx / W, originY: by / H };
}

/** Small agave rosette; variant 3 is a little barrel cactus. */
function paintAgave(variant: number): SpriteArt {
  const W = 20;
  const H = 16;
  const bx = 10;
  const by = 13;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(9900 + variant);
  groundShadow(ctx, bx + 1.5, by, 6.5, 2, 0.3);
  if (variant === 3) {
    const g = ctx.createRadialGradient(bx - 1.5, by - 6, 0.5, bx, by - 4, 6);
    g.addColorStop(0, '#89b064');
    g.addColorStop(1, '#3c6230');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(bx, by - 4, 4.5, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e66b8a';
    ctx.fillRect(bx - 1.5, by - 9.5, 3, 2);
    return { canvas: c, originX: bx / W, originY: by / H };
  }
  const leaves = rng.int(7, 10);
  for (let l = 0; l < leaves; l++) {
    const a = Math.PI + (l / (leaves - 1)) * Math.PI + rng.float(-0.12, 0.12);
    const len = rng.float(5, 8);
    const ex = bx + Math.cos(a) * len;
    const ey = by - 2 + Math.sin(a) * len * 0.9;
    const nx = -Math.sin(a) * 1.2;
    const ny = Math.cos(a) * 1.2;
    ctx.fillStyle = l % 2 ? '#6c8c78' : '#88a892';
    ctx.beginPath();
    ctx.moveTo(bx + nx, by - 2 + ny);
    ctx.lineTo(ex, ey);
    ctx.lineTo(bx - nx, by - 2 - ny);
    ctx.closePath();
    ctx.fill();
  }
  return { canvas: c, originX: bx / W, originY: by / H };
}

// ───────────────────────────── swamp ─────────────────────────────

const SWAMP_ROCK: RockStyle = {
  tones: [
    ['#7e8278', '#585c54', '#33362f'],
    ['#76786a', '#51534a', '#30312a'],
    ['#6e7570', '#4b524d', '#2c312d'],
    ['#7c7a6c', '#57554a', '#34322b'],
  ],
  moss: 'all',
  mossColors: ['rgba(70,98,40,0.85)', 'rgba(98,122,52,0.75)'],
};

const SWAMP_BUSH = [
  ['#24361c', '#334a25', '#46602f', '#647c40'],
  ['#2a3620', '#3a4a2a', '#4f6236', '#71824a'],
  ['#1e3428', '#2a4634', '#3a5c44', '#58785c'],
  ['#2c3a1e', '#3e5028', '#536832', '#788a48'],
];

/** Swamp cypress: wide flared base, tall trunk, layered drooping canopy hung with grey moss. */
function paintCypress(variant: number): SpriteArt {
  const W = 64;
  const H = 88;
  const bx = 32;
  const by = 82;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(10100 + variant * 19);
  groundShadow(ctx, bx + 8, by - 1, 22, 6.5, 0.32);
  // Flared, buttressed trunk.
  const trunk = ctx.createLinearGradient(bx - 7, 0, bx + 7, 0);
  trunk.addColorStop(0, '#3a3024');
  trunk.addColorStop(0.45, '#6a5a44');
  trunk.addColorStop(1, '#2a2219');
  ctx.fillStyle = trunk;
  ctx.beginPath();
  ctx.moveTo(bx - 9, by);
  ctx.quadraticCurveTo(bx - 3, by - 4, bx - 2.8, by - 18);
  ctx.lineTo(bx - 2.2, by - 44);
  ctx.lineTo(bx + 2.2, by - 44);
  ctx.lineTo(bx + 2.8, by - 18);
  ctx.quadraticCurveTo(bx + 3, by - 4, bx + 9, by);
  ctx.closePath();
  ctx.fill();
  // Knees poking out of the water around the base.
  ctx.fillStyle = '#4f4333';
  for (let k = 0; k < 3; k++) {
    const x = bx + rng.float(-14, 14);
    const h = rng.float(2.5, 5);
    ctx.beginPath();
    ctx.moveTo(x - 1.6, by + 1);
    ctx.lineTo(x, by + 1 - h);
    ctx.lineTo(x + 1.6, by + 1);
    ctx.closePath();
    ctx.fill();
  }
  // Canopy layers: flat, drooping tiers.
  const pal = [
    ['#1f2f18', '#2c4020', '#3a542a', '#566e3a'],
    ['#213018', '#30431f', '#435a2a', '#64783e'],
    ['#1a2e22', '#263f2e', '#35553e', '#517258'],
    ['#262f18', '#384520', '#4b5c2a', '#6b7a3c'],
  ][variant % 4];
  const tiers = [
    { y: by - 36, w: 22 },
    { y: by - 47, w: 18 },
    { y: by - 57, w: 12 },
  ];
  for (const t of tiers) {
    pal.forEach((col, layer) => {
      ctx.fillStyle = col;
      const count = layer === 3 ? 3 : 6;
      for (let i = 0; i < count; i++) {
        const x = bx + rng.float(-t.w, t.w) * (1 - layer * 0.15) - layer;
        const y = t.y + rng.float(-2.5, 2.5) - layer * 1.4;
        ctx.beginPath();
        ctx.ellipse(x, y, (layer === 3 ? 2.2 : 7 - layer * 1.2) * rng.float(0.8, 1.2), (layer === 3 ? 1.4 : 4 - layer * 0.6), 0, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }
  // Spanish moss hanging from the tiers.
  ctx.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    const t = tiers[rng.int(0, tiers.length - 1)];
    const x = bx + rng.float(-t.w, t.w) * 0.9;
    const y = t.y + 3;
    const len = rng.float(5, 13);
    ctx.strokeStyle = rng.chance(0.5) ? 'rgba(150,160,130,0.85)' : 'rgba(120,132,104,0.85)';
    ctx.lineWidth = rng.float(0.8, 1.6);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + rng.float(-1.5, 1.5), y + len * 0.5, x + rng.float(-1, 1), y + len);
    ctx.stroke();
  }
  return { canvas: c, originX: bx / W, originY: by / H };
}

/** Mangrove: arched stilt roots holding up a rounded canopy. */
function paintMangrove(): SpriteArt {
  const W = 64;
  const H = 84;
  const bx = 32;
  const by = 78;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(10500);
  groundShadow(ctx, bx + 8, by - 1, 22, 6.5, 0.3);
  ctx.lineCap = 'round';
  // Stilt roots.
  for (let r = 0; r < 7; r++) {
    const ex = bx + (r - 3) * 4.2 + rng.float(-1, 1);
    ctx.strokeStyle = r % 2 ? '#4d3f2e' : '#605039';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(bx + rng.float(-1.5, 1.5), by - 16);
    ctx.quadraticCurveTo((bx + ex) / 2 + (ex - bx) * 0.4, by - 16, ex, by);
    ctx.stroke();
  }
  // Trunk.
  ctx.strokeStyle = '#5a4a36';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(bx, by - 15);
  ctx.lineTo(bx + 1, by - 36);
  ctx.stroke();
  // Canopy.
  const pal = ['#1d3a22', '#28502c', '#356a38', '#4c8448', '#7aa868'];
  const cx = bx;
  const cy = by - 44;
  ctx.fillStyle = pal[0];
  ctx.beginPath();
  ctx.ellipse(cx + 1, cy + 4, 22, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  for (let layer = 1; layer < pal.length; layer++) {
    ctx.fillStyle = pal[layer];
    const count = layer === pal.length - 1 ? 3 : 8;
    for (let i = 0; i < count; i++) {
      const a = rng.float(0, Math.PI * 2);
      const d = rng.float(0, 18 - layer * 2.8);
      const r = (layer === pal.length - 1 ? 2 : 8 - layer * 1.3) * rng.float(0.8, 1.15);
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * d - layer * 1.3, cy + Math.sin(a) * d * 0.7 - layer * 1.7, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return { canvas: c, originX: bx / W, originY: by / H };
}

/** Lily pads floating on the water (drawn flat, under everything standing). */
function paintLily(variant: number): SpriteArt {
  const W = 22;
  const H = 12;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(10700 + variant);
  const pads = rng.int(2, 4);
  for (let p = 0; p < pads; p++) {
    const x = 11 + rng.float(-6, 6);
    const y = 6 + rng.float(-2.5, 2.5);
    const r = rng.float(2.5, 4);
    const notch = rng.float(0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10,25,15,0.35)';
    ctx.beginPath();
    ctx.ellipse(x + 0.6, y + 0.6, r, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = p % 2 ? '#4f8a3c' : '#5f9a46';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.ellipse(x, y, r, r * 0.55, 0, notch + 0.35, notch + Math.PI * 2 - 0.35);
    ctx.closePath();
    ctx.fill();
  }
  if (variant % 2 === 0) {
    ctx.fillStyle = variant === 0 ? '#f2b8cf' : '#f6f2e6';
    ctx.beginPath();
    ctx.arc(11, 5, 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2d04b';
    ctx.fillRect(10.6, 4.6, 0.8, 0.8);
  }
  return { canvas: c, originX: 0.5, originY: 0.5 };
}

/** A few pale mushrooms. */
function paintMushrooms(variant: number): SpriteArt {
  const W = 14;
  const H = 12;
  const bx = 7;
  const by = 10;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(10900 + variant);
  groundShadow(ctx, bx + 1, by, 5, 1.5, 0.3);
  const cap = [['#c9b48e', '#ede0c0'], ['#a8643e', '#d28d5c'], ['#d9d3c2', '#f4f0e4'], ['#b89a5a', '#dfc690']][variant % 4];
  const count = rng.int(2, 4);
  for (let i = 0; i < count; i++) {
    const x = bx + rng.float(-4, 4);
    const h = rng.float(2.5, 5);
    const r = rng.float(1.5, 2.6);
    ctx.fillStyle = '#e6dcc4';
    ctx.fillRect(x - 0.5, by - h, 1, h);
    ctx.fillStyle = cap[0];
    ctx.beginPath();
    ctx.ellipse(x, by - h, r, r * 0.6, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = cap[1];
    ctx.fillRect(x - r * 0.5, by - h - r * 0.45, r * 0.6, 0.7);
  }
  return { canvas: c, originX: bx / W, originY: by / H };
}

// ───────────────────────────── snow ─────────────────────────────

const SNOW_ROCK: RockStyle = {
  tones: [
    ['#a4a9b2', '#757b86', '#474c56'],
    ['#9ea2a6', '#70747a', '#44474c'],
    ['#a8a69f', '#7a776f', '#4d4a44'],
    ['#9aa3ad', '#6b7480', '#424a54'],
  ],
  // Snow lying on top instead of moss.
  moss: 'all',
  mossColors: ['rgba(246,250,255,0.95)', 'rgba(214,226,240,0.95)'],
};

const SNOW_BUSH = [
  ['#1d3a2c', '#2b4f3b', '#d6e2ee', '#f6faff'],
  ['#2a3a24', '#3c4f31', '#d2dde8', '#f4f8fc'],
  ['#203630', '#2e4a41', '#cfdbe6', '#f2f7fb'],
  ['#2c3422', '#3f4a30', '#d8e0e8', '#f8fbfe'],
];

/** Snow-laden pine: a straight trunk under stacked tiers of dark needles, each topped with snow. Variant 3 is a tall, narrow spruce. */
function paintPine(variant: number): SpriteArt {
  const W = 60;
  const H = 92;
  const bx = 30;
  const by = 86;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(11100 + variant * 23);
  groundShadow(ctx, bx + 9, by - 1, 20, 6, 0.3);
  const narrow = variant === 3;
  // Trunk.
  const trunk = ctx.createLinearGradient(bx - 3, 0, bx + 3, 0);
  trunk.addColorStop(0, '#3a2a1e');
  trunk.addColorStop(0.5, '#6b5039');
  trunk.addColorStop(1, '#2a1e14');
  ctx.fillStyle = trunk;
  ctx.fillRect(bx - 2.6, by - 16, 5.2, 16);
  const needles = [
    ['#102a1e', '#1a3d2b', '#25523a'],
    ['#14301f', '#1f4430', '#2c5b3f'],
    ['#0f2a24', '#193f35', '#245447'],
    ['#132b1d', '#1d3f29', '#2a5537'],
  ][variant % 4];
  const tiers = narrow ? 6 : 5;
  const baseW = narrow ? 15 : 22;
  const top = by - (narrow ? 82 : 74);
  const bottom = by - 12;
  for (let i = 0; i < tiers; i++) {
    const f = i / (tiers - 1); // 0 = lowest tier
    const yBase = bottom - (bottom - top) * f * 0.82;
    const half = baseW * (1 - f * 0.78) * rng.float(0.92, 1.05);
    const height = (bottom - top) * (narrow ? 0.3 : 0.34);
    const tip = yBase - height;
    // Needle mass: dark underside, lighter on the lit (left) side.
    const g = ctx.createLinearGradient(bx - half, 0, bx + half, 0);
    g.addColorStop(0, needles[2]);
    g.addColorStop(0.55, needles[1]);
    g.addColorStop(1, needles[0]);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(bx, tip);
    // Ragged lower edge.
    const steps = 7;
    ctx.lineTo(bx + half, yBase);
    for (let k = steps; k >= 0; k--) {
      const x = bx - half + (2 * half * k) / steps;
      ctx.lineTo(x, yBase + (k % 2 ? 2.2 : -0.2) + rng.float(-0.6, 0.6));
    }
    ctx.lineTo(bx - half, yBase);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(5,15,10,0.55)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    // Snow lying on the tier: a thick cap on the upper slopes, drips along the edge.
    ctx.fillStyle = '#eef4fa';
    ctx.beginPath();
    ctx.moveTo(bx, tip - 0.5);
    ctx.lineTo(bx + half * 0.82, yBase - height * 0.16);
    ctx.quadraticCurveTo(bx + half * 0.4, yBase - height * 0.22, bx + half * 0.1, yBase - height * 0.34);
    ctx.quadraticCurveTo(bx - half * 0.3, yBase - height * 0.18, bx - half * 0.9, yBase - height * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(170,196,222,0.7)'; // blue shade on the right of the snow
    ctx.beginPath();
    ctx.moveTo(bx + 0.5, tip);
    ctx.lineTo(bx + half * 0.82, yBase - height * 0.16);
    ctx.quadraticCurveTo(bx + half * 0.4, yBase - height * 0.22, bx + half * 0.1, yBase - height * 0.34);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    for (let k = 0; k < 4; k++) {
      const x = bx + rng.float(-half * 0.8, half * 0.5);
      ctx.beginPath();
      ctx.arc(x, yBase - height * 0.12 + rng.float(-1, 1), rng.float(0.8, 1.6), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Snow heaped round the foot of the trunk.
  ctx.fillStyle = '#e6eef7';
  ctx.beginPath();
  ctx.ellipse(bx, by - 1, 8, 2.6, 0, Math.PI, 0);
  ctx.fill();
  return { canvas: c, originX: bx / W, originY: by / H };
}

/** Frosted shrub: dark needles poking out of a snow-covered mound. */
function paintSnowShrub(variant: number): SpriteArt {
  const art = paintBush(variant, SNOW_BUSH, false);
  const ctx = art.canvas.getContext('2d')!;
  const bx = art.originX * art.canvas.width;
  const by = art.originY * art.canvas.height;
  ctx.fillStyle = 'rgba(244,248,253,0.9)';
  ctx.beginPath();
  ctx.ellipse(bx, by - 1, 8, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();
  return art;
}

/** Bare twigs and dry stalks sticking out of the snow (ground decoration). */
function paintTwigs(variant: number): SpriteArt {
  const W = 18;
  const H = 16;
  const bx = 9;
  const by = 13;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(11500 + variant * 7);
  ctx.fillStyle = 'rgba(120,140,170,0.25)';
  ctx.beginPath();
  ctx.ellipse(bx + 1, by + 0.5, 5, 1.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineCap = 'round';
  const n = rng.int(3, 6);
  for (let i = 0; i < n; i++) {
    const x = bx + rng.float(-4, 4);
    const h = rng.float(4, 10);
    const lean = rng.float(-2.5, 2.5);
    ctx.strokeStyle = rng.chance(0.5) ? '#5b4a3a' : '#8a785e';
    ctx.lineWidth = rng.float(0.6, 1.1);
    ctx.beginPath();
    ctx.moveTo(x, by);
    ctx.quadraticCurveTo(x + lean * 0.4, by - h * 0.6, x + lean, by - h);
    ctx.stroke();
  }
  // A little snow drifted against them.
  ctx.fillStyle = '#f2f6fb';
  ctx.beginPath();
  ctx.ellipse(bx, by, 4.5, 1.6, 0, Math.PI, 0);
  ctx.fill();
  return { canvas: c, originX: bx / W, originY: by / H };
}

/** Every texture the desert, swamp and snow need, keyed the way GameScene and decor look them up. */
export function biomeTextures(variants: number): [string, SpriteArt][] {
  const out: [string, SpriteArt][] = [];
  for (let v = 0; v < variants; v++) {
    out.push([`desert_tree${v}`, v < 2 ? paintSaguaro(v) : v === 2 ? paintDeadTree() : paintPalm()]);
    out.push([`desert_rock${v}`, paintRock(v, DESERT_ROCK)]);
    out.push([`desert_bush${v}`, paintScrub(v)]);
    out.push([`drygrass${v}`, paintDryGrass(v)]);
    out.push([`agave${v}`, paintAgave(v)]);
    out.push([`swamp_tree${v}`, v === 3 ? paintMangrove() : paintCypress(v)]);
    out.push([`swamp_rock${v}`, paintRock(v, SWAMP_ROCK)]);
    out.push([`swamp_bush${v}`, paintBush(v, SWAMP_BUSH, false)]);
    out.push([`lily${v}`, paintLily(v)]);
    out.push([`shroom${v}`, paintMushrooms(v)]);
    out.push([`snow_tree${v}`, paintPine(v)]);
    out.push([`snow_rock${v}`, paintRock(v, SNOW_ROCK)]);
    out.push([`snow_bush${v}`, paintSnowShrub(v)]);
    out.push([`twigs${v}`, paintTwigs(v)]);
  }
  return out;
}
