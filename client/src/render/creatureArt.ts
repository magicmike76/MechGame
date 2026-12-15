import type { Species } from '@mech/shared';
import type { SpriteArt } from './sprites.ts';

/**
 * Wildlife, painted at 3x resolution (drawn at 1/3 scale). Each creature is seen from the side,
 * facing right (the game mirrors it for left), with 4 walk frames and an attack frame:
 * - Tiger: orange with black stripes; pounces with its front paws out and jaws open.
 * - Scorpion: dark brown armour, big pincers, tail curled over its back; strikes with the sting.
 * - Alligator: long, low and olive green with a ridged back; snaps its jaws open.
 * - Wolf: lean and grey with a bushy tail; lunges with its jaws open.
 * - Rat: small, hunched and grey-brown with a long pink tail; rears up to bite.
 * Dens are painted ground decals: a flattened lair with bones, a sand burrow, a mud nest with eggs.
 *
 * Coordinates are world px with the origin at the feet (ground contact), y down.
 */
export const CREATURE_ART_RES = 3;
export const CREATURE_FRAMES = 4;
export type CreatureFrame = number | 'attack';

const SIZES: Record<Species, { w: number; h: number; footX: number; footY: number }> = {
  tiger: { w: 64, h: 36, footX: 30, footY: 33 },
  scorpion: { w: 56, h: 36, footX: 26, footY: 33 },
  alligator: { w: 80, h: 26, footX: 38, footY: 22 },
  wolf: { w: 60, h: 34, footX: 28, footY: 31 },
  rat: { w: 30, h: 16, footX: 13, footY: 14 },
};

type Ctx = CanvasRenderingContext2D;

function canvasFor(w: number, h: number, footX: number, footY: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w * CREATURE_ART_RES;
  c.height = h * CREATURE_ART_RES;
  const ctx = c.getContext('2d')!;
  ctx.scale(CREATURE_ART_RES, CREATURE_ART_RES);
  ctx.translate(footX, footY);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  return [c, ctx];
}

export function paintCreature(species: Species, frame: CreatureFrame): SpriteArt {
  const { w, h, footX, footY } = SIZES[species];
  const [canvas, ctx] = canvasFor(w, h, footX, footY);
  const attack = frame === 'attack';
  const phase = attack ? 0 : (frame / CREATURE_FRAMES) * Math.PI * 2;
  if (species === 'tiger') paintTiger(ctx, phase, attack);
  else if (species === 'scorpion') paintScorpion(ctx, phase, attack);
  else if (species === 'wolf') paintWolf(ctx, phase, attack);
  else if (species === 'rat') paintRat(ctx, phase, attack);
  else paintAlligator(ctx, phase, attack);
  return { canvas, originX: footX / w, originY: footY / h };
}

// ───────────────────────────── helpers ─────────────────────────────

const OUTLINE = 'rgba(15,10,5,0.75)';

function limb(ctx: Ctx, pts: [number, number][], width: number, color: string, outline = OUTLINE): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y);
  ctx.strokeStyle = outline;
  ctx.lineWidth = width + 1;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient, rot = 0, stroke: string | null = OUTLINE, lw = 0.7): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function vGrad(ctx: Ctx, y0: number, y1: number, stops: [number, string][]): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  for (const [t, c] of stops) g.addColorStop(t, c);
  return g;
}

/** A two-segment leg from the hip: swing (radians, + = forward) bends at the knee. */
function leg(ctx: Ctx, hx: number, hy: number, upper: number, lower: number, swing: number, knee: number, width: number, color: string, paw: string): void {
  const a1 = Math.PI / 2 - swing; // straight down when swing = 0
  const kx = hx + Math.cos(a1) * upper;
  const ky = hy + Math.sin(a1) * upper;
  const a2 = a1 + knee;
  const fx = kx + Math.cos(a2) * lower;
  const fy = Math.min(0, ky + Math.sin(a2) * lower);
  limb(ctx, [[hx, hy], [kx, ky], [fx, fy]], width, color);
  ellipse(ctx, fx + 1, fy - 0.6, width * 0.65, width * 0.42, paw, 0, OUTLINE, 0.5);
}

// ───────────────────────────── tiger ─────────────────────────────

const TIGER = { fur: '#ec8a2e', dark: '#b85a17', light: '#f8c27a', cream: '#f6ead2', stripe: '#1c140e' };

function paintTiger(ctx: Ctx, phase: number, attack: boolean): void {
  const lift = attack ? -4 : Math.abs(Math.sin(phase)) * -0.8;
  ctx.save();
  // Ground shadow is drawn by the game; body bob.
  ctx.translate(0, lift);
  const swing = (o: number) => (attack ? 0 : Math.sin(phase + o) * 0.55);

  // Far legs (darker, behind the body).
  const farFur = '#a9551a';
  if (attack) {
    leg(ctx, 10, -12, 7, 7, 1.1, -0.2, 3.4, farFur, farFur);
    leg(ctx, -11, -12, 7, 8, -0.8, 0.4, 3.8, farFur, farFur);
  } else {
    leg(ctx, 10, -12, 6.5, 6.5, swing(Math.PI), 0.25, 3.4, farFur, farFur);
    leg(ctx, -11, -12, 6.5, 7, swing(0), 0.45, 3.8, farFur, farFur);
  }

  // Tail: a long curve with bands and a black tip.
  const sway = attack ? -3 : Math.sin(phase) * 2;
  ctx.beginPath();
  ctx.moveTo(-15, -15);
  ctx.quadraticCurveTo(-24, -14 + sway, -29, -21 + sway);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = TIGER.fur;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.setLineDash([1.6, 2.2]);
  ctx.strokeStyle = TIGER.stripe;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.setLineDash([]);
  ellipse(ctx, -29, -21.5 + sway, 1.8, 1.6, TIGER.stripe, 0, null);

  // Body.
  ctx.save();
  if (attack) {
    ctx.translate(0, -14);
    ctx.rotate(-0.12);
    ctx.translate(0, 14);
  }
  const body = vGrad(ctx, -21, -7, [
    [0, TIGER.dark],
    [0.35, TIGER.fur],
    [0.75, TIGER.light],
    [1, TIGER.cream],
  ]);
  ellipse(ctx, 0, -14, 17, 7, body);
  // Stripes over the back.
  ctx.strokeStyle = TIGER.stripe;
  ctx.lineWidth = 1.3;
  for (const sx of [-12, -8, -4, 0, 4, 8]) {
    ctx.beginPath();
    ctx.moveTo(sx - 1, -20.5);
    ctx.quadraticCurveTo(sx + 1.5, -16, sx - 0.5, -11.5);
    ctx.stroke();
  }
  ctx.restore();

  // Near legs.
  if (attack) {
    leg(ctx, 11, -13, 8, 8, 1.35, -0.3, 4, TIGER.fur, TIGER.cream);
    leg(ctx, -10, -12, 7, 8, -0.6, 0.5, 4.4, TIGER.fur, TIGER.cream);
  } else {
    leg(ctx, 11, -12, 6.5, 6.5, swing(0), 0.25, 4, TIGER.fur, TIGER.cream);
    leg(ctx, -10, -12, 6.5, 7, swing(Math.PI), 0.45, 4.4, TIGER.fur, TIGER.cream);
  }
  // Leg stripes.
  ctx.strokeStyle = TIGER.stripe;
  ctx.lineWidth = 0.8;
  for (const lx of [-10, 11]) {
    ctx.beginPath();
    ctx.moveTo(lx - 1.5, -9);
    ctx.lineTo(lx + 1.5, -8);
    ctx.stroke();
  }

  // Head.
  const hx = attack ? 20 : 17.5;
  const hy = attack ? -20 : -18;
  ellipse(ctx, hx - 1, hy + 2, 5.5, 5, TIGER.cream, 0, null); // cheek ruff
  ellipse(ctx, hx, hy, 6.2, 5.8, vGrad(ctx, hy - 6, hy + 6, [[0, TIGER.dark], [0.4, TIGER.fur], [1, TIGER.light]]));
  // Ears.
  for (const ex of [-3, 1.5]) {
    ctx.beginPath();
    ctx.moveTo(hx + ex - 1.8, hy - 4.5);
    ctx.lineTo(hx + ex, hy - 8.2);
    ctx.lineTo(hx + ex + 1.8, hy - 4.5);
    ctx.closePath();
    ctx.fillStyle = TIGER.fur;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }
  // Head stripes.
  ctx.strokeStyle = TIGER.stripe;
  ctx.lineWidth = 0.9;
  for (const k of [-2.5, 0]) {
    ctx.beginPath();
    ctx.moveTo(hx + k, hy - 5.4);
    ctx.lineTo(hx + k + 0.6, hy - 2.6);
    ctx.stroke();
  }
  // Muzzle, mouth, nose and eye.
  if (attack) {
    // Jaws wide open.
    ctx.beginPath();
    ctx.moveTo(hx + 3, hy + 0.5);
    ctx.lineTo(hx + 10, hy - 1.5);
    ctx.lineTo(hx + 9, hy + 5);
    ctx.closePath();
    ctx.fillStyle = '#7a1d1d';
    ctx.fill();
    ellipse(ctx, hx + 6.5, hy - 1.5, 3.8, 2.2, TIGER.cream, -0.25);
    ellipse(ctx, hx + 6, hy + 4.2, 3.2, 1.6, TIGER.cream, 0.35);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(hx + 7.5, hy - 0.2, 0.8, 1.6);
    ctx.fillRect(hx + 6.2, hy + 2.2, 0.8, 1.4);
  } else {
    ellipse(ctx, hx + 5, hy + 1.6, 3.4, 2.6, TIGER.cream);
  }
  ellipse(ctx, hx + (attack ? 9.8 : 8), hy + (attack ? -2.4 : 0.6), 1.2, 0.9, '#3a2320', 0, null);
  ellipse(ctx, hx + 2.6, hy - 1.6, 1.3, 1, '#f2c230', 0, '#1a1208', 0.4);
  ellipse(ctx, hx + 2.9, hy - 1.6, 0.45, 0.8, '#1a1208', 0, null);
  ctx.restore();
}

// ───────────────────────────── wolf ─────────────────────────────

const WOLF = { fur: '#8f9298', dark: '#4e5157', light: '#c3c5c8', cream: '#e9e6df', nose: '#1c1a1a' };

/** Grey wolf: lean body, long legs, bushy tail, pointed ears and a long snout. */
function paintWolf(ctx: Ctx, phase: number, attack: boolean): void {
  const lift = attack ? -3.5 : Math.abs(Math.sin(phase)) * -1;
  ctx.save();
  ctx.translate(0, lift);
  const swing = (o: number) => (attack ? 0 : Math.sin(phase + o) * 0.6);
  const far = '#5e6167';
  // Far legs.
  if (attack) {
    leg(ctx, 9, -12, 6.5, 6.5, 1.2, -0.2, 2.6, far, far);
    leg(ctx, -9, -12, 6.5, 7, -0.9, 0.4, 2.8, far, far);
  } else {
    leg(ctx, 9, -12, 6, 6.5, swing(Math.PI), 0.2, 2.6, far, far);
    leg(ctx, -9, -12, 6, 7, swing(0), 0.45, 2.8, far, far);
  }
  // Bushy tail hanging low (raised when attacking).
  const sway = attack ? -4 : Math.sin(phase) * 1.5;
  const tail = vGrad(ctx, -20, -6, [[0, WOLF.dark], [0.5, WOLF.fur], [1, WOLF.light]]);
  ctx.save();
  ctx.translate(-14, -15);
  ctx.rotate((attack ? -0.5 : 0.45) + sway * 0.04);
  ellipse(ctx, -6, 0, 7.5, 3, tail, 0);
  ellipse(ctx, -12.5, 0.2, 1.8, 1.6, WOLF.dark, 0, null);
  ctx.restore();
  // Body: deep chest, tucked waist, darker saddle along the back.
  ctx.save();
  if (attack) {
    ctx.translate(0, -14);
    ctx.rotate(-0.14);
    ctx.translate(0, 14);
  }
  const body = vGrad(ctx, -20, -7, [
    [0, WOLF.dark],
    [0.4, WOLF.fur],
    [0.8, WOLF.light],
    [1, WOLF.cream],
  ]);
  ctx.beginPath();
  ctx.moveTo(-15, -15);
  ctx.quadraticCurveTo(-14, -20.5, -4, -20);
  ctx.quadraticCurveTo(8, -21.5, 13, -18.5);
  ctx.quadraticCurveTo(15, -12, 10, -9.5);
  ctx.quadraticCurveTo(0, -11, -9, -10);
  ctx.quadraticCurveTo(-15, -10.5, -15, -15);
  ctx.closePath();
  ctx.fillStyle = body;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 0.7;
  ctx.stroke();
  // Saddle and fur tufts.
  ctx.fillStyle = 'rgba(40,42,46,0.45)';
  ctx.beginPath();
  ctx.ellipse(-3, -18.8, 8, 1.8, -0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 0.5;
  for (const fx of [-10, -6, -2, 2, 6]) {
    ctx.beginPath();
    ctx.moveTo(fx, -11.2);
    ctx.lineTo(fx - 0.8, -12.8);
    ctx.stroke();
  }
  ctx.restore();
  // Near legs.
  if (attack) {
    leg(ctx, 10, -12.5, 7, 7, 1.4, -0.3, 3, WOLF.fur, WOLF.cream);
    leg(ctx, -8, -12, 6.5, 7.5, -0.7, 0.5, 3.2, WOLF.fur, WOLF.cream);
  } else {
    leg(ctx, 10, -12, 6, 6.5, swing(0), 0.2, 3, WOLF.fur, WOLF.cream);
    leg(ctx, -8, -12, 6, 7, swing(Math.PI), 0.45, 3.2, WOLF.fur, WOLF.cream);
  }
  // Neck ruff and head.
  const hx = attack ? 18 : 16;
  const hy = attack ? -21 : -21.5;
  ellipse(ctx, hx - 3, hy + 3.5, 4.8, 4.6, vGrad(ctx, hy, hy + 8, [[0, WOLF.fur], [1, WOLF.cream]]), 0.3, null);
  ellipse(ctx, hx, hy, 4.6, 4, vGrad(ctx, hy - 4, hy + 4, [[0, WOLF.dark], [0.45, WOLF.fur], [1, WOLF.light]]));
  // Ears.
  for (const ex of [-2.6, 0.6]) {
    ctx.beginPath();
    ctx.moveTo(hx + ex - 1.5, hy - 3);
    ctx.lineTo(hx + ex - 0.2, hy - 8);
    ctx.lineTo(hx + ex + 1.6, hy - 3);
    ctx.closePath();
    ctx.fillStyle = WOLF.dark;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }
  // Snout (open jaws when attacking).
  if (attack) {
    ctx.beginPath();
    ctx.moveTo(hx + 2, hy + 0.5);
    ctx.lineTo(hx + 10, hy - 1.8);
    ctx.lineTo(hx + 9, hy + 4.5);
    ctx.closePath();
    ctx.fillStyle = '#6e1b1b';
    ctx.fill();
    ellipse(ctx, hx + 6, hy - 1.4, 4.4, 1.7, WOLF.light, -0.25);
    ellipse(ctx, hx + 5.5, hy + 3.4, 3.6, 1.3, WOLF.cream, 0.35);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(hx + 8, hy - 0.4, 0.7, 1.4);
    ctx.fillRect(hx + 6.6, hy + 1.9, 0.7, 1.2);
  } else {
    ctx.beginPath();
    ctx.moveTo(hx + 2, hy - 1.6);
    ctx.quadraticCurveTo(hx + 8.5, hy - 0.6, hx + 9.2, hy + 1);
    ctx.quadraticCurveTo(hx + 6, hy + 2.8, hx + 2, hy + 2.6);
    ctx.closePath();
    ctx.fillStyle = vGrad(ctx, hy - 2, hy + 3, [[0, WOLF.fur], [1, WOLF.cream]]);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }
  ellipse(ctx, hx + (attack ? 10 : 9), hy + (attack ? -2 : 0.6), 1, 0.8, WOLF.nose, 0, null);
  ellipse(ctx, hx + 1.8, hy - 1.2, 1, 0.7, '#f0c040', 0, '#1a1208', 0.35);
  ellipse(ctx, hx + 2, hy - 1.2, 0.35, 0.6, '#1a1208', 0, null);
  ctx.restore();
}

// ───────────────────────────── scorpion ─────────────────────────────

const SCORP = { shell: '#5a3219', dark: '#2e180b', light: '#a7683a', leg: '#4a2a15', sting: '#e0c48a' };

function paintScorpion(ctx: Ctx, phase: number, attack: boolean): void {
  // Legs fan out: the back pair reaches back, the front pair forward.
  const legXs = [-7, -3, 1, 5];
  const legFoot = (i: number, step: number, near: boolean) => {
    const lx = legXs[i];
    const fan = (i - 1.5) * 3.2;
    const kx = lx + fan * 0.6 + (near ? 1.5 : -1.5);
    return [
      [lx, near ? -5 : -7],
      [kx + step * 0.4, near ? -10.5 : -12],
      [lx + fan * 1.5 + step + (near ? 1.5 : -1.5), 0],
    ] as [number, number][];
  };
  legXs.forEach((_, i) => limb(ctx, legFoot(i, attack ? 0 : Math.sin(phase + i * 1.6 + Math.PI) * 1.8, false), 1.3, '#2c180a'));

  // Tail: a chain of overlapping segments curling over the back to the sting.
  const tail: [number, number][] = attack
    ? [[-11, -9], [-14.5, -15], [-12, -22], [-5, -26.5], [2.5, -26], [8.5, -22]]
    : [[-11, -9], [-16, -14], [-16.5, -21], [-12.5, -26], [-6, -27.5], [-1, -25]];
  const segs: [number, number, number][] = [];
  for (let i = 0; i < tail.length - 1; i++) {
    const [x0, y0] = tail[i];
    const [x1, y1] = tail[i + 1];
    for (let k = 0; k < 3; k++) {
      const t = k / 3;
      segs.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 3.4 - ((i * 3 + k) / (tail.length * 3)) * 1.6]);
    }
  }
  for (const [x, y, r] of segs) ellipse(ctx, x, y, r + 0.5, r + 0.5, SCORP.dark, 0, null);
  segs.forEach(([x, y, r], i) => {
    ellipse(ctx, x, y, r, r, vGrad(ctx, y - r, y + r, [[0, SCORP.light], [0.5, SCORP.shell], [1, SCORP.dark]]), 0, null);
    if (i % 3 === 0) ellipse(ctx, x, y, r, r, 'rgba(0,0,0,0)', 0, 'rgba(20,10,4,0.6)', 0.5);
  });
  // Venom bulb and sting.
  const [bx, by] = tail[tail.length - 1];
  const sx = bx + (attack ? 3.5 : 2.2);
  const sy = by + (attack ? 3.5 : 3.2);
  ellipse(ctx, sx - 1.2, sy - 1.4, 3.1, 2.5, vGrad(ctx, sy - 4, sy, [[0, '#d39a5c'], [1, '#6e3d1a']]));
  ctx.beginPath();
  ctx.moveTo(sx + 0.8, sy - 0.5);
  ctx.quadraticCurveTo(sx + 4, sy + 0.5, sx + 3.4, sy + 3.8);
  ctx.strokeStyle = SCORP.dark;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.strokeStyle = SCORP.sting;
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // Body: plated abdomen and the head shield.
  ellipse(ctx, -2, -7.5, 11.5, 4.8, vGrad(ctx, -12, -3, [[0, SCORP.light], [0.45, SCORP.shell], [1, SCORP.dark]]));
  ctx.strokeStyle = 'rgba(20,10,4,0.7)';
  ctx.lineWidth = 0.7;
  for (const px of [-9, -5.5, -2, 1.5]) {
    ctx.beginPath();
    ctx.moveTo(px, -12);
    ctx.quadraticCurveTo(px + 1.2, -7.5, px, -3.2);
    ctx.stroke();
  }
  ellipse(ctx, 8, -7.5, 5.2, 4.3, vGrad(ctx, -12, -3, [[0, '#b5774a'], [0.5, '#64391d'], [1, SCORP.dark]]));
  ellipse(ctx, 10.6, -10.2, 0.7, 0.6, '#1a0d05', 0, null);
  ellipse(ctx, 9.3, -10.6, 0.6, 0.5, '#1a0d05', 0, null);

  // Near legs.
  legXs.forEach((_, i) => limb(ctx, legFoot(i, attack ? 0 : Math.sin(phase + i * 1.6) * 1.8, true), 1.6, SCORP.leg));

  // Pincers: a thick arm and a big claw, snapping forward when attacking.
  const reach = attack ? 4 : Math.sin(phase) * 0.6;
  const ax = 11;
  const ay = -7.5;
  const ex = ax + 5 + reach;
  const ey = ay - 3.5;
  limb(ctx, [[ax, ay], [ax + 2.5, ay - 2.5], [ex, ey]], 3, SCORP.shell);
  const cx = ex + 5;
  const cy = ey + 0.3;
  ellipse(ctx, cx - 0.5, cy, 5.2, 3.4, vGrad(ctx, cy - 3.5, cy + 3.5, [[0, '#c18452'], [0.55, SCORP.shell], [1, SCORP.dark]]), -0.15);
  const open = attack ? 0.7 : 0.3;
  for (const [w, col] of [[2.4, SCORP.dark], [1.3, '#8a5530']] as [number, string][]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(cx + 3.5, cy - 1.2);
    ctx.quadraticCurveTo(cx + 7, cy - 3 - open * 3, cx + 9, cy - 0.8 - open * 2);
    ctx.moveTo(cx + 3.5, cy + 1.2);
    ctx.quadraticCurveTo(cx + 7, cy + 2.2 + open * 2, cx + 8.6, cy + 0.6 + open);
    ctx.stroke();
  }
}

// ───────────────────────────── alligator ─────────────────────────────

const GATOR = { skin: '#4e6a33', dark: '#2c3d1c', light: '#7f9450', belly: '#cfc893', scute: '#25331a' };

function paintAlligator(ctx: Ctx, phase: number, attack: boolean): void {
  const tailSway = attack ? -1 : Math.sin(phase) * 1.2;
  const swing = (o: number) => (attack ? 0 : Math.sin(phase + o) * 0.6);

  // Far legs.
  leg(ctx, 9, -5, 3.5, 3, swing(Math.PI) - 0.5, 0.9, 2.4, '#33461f', '#33461f');
  leg(ctx, -11, -5, 3.5, 3, swing(0) - 0.5, 0.9, 2.6, '#33461f', '#33461f');

  // Tail: tapering to a point, with a ridge of scutes.
  ctx.beginPath();
  ctx.moveTo(-13, -10.5);
  ctx.quadraticCurveTo(-26, -9 + tailSway, -37, -6 + tailSway * 1.8);
  ctx.quadraticCurveTo(-26, -3.5 + tailSway, -13, -2.5);
  ctx.closePath();
  ctx.fillStyle = vGrad(ctx, -11, -2, [[0, GATOR.light], [0.4, GATOR.skin], [1, GATOR.dark]]);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 0.7;
  ctx.stroke();
  ctx.fillStyle = GATOR.scute;
  for (let i = 0; i < 6; i++) {
    const t = i / 6;
    const x = -14 - t * 21;
    const y = -10.3 + t * 3.6 + tailSway * t * 1.4;
    ctx.beginPath();
    ctx.moveTo(x - 1.2, y + 0.4);
    ctx.lineTo(x, y - 1.6 * (1 - t * 0.6));
    ctx.lineTo(x + 1.2, y + 0.4);
    ctx.fill();
  }

  // Body.
  ellipse(ctx, 0, -6.5, 15, 5, vGrad(ctx, -11.5, -1.5, [[0, GATOR.light], [0.35, GATOR.skin], [0.8, GATOR.dark], [1, GATOR.belly]]));
  ctx.fillStyle = GATOR.scute;
  for (let i = 0; i < 8; i++) {
    const x = -11 + i * 3.2;
    ellipse(ctx, x, -11 + Math.abs(x) * 0.02, 1.2, 0.9, GATOR.scute, 0, null);
    ellipse(ctx, x + 1.4, -9.3, 0.9, 0.6, '#3b5126', 0, null);
  }

  // Head and jaws.
  const hinge = { x: 14, y: -6.5 };
  const open = attack ? 0.42 : 0;
  // Lower jaw.
  ctx.save();
  ctx.translate(hinge.x, hinge.y);
  ctx.rotate(open * 0.7);
  ctx.beginPath();
  ctx.moveTo(-1, 0);
  ctx.lineTo(19, 1.2);
  ctx.quadraticCurveTo(20, 3, 17, 3.4);
  ctx.lineTo(-1, 4.5);
  ctx.closePath();
  ctx.fillStyle = GATOR.belly;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 0.6;
  ctx.stroke();
  if (attack) {
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 6; i++) ctx.fillRect(3 + i * 2.6, 0.2, 0.7, -1.4);
  }
  ctx.restore();
  // Mouth inside.
  if (attack) {
    ctx.beginPath();
    ctx.moveTo(hinge.x, hinge.y);
    ctx.lineTo(hinge.x + 17, hinge.y - 7);
    ctx.lineTo(hinge.x + 17, hinge.y + 7);
    ctx.closePath();
    ctx.fillStyle = '#d98a8a';
    ctx.fill();
  }
  // Upper jaw and skull.
  ctx.save();
  ctx.translate(hinge.x, hinge.y);
  ctx.rotate(-open);
  ctx.beginPath();
  ctx.moveTo(-3, -4.8);
  ctx.quadraticCurveTo(6, -5.2, 19.5, -1.6);
  ctx.quadraticCurveTo(21, 0, 19, 0.8);
  ctx.lineTo(-2, 1.4);
  ctx.closePath();
  ctx.fillStyle = vGrad(ctx, -5, 1.5, [[0, GATOR.light], [0.5, GATOR.skin], [1, GATOR.dark]]);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 0.7;
  ctx.stroke();
  // Teeth along the closed jaw line.
  ctx.fillStyle = '#f4f1e0';
  for (let i = 0; i < 6; i++) {
    const x = 3 + i * 2.6;
    ctx.beginPath();
    ctx.moveTo(x, 0.6);
    ctx.lineTo(x + 0.5, attack ? 2.4 : 1.9);
    ctx.lineTo(x + 1, 0.6);
    ctx.fill();
  }
  // Nostril bump and eye.
  ellipse(ctx, 18.3, -2.2, 1.3, 0.9, GATOR.skin);
  ellipse(ctx, 18.6, -2.5, 0.45, 0.3, '#111', 0, null);
  ellipse(ctx, 3.5, -5.2, 2.2, 1.7, GATOR.skin);
  ellipse(ctx, 3.8, -5.6, 1.2, 0.9, '#e8d23a', 0, '#111', 0.35);
  ellipse(ctx, 3.9, -5.6, 0.25, 0.8, '#111', 0, null);
  ctx.restore();

  // Near legs: short and sprawled.
  leg(ctx, 9, -4, 3.5, 3.2, swing(0) - 0.4, 0.9, 2.8, GATOR.skin, GATOR.dark);
  leg(ctx, -10, -4, 3.5, 3.4, swing(Math.PI) - 0.4, 0.9, 3, GATOR.skin, GATOR.dark);
}

// ───────────────────────────── rat ─────────────────────────────

const RAT = { fur: '#6d6259', dark: '#3e3631', light: '#9a8f84', belly: '#b8ab9b', pink: '#d99a9a' };

/** Sewer rat: hunched body, pointed snout, round ears and a long bare tail. */
function paintRat(ctx: Ctx, phase: number, attack: boolean): void {
  const bob = attack ? 0 : Math.abs(Math.sin(phase)) * -0.8;
  ctx.save();
  ctx.translate(0, bob);
  const swing = (o: number) => (attack ? 0 : Math.sin(phase + o) * 0.8);
  // Tail: a long thin curve trailing behind, flicking as it runs.
  const flick = attack ? -2 : Math.sin(phase * 2) * 1.5;
  ctx.beginPath();
  ctx.moveTo(-6, -3.5);
  ctx.quadraticCurveTo(-11, -1 + flick, -15, -2.5 - flick * 0.5);
  ctx.strokeStyle = 'rgba(60,30,30,0.6)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.strokeStyle = RAT.pink;
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // Far legs.
  leg(ctx, 3.5, -3, 1.6, 1.8, swing(Math.PI), 0.3, 1, RAT.dark, RAT.pink);
  leg(ctx, -3.5, -3, 1.6, 1.8, swing(0), 0.5, 1.1, RAT.dark, RAT.pink);
  // Body: a hunched teardrop, rearing up when it bites.
  ctx.save();
  if (attack) {
    ctx.translate(-3, -2);
    ctx.rotate(-0.45);
    ctx.translate(3, 2);
  }
  const body = vGrad(ctx, -8.5, -1.5, [
    [0, RAT.dark],
    [0.45, RAT.fur],
    [0.85, RAT.light],
    [1, RAT.belly],
  ]);
  ctx.beginPath();
  ctx.moveTo(-7, -3);
  ctx.quadraticCurveTo(-7.5, -8.5, -1, -8.5);
  ctx.quadraticCurveTo(5, -8.2, 7, -5.5);
  ctx.quadraticCurveTo(7.5, -2.2, 4, -2);
  ctx.quadraticCurveTo(-2, -1.4, -5.5, -1.8);
  ctx.quadraticCurveTo(-7, -2, -7, -3);
  ctx.closePath();
  ctx.fillStyle = body;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 0.5;
  ctx.stroke();
  // Ragged fur along the back.
  ctx.strokeStyle = 'rgba(30,25,22,0.45)';
  ctx.lineWidth = 0.35;
  for (const fx of [-5, -3, -1, 1, 3]) {
    ctx.beginPath();
    ctx.moveTo(fx, -8);
    ctx.lineTo(fx - 0.6, -8.9);
    ctx.stroke();
  }
  // Head with a pointed snout, a round ear and a beady eye.
  const hx = 7.2;
  const hy = -5.6;
  ctx.beginPath();
  ctx.moveTo(hx - 2.5, hy - 2.4);
  ctx.quadraticCurveTo(hx + 1.5, hy - 2.6, hx + 4.6, hy + 0.6);
  ctx.quadraticCurveTo(hx + 1.5, hy + 2.6, hx - 2.5, hy + 2.2);
  ctx.closePath();
  ctx.fillStyle = vGrad(ctx, hy - 2.5, hy + 2.5, [[0, RAT.fur], [1, RAT.belly]]);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 0.45;
  ctx.stroke();
  ellipse(ctx, hx + 4.6, hy + 0.6, 0.7, 0.6, RAT.pink, 0, null);
  ellipse(ctx, hx - 1.4, hy - 2.6, 1.5, 1.6, RAT.pink, 0, OUTLINE, 0.4);
  ellipse(ctx, hx - 1.4, hy - 2.6, 0.8, 0.9, '#a86f6f', 0, null);
  ellipse(ctx, hx + 0.8, hy - 0.6, 0.55, 0.55, '#120808', 0, null);
  ellipse(ctx, hx + 0.95, hy - 0.75, 0.2, 0.2, 'rgba(255,255,255,0.8)', 0, null);
  // Whiskers.
  ctx.strokeStyle = 'rgba(230,225,215,0.55)';
  ctx.lineWidth = 0.2;
  for (const d of [-0.5, 0.4]) {
    ctx.beginPath();
    ctx.moveTo(hx + 3.8, hy + 0.6);
    ctx.lineTo(hx + 6.5, hy + 0.6 + d * 2);
    ctx.stroke();
  }
  if (attack) {
    // Open mouth with yellow incisors.
    ctx.fillStyle = '#2a0f0f';
    ctx.beginPath();
    ctx.moveTo(hx + 1.5, hy + 1.2);
    ctx.lineTo(hx + 4.4, hy + 1.4);
    ctx.lineTo(hx + 2.2, hy + 2.6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e8d27a';
    ctx.fillRect(hx + 3.4, hy + 1.2, 0.5, 0.9);
  }
  ctx.restore();
  // Near legs (front paws up when rearing).
  if (attack) {
    leg(ctx, 4, -5, 1.6, 1.6, 1.3, -0.6, 1.1, RAT.fur, RAT.pink);
    leg(ctx, -3, -3, 1.6, 1.8, -0.2, 0.5, 1.3, RAT.fur, RAT.pink);
  } else {
    leg(ctx, 4, -3, 1.6, 1.8, swing(0), 0.3, 1.1, RAT.fur, RAT.pink);
    leg(ctx, -3, -3, 1.6, 1.8, swing(Math.PI), 0.5, 1.3, RAT.fur, RAT.pink);
  }
  ctx.restore();
}

// ───────────────────────────── dens ─────────────────────────────

export const DEN_ART = { w: 64, h: 36 };

/** Ground decal for a den, centred on the den. */
export function paintDen(species: Species): SpriteArt {
  const { w, h } = DEN_ART;
  const [canvas, ctx] = canvasFor(w, h, w / 2, h / 2);
  let seed = species.length * 97;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  if (species === 'tiger') {
    // Flattened, trampled earth with a few bones.
    const ground = ctx.createRadialGradient(0, 0, 2, 0, 0, 28);
    ground.addColorStop(0, 'rgba(92,70,40,0.85)');
    ground.addColorStop(0.7, 'rgba(110,88,50,0.55)');
    ground.addColorStop(1, 'rgba(110,88,50,0)');
    ellipse(ctx, 0, 0, 29, 15, ground, 0, null);
    ctx.strokeStyle = 'rgba(150,140,70,0.8)';
    ctx.lineWidth = 0.8;
    for (let i = 0; i < 26; i++) {
      const a = rand() * Math.PI * 2;
      const r = 18 + rand() * 6;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r * 0.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * 3, y + Math.sin(a) * 1.2 - 1);
      ctx.stroke();
    }
    bone(ctx, -9, 2, 0.4);
    bone(ctx, 6, -3, -0.7);
    bone(ctx, 11, 5, 1.2, 0.7);
    // A skull.
    ellipse(ctx, -2, 6, 2.6, 2, '#e9e2cc', 0, 'rgba(60,50,40,0.7)', 0.5);
    ellipse(ctx, -2.8, 6, 0.6, 0.5, '#3a3226', 0, null);
    ellipse(ctx, -1.2, 6, 0.6, 0.5, '#3a3226', 0, null);
  } else if (species === 'wolf') {
    // A trampled hollow in the snow under the pines, with bones and a few tufts of fur.
    const ground = ctx.createRadialGradient(0, 0, 2, 0, 0, 28);
    ground.addColorStop(0, 'rgba(150,160,175,0.85)');
    ground.addColorStop(0.65, 'rgba(190,200,214,0.6)');
    ground.addColorStop(1, 'rgba(210,220,232,0)');
    ellipse(ctx, 0, 0, 29, 15, ground, 0, null);
    ellipse(ctx, 0, 1, 15, 7, 'rgba(120,112,104,0.55)', 0, null);
    for (let i = 0; i < 18; i++) {
      // paw prints
      const a = rand() * Math.PI * 2;
      const r = 14 + rand() * 12;
      ellipse(ctx, Math.cos(a) * r, Math.sin(a) * r * 0.5, 1.1, 0.7, 'rgba(110,120,136,0.6)', 0, null);
    }
    bone(ctx, -8, 1, 0.3);
    bone(ctx, 7, -2, -0.9);
    bone(ctx, 3, 4, 1.4, 0.7);
    ctx.strokeStyle = 'rgba(120,120,124,0.8)';
    ctx.lineWidth = 0.6;
    for (let i = 0; i < 6; i++) {
      const x = (rand() - 0.5) * 20;
      const y = (rand() - 0.5) * 8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 1.5, y - 1);
      ctx.stroke();
    }
  } else if (species === 'rat') {
    // A storm drain in the pavement, with spilled rubbish and gnawed scraps round it.
    ellipse(ctx, 0, 1, 26, 12, 'rgba(40,36,30,0.35)', 0, null);
    ctx.fillStyle = '#4a4846';
    ctx.fillRect(-10, -5, 20, 10);
    ctx.fillStyle = '#121110';
    for (let i = 0; i < 6; i++) ctx.fillRect(-8.5 + i * 3, -3.6, 1.7, 7.2);
    ctx.strokeStyle = '#8a8680';
    ctx.lineWidth = 0.7;
    ctx.strokeRect(-10, -5, 20, 10);
    // Bin bags.
    for (const [bx, by, r] of [[-15, -3, 4.5], [-12, 3, 3.6], [14, -2, 4]] as [number, number, number][]) {
      ellipse(ctx, bx, by, r, r * 0.8, vGrad(ctx, by - r, by + r, [[0, '#3c3e44'], [0.5, '#1d1e22'], [1, '#0d0d10']]), 0, 'rgba(0,0,0,0.6)', 0.4);
      ellipse(ctx, bx - r * 0.3, by - r * 0.4, r * 0.3, r * 0.15, 'rgba(255,255,255,0.25)', -0.4, null);
    }
    // Scraps of paper, peel and a can.
    for (let i = 0; i < 12; i++) {
      const a = rand() * Math.PI * 2;
      const r = 12 + rand() * 12;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r * 0.5;
      ctx.fillStyle = ['#d8d2c0', '#c9a640', '#8a5a3a', '#b8c4c8'][i % 4];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rand() * 3);
      ctx.fillRect(-1.2, -0.6, 2.4, 1.2);
      ctx.restore();
    }
    ellipse(ctx, 6, 7, 1.6, 1, '#b02a2a', 0.4, 'rgba(0,0,0,0.6)', 0.3);
  } else if (species === 'scorpion') {
    // A burrow: a ring of piled sand round a dark hole, with pebbles and a bleached rib cage.
    ellipse(ctx, 0, 0, 22, 11, 'rgba(214,180,120,0.9)', 0, null);
    ellipse(ctx, 0, -1, 17, 8, 'rgba(236,206,150,0.9)', 0, null);
    const hole = ctx.createRadialGradient(0, 0, 1, 0, 0, 10);
    hole.addColorStop(0, '#120a04');
    hole.addColorStop(0.7, '#3d2612');
    hole.addColorStop(1, 'rgba(110,80,40,0.8)');
    ellipse(ctx, 0, 0.5, 10, 4.8, hole, 0, null);
    for (let i = 0; i < 9; i++) {
      const a = rand() * Math.PI * 2;
      const r = 16 + rand() * 10;
      ellipse(ctx, Math.cos(a) * r, Math.sin(a) * r * 0.5, 1 + rand() * 1.2, 0.8 + rand() * 0.6, '#9a8a70', 0, 'rgba(50,40,30,0.6)', 0.4);
    }
    ctx.strokeStyle = '#ece6d2';
    ctx.lineWidth = 0.9;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(18 + i * 2, 7);
      ctx.quadraticCurveTo(20 + i * 2, 3, 22 + i * 2, 7);
      ctx.stroke();
    }
    bone(ctx, 17, 8, 0, 1.1);
  } else {
    // A nest of mud, reeds and twigs with eggs on top.
    ellipse(ctx, 0, 2, 22, 11, 'rgba(70,58,34,0.95)', 0, null);
    ellipse(ctx, 0, 0, 17, 8, vGrad(ctx, -8, 8, [[0, '#7b6a40'], [1, '#4b3d22']]), 0, null);
    ctx.lineWidth = 0.8;
    for (let i = 0; i < 34; i++) {
      const a = rand() * Math.PI * 2;
      const r = 8 + rand() * 12;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r * 0.5;
      ctx.strokeStyle = rand() < 0.5 ? '#a89660' : '#6f7b3e';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rand() - 0.5) * 7, y + (rand() - 0.5) * 2.5);
      ctx.stroke();
    }
    for (const [ex, ey] of [[-3, -1.5], [1.5, -2], [0, 0.5], [4, 0]] as [number, number][]) {
      ellipse(ctx, ex, ey, 2, 1.5, vGrad(ctx, ey - 1.5, ey + 1.5, [[0, '#fbf8ec'], [1, '#d6cfb4']]), 0, 'rgba(60,50,30,0.6)', 0.4);
    }
  }
  return { canvas, originX: 0.5, originY: 0.5 };
}

function bone(ctx: Ctx, x: number, y: number, angle: number, scale = 1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  ctx.strokeStyle = 'rgba(60,50,40,0.7)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-3.5, 0);
  ctx.lineTo(3.5, 0);
  ctx.stroke();
  ctx.strokeStyle = '#ede6d0';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  for (const ex of [-3.8, 3.8]) {
    ellipse(ctx, ex, -0.7, 1, 0.8, '#ede6d0', 0, 'rgba(60,50,40,0.6)', 0.35);
    ellipse(ctx, ex, 0.7, 1, 0.8, '#ede6d0', 0, 'rgba(60,50,40,0.6)', 0.35);
  }
  ctx.restore();
}

/** All creature and den textures: creature_<species>_<0..3|attack>, den_<species>. */
export function creatureTextures(): [string, SpriteArt][] {
  const out: [string, SpriteArt][] = [];
  for (const species of ['tiger', 'scorpion', 'alligator', 'wolf', 'rat'] as Species[]) {
    for (let f = 0; f < CREATURE_FRAMES; f++) out.push([`creature_${species}_${f}`, paintCreature(species, f)]);
    out.push([`creature_${species}_attack`, paintCreature(species, 'attack')]);
    out.push([`den_${species}`, paintDen(species)]);
  }
  return out;
}
