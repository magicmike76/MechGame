import { type MechClassId, Rng } from '@mech/shared';
import { type SpriteArt, shade } from './sprites.ts';

/**
 * Mech art for the three-quarter view, painted in code after the reference pictures:
 *   Scout   – squat gunmetal walker, brass front hatch, twin rocket-pod boxes, bird legs on tread feet
 *   Striker – white and yellow, rounded cockpit nose with a blue windscreen, missile hump, wing gun pods
 *   Warden  – blue, gorilla-shaped, gold chest hatch, rifle in one hand and a claw on the other
 *   Breaker – red, two big launcher boxes on top, glass canopy, rotary machine gun, clawed bird legs
 *   Titan   – dark armoured fortress on tank-track feet, missile tubes, sensor wing, heavy cannon
 *
 * Three views: FRONT (facing down the screen: you see the canopy; also how parked mechs stand),
 * BACK (facing up: thrusters and engine), and SIDE (facing right; mirrored for left). Each view
 * has 4 walk frames; front and side also have a canopy-open pose for climbing in and out.
 * In the side view the weapon arm is a separate sprite that rotates toward the aim.
 *
 * Team colour: every texture has a matching "_trim" layer holding only the stripes and lights,
 * painted white and with everything in front of it cut away. The game tints it with the colour
 * of whoever is piloting (grey when empty), so the same mech shows blue, red, yellow or green.
 *
 * Painted at 2x resolution and shown at half scale, so they stay sharp when the camera zooms in.
 * Heights follow the game scale (1 px ≈ 0.5 ft): Scout 40 px (20 ft) … Titan 100 px (50 ft).
 */

type Ctx = CanvasRenderingContext2D;
type Pt = [number, number];
export type MechView = 'front' | 'side' | 'back';

/** Texture pixels per world pixel. Sprites must be shown at 1 / ART_RES scale. */
export const ART_RES = 2;
export const WALK_FRAMES = 8;
export const MECH_VIEWS: MechView[] = ['front', 'side', 'back'];

/** Points are measured from the feet: x forward (side view) or right (front view), y up (world px). */
export interface MechArtInfo {
  width: number;
  height: number;
  /** Where the side-view weapon arm attaches. */
  shoulder: { x: number; y: number };
  /** Where jetpack / thruster flames come out (side view; front/back use x = 0). */
  thruster: { x: number; y: number };
  /** The cockpit hatch: where the pilot climbs in (side view x; height used for front too). */
  cockpit: { x: number; y: number };
}

/** How mechs are painted: surface detail on or off, and how worn they look. */
export interface MechStyle {
  detail: boolean;
  wear: number;
}
export const MECH_STYLE: MechStyle = { detail: true, wear: 0 };
/** Wear levels a mech can show (0 = factory fresh .. 2 = battered). */
export const WEAR_LEVELS = 3;

/** Texture key suffix for a wear level ('' for fresh). */
export const wearSuffix = (wear: number) => (wear > 0 ? `_w${wear}` : '');

/** Wear level shown for the armour left: worn below 70%, battered below 35%. */
export const wearFor = (hpFraction: number) => (hpFraction < 0.35 ? 2 : hpFraction < 0.7 ? 1 : 0);

const STEEL = { light: '#a9b0b6', mid: '#6d747b', dark: '#3c4146', darker: '#22262a' };
const INK = 'rgba(12,12,10,0.7)';
/** Colour of the trim on the body layer (hidden under the tinted trim layer in the game). */
const NEUTRAL_TRIM = '#9aa1a8';

/**
 * Wraps the canvas. In the trim pass, ordinary shapes erase (so nearer parts hide the trim behind
 * them) and only trim stripes and team lights are painted, in white.
 */
class Pen {
  readonly ctx: Ctx;
  readonly trimPass: boolean;
  /** Surface detail (bevels, seams, grain, weathering) and battle wear 0 (clean) .. 2 (battered). */
  readonly detail: boolean;
  readonly wear: number;
  /** Seed for this mech and view; each part drawn gets the next number, so a part's marks stay put from frame to frame. */
  readonly seed: number;
  part = 0;
  constructor(ctx: Ctx, trimPass: boolean, style: MechStyle = MECH_STYLE, seed = 1) {
    this.ctx = ctx;
    this.trimPass = trimPass;
    this.detail = style.detail;
    this.wear = style.wear;
    this.seed = seed;
  }
  /** Before drawing a normal part. */
  solid(): Ctx {
    this.ctx.globalCompositeOperation = this.trimPass ? 'destination-out' : 'source-over';
    return this.ctx;
  }
  /** Before drawing a trim part. */
  tone(): Ctx {
    this.ctx.globalCompositeOperation = 'source-over';
    return this.ctx;
  }
}

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * ART_RES);
  c.height = Math.ceil(h * ART_RES);
  const ctx = c.getContext('2d')!;
  ctx.scale(ART_RES, ART_RES);
  ctx.lineJoin = 'round';
  return [c, ctx];
}

function lin(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, stops: string[]): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((c, i) => g.addColorStop(i / Math.max(1, stops.length - 1), c));
  return g;
}

function path(ctx: Ctx, pts: Pt[]): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function poly(pen: Pen, pts: Pt[], fill: string | CanvasGradient, stroke: string | null = INK, width = 0.7, finish = true): void {
  const ctx = pen.solid();
  path(ctx, pts);
  ctx.fillStyle = fill;
  ctx.fill();
  if (finish) surface(pen, () => path(ctx, pts), bounds(pts));
  if (stroke) {
    ctx.globalCompositeOperation = pen.trimPass ? 'destination-out' : 'source-over';
    path(ctx, pts);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

type Bounds = { x0: number; y0: number; x1: number; y1: number };

/**
 * Makes a flat painted part look like a real armour plate: bevelled edges (lit upper left, shadowed
 * lower right), panel seams with rivets, a metallic sheen, occlusion toward its bottom, grain and
 * grime. With battle wear: paint chipped to bare metal along the edges, scratches, then bullet
 * dents, scorch and rust streaks. Everything is clipped to the part and seeded by the part, so the
 * marks move with it from frame to frame.
 */
function surface(pen: Pen, shape: () => void, b: Bounds, kind: 'armor' | 'trim' = 'armor'): void {
  const id = pen.part++;
  if (!pen.detail) return;
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  if (w < 1.2 || h < 1.2) return;
  const ctx = pen.ctx;
  const rng = new Rng(pen.seed * 131 + id * 7919);
  const area = w * h;
  const pick = () => [rng.float(b.x0, b.x1), rng.float(b.y0, b.y1)] as Pt;
  // Chips get their own sequence so the body and team-colour layers chip in the same places.
  // Wear gathers on edges and corners, where things knock against the plate.
  const chipRng = new Rng(pen.seed * 131 + id * 7919 + 17);
  const chipAt = (): Pt => {
    const e = Math.min(1.6, w * 0.3, h * 0.3);
    switch (chipRng.int(0, 4)) {
      case 0:
        return [chipRng.float(b.x0, b.x1), b.y0 + chipRng.float(0, e)];
      case 1:
        return [chipRng.float(b.x0, b.x1), b.y1 - chipRng.float(0, e)];
      case 2:
        return [b.x0 + chipRng.float(0, e), chipRng.float(b.y0, b.y1)];
      case 3:
        return [b.x1 - chipRng.float(0, e), chipRng.float(b.y0, b.y1)];
      default:
        return [chipRng.float(b.x0, b.x1), chipRng.float(b.y0, b.y1)];
    }
  };
  const chipCount = pen.wear === 0 ? 0 : Math.round((2 * (w + h)) / (pen.wear === 1 ? 9 : 4));
  ctx.save();
  shape();
  ctx.clip();
  if (pen.trimPass) {
    // The team-colour layer loses its paint where the body below shows chips.
    if (kind === 'trim' && chipCount > 0) {
      ctx.globalCompositeOperation = 'destination-out';
      chips(ctx, chipRng, chipAt, chipCount, true);
    }
    ctx.restore();
    return;
  }
  ctx.globalCompositeOperation = 'source-over';
  // Thin parts (paint stripes, slats) only get a fine lit edge: bevels would swallow their colour.
  if (Math.min(w, h) < 3.5) {
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(b.x0, b.y0, w, Math.min(0.5, h * 0.3));
  } else {
    plate(ctx, rng, shape, b, kind === 'armor');
  }
  // Occlusion low on the part.
  const g = ctx.createLinearGradient(0, b.y0, 0, b.y1);
  g.addColorStop(0.45, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.2)');
  ctx.fillStyle = g;
  ctx.fillRect(b.x0, b.y0, w, h);
  // Grain and grime.
  for (let i = 0; i < area / 5; i++) {
    const [x, y] = pick();
    ctx.fillStyle = rng.chance(0.5) ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, y, 0.5, 0.5);
  }
  if (h > 4) {
    // Dirt run down from the top edge.
    for (let i = 0; i < w / 6; i++) {
      const x = rng.float(b.x0, b.x1);
      const len = rng.float(h * 0.2, h * 0.7);
      const s = ctx.createLinearGradient(0, b.y0, 0, b.y0 + len);
      s.addColorStop(0, 'rgba(40,32,24,0.16)');
      s.addColorStop(1, 'rgba(40,32,24,0)');
      ctx.fillStyle = s;
      ctx.fillRect(x, b.y0, rng.float(0.4, 1.2), len);
    }
  }
  // A few faint old scratches even on a fresh mech.
  scratches(ctx, rng, pick, Math.round(area / 160), 0.25);
  if (pen.wear >= 1) {
    chips(ctx, chipRng, chipAt, chipCount, false);
    scratches(ctx, rng, pick, Math.round(area / (pen.wear === 1 ? 45 : 22)), 0.5);
  }
  if (pen.wear >= 2) {
    // Bullet dents: dark pits lit on their lower-right rim.
    for (let i = 0; i < area / 80; i++) {
      const [x, y] = pick();
      const r = rng.float(0.5, 1.1);
      ctx.fillStyle = 'rgba(10,10,10,0.6)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 0.35;
      ctx.beginPath();
      ctx.arc(x, y, r, 0.1, 1.6);
      ctx.stroke();
    }
    // Scorch and rust streaks.
    for (let i = 0; i < Math.max(1, area / 150); i++) {
      const [x, y] = pick();
      const r = rng.float(2.5, 6);
      const sc = ctx.createRadialGradient(x, y, 0, x, y, r);
      sc.addColorStop(0, 'rgba(18,14,10,0.55)');
      sc.addColorStop(1, 'rgba(18,14,10,0)');
      ctx.fillStyle = sc;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < area / 90; i++) {
      const [x, y] = pick();
      const len = rng.float(2, 7);
      const rs = ctx.createLinearGradient(0, y, 0, y + len);
      rs.addColorStop(0, 'rgba(126,62,24,0.5)');
      rs.addColorStop(1, 'rgba(126,62,24,0)');
      ctx.fillStyle = rs;
      ctx.fillRect(x, y, rng.float(0.4, 0.9), len);
    }
  }
  ctx.restore();
}

/** Bevels, panel seams with rivets, a stencil now and then, and a metallic sheen (inside the part's clip). */
function plate(ctx: Ctx, rng: Rng, shape: () => void, b: Bounds, seamsToo: boolean): void {
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  const area = w * h;
  ctx.lineWidth = 1.3;
  ctx.translate(0.6, 0.7);
  shape();
  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.stroke();
  ctx.translate(-1.2, -1.4);
  shape();
  ctx.strokeStyle = 'rgba(0,0,0,0.42)';
  ctx.stroke();
  ctx.translate(0.6, 0.7);
  if (seamsToo && area > 50) {
    for (let k = 0; k < (area > 250 ? 2 : 1); k++) {
      const across = w > h ? rng.chance(0.75) : rng.chance(0.25);
      const seam = (x0: number, y0: number, x1: number, y1: number, dx: number, dy: number) => {
        ctx.lineWidth = 0.4;
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.beginPath();
        ctx.moveTo(x0 + dx, y0 + dy);
        ctx.lineTo(x1 + dx, y1 + dy);
        ctx.stroke();
      };
      if (across) {
        const x = b.x0 + w * rng.float(0.3, 0.7);
        seam(x, b.y0, x, b.y1, 0.45, 0);
        for (let y = b.y0 + 1.6; y < b.y1 - 1; y += 2.6) rivet(ctx, x - 1, y);
      } else {
        const y = b.y0 + h * rng.float(0.35, 0.7);
        seam(b.x0, y, b.x1, y, 0, 0.45);
        for (let x = b.x0 + 1.6; x < b.x1 - 1; x += 2.6) rivet(ctx, x, y - 1);
      }
    }
    // Now and then a small stencil marking (a serial number or warning plate).
    if (area > 120 && rng.chance(0.4)) {
      const x = b.x0 + w * rng.float(0.15, 0.5);
      const y = b.y0 + h * rng.float(0.2, 0.5);
      ctx.fillStyle = 'rgba(240,236,220,0.5)';
      for (let k = 0; k < 4; k++) ctx.fillRect(x + k * 1.1, y, 0.7, rng.chance(0.5) ? 1.1 : 0.7);
      ctx.fillRect(x, y + 1.6, 3.5, 0.35);
    }
  }
  const hl = ctx.createRadialGradient(b.x0 + w * 0.3, b.y0 + h * 0.25, 0, b.x0 + w * 0.3, b.y0 + h * 0.25, Math.max(w, h) * 0.55);
  hl.addColorStop(0, 'rgba(255,255,255,0.16)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  ctx.fillRect(b.x0, b.y0, w, h);
}

function rivet(ctx: Ctx, x: number, y: number): void {
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(x + 0.15, y + 0.2, 0.55, 0.55);
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.fillRect(x, y, 0.5, 0.5);
}

/** Paint chipped down to bare steel: a dull grey fleck with a dark lower edge. erase = cut holes instead. */
function chips(ctx: Ctx, rng: Rng, pick: () => Pt, n: number, erase: boolean): void {
  for (let i = 0; i < n; i++) {
    const [x, y] = pick();
    const r = rng.float(0.35, 1.1);
    const pts: Pt[] = [];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + rng.float(-0.3, 0.3);
      const rr = r * rng.float(0.5, 1.2);
      pts.push([x + Math.cos(a) * rr * 1.4, y + Math.sin(a) * rr]);
    }
    const tone = rng.chance(0.6);
    if (erase) {
      ctx.fillStyle = '#000';
      path(ctx, pts);
      ctx.fill();
      continue;
    }
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    path(ctx, pts.map(([px, py]) => [px + 0.3, py + 0.4] as Pt));
    ctx.fill();
    ctx.fillStyle = tone ? 'rgba(150,154,158,0.9)' : 'rgba(112,116,120,0.9)';
    path(ctx, pts);
    ctx.fill();
  }
}

/** Thin bright scratches with a dark groove beside them. */
function scratches(ctx: Ctx, rng: Rng, pick: () => Pt, n: number, strength: number): void {
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const [x, y] = pick();
    const a = rng.float(-0.6, 0.6) + (rng.chance(0.3) ? Math.PI / 2 : 0);
    const len = rng.float(1.5, 5);
    const x1 = x + Math.cos(a) * len;
    const y1 = y + Math.sin(a) * len;
    ctx.lineWidth = 0.35;
    ctx.strokeStyle = `rgba(0,0,0,${0.4 * strength})`;
    ctx.beginPath();
    ctx.moveTo(x, y + 0.35);
    ctx.lineTo(x1, y1 + 0.35);
    ctx.stroke();
    ctx.strokeStyle = `rgba(230,234,238,${0.8 * strength})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
}

const bounds = (pts: Pt[]) => {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
};

/** A shaded polygon: lit from the top-left, darker toward the bottom. */
function shaded(pen: Pen, pts: Pt[], light: string, dark: string): void {
  const b = bounds(pts);
  poly(pen, pts, lin(pen.ctx, b.x0, b.y0, b.x1 * 0.3 + b.x0 * 0.7, b.y1, [light, dark]));
}

function box(pen: Pen, x: number, y: number, w: number, h: number, light: string, dark: string, r = 1.5): void {
  const ctx = pen.solid();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
  ctx.fillStyle = lin(ctx, x, y, x + w * 0.3, y + h, [light, dark]);
  ctx.fill();
  const shape = () => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
  };
  surface(pen, shape, { x0: x, y0: y, x1: x + w, y1: y + h });
  ctx.globalCompositeOperation = pen.trimPass ? 'destination-out' : 'source-over';
  shape();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.7;
  ctx.stroke();
}

function rect(pen: Pen, x: number, y: number, w: number, h: number, color: string): void {
  const ctx = pen.solid();
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function circle(pen: Pen, x: number, y: number, r: number, color: string | CanvasGradient, stroke: string | null = null): void {
  const ctx = pen.solid();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }
}

function line(pen: Pen, pts: Pt[], color: string, width: number): void {
  const ctx = pen.solid();
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.stroke();
}

/** An armoured limb segment from one joint to the next. */
function limb(pen: Pen, x0: number, y0: number, x1: number, y1: number, w: number, light: string, dark: string): void {
  const ctx = pen.solid();
  const len = Math.hypot(x1 - x0, y1 - y0);
  ctx.save();
  ctx.translate(x0, y0);
  ctx.rotate(Math.atan2(y1 - y0, x1 - x0));
  ctx.beginPath();
  ctx.roundRect(-w * 0.3, -w / 2, len + w * 0.6, w, w * 0.35);
  ctx.fillStyle = lin(ctx, 0, -w / 2, 0, w / 2, [light, dark]);
  ctx.fill();
  const shape = () => {
    ctx.beginPath();
    ctx.roundRect(-w * 0.3, -w / 2, len + w * 0.6, w, w * 0.35);
  };
  surface(pen, shape, { x0: -w * 0.3, y0: -w / 2, x1: len + w * 0.3, y1: w / 2 });
  ctx.globalCompositeOperation = pen.trimPass ? 'destination-out' : 'source-over';
  shape();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.7;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(w * 0.2, w * 0.12);
  ctx.lineTo(len - w * 0.2, w * 0.12);
  ctx.stroke();
  ctx.restore();
}

function joint(pen: Pen, x: number, y: number, r: number): void {
  const g = pen.ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  g.addColorStop(0, '#7b8087');
  g.addColorStop(1, '#1d1f22');
  circle(pen, x, y, r, g, INK);
}

function bolts(pen: Pen, pts: Pt[]): void {
  for (const [x, y] of pts) rect(pen, x - 0.4, y - 0.4, 0.8, 0.8, 'rgba(255,255,255,0.35)');
}

/** Panel seams (thin dark lines). */
function seams(pen: Pen, segments: [Pt, Pt][]): void {
  for (const [a, b] of segments) line(pen, [a, b], 'rgba(0,0,0,0.35)', 0.45);
}

/** Fixed paint stripe (not team coloured), e.g. the Striker's yellow. */
function stripe(pen: Pen, pts: Pt[], color: string): void {
  const b = bounds(pts);
  poly(pen, pts, lin(pen.ctx, 0, b.y0, 0, b.y1, [shade(color, 1.25), shade(color, 0.75)]), INK, 0.5);
}

/** Team-colour trim stripe: neutral on the body layer, white on the trim layer. */
function trim(pen: Pen, pts: Pt[]): void {
  const b = bounds(pts);
  const ctx = pen.trimPass ? pen.tone() : pen.solid();
  path(ctx, pts);
  ctx.fillStyle = pen.trimPass ? lin(ctx, 0, b.y0, 0, b.y1, ['#ffffff', '#b9b9b9']) : lin(ctx, 0, b.y0, 0, b.y1, [shade(NEUTRAL_TRIM, 1.15), shade(NEUTRAL_TRIM, 0.75)]);
  ctx.fill();
  surface(pen, () => path(ctx, pts), b, 'trim');
  ctx.globalCompositeOperation = 'source-over';
  path(ctx, pts);
  ctx.strokeStyle = pen.trimPass ? 'rgba(60,60,60,0.9)' : INK;
  ctx.lineWidth = 0.5;
  ctx.stroke();
}

const trimRect = (pen: Pen, x: number, y: number, w: number, h: number) => trim(pen, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);

function glowDot(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.2);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.3, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 2.2, 0, Math.PI * 2);
  ctx.fill();
}

/** A fixed-colour lamp (sensor eyes etc.). */
function light(pen: Pen, x: number, y: number, r: number, color: string): void {
  if (pen.trimPass) return;
  glowDot(pen.solid(), x, y, r, color);
}

/** A team-colour lamp. */
function teamLight(pen: Pen, x: number, y: number, r: number): void {
  glowDot(pen.trimPass ? pen.tone() : pen.solid(), x, y, r, pen.trimPass ? '#ffffff' : NEUTRAL_TRIM);
}

function glass(pen: Pen, pts: Pt[], tint: 'blue' | 'smoke' | 'gold'): void {
  const b = bounds(pts);
  const stops =
    tint === 'blue' ? ['#c9f0ff', '#3f97cf', '#0f2b44'] : tint === 'gold' ? ['#fff1b8', '#b98d2e', '#4a3508'] : ['#9fb4bd', '#33464f', '#0d1418'];
  poly(pen, pts, lin(pen.ctx, b.x0, b.y0, b.x1, b.y1, stops), 'rgba(8,12,16,0.85)', 0.7, false);
  if (pen.trimPass) return;
  if (pen.detail && pen.wear >= 2) {
    // Cracked glass.
    const ctx = pen.ctx;
    ctx.save();
    path(ctx, pts);
    ctx.clip();
    ctx.strokeStyle = 'rgba(230,245,255,0.7)';
    ctx.lineWidth = 0.3;
    const cx = b.x0 + (b.x1 - b.x0) * 0.65;
    const cy = b.y0 + (b.y1 - b.y0) * 0.55;
    for (let k = 0; k < 5; k++) {
      const a = k * 1.3 + 0.4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * 4, cy + Math.sin(a) * 3);
      ctx.stroke();
    }
    ctx.restore();
  }
  const ctx = pen.ctx;
  ctx.save();
  path(ctx, pts);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(b.x0 + 1, b.y0 + 3);
  ctx.lineTo(b.x0 + 4, b.y0 + 0.5);
  ctx.stroke();
  ctx.restore();
}

/** Front-facing gun muzzle (seen end-on). */
function muzzle(pen: Pen, x: number, y: number, r: number): void {
  circle(pen, x, y, r, lin(pen.ctx, x - r, y - r, x + r, y + r, [STEEL.light, STEEL.darker]), INK);
  circle(pen, x, y, r * 0.55, '#0b0c0e');
}

/** Rotary barrel cluster seen end-on. */
function rotary(pen: Pen, x: number, y: number, r: number): void {
  circle(pen, x, y, r, lin(pen.ctx, x - r, y - r, x + r, y + r, [STEEL.light, STEEL.darker]), INK);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    circle(pen, x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.2, '#0b0c0e');
  }
}

/** The dark cockpit seen through an open hatch: seat and screens. */
function cockpitInterior(pen: Pen, pts: Pt[]): void {
  poly(pen, pts, '#121518', 'rgba(0,0,0,0.9)', 0.7);
  if (pen.trimPass) return;
  const ctx = pen.ctx;
  const b = bounds(pts);
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  ctx.save();
  path(ctx, pts);
  ctx.clip();
  box(pen, b.x0 + w * 0.35, b.y0 + h * 0.2, w * 0.3, h * 0.75, '#3a3f45', '#1b1e21', 1);
  rect(pen, b.x0 + w * 0.08, b.y0 + h * 0.3, w * 0.2, Math.max(0.8, h * 0.15), '#5be3a0');
  rect(pen, b.x1 - w * 0.28, b.y0 + h * 0.3, w * 0.2, Math.max(0.8, h * 0.15), '#5be3a0');
  ctx.restore();
}

/**
 * The canopy. Closed, it's drawn in place. Open: the cockpit shows, and the hatch swings up on
 * its top edge (side view: rotates up; front view: folds up, so it looks shorter above the opening).
 */
function canopy(pen: Pen, view: MechView, pts: Pt[], open: boolean, draw: (pts: Pt[]) => void): void {
  if (!open) {
    draw(pts);
    return;
  }
  cockpitInterior(pen, pts);
  const ctx = pen.ctx;
  ctx.save();
  if (view === 'side') {
    const [hx, hy] = pts[0];
    ctx.translate(hx, hy);
    ctx.rotate(-1.15);
    draw(pts.map(([x, y]) => [x - hx, y - hy] as Pt));
  } else {
    const b = bounds(pts);
    ctx.translate(0, b.y0);
    ctx.scale(1, -0.45);
    draw(pts.map(([x, y]) => [x, y - b.y0] as Pt));
  }
  ctx.restore();
}

/** Walk cycle: [near foot offset, far foot offset, near lift, far lift]. */
function gait(frame: number, stride: number): [number, number, number, number] {
  const a = (frame / WALK_FRAMES) * Math.PI * 2;
  return [Math.sin(a) * stride, -Math.sin(a) * stride, Math.max(0, Math.cos(a)) * stride * 0.4, Math.max(0, -Math.cos(a)) * stride * 0.4];
}

type Colors = { light: string; dark: string };
type FootFn = (x: number, y: number) => void;

/** Side view, bird-style leg: hip → knee (forward) → ankle (back) → foot. */
function birdLeg(pen: Pen, hip: Pt, foot: Pt, size: number, c: Colors, drawFoot: FootFn): void {
  const [hx, hy] = hip;
  const [fx, fy] = foot;
  const h = hy - fy;
  const knee: Pt = [hx + size * 1.6 + (fx - hx) * 0.3, hy - h * 0.38];
  const ankle: Pt = [fx - size * 1.1, fy - size * 1.3];
  limb(pen, hx, hy, knee[0], knee[1], size * 1.25, c.light, c.dark);
  limb(pen, knee[0], knee[1], ankle[0], ankle[1], size, c.light, c.dark);
  limb(pen, ankle[0], ankle[1], fx, fy - size * 0.5, size * 0.8, STEEL.mid, STEEL.darker);
  joint(pen, knee[0], knee[1], Math.min(size * 0.7, 1.5 + size * 0.4));
  joint(pen, ankle[0], ankle[1], Math.min(size * 0.55, 1.2 + size * 0.3));
  joint(pen, hx, hy, Math.min(size * 0.75, 1.5 + size * 0.45));
  drawFoot(fx, fy);
}

/** Side view, straight leg (knee forward): hip → knee → foot. */
function walkerLeg(pen: Pen, hip: Pt, foot: Pt, size: number, c: Colors, drawFoot: FootFn): void {
  const [hx, hy] = hip;
  const [fx, fy] = foot;
  const knee: Pt = [(hx + fx) / 2 + Math.min(size * 1.2, 8), (hy + fy) / 2];
  limb(pen, hx, hy, knee[0], knee[1], size * 1.35, c.light, c.dark);
  limb(pen, knee[0], knee[1], fx, fy - size * 0.9, size * 1.1, c.light, c.dark);
  joint(pen, knee[0], knee[1], Math.min(size * 0.75, 2 + size * 0.4));
  joint(pen, hx, hy, Math.min(size * 0.8, 2 + size * 0.45));
  drawFoot(fx, fy);
}

/** Front / back view: two legs side by side; walking lifts them in turn. */
function legPair(pen: Pen, bx: number, by: number, hipY: number, spread: number, size: number, c: Colors, frame: number, stride: number, drawFoot: FootFn): void {
  const [, , l1, l2] = gait(frame, stride);
  for (const side of [-1, 1]) {
    const lift = side < 0 ? l1 : l2;
    const hx = bx + side * spread * 0.55;
    const fx = bx + side * spread;
    const fy = by - lift;
    const kneeY = (hipY + fy) / 2 - lift * 0.3;
    const kneeX = fx + side * size * 0.25;
    limb(pen, hx, hipY, kneeX, kneeY, size * 1.3, c.light, c.dark);
    limb(pen, kneeX, kneeY, fx, fy - size * 0.6, size * 1.05, c.light, c.dark);
    joint(pen, kneeX, kneeY, Math.min(size * 0.75, 2 + size * 0.4));
    joint(pen, hx, hipY, Math.min(size * 0.8, 2 + size * 0.45));
    drawFoot(fx, fy);
  }
}

// ── feet ──

function treadFootSide(pen: Pen, x: number, y: number, w: number, h: number, accent: string): void {
  box(pen, x - w * 0.45, y - h, w, h, STEEL.mid, STEEL.darker, h * 0.45);
  for (let i = 1; i < 5; i++) rect(pen, x - w * 0.45 + (i * w) / 5, y - h * 0.35, 0.5, h * 0.35, 'rgba(0,0,0,0.5)');
  poly(pen, [[x + w * 0.5, y - h], [x + w * 0.72, y - h * 0.3], [x + w * 0.5, y]], accent);
}

function clawFootSide(pen: Pen, x: number, y: number, w: number, h: number, c: Colors): void {
  poly(pen, [[x - w * 0.5, y], [x - w * 0.4, y - h], [x + w * 0.2, y - h * 1.1], [x + w * 0.45, y - h * 0.4], [x + w * 0.62, y]], lin(pen.ctx, 0, y - h, 0, y, [c.light, c.dark]));
  for (const t of [-0.45, 0.05, 0.55]) poly(pen, [[x + w * t - 1.2, y], [x + w * t + 2.2, y], [x + w * t + 1.6, y - h * 0.35]], STEEL.dark);
}

/** Front-facing foot: a wide plate with toes. claws = pointed toes. */
function footFront(pen: Pen, x: number, y: number, w: number, h: number, c: Colors, claws: boolean): void {
  poly(pen, [[x - w * 0.42, y - h], [x + w * 0.42, y - h], [x + w * 0.5, y], [x - w * 0.5, y]], lin(pen.ctx, 0, y - h, 0, y, [c.light, c.dark]));
  if (claws) for (const t of [-0.35, 0, 0.35]) poly(pen, [[x + w * t - 1.3, y - 0.5], [x + w * t + 1.3, y - 0.5], [x + w * t, y + 1.2]], STEEL.dark);
  else rect(pen, x - w * 0.4, y - h * 0.35, w * 0.8, 0.6, 'rgba(0,0,0,0.4)');
}

/** Tank-track unit seen from the side. offset scrolls the tread while walking. */
function trackSide(pen: Pen, x: number, y: number, w: number, h: number, offset: number): void {
  box(pen, x - w / 2, y - h, w, h, '#4a5056', '#16181b', h * 0.45);
  const ctx = pen.solid();
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h, w, h, h * 0.45);
  ctx.clip();
  for (let i = -1; i < w / 3 + 1; i++) {
    const tx = x - w / 2 + ((((i * 3 + offset) % w) + w) % w);
    rect(pen, tx, y - h, 1, h * 0.18, 'rgba(0,0,0,0.55)');
    rect(pen, tx, y - h * 0.18, 1, h * 0.18, 'rgba(0,0,0,0.55)');
  }
  ctx.restore();
  for (let i = 0; i < 4; i++) joint(pen, x - w / 2 + h * 0.45 + (i * (w - h * 0.9)) / 3, y - h * 0.48, h * 0.26);
  box(pen, x - w * 0.4, y - h - 2.2, w * 0.8, 2.8, STEEL.mid, STEEL.dark, 1);
}

/** Tank-track unit seen from the front or back: tall and narrow, tread bars scrolling down. */
function trackFront(pen: Pen, x: number, y: number, w: number, h: number, offset: number): void {
  box(pen, x - w / 2, y - h, w, h, '#4a5056', '#16181b', 3);
  for (let i = 0; i < h / 3; i++) {
    const ty = y - h + ((((i * 3 + offset) % h) + h) % h);
    rect(pen, x - w / 2 + 1, ty, w - 2, 0.9, 'rgba(0,0,0,0.5)');
  }
  box(pen, x - w / 2 - 1, y - h - 1.5, w + 2, 3, STEEL.mid, STEEL.dark, 1);
}

// ─────────────────────────────── painters ───────────────────────────────

interface Painter {
  info: MechArtInfo;
  side: (pen: Pen, frame: number, open: boolean, bx: number, by: number) => void;
  front: (pen: Pen, frame: number, open: boolean, bx: number, by: number) => void;
  back: (pen: Pen, frame: number, bx: number, by: number) => void;
  arm: (pen: Pen) => { width: number; height: number; pivotX: number; pivotY: number };
}

// Scout ─────────────────────────────
const SC = { light: '#7c8792', mid: '#4f5861', dark: '#2a3036', brass: '#c9a764', brassDark: '#7a5f2c' };

function scoutHatch(pen: Pen, pts: Pt[], slit: 'side' | 'front'): void {
  const b = bounds(pts);
  poly(pen, pts, lin(pen.ctx, b.x0, b.y0, b.x1, b.y1, ['#f2dc9c', SC.brass, SC.brassDark]));
  if (slit === 'side') line(pen, [[pts[0][0] + 3, pts[0][1] + 4], [pts[2][0] - 3, pts[2][1] - 0.5]], '#13324a', 1.6);
  else line(pen, [[b.x0 + 3, b.y0 + 5], [b.x1 - 3, b.y0 + 5]], '#13324a', 1.6);
}

const scout: Painter = {
  info: { width: 52, height: 50, shoulder: { x: 8, y: 20 }, thruster: { x: -13, y: 24 }, cockpit: { x: 9, y: 25 } },
  side(pen, frame, open, bx, by) {
    const [f1, f2, l1, l2] = gait(frame, 4.5);
    const far = { light: shade(SC.light, 0.75), dark: shade(SC.dark, 0.75) };
    birdLeg(pen, [bx - 2, by - 17], [bx + f2, by - l2], 3.2, far, (x, y) => treadFootSide(pen, x, y, 10, 3.6, SC.brassDark));
    box(pen, bx - 15, by - 30, 5, 11, STEEL.mid, STEEL.darker, 1.5);
    rect(pen, bx - 14.5, by - 20, 4, 1.2, '#ff9d3b');
    for (const [ox, oy, tone] of [[-12, -46, 0.75], [-7, -44, 1]] as [number, number, number][]) {
      box(pen, bx + ox, by + oy, 8, 14, shade(SC.light, tone), shade(SC.dark, tone), 1);
      box(pen, bx + ox + 7, by + oy + 0.5, 2.4, 13, shade(SC.mid, tone), shade(SC.dark, tone * 0.7), 0.6);
      for (let r = 0; r < 4; r++) rect(pen, bx + ox + 7.6, by + oy + 2 + r * 3, 1.3, 1.6, '#0d0f11');
      trimRect(pen, bx + ox, by + oy + 10, 7, 1.5);
    }
    shaded(pen, [[bx - 12, by - 17], [bx - 13, by - 29], [bx - 4, by - 33], [bx + 4, by - 33], [bx + 12, by - 25], [bx + 10, by - 17]], SC.light, SC.dark);
    seams(pen, [[[bx - 10, by - 24], [bx + 1, by - 24]], [[bx - 5, by - 32], [bx - 6, by - 18]]]);
    trimRect(pen, bx - 11, by - 21, 13, 2);
    bolts(pen, [[bx - 9, by - 27], [bx - 3, by - 27]]);
    canopy(pen, 'side', [[bx + 1, by - 33], [bx + 6, by - 32.5], [bx + 13, by - 25], [bx + 10, by - 18], [bx + 2, by - 21]], open, (pts) => scoutHatch(pen, pts, 'side'));
    teamLight(pen, bx - 11, by - 30, 0.9);
    birdLeg(pen, [bx + 2, by - 17], [bx + 3 + f1, by - l1], 3.4, { light: SC.light, dark: SC.dark }, (x, y) => treadFootSide(pen, x, y, 11, 4, SC.brass));
  },
  front(pen, frame, open, bx, by) {
    legPair(pen, bx, by, by - 17, 9, 3.2, { light: SC.light, dark: SC.dark }, frame, 4.5, (x, y) => footFront(pen, x, y, 8, 3.5, { light: SC.mid, dark: SC.dark }, false));
    for (const ox of [-13, 4]) {
      box(pen, bx + ox, by - 46, 9, 15, SC.light, SC.dark, 1);
      for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) rect(pen, bx + ox + 1.8 + c * 3.4, by - 44 + r * 3, 2, 1.8, '#0d0f11');
      trimRect(pen, bx + ox, by - 33.5, 9, 1.5);
    }
    shaded(pen, [[bx - 12, by - 17], [bx - 13, by - 28], [bx - 8, by - 33], [bx + 8, by - 33], [bx + 13, by - 28], [bx + 12, by - 17]], SC.light, SC.dark);
    trimRect(pen, bx - 12, by - 22, 4.5, 2);
    trimRect(pen, bx + 7.5, by - 22, 4.5, 2);
    canopy(pen, 'front', [[bx - 6, by - 32], [bx + 6, by - 32], [bx + 7.5, by - 24], [bx + 4, by - 19], [bx - 4, by - 19], [bx - 7.5, by - 24]], open, (pts) => scoutHatch(pen, pts, 'front'));
    box(pen, bx - 5, by - 18.5, 10, 4, STEEL.mid, STEEL.darker, 1);
    muzzle(pen, bx - 2.4, by - 16.5, 1.4);
    muzzle(pen, bx + 2.4, by - 16.5, 1.4);
    teamLight(pen, bx - 10, by - 30, 0.9);
    teamLight(pen, bx + 10, by - 30, 0.9);
  },
  back(pen, frame, bx, by) {
    legPair(pen, bx, by, by - 17, 9, 3.2, { light: shade(SC.light, 0.85), dark: SC.dark }, frame, 4.5, (x, y) => footFront(pen, x, y, 8, 3.5, { light: SC.mid, dark: SC.dark }, false));
    shaded(pen, [[bx - 12, by - 17], [bx - 13, by - 28], [bx - 8, by - 33], [bx + 8, by - 33], [bx + 13, by - 28], [bx + 12, by - 17]], shade(SC.light, 0.85), SC.dark);
    for (let i = 0; i < 4; i++) rect(pen, bx - 9, by - 29 + i * 2.5, 18, 0.9, 'rgba(0,0,0,0.4)');
    for (const ox of [-13, 4]) {
      box(pen, bx + ox, by - 46, 9, 15, shade(SC.light, 0.9), SC.dark, 1);
      seams(pen, [[[bx + ox + 1, by - 42], [bx + ox + 8, by - 42]], [[bx + ox + 1, by - 38], [bx + ox + 8, by - 38]]]);
      trimRect(pen, bx + ox, by - 33.5, 9, 1.5);
    }
    box(pen, bx - 4, by - 31, 8, 11, STEEL.mid, STEEL.darker, 2);
    circle(pen, bx, by - 21.5, 2.6, '#ff9d3b');
    circle(pen, bx, by - 21.5, 1.4, '#fff1c2');
    trimRect(pen, bx - 12, by - 20, 7, 2);
    trimRect(pen, bx + 5, by - 20, 7, 2);
  },
  arm(pen) {
    box(pen, 0, 1, 7, 7, SC.light, SC.dark, 2);
    box(pen, 5, 1.2, 14, 2, STEEL.dark, STEEL.darker, 0.5);
    box(pen, 5, 4.8, 14, 2, STEEL.dark, STEEL.darker, 0.5);
    trimRect(pen, 1.5, 3.8, 4, 1);
    return { width: 20, height: 9, pivotX: 2.5, pivotY: 4.5 };
  },
};

// Striker ─────────────────────────────
const ST = { light: '#efebdf', mid: '#c9c3b1', dark: '#87816f', yellow: '#efc42a', black: '#25262a' };

const striker: Painter = {
  info: { width: 70, height: 68, shoulder: { x: 3, y: 39 }, thruster: { x: -17, y: 38 }, cockpit: { x: 12, y: 44 } },
  side(pen, frame, open, bx, by) {
    const [f1, f2, l1, l2] = gait(frame, 6);
    const legs = { light: ST.light, dark: ST.dark };
    const far = { light: shade(ST.mid, 0.8), dark: shade(ST.dark, 0.7) };
    const foot = (c: Colors) => (x: number, y: number) => clawFootSide(pen, x, y, 12, 4.5, c);
    walkerLeg(pen, [bx - 4, by - 30], [bx - 1 + f2, by - l2], 4.7, far, foot(far));
    line(pen, [[bx - 9, by - 50], [bx - 18, by - 66]], '#2a2b2e', 0.7);
    box(pen, bx - 20, by - 46, 6, 13, STEEL.mid, STEEL.darker, 2);
    box(pen, bx - 8, by - 46, 20, 7, shade(ST.mid, 0.8), shade(ST.dark, 0.7), 2);
    box(pen, bx - 16, by - 55, 17, 11, ST.light, ST.dark, 4);
    for (let i = 0; i < 4; i++) rect(pen, bx - 14 + i * 3.6, by - 54, 2.2, 1.5, ST.black);
    stripe(pen, [[bx - 16, by - 48], [bx + 1, by - 48], [bx + 1, by - 46.5], [bx - 16, by - 46.5]], ST.yellow);
    shaded(pen, [[bx - 14, by - 31], [bx - 16, by - 44], [bx - 6, by - 50], [bx + 8, by - 50], [bx + 16, by - 46], [bx + 19, by - 39], [bx + 14, by - 32], [bx + 2, by - 29]], ST.light, ST.dark);
    seams(pen, [[[bx - 13, by - 38], [bx + 6, by - 38]], [[bx - 2, by - 49], [bx - 3, by - 30]]]);
    trimRect(pen, bx - 13, by - 35, 15, 2);
    poly(pen, [[bx - 8, by - 44], [bx - 4, by - 44], [bx - 5, by - 40], [bx - 9, by - 40]], ST.black, null);
    canopy(pen, 'side', [[bx + 6, by - 50], [bx + 13, by - 48], [bx + 18, by - 41], [bx + 9, by - 40]], open, (pts) => glass(pen, pts, 'blue'));
    light(pen, bx + 13, by - 35, 0.7, '#ff5a3c');
    light(pen, bx + 16, by - 35.5, 0.7, '#ff5a3c');
    teamLight(pen, bx - 13, by - 47, 0.9);
    walkerLeg(pen, [bx + 2, by - 30], [bx + 4 + f1, by - l1], 5.1, legs, foot(legs));
    stripe(pen, [[bx + 3.5, by - 25], [bx + 9, by - 22], [bx + 8.2, by - 20.5], [bx + 2.7, by - 23.5]], ST.yellow);
  },
  front(pen, frame, open, bx, by) {
    legPair(pen, bx, by, by - 30, 10, 4.6, { light: ST.light, dark: ST.dark }, frame, 6, (x, y) => footFront(pen, x, y, 11, 4.5, { light: STEEL.mid, dark: STEEL.darker }, true));
    line(pen, [[bx + 7, by - 54], [bx + 12, by - 67]], '#2a2b2e', 0.7);
    box(pen, bx - 9, by - 57, 18, 9, ST.light, ST.dark, 4);
    stripe(pen, [[bx - 9, by - 51], [bx + 9, by - 51], [bx + 9, by - 49.5], [bx - 9, by - 49.5]], ST.yellow);
    shaded(pen, [[bx - 15, by - 31], [bx - 17, by - 42], [bx - 11, by - 50], [bx + 11, by - 50], [bx + 17, by - 42], [bx + 15, by - 31], [bx, by - 28]], ST.light, ST.dark);
    trimRect(pen, bx - 15, by - 37, 6, 2);
    trimRect(pen, bx + 9, by - 37, 6, 2);
    canopy(pen, 'front', [[bx - 7, by - 49], [bx + 7, by - 49], [bx + 9.5, by - 42], [bx - 9.5, by - 42]], open, (pts) => glass(pen, pts, 'blue'));
    light(pen, bx - 3, by - 35, 0.7, '#ff5a3c');
    light(pen, bx + 3, by - 35, 0.7, '#ff5a3c');
    for (const ox of [-30, 17]) {
      box(pen, bx + ox, by - 47, 13, 11, ST.light, ST.dark, 2);
      stripe(pen, [[bx + ox + 1, by - 39], [bx + ox + 12, by - 39], [bx + ox + 12, by - 37.5], [bx + ox + 1, by - 37.5]], ST.yellow);
      muzzle(pen, bx + ox + 6.5, by - 42.5, 2.3);
    }
    teamLight(pen, bx, by - 53, 1);
  },
  back(pen, frame, bx, by) {
    legPair(pen, bx, by, by - 30, 10, 4.6, { light: shade(ST.light, 0.85), dark: ST.dark }, frame, 6, (x, y) => footFront(pen, x, y, 11, 4.5, { light: STEEL.mid, dark: STEEL.darker }, false));
    line(pen, [[bx - 7, by - 54], [bx - 12, by - 67]], '#2a2b2e', 0.7);
    for (const ox of [-30, 17]) box(pen, bx + ox, by - 47, 13, 11, shade(ST.light, 0.9), ST.dark, 2);
    shaded(pen, [[bx - 15, by - 31], [bx - 17, by - 42], [bx - 11, by - 50], [bx + 11, by - 50], [bx + 17, by - 42], [bx + 15, by - 31], [bx, by - 28]], shade(ST.light, 0.9), ST.dark);
    box(pen, bx - 10, by - 58, 20, 12, ST.light, ST.dark, 4);
    for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) rect(pen, bx - 8 + c * 4.4, by - 56 + r * 4, 2.6, 2.2, ST.black);
    for (const ox of [-9, 3]) {
      box(pen, bx + ox, by - 45, 6, 12, STEEL.mid, STEEL.darker, 2);
      circle(pen, bx + ox + 3, by - 34, 2, '#ff9d3b');
    }
    trimRect(pen, bx - 15, by - 37, 5, 2);
    trimRect(pen, bx + 10, by - 37, 5, 2);
    stripe(pen, [[bx - 10, by - 48], [bx + 10, by - 48], [bx + 10, by - 46.5], [bx - 10, by - 46.5]], ST.yellow);
  },
  arm(pen) {
    box(pen, 0, 0, 22, 10, ST.light, ST.dark, 2);
    stripe(pen, [[3, 6.5], [19, 6.5], [19, 8.5], [3, 8.5]], ST.yellow);
    poly(pen, [[8, 1.5], [16, 1.5], [16, 5], [8, 5]], ST.black, null);
    trimRect(pen, 2, 2, 3.5, 2.5);
    box(pen, 20, 3, 10, 3.6, STEEL.dark, STEEL.darker, 1);
    box(pen, 28, 2.4, 3, 4.8, STEEL.mid, STEEL.darker, 0.6);
    return { width: 32, height: 11, pivotX: 4, pivotY: 5 };
  },
};

// Warden ─────────────────────────────
const WA = { light: '#4f78e0', mid: '#2e51b9', dark: '#172a6d', gold: '#d6b25a', goldDark: '#7d6223', black: '#1d1f24' };

function wardenHatch(pen: Pen, pts: Pt[]): void {
  const b = bounds(pts);
  poly(pen, pts, lin(pen.ctx, b.x0, b.y0, b.x1, b.y1, ['#fbe7a6', WA.gold, WA.goldDark]));
  line(pen, [[b.x0 + 3, b.y0 + 5], [b.x1 - 3, b.y0 + 5]], '#1c2d44', 1.4);
  seams(pen, [[[b.x0 + 2, b.y1 - 4], [b.x1 - 2, b.y1 - 4]]]);
}

const warden: Painter = {
  info: { width: 84, height: 82, shoulder: { x: -1, y: 53 }, thruster: { x: -18, y: 46 }, cockpit: { x: 13, y: 52 } },
  side(pen, frame, open, bx, by) {
    const [f1, f2, l1, l2] = gait(frame, 6);
    const far = { light: shade(WA.mid, 0.8), dark: shade(WA.dark, 0.75) };
    const foot = (x: number, y: number) => {
      box(pen, x - 7, y - 4.5, 15, 4.5, STEEL.mid, STEEL.darker, 1.5);
      box(pen, x - 5, y - 7, 9, 3, WA.black, '#000', 1);
    };
    walkerLeg(pen, [bx - 5, by - 31], [bx - 2 + f2, by - l2], 5.8, far, foot);
    limb(pen, bx - 8, by - 58, bx - 2, by - 42, 6, shade(WA.mid, 0.8), WA.dark);
    limb(pen, bx - 2, by - 42, bx + 7, by - 32, 5, '#3a3d44', '#15171a');
    for (const a of [-0.5, 0, 0.5]) line(pen, [[bx + 8, by - 31], [bx + 10 + Math.cos(0.9 + a) * 6, by - 31 + Math.sin(0.9 + a) * 6]], '#15171a', 1.4);
    box(pen, bx - 21, by - 54, 6, 12, STEEL.mid, STEEL.darker, 2);
    box(pen, bx - 9, by - 36, 17, 7, '#3a3d44', WA.black, 2);
    shaded(pen, [[bx - 14, by - 35], [bx - 17, by - 54], [bx - 7, by - 65], [bx + 9, by - 63], [bx + 18, by - 51], [bx + 13, by - 36]], WA.light, WA.dark);
    seams(pen, [[[bx - 14, by - 45], [bx + 3, by - 45]], [[bx - 5, by - 64], [bx - 6, by - 36]]]);
    trimRect(pen, bx - 14, by - 40, 16, 2);
    box(pen, bx + 1, by - 68, 9, 6, WA.light, WA.dark, 2.5);
    light(pen, bx + 8, by - 65.5, 0.8, '#5ff0ff');
    canopy(pen, 'side', [[bx + 4, by - 61], [bx + 11, by - 59], [bx + 18, by - 50], [bx + 13, by - 40], [bx + 4, by - 43]], open, (pts) => wardenHatch(pen, pts));
    shaded(pen, [[bx - 11, by - 56], [bx - 10, by - 66], [bx - 1, by - 70], [bx + 6, by - 64], [bx + 6, by - 56], [bx - 2, by - 52]], WA.light, WA.dark);
    trimRect(pen, bx - 10, by - 62, 15, 2);
    walkerLeg(pen, [bx + 2, by - 31], [bx + 4 + f1, by - l1], 6.3, { light: WA.light, dark: WA.dark }, foot);
  },
  front(pen, frame, open, bx, by) {
    const foot = (x: number, y: number) => footFront(pen, x, y, 13, 5, { light: STEEL.mid, dark: STEEL.darker }, false);
    legPair(pen, bx, by, by - 31, 11, 5.6, { light: WA.light, dark: WA.dark }, frame, 6, foot);
    box(pen, bx - 10, by - 38, 20, 8, '#3a3d44', WA.black, 2);
    // claw arm (viewer's right)
    limb(pen, bx + 19, by - 58, bx + 22, by - 44, 7, WA.light, WA.dark);
    limb(pen, bx + 22, by - 44, bx + 22, by - 33, 6, '#3a3d44', '#15171a');
    for (const dx of [-2.5, 0, 2.5]) line(pen, [[bx + 22 + dx, by - 31], [bx + 22 + dx * 1.6, by - 25]], '#15171a', 1.4);
    // rifle arm (viewer's left), rifle pointing at the viewer
    limb(pen, bx - 19, by - 58, bx - 22, by - 46, 7, WA.light, WA.dark);
    box(pen, bx - 28, by - 49, 12, 10, '#f2f0ea', '#a8a49a', 2);
    rect(pen, bx - 28, by - 46, 12, 1.5, WA.gold);
    muzzle(pen, bx - 22, by - 42, 2.6);
    shaded(pen, [[bx - 15, by - 36], [bx - 17, by - 54], [bx - 9, by - 64], [bx + 9, by - 64], [bx + 17, by - 54], [bx + 15, by - 36]], WA.light, WA.dark);
    trimRect(pen, bx - 15, by - 41, 5, 2);
    trimRect(pen, bx + 10, by - 41, 5, 2);
    box(pen, bx - 4, by - 70, 8, 6, WA.light, WA.dark, 2.5);
    light(pen, bx - 1.8, by - 67, 0.7, '#5ff0ff');
    light(pen, bx + 1.8, by - 67, 0.7, '#5ff0ff');
    canopy(pen, 'front', [[bx - 8, by - 61], [bx + 8, by - 61], [bx + 10, by - 51], [bx + 6, by - 42], [bx - 6, by - 42], [bx - 10, by - 51]], open, (pts) => wardenHatch(pen, pts));
    for (const s of [-1, 1]) {
      const pts: Pt[] = [[bx + s * 11, by - 56], [bx + s * 12, by - 67], [bx + s * 20, by - 71], [bx + s * 27, by - 65], [bx + s * 26, by - 55], [bx + s * 18, by - 52]];
      shaded(pen, pts, WA.light, WA.dark);
      trimRect(pen, Math.min(bx + s * 13, bx + s * 25), by - 63, 12, 2);
    }
  },
  back(pen, frame, bx, by) {
    const foot = (x: number, y: number) => footFront(pen, x, y, 13, 5, { light: STEEL.mid, dark: STEEL.darker }, false);
    legPair(pen, bx, by, by - 31, 11, 5.6, { light: shade(WA.light, 0.85), dark: WA.dark }, frame, 6, foot);
    for (const s of [-1, 1]) {
      limb(pen, bx + s * 19, by - 58, bx + s * 22, by - 44, 7, shade(WA.light, 0.85), WA.dark);
      limb(pen, bx + s * 22, by - 44, bx + s * 22, by - 33, 6, '#3a3d44', '#15171a');
    }
    shaded(pen, [[bx - 15, by - 36], [bx - 17, by - 54], [bx - 9, by - 66], [bx + 9, by - 66], [bx + 17, by - 54], [bx + 15, by - 36]], shade(WA.light, 0.9), WA.dark);
    for (const ox of [-9, 3]) {
      box(pen, bx + ox, by - 58, 6, 14, STEEL.mid, STEEL.darker, 2);
      circle(pen, bx + ox + 3, by - 44.5, 2.2, '#ff9d3b');
    }
    for (let i = 0; i < 3; i++) rect(pen, bx - 8, by - 41 + i * 1.8, 16, 0.8, 'rgba(0,0,0,0.4)');
    trimRect(pen, bx - 15, by - 41, 5, 2);
    trimRect(pen, bx + 10, by - 41, 5, 2);
    for (const s of [-1, 1]) {
      const pts: Pt[] = [[bx + s * 11, by - 56], [bx + s * 12, by - 67], [bx + s * 20, by - 71], [bx + s * 27, by - 65], [bx + s * 26, by - 55], [bx + s * 18, by - 52]];
      shaded(pen, pts, shade(WA.light, 0.9), WA.dark);
      trimRect(pen, Math.min(bx + s * 13, bx + s * 25), by - 63, 12, 2);
    }
  },
  arm(pen) {
    box(pen, 0, 1, 12, 11, WA.light, WA.dark, 3);
    box(pen, 9, 3, 9, 8, '#3a3d44', WA.black, 2);
    box(pen, 14, 2, 18, 6, '#f2f0ea', '#a8a49a', 1.5);
    poly(pen, [[18, 2], [26, 2], [24, 4], [18, 4]], WA.gold, null);
    // Rotary barrels (same gun as the Breaker).
    box(pen, 30, 2, 2.5, 6, STEEL.mid, STEEL.darker, 0.6);
    for (const y of [2.4, 4.2, 6]) box(pen, 32, y, 8, 1.5, STEEL.dark, STEEL.darker, 0.5);
    box(pen, 37.5, 2, 1.2, 6, STEEL.mid, STEEL.darker, 0.4);
    box(pen, 18, 7.5, 3, 4, '#2b2d31', '#111', 0.5);
    trimRect(pen, 2, 4, 5, 1.5);
    return { width: 40, height: 13, pivotX: 4, pivotY: 6 };
  },
};

// Breaker ─────────────────────────────
const BR = { light: '#e04a3c', mid: '#b3231b', dark: '#5f110d', black: '#22242a' };

function launcherFront(pen: Pen, x: number, y: number, w: number, h: number, tone: number): void {
  box(pen, x, y, w, h, shade(BR.light, tone), shade(BR.dark, tone), 1.5);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) rect(pen, x + 2 + c * ((w - 4) / 3), y + 2.5 + r * ((h - 4) / 4), (w - 4) / 3 - 1.4, (h - 4) / 4 - 1.4, '#121316');
}

const breaker: Painter = {
  info: { width: 100, height: 96, shoulder: { x: 6, y: 50 }, thruster: { x: -26, y: 52 }, cockpit: { x: 17, y: 60 } },
  side(pen, frame, open, bx, by) {
    const [f1, f2, l1, l2] = gait(frame, 6.5);
    const far = { light: shade(BR.mid, 0.75), dark: shade(BR.dark, 0.75) };
    birdLeg(pen, [bx - 6, by - 40], [bx - 2 + f2, by - l2], 6.2, far, (x, y) => clawFootSide(pen, x, y, 17, 6, { light: STEEL.mid, dark: STEEL.darker }));
    // ammo drum on the back
    box(pen, bx - 33, by - 62, 11, 18, STEEL.light, STEEL.darker, 5);
    seams(pen, [[[bx - 32, by - 57], [bx - 23, by - 57]], [[bx - 32, by - 50], [bx - 23, by - 50]]]);
    for (const [ox, oy, tone] of [[-20, -86, 0.72], [-7, -84, 1]] as [number, number, number][]) {
      box(pen, bx + ox, by + oy, 17, 19, shade(BR.light, tone), shade(BR.dark, tone), 1.5);
      box(pen, bx + ox + 15, by + oy + 1, 4, 17, shade(BR.mid, tone * 0.8), shade(BR.dark, tone * 0.6), 0.8);
      for (let r = 0; r < 5; r++) rect(pen, bx + ox + 15.8, by + oy + 2.5 + r * 3, 2.4, 1.8, '#121316');
      seams(pen, [[[bx + ox + 2, by + oy + 6], [bx + ox + 14, by + oy + 6]], [[bx + ox + 2, by + oy + 12], [bx + ox + 14, by + oy + 12]]]);
    }
    shaded(pen, [[bx - 24, by - 44], [bx - 23, by - 64], [bx + 8, by - 67], [bx + 22, by - 60], [bx + 27, by - 50], [bx + 15, by - 41]], BR.light, BR.dark);
    seams(pen, [[[bx - 22, by - 54], [bx + 8, by - 54]], [[bx - 8, by - 66], [bx - 8, by - 43]]]);
    trimRect(pen, bx - 22, by - 49, 28, 2.5);
    bolts(pen, [[bx - 20, by - 61], [bx - 11, by - 61], [bx - 20, by - 45]]);
    box(pen, bx + 10, by - 47, 24, 2.2, STEEL.dark, STEEL.darker, 0.6);
    box(pen, bx + 12, by - 44, 20, 1.8, STEEL.dark, STEEL.darker, 0.6);
    canopy(pen, 'side', [[bx + 8, by - 66], [bx + 18, by - 62], [bx + 24, by - 54], [bx + 11, by - 55]], open, (pts) => glass(pen, pts, 'smoke'));
    light(pen, bx + 25, by - 50, 0.9, '#ffd166');
    teamLight(pen, bx - 18, by - 64, 1);
    birdLeg(pen, [bx + 4, by - 40], [bx + 6 + f1, by - l1], 6.8, { light: BR.light, dark: BR.dark }, (x, y) => clawFootSide(pen, x, y, 18, 6.5, { light: STEEL.light, dark: STEEL.darker }));
  },
  front(pen, frame, open, bx, by) {
    const foot = (x: number, y: number) => footFront(pen, x, y, 15, 6, { light: STEEL.light, dark: STEEL.darker }, true);
    legPair(pen, bx, by, by - 40, 14, 6, { light: BR.light, dark: BR.dark }, frame, 6.5, foot);
    launcherFront(pen, bx - 20, by - 87, 17, 20, 0.9);
    launcherFront(pen, bx + 3, by - 87, 17, 20, 0.9);
    shaded(pen, [[bx - 24, by - 42], [bx - 26, by - 60], [bx - 14, by - 68], [bx + 14, by - 68], [bx + 26, by - 60], [bx + 24, by - 42], [bx, by - 38]], BR.light, BR.dark);
    trimRect(pen, bx - 24, by - 49, 8, 2.5);
    trimRect(pen, bx + 16, by - 49, 8, 2.5);
    canopy(pen, 'front', [[bx - 9, by - 67], [bx + 9, by - 67], [bx + 11.5, by - 58], [bx - 11.5, by - 58]], open, (pts) => glass(pen, pts, 'smoke'));
    muzzle(pen, bx - 6, by - 50, 1.6);
    muzzle(pen, bx + 6, by - 50, 1.6);
    // rotary machine gun arm (viewer's left) and a stub arm on the right
    box(pen, bx - 37, by - 62, 11, 15, BR.light, BR.dark, 3);
    rotary(pen, bx - 31.5, by - 46, 5.5);
    box(pen, bx + 26, by - 62, 11, 15, BR.light, BR.dark, 3);
    muzzle(pen, bx + 31.5, by - 48, 2.4);
    teamLight(pen, bx, by - 44, 1.1);
  },
  back(pen, frame, bx, by) {
    const foot = (x: number, y: number) => footFront(pen, x, y, 15, 6, { light: STEEL.light, dark: STEEL.darker }, false);
    legPair(pen, bx, by, by - 40, 14, 6, { light: shade(BR.light, 0.85), dark: BR.dark }, frame, 6.5, foot);
    for (const ox of [-20, 3]) {
      box(pen, bx + ox, by - 87, 17, 20, shade(BR.light, 0.85), BR.dark, 1.5);
      seams(pen, [[[bx + ox + 2, by - 80], [bx + ox + 15, by - 80]], [[bx + ox + 2, by - 74], [bx + ox + 15, by - 74]]]);
    }
    box(pen, bx - 37, by - 62, 11, 15, shade(BR.light, 0.85), BR.dark, 3);
    box(pen, bx + 26, by - 62, 11, 15, shade(BR.light, 0.85), BR.dark, 3);
    shaded(pen, [[bx - 24, by - 42], [bx - 26, by - 60], [bx - 14, by - 68], [bx + 14, by - 68], [bx + 26, by - 60], [bx + 24, by - 42], [bx, by - 38]], shade(BR.light, 0.9), BR.dark);
    box(pen, bx - 8, by - 66, 16, 14, STEEL.light, STEEL.darker, 6);
    for (const ox of [-14, 8]) {
      box(pen, bx + ox, by - 52, 6, 9, STEEL.mid, STEEL.darker, 2);
      circle(pen, bx + ox + 3, by - 43.5, 2.2, '#ff9d3b');
    }
    trimRect(pen, bx - 24, by - 49, 8, 2.5);
    trimRect(pen, bx + 16, by - 49, 8, 2.5);
  },
  arm(pen) {
    // rotary machine gun: arm block, ammo feed, three long barrels, front clamp
    box(pen, 0, 0, 14, 15, BR.light, BR.dark, 3);
    trimRect(pen, 2, 10, 9, 1.6);
    box(pen, 12, 3, 9, 9, STEEL.mid, STEEL.darker, 2);
    for (let i = 0; i < 3; i++) box(pen, 20, 3.8 + i * 2.6, 20, 1.8, STEEL.light, STEEL.darker, 0.6);
    box(pen, 30, 2.8, 2.4, 9.5, STEEL.mid, STEEL.darker, 0.6);
    box(pen, 39, 3, 2.4, 9, STEEL.mid, STEEL.darker, 0.6);
    line(pen, [[13, 13], [6, 15]], '#c9a764', 1.4);
    return { width: 43, height: 16, pivotX: 5, pivotY: 7 };
  },
};

// Titan ─────────────────────────────
const TI = { light: '#6b737b', mid: '#454c53', dark: '#1f2327', rim: '#e3a13f' };

function sheen(pen: Pen, pts: Pt[], x0: number, y0: number, w: number, h: number): void {
  if (pen.trimPass) return;
  const ctx = pen.ctx;
  ctx.save();
  path(ctx, pts);
  ctx.clip();
  const colors = ['rgba(150,120,170,0.16)', 'rgba(120,160,150,0.14)', 'rgba(200,170,120,0.12)'];
  for (let i = 0; i < 30; i++) {
    ctx.fillStyle = colors[i % 3];
    ctx.fillRect(x0 + ((i * 37) % w), y0 + ((i * 23) % h), 3 + (i % 4), 2 + (i % 3));
  }
  ctx.restore();
}

function tubesFront(pen: Pen, x: number, y: number): void {
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      circle(pen, x + c * 10, y + r * 7, 2.8, TI.rim);
      circle(pen, x + c * 10, y + r * 7, 1.7, '#121416');
    }
  }
}

const titan: Painter = {
  info: { width: 124, height: 118, shoulder: { x: 10, y: 66 }, thruster: { x: -32, y: 60 }, cockpit: { x: 24, y: 82 } },
  side(pen, frame, open, bx, by) {
    const [f1, f2, l1, l2] = gait(frame, 4);
    const far = { light: shade(TI.mid, 0.85), dark: shade(TI.dark, 0.8) };
    const tread = frame * 1.5;
    walkerLeg(pen, [bx - 10, by - 46], [bx - 12 + f2 * 0.5, by - 4 - l2 * 0.4], 9.5, far, (x, y) => trackSide(pen, x, y + 4, 32, 14, tread));
    box(pen, bx - 40, by - 100, 26, 8, TI.light, TI.dark, 2);
    light(pen, bx - 37, by - 96, 1, '#ff4a3a');
    light(pen, bx - 33, by - 96, 1, '#ff4a3a');
    poly(pen, [[bx - 20, by - 92], [bx - 6, by - 92], [bx - 14, by - 84]], TI.mid);
    box(pen, bx - 38, by - 72, 8, 18, STEEL.mid, STEEL.darker, 2);
    const hull: Pt[] = [[bx - 30, by - 48], [bx - 32, by - 74], [bx - 16, by - 90], [bx + 14, by - 90], [bx + 30, by - 76], [bx + 32, by - 58], [bx + 20, by - 47]];
    shaded(pen, hull, TI.light, TI.dark);
    sheen(pen, hull, bx - 30, by - 88, 60, 40);
    seams(pen, [[[bx - 28, by - 66], [bx + 10, by - 66]], [[bx - 12, by - 89], [bx - 12, by - 48]], [[bx + 8, by - 88], [bx + 8, by - 66]]]);
    trimRect(pen, bx - 28, by - 56, 46, 3);
    bolts(pen, [[bx - 26, by - 70], [bx - 16, by - 70], [bx - 26, by - 50], [bx + 2, by - 62]]);
    box(pen, bx - 8, by - 104, 26, 16, TI.light, TI.dark, 2);
    tubesFront(pen, bx - 1, by - 99.5);
    box(pen, bx + 12, by - 64, 10, 9, STEEL.mid, STEEL.darker, 2);
    for (let i = 0; i < 3; i++) box(pen, bx + 20, by - 63 + i * 2.6, 16, 1.6, STEEL.dark, STEEL.darker, 0.5);
    canopy(pen, 'side', [[bx + 12, by - 88], [bx + 22, by - 84], [bx + 28, by - 76], [bx + 15, by - 78]], open, (pts) => glass(pen, pts, 'smoke'));
    teamLight(pen, bx + 26, by - 72, 1);
    teamLight(pen, bx - 34, by - 96, 1);
    walkerLeg(pen, [bx + 6, by - 46], [bx + 6 + f1 * 0.5, by - l1 * 0.4], 10.5, { light: '#7d858d', dark: TI.dark }, (x, y) => trackSide(pen, x, y, 34, 15, tread));
  },
  front(pen, frame, open, bx, by) {
    const tread = frame * 2;
    legPair(pen, bx, by, by - 46, 19, 9, { light: '#7d858d', dark: TI.dark }, frame, 4, (x, y) => trackFront(pen, x, y, 14, 20, tread));
    box(pen, bx - 40, by - 100, 22, 7, TI.light, TI.dark, 2);
    light(pen, bx - 36, by - 96.5, 1, '#ff4a3a');
    light(pen, bx - 31, by - 96.5, 1, '#ff4a3a');
    box(pen, bx + 4, by - 106, 24, 16, TI.light, TI.dark, 2);
    tubesFront(pen, bx + 11, by - 101.5);
    const hull: Pt[] = [[bx - 30, by - 48], [bx - 34, by - 74], [bx - 22, by - 90], [bx + 22, by - 90], [bx + 34, by - 74], [bx + 30, by - 48], [bx, by - 44]];
    shaded(pen, hull, TI.light, TI.dark);
    sheen(pen, hull, bx - 32, by - 88, 64, 42);
    seams(pen, [[[bx - 30, by - 66], [bx + 30, by - 66]], [[bx, by - 79], [bx, by - 45]]]);
    trimRect(pen, bx - 30, by - 56, 14, 3);
    trimRect(pen, bx + 16, by - 56, 14, 3);
    canopy(pen, 'front', [[bx - 10, by - 89], [bx + 10, by - 89], [bx + 12.5, by - 80], [bx - 12.5, by - 80]], open, (pts) => glass(pen, pts, 'smoke'));
    // heavy cannon (centre-right) and gatling (left), both pointing at the viewer
    box(pen, bx + 5, by - 76, 18, 17, TI.light, TI.dark, 3);
    muzzle(pen, bx + 14, by - 64, 6);
    box(pen, bx - 26, by - 73, 13, 12, STEEL.mid, STEEL.darker, 2);
    rotary(pen, bx - 19.5, by - 62, 4.8);
    teamLight(pen, bx, by - 50, 1.2);
  },
  back(pen, frame, bx, by) {
    const tread = frame * 2;
    legPair(pen, bx, by, by - 46, 19, 9, { light: '#737b83', dark: TI.dark }, frame, 4, (x, y) => trackFront(pen, x, y, 14, 20, tread));
    const hull: Pt[] = [[bx - 30, by - 48], [bx - 34, by - 74], [bx - 22, by - 90], [bx + 22, by - 90], [bx + 34, by - 74], [bx + 30, by - 48], [bx, by - 44]];
    shaded(pen, hull, shade(TI.light, 0.9), TI.dark);
    sheen(pen, hull, bx - 32, by - 88, 64, 42);
    box(pen, bx + 18, by - 100, 22, 7, TI.light, TI.dark, 2);
    box(pen, bx - 28, by - 106, 24, 16, shade(TI.light, 0.9), TI.dark, 2);
    box(pen, bx - 14, by - 82, 28, 18, '#2b2f33', '#121416', 2);
    for (let i = 0; i < 6; i++) rect(pen, bx - 12, by - 80 + i * 2.8, 24, 1.2, 'rgba(255,255,255,0.08)');
    for (const ox of [-28, 18]) {
      box(pen, bx + ox, by - 76, 10, 18, STEEL.mid, STEEL.darker, 2);
      circle(pen, bx + ox + 5, by - 58, 3, '#ff9d3b');
    }
    trimRect(pen, bx - 30, by - 56, 14, 3);
    trimRect(pen, bx + 16, by - 56, 14, 3);
    teamLight(pen, bx + 37, by - 96.5, 1);
  },
  arm(pen) {
    box(pen, 0, 0, 18, 18, TI.light, TI.dark, 4);
    trimRect(pen, 3, 12, 10, 2);
    box(pen, 16, 5.5, 34, 7, STEEL.light, STEEL.darker, 2);
    box(pen, 26, 4.5, 3, 9, STEEL.mid, STEEL.darker, 0.6);
    box(pen, 48, 4, 8, 10, STEEL.mid, STEEL.darker, 1.5);
    rect(pen, 50, 6.5, 1.2, 5, '#0d0e10');
    rect(pen, 53, 6.5, 1.2, 5, '#0d0e10');
    return { width: 57, height: 19, pivotX: 6, pivotY: 9 };
  },
};

const PAINTERS: Record<MechClassId, Painter> = { scout, striker, warden, breaker, titan };

/** Breaker and Titan are drawn 20% smaller than their painters' natural size. */
const ART_SCALE: Record<MechClassId, number> = { scout: 1, striker: 1, warden: 1, breaker: 0.8, titan: 0.8 };

export function mechArtInfo(classId: MechClassId): MechArtInfo {
  const i = PAINTERS[classId].info;
  const k = ART_SCALE[classId];
  const pt = (p: { x: number; y: number }) => ({ x: p.x * k, y: p.y * k });
  return { width: i.width * k, height: i.height * k, shoulder: pt(i.shoulder), thruster: pt(i.thruster), cockpit: pt(i.cockpit) };
}

/**
 * One body texture: a view, a walk frame (or the canopy-open pose), facing right in the side view.
 * Origin = between the feet. trim = the team-colour layer instead of the body.
 */
export function paintMechBody(classId: MechClassId, view: MechView, frame: number, open: boolean, trimLayer: boolean, style: MechStyle = MECH_STYLE): SpriteArt {
  const p = PAINTERS[classId];
  const k = ART_SCALE[classId];
  const [c, ctx] = canvas(p.info.width * k, p.info.height * k);
  ctx.scale(k, k);
  const seed = MECH_ORDER_SEED[classId] * 10 + (view === 'side' ? 1 : view === 'front' ? 2 : 3);
  const pen = new Pen(ctx, trimLayer, style, seed);
  const bx = p.info.width / 2;
  const by = p.info.height - 3;
  if (view === 'side') p.side(pen, frame, open, bx, by);
  else if (view === 'front') p.front(pen, frame, open, bx, by);
  else p.back(pen, frame, bx, by);
  ctx.globalCompositeOperation = 'source-over';
  if (style.detail && !trimLayer) lightPass(c, p.info.height * k, 3 * k);
  return { canvas: c, originX: bx / p.info.width, originY: by / p.info.height };
}

/** Side-view weapon arm pointing right. Origin = the shoulder pivot. */
export function paintMechArm(classId: MechClassId, trimLayer: boolean, style: MechStyle = MECH_STYLE): SpriteArt {
  const [c, ctx] = canvas(64, 24);
  const size = PAINTERS[classId].arm(new Pen(ctx, trimLayer, style, MECH_ORDER_SEED[classId] * 10 + 4));
  ctx.globalCompositeOperation = 'source-over';
  if (style.detail && !trimLayer) lightPass(c, 0, 0);
  const k = ART_SCALE[classId];
  const [out, octx] = canvas(size.width * k, size.height * k);
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.drawImage(c, 0, 0, size.width * ART_RES, size.height * ART_RES, 0, 0, out.width, out.height);
  return { canvas: out, originX: size.pivotX / size.width, originY: size.pivotY / size.height };
}

const MECH_ORDER_SEED: Record<MechClassId, number> = { scout: 1, striker: 2, warden: 3, breaker: 4, titan: 5 };

/**
 * Lighting over the finished sprite: a bright rim where the silhouette faces the light (upper
 * left), a dark edge where it faces away, a touch more contrast, and dust on the lower legs and
 * feet. height / foot (world px) say where the feet are; 0 = no dust (arms).
 */
function lightPass(c: HTMLCanvasElement, height: number, foot: number): void {
  const ctx = c.getContext('2d')!;
  const W = c.width;
  const H = c.height;
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const a = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) a[i] = d[i * 4 + 3];
  const alphaAt = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : a[y * W + x]);
  const dustTop = height > 0 ? H - ((height * 0.3 + foot) * H) / height : H;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (a[i] < 100) continue;
      const o = i * 4;
      let r = d[o];
      let g = d[o + 1];
      let b = d[o + 2];
      if (alphaAt(x - 2, y - 2) < 60 || alphaAt(x - 1, y - 2) < 60) {
        r += (255 - r) * 0.28;
        g += (255 - g) * 0.28;
        b += (255 - b) * 0.26;
      } else if (alphaAt(x + 2, y + 2) < 60 || alphaAt(x + 2, y + 1) < 60) {
        r *= 0.72;
        g *= 0.72;
        b *= 0.74;
      }
      r = 128 + (r - 128) * 1.08;
      g = 128 + (g - 128) * 1.08;
      b = 128 + (b - 128) * 1.08;
      if (y > dustTop) {
        const k = Math.min(1, (y - dustTop) / (H - dustTop)) * 0.35;
        r += (118 - r) * k;
        g += (102 - g) * k;
        b += (80 - b) * k;
      }
      d[o] = r;
      d[o + 1] = g;
      d[o + 2] = b;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Soft ground shadow (drawn separately so it stays on the ground while flying). */
export function paintShadow(): SpriteArt {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 24;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 12, 2, 32, 12, 30);
  g.addColorStop(0, 'rgba(8,14,6,0.55)');
  g.addColorStop(0.7, 'rgba(8,14,6,0.3)');
  g.addColorStop(1, 'rgba(8,14,6,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(32, 12, 31, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  return { canvas: c, originX: 0.5, originY: 0.5 };
}

/** Scorch mark left on the ground by explosions. */
export function paintScorch(): SpriteArt {
  const c = document.createElement('canvas');
  c.width = 48;
  c.height = 24;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(24, 12, 1, 24, 12, 22);
  g.addColorStop(0, 'rgba(20,14,8,0.75)');
  g.addColorStop(0.6, 'rgba(30,22,12,0.45)');
  g.addColorStop(1, 'rgba(30,22,12,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(24, 12, 23, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  return { canvas: c, originX: 0.5, originY: 0.5 };
}

/** Health pod: a capsule on a small base. full = gold (full heal), otherwise green (half). */
export function paintHealthPod(full: boolean): SpriteArt {
  const [c, ctx] = canvas(16, 20);
  const pen = new Pen(ctx, false);
  const main = full ? '#ffd166' : '#5be37d';
  const dark = full ? '#8a6410' : '#1f7a3a';
  box(pen, 3, 15, 10, 4, STEEL.mid, STEEL.darker, 1.5);
  const g = ctx.createLinearGradient(4, 3, 12, 15);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.35, main);
  g.addColorStop(1, dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(4.5, 2, 7, 14, 3.5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 0.6;
  ctx.stroke();
  // white cross
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(7.2, 6, 1.6, 6);
  ctx.fillRect(5.6, 8.2, 4.8, 1.6);
  return { canvas: c, originX: 8 / 16, originY: 18 / 20 };
}
