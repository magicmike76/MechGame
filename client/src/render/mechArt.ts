import type { MechClassId } from '@mech/shared';
import { type SpriteArt, shade } from './sprites.ts';

/**
 * Mech art for the three-quarter view, painted in code after the reference pictures:
 *   Scout   – squat gunmetal walker, brass front hatch, twin rocket-pod boxes, bird legs on tread feet
 *   Striker – white and yellow, rounded cockpit nose with a blue windscreen, missile hump, big arm pod
 *   Warden  – blue, gorilla-shaped, gold chest hatch, rifle in one hand and a claw on the other
 *   Breaker – red, two big launcher boxes on top, glass canopy, bird legs with clawed feet
 *   Titan   – dark armoured fortress on tank-track feet, missile tubes, sensor wing, heavy cannon
 *
 * Each mech keeps its own paint scheme; the owner's team colour shows on stripes and lights.
 * Every mech faces right (the game mirrors it to face left), has 4 walk frames plus a frame
 * with the front canopy open (for climbing in and out), and a separate weapon arm that rotates
 * toward the aim point. Shadows are drawn separately so they stay on the ground while flying.
 *
 * Painted at 2x resolution and shown at half scale, so they stay sharp when the camera zooms in.
 * Heights follow the game scale (1 px ≈ 0.5 ft): Scout 40 px (20 ft) … Titan 100 px (50 ft).
 */

type Ctx = CanvasRenderingContext2D;
type Pt = [number, number];

/** Texture pixels per world pixel. Sprites must be shown at 1 / ART_RES scale. */
export const ART_RES = 2;
export const WALK_FRAMES = 4;

/** Points are measured from the feet: x forward, y up (world px). */
export interface MechArtInfo {
  width: number;
  height: number;
  /** Where the weapon arm attaches. */
  shoulder: { x: number; y: number };
  /** Where jetpack / thruster flames come out. */
  thruster?: { x: number; y: number };
  /** Rocket pods / launchers, for launch flashes. */
  pods?: { x: number; y: number };
  /** The cockpit hatch at the front: where the pilot climbs in. */
  cockpit: { x: number; y: number };
}

const STEEL = { light: '#a9b0b6', mid: '#6d747b', dark: '#3c4146', darker: '#22262a' };
const INK = 'rgba(12,12,10,0.7)';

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

function poly(ctx: Ctx, pts: Pt[], fill: string | CanvasGradient, stroke: string | null = INK, width = 0.7): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

/** A shaded polygon: lit from the top-left, darker toward the bottom. */
function shaded(ctx: Ctx, pts: Pt[], light: string, dark: string): void {
  const ys = pts.map((p) => p[1]);
  const xs = pts.map((p) => p[0]);
  poly(ctx, pts, lin(ctx, Math.min(...xs), Math.min(...ys), Math.max(...xs) * 0.3 + Math.min(...xs) * 0.7, Math.max(...ys), [light, dark]));
}

function box(ctx: Ctx, x: number, y: number, w: number, h: number, light: string, dark: string, r = 1.5): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = lin(ctx, x, y, x + w * 0.3, y + h, [light, dark]);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.7;
  ctx.stroke();
}

function line(ctx: Ctx, pts: Pt[], color: string, width: number): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.stroke();
}

/** An armoured limb segment from one joint to the next. */
function limb(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, w: number, light: string, dark: string): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  ctx.save();
  ctx.translate(x0, y0);
  ctx.rotate(Math.atan2(y1 - y0, x1 - x0));
  ctx.beginPath();
  ctx.roundRect(-w * 0.3, -w / 2, len + w * 0.6, w, w * 0.35);
  ctx.fillStyle = lin(ctx, 0, -w / 2, 0, w / 2, [light, dark]);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.7;
  ctx.stroke();
  // a panel seam along the limb
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(w * 0.2, w * 0.12);
  ctx.lineTo(len - w * 0.2, w * 0.12);
  ctx.stroke();
  ctx.restore();
}

function joint(ctx: Ctx, x: number, y: number, r: number): void {
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  g.addColorStop(0, '#7b8087');
  g.addColorStop(1, '#1d1f22');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.6;
  ctx.stroke();
}

function bolts(ctx: Ctx, pts: Pt[]): void {
  for (const [x, y] of pts) {
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(x - 0.4, y - 0.4, 0.8, 0.8);
  }
}

/** Panel seams (thin dark lines). */
function seams(ctx: Ctx, segments: [Pt, Pt][]): void {
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 0.45;
  for (const [a, b] of segments) {
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }
}

/** Hazard / trim stripe clipped to a polygon. */
function trim(ctx: Ctx, pts: Pt[], color: string): void {
  poly(ctx, pts, lin(ctx, 0, Math.min(...pts.map((p) => p[1])), 0, Math.max(...pts.map((p) => p[1])), [shade(color, 1.25), shade(color, 0.75)]), INK, 0.5);
}

function light(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.2);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.3, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 2.2, 0, Math.PI * 2);
  ctx.fill();
}

function glassFill(ctx: Ctx, pts: Pt[], tint: 'blue' | 'smoke' | 'gold'): void {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const stops =
    tint === 'blue' ? ['#c9f0ff', '#3f97cf', '#0f2b44'] : tint === 'gold' ? ['#fff1b8', '#b98d2e', '#4a3508'] : ['#9fb4bd', '#33464f', '#0d1418'];
  poly(ctx, pts, lin(ctx, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), stops), 'rgba(8,12,16,0.85)', 0.7);
  // reflection
  ctx.save();
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 0.9;
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  ctx.beginPath();
  ctx.moveTo(x0 + 1, y0 + 3);
  ctx.lineTo(x0 + 4, y0 + 0.5);
  ctx.stroke();
  ctx.restore();
}

/** The dark cockpit seen through an open hatch: seat, screens. */
function cockpitInterior(ctx: Ctx, pts: Pt[], team: string): void {
  poly(ctx, pts, '#121518', 'rgba(0,0,0,0.9)', 0.7);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  ctx.save();
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.clip();
  // seat back
  box(ctx, x0 + (x1 - x0) * 0.15, y0 + (y1 - y0) * 0.2, (x1 - x0) * 0.25, (y1 - y0) * 0.75, '#3a3f45', '#1b1e21', 1);
  // glowing screens
  ctx.fillStyle = '#5be3a0';
  ctx.fillRect(x0 + (x1 - x0) * 0.6, y0 + (y1 - y0) * 0.35, (x1 - x0) * 0.25, Math.max(0.8, (y1 - y0) * 0.18));
  ctx.fillStyle = team;
  ctx.fillRect(x0 + (x1 - x0) * 0.6, y0 + (y1 - y0) * 0.62, (x1 - x0) * 0.15, Math.max(0.6, (y1 - y0) * 0.1));
  ctx.restore();
}

/**
 * The front canopy. Closed, it's drawn in place; open, the cockpit shows and the hatch
 * swings up on its hinge at the back-top corner.
 */
function canopy(ctx: Ctx, pts: Pt[], open: boolean, team: string, draw: (pts: Pt[]) => void): void {
  if (!open) {
    draw(pts);
    return;
  }
  cockpitInterior(ctx, pts, team);
  const [hx, hy] = pts[0];
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(-1.15);
  draw(pts.map(([x, y]) => [x - hx, y - hy] as Pt));
  ctx.restore();
}

/** Walk cycle: [near foot offset, far foot offset, near lift, far lift]. */
function gait(frame: number, stride: number): [number, number, number, number] {
  const a = (frame / WALK_FRAMES) * Math.PI * 2;
  return [Math.sin(a) * stride, -Math.sin(a) * stride, Math.max(0, Math.cos(a)) * stride * 0.4, Math.max(0, -Math.cos(a)) * stride * 0.4];
}

/** Bird-style leg: hip → knee (forward) → ankle (back) → foot. */
function birdLeg(
  ctx: Ctx,
  hip: Pt,
  foot: Pt,
  size: number,
  colors: { light: string; dark: string },
  drawFoot: (x: number, y: number) => void,
): void {
  const [hx, hy] = hip;
  const [fx, fy] = foot;
  const h = hy - fy; // negative (foot is below)
  const knee: Pt = [hx + size * 1.6 + (fx - hx) * 0.3, hy - h * 0.38];
  const ankle: Pt = [fx - size * 1.1, fy - size * 1.3];
  limb(ctx, hx, hy, knee[0], knee[1], size * 1.25, colors.light, colors.dark);
  limb(ctx, knee[0], knee[1], ankle[0], ankle[1], size, colors.light, colors.dark);
  limb(ctx, ankle[0], ankle[1], fx, fy - size * 0.5, size * 0.8, STEEL.mid, STEEL.darker);
  joint(ctx, knee[0], knee[1], Math.min(size * 0.7, 1.5 + size * 0.4));
  joint(ctx, ankle[0], ankle[1], Math.min(size * 0.55, 1.2 + size * 0.3));
  joint(ctx, hx, hy, Math.min(size * 0.75, 1.5 + size * 0.45));
  drawFoot(fx, fy);
}

/** Straight leg (knee forward): hip → knee → foot. */
function walkerLeg(ctx: Ctx, hip: Pt, foot: Pt, size: number, colors: { light: string; dark: string }, drawFoot: (x: number, y: number) => void): void {
  const [hx, hy] = hip;
  const [fx, fy] = foot;
  const knee: Pt = [(hx + fx) / 2 + Math.min(size * 1.2, 8), (hy + fy) / 2];
  limb(ctx, hx, hy, knee[0], knee[1], size * 1.35, colors.light, colors.dark);
  limb(ctx, knee[0], knee[1], fx, fy - size * 0.9, size * 1.1, colors.light, colors.dark);
  joint(ctx, knee[0], knee[1], Math.min(size * 0.75, 2 + size * 0.4));
  joint(ctx, hx, hy, Math.min(size * 0.8, 2 + size * 0.45));
  drawFoot(fx, fy);
}

/** Tread foot (Scout): a small track block with a toe. */
function treadFoot(ctx: Ctx, x: number, y: number, w: number, h: number, accent: string): void {
  box(ctx, x - w * 0.45, y - h, w, h, STEEL.mid, STEEL.darker, h * 0.45);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  for (let i = 1; i < 5; i++) ctx.fillRect(x - w * 0.45 + (i * w) / 5, y - h * 0.35, 0.5, h * 0.35);
  poly(ctx, [[x + w * 0.5, y - h], [x + w * 0.72, y - h * 0.3], [x + w * 0.5, y]], accent);
}

/** Clawed foot (Breaker, Striker). */
function clawFoot(ctx: Ctx, x: number, y: number, w: number, h: number, color: { light: string; dark: string }): void {
  poly(ctx, [[x - w * 0.5, y], [x - w * 0.4, y - h], [x + w * 0.2, y - h * 1.1], [x + w * 0.45, y - h * 0.4], [x + w * 0.62, y]], lin(ctx, 0, y - h, 0, y, [color.light, color.dark]));
  // toes
  for (const t of [-0.45, 0.05, 0.55]) poly(ctx, [[x + w * t - 1.2, y], [x + w * t + 2.2, y], [x + w * t + 1.6, y - h * 0.35]], STEEL.dark);
}

/** Tank-track unit (Titan's feet). offset scrolls the tread while walking. */
function trackUnit(ctx: Ctx, x: number, y: number, w: number, h: number, offset: number): void {
  box(ctx, x - w / 2, y - h, w, h, '#4a5056', '#16181b', h * 0.45);
  // tread links
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h, w, h, h * 0.45);
  ctx.clip();
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  for (let i = -1; i < w / 3 + 1; i++) {
    const tx = x - w / 2 + ((i * 3 + offset) % w + w) % w;
    ctx.fillRect(tx, y - h, 1, h * 0.18);
    ctx.fillRect(tx, y - h * 0.18, 1, h * 0.18);
  }
  ctx.restore();
  // road wheels
  for (let i = 0; i < 4; i++) {
    const wx = x - w / 2 + h * 0.45 + (i * (w - h * 0.9)) / 3;
    joint(ctx, wx, y - h * 0.48, h * 0.26);
  }
  box(ctx, x - w * 0.4, y - h - 2.2, w * 0.8, 2.8, STEEL.mid, STEEL.dark, 1); // fender
}

interface Painter {
  info: MechArtInfo;
  body: (ctx: Ctx, team: string, frame: number, open: boolean, bx: number, by: number) => void;
  arm: (ctx: Ctx, team: string) => { width: number; height: number; pivotX: number; pivotY: number };
}

// ─────────────────────────────── Scout ───────────────────────────────
const SCOUT = { light: '#7c8792', mid: '#4f5861', dark: '#2a3036', brass: '#c9a764', brassDark: '#7a5f2c' };

const scout: Painter = {
  info: { width: 52, height: 50, shoulder: { x: 8, y: 20 }, thruster: { x: -13, y: 24 }, pods: { x: -4, y: 42 }, cockpit: { x: 9, y: 25 } },
  body(ctx, team, frame, open, bx, by) {
    const [f1, f2, l1, l2] = gait(frame, 4.5);
    const legs = { light: SCOUT.light, dark: SCOUT.dark };
    const far = { light: shade(SCOUT.light, 0.75), dark: shade(SCOUT.dark, 0.75) };
    birdLeg(ctx, [bx - 2, by - 17], [bx + f2, by - l2], 3.2, far, (x, y) => treadFoot(ctx, x, y, 10, 3.6, SCOUT.brassDark));
    // thruster under the pods
    box(ctx, bx - 15, by - 30, 5, 11, STEEL.mid, STEEL.darker, 1.5);
    ctx.fillStyle = '#ff9d3b';
    ctx.fillRect(bx - 14.5, by - 20, 4, 1.2);
    // two rocket-pod boxes standing on the back
    for (const [ox, oy, tone] of [[-12, -46, 0.75], [-7, -44, 1]] as [number, number, number][]) {
      box(ctx, bx + ox, by + oy, 8, 14, shade(SCOUT.light, tone), shade(SCOUT.dark, tone), 1);
      box(ctx, bx + ox + 7, by + oy + 0.5, 2.4, 13, shade(SCOUT.mid, tone), shade(SCOUT.dark, tone * 0.7), 0.6);
      ctx.fillStyle = '#0d0f11';
      for (let r = 0; r < 4; r++) ctx.fillRect(bx + ox + 7.6, by + oy + 2 + r * 3, 1.3, 1.6);
      line(ctx, [[bx + ox + 1, by + oy + 3], [bx + ox + 6, by + oy + 3]], 'rgba(0,0,0,0.35)', 0.5);
      trim(ctx, [[bx + ox, by + oy + 10], [bx + ox + 7, by + oy + 10], [bx + ox + 7, by + oy + 11.5], [bx + ox, by + oy + 11.5]], tone < 1 ? shade(team, 0.75) : team);
    }
    // hull
    shaded(ctx, [[bx - 12, by - 17], [bx - 13, by - 29], [bx - 4, by - 33], [bx + 4, by - 33], [bx + 12, by - 25], [bx + 10, by - 17]], SCOUT.light, SCOUT.dark);
    seams(ctx, [[[bx - 10, by - 24], [bx + 1, by - 24]], [[bx - 5, by - 32], [bx - 6, by - 18]]]);
    trim(ctx, [[bx - 11, by - 21], [bx + 2, by - 21], [bx + 2, by - 19], [bx - 11, by - 19]], team);
    bolts(ctx, [[bx - 9, by - 27], [bx - 3, by - 27], [bx - 9, by - 18.5]]);
    // brass front hatch (the canopy) with a vision slit
    canopy(ctx, [[bx + 1, by - 33], [bx + 6, by - 32.5], [bx + 13, by - 25], [bx + 10, by - 18], [bx + 2, by - 21]], open, team, (pts) => {
      poly(ctx, pts, lin(ctx, pts[0][0], pts[0][1], pts[3][0], pts[3][1], ['#f2dc9c', SCOUT.brass, SCOUT.brassDark]));
      const [a, , c] = pts;
      line(ctx, [[a[0] + 3, a[1] + 4], [c[0] - 3, c[1] - 0.5]], '#13324a', 1.6);
      line(ctx, [[a[0] + 3.3, a[1] + 3.6], [a[0] + 6, a[1] + 6]], '#8fd3ff', 0.5);
    });
    light(ctx, bx - 11, by - 30, 0.8, team);
    birdLeg(ctx, [bx + 2, by - 17], [bx + 3 + f1, by - l1], 3.4, legs, (x, y) => treadFoot(ctx, x, y, 11, 4, SCOUT.brass));
  },
  arm(ctx, team) {
    // twin machine guns under the hull
    box(ctx, 0, 1, 7, 7, SCOUT.light, SCOUT.dark, 2);
    box(ctx, 5, 1.2, 14, 2, STEEL.dark, STEEL.darker, 0.5);
    box(ctx, 5, 4.8, 14, 2, STEEL.dark, STEEL.darker, 0.5);
    ctx.fillStyle = team;
    ctx.fillRect(1.5, 3.8, 4, 1);
    return { width: 20, height: 9, pivotX: 2.5, pivotY: 4.5 };
  },
};

// ─────────────────────────────── Striker ───────────────────────────────
const STRIKER = { light: '#efebdf', mid: '#c9c3b1', dark: '#87816f', yellow: '#efc42a', black: '#25262a' };

const striker: Painter = {
  info: { width: 70, height: 68, shoulder: { x: 3, y: 39 }, thruster: { x: -17, y: 38 }, pods: { x: -6, y: 52 }, cockpit: { x: 12, y: 42 } },
  body(ctx, team, frame, open, bx, by) {
    const [f1, f2, l1, l2] = gait(frame, 6);
    const legs = { light: STRIKER.light, dark: STRIKER.dark };
    const far = { light: shade(STRIKER.mid, 0.8), dark: shade(STRIKER.dark, 0.7) };
    const foot = (c: typeof legs) => (x: number, y: number) => clawFoot(ctx, x, y, 12, 4.5, c);
    walkerLeg(ctx, [bx - 4, by - 30], [bx - 1 + f2, by - l2], 4.7, far, foot(far));
    // antenna
    line(ctx, [[bx - 9, by - 50], [bx - 18, by - 66]], '#2a2b2e', 0.7);
    // jetpack on the back
    box(ctx, bx - 20, by - 46, 6, 13, STEEL.mid, STEEL.darker, 2);
    // far arm pod (static, behind the body)
    box(ctx, bx - 8, by - 46, 20, 7, shade(STRIKER.mid, 0.8), shade(STRIKER.dark, 0.7), 2);
    // missile hump on the back
    box(ctx, bx - 16, by - 55, 17, 11, STRIKER.light, STRIKER.dark, 4);
    ctx.fillStyle = STRIKER.black;
    for (let i = 0; i < 4; i++) ctx.fillRect(bx - 14 + i * 3.6, by - 54, 2.2, 1.5);
    trim(ctx, [[bx - 16, by - 48], [bx + 1, by - 48], [bx + 1, by - 46.5], [bx - 16, by - 46.5]], STRIKER.yellow);
    // rounded hull with a forward cockpit nose
    shaded(ctx, [[bx - 14, by - 31], [bx - 16, by - 44], [bx - 6, by - 50], [bx + 8, by - 50], [bx + 16, by - 46], [bx + 19, by - 39], [bx + 14, by - 32], [bx + 2, by - 29]], STRIKER.light, STRIKER.dark);
    seams(ctx, [[[bx - 13, by - 38], [bx + 6, by - 38]], [[bx - 2, by - 49], [bx - 3, by - 30]]]);
    trim(ctx, [[bx - 13, by - 35], [bx + 2, by - 35], [bx + 2, by - 33], [bx - 13, by - 33]], team);
    poly(ctx, [[bx - 8, by - 44], [bx - 4, by - 44], [bx - 5, by - 40], [bx - 9, by - 40]], STRIKER.black, null);
    bolts(ctx, [[bx - 11, by - 42], [bx - 11, by - 32], [bx + 10, by - 34]]);
    // blue windscreen = the canopy
    canopy(ctx, [[bx + 6, by - 50], [bx + 13, by - 48], [bx + 18, by - 41], [bx + 9, by - 40]], open, team, (pts) => glassFill(ctx, pts, 'blue'));
    // sensor eyes under the nose
    light(ctx, bx + 13, by - 35, 0.7, '#ff5a3c');
    light(ctx, bx + 16, by - 35.5, 0.7, '#ff5a3c');
    walkerLeg(ctx, [bx + 2, by - 30], [bx + 4 + f1, by - l1], 5.1, legs, foot(legs));
    trim(ctx, [[bx + 3.5, by - 25], [bx + 9, by - 22], [bx + 8.2, by - 20.5], [bx + 2.7, by - 23.5]], STRIKER.yellow);
  },
  arm(ctx, team) {
    // big boxy wing pod with the machine gun
    box(ctx, 0, 0, 22, 10, STRIKER.light, STRIKER.dark, 2);
    trim(ctx, [[3, 6.5], [19, 6.5], [19, 8.5], [3, 8.5]], STRIKER.yellow);
    poly(ctx, [[8, 1.5], [16, 1.5], [16, 5], [8, 5]], STRIKER.black, null);
    ctx.fillStyle = team;
    ctx.fillRect(2, 2, 3.5, 2.5);
    box(ctx, 20, 3, 10, 3.6, STEEL.dark, STEEL.darker, 1);
    box(ctx, 28, 2.4, 3, 4.8, STEEL.mid, STEEL.darker, 0.6);
    return { width: 32, height: 11, pivotX: 4, pivotY: 5 };
  },
};

// ─────────────────────────────── Warden ───────────────────────────────
const WARDEN = { light: '#4f78e0', mid: '#2e51b9', dark: '#172a6d', gold: '#d6b25a', goldDark: '#7d6223', black: '#1d1f24' };

const warden: Painter = {
  info: { width: 84, height: 82, shoulder: { x: -1, y: 53 }, thruster: { x: -18, y: 46 }, cockpit: { x: 13, y: 49 } },
  body(ctx, team, frame, open, bx, by) {
    const [f1, f2, l1, l2] = gait(frame, 6);
    const legs = { light: WARDEN.light, dark: WARDEN.dark };
    const far = { light: shade(WARDEN.mid, 0.8), dark: shade(WARDEN.dark, 0.75) };
    const foot = (x: number, y: number) => {
      box(ctx, x - 7, y - 4.5, 15, 4.5, STEEL.mid, STEEL.darker, 1.5);
      box(ctx, x - 5, y - 7, 9, 3, WARDEN.black, '#000', 1);
    };
    walkerLeg(ctx, [bx - 5, by - 31], [bx - 2 + f2, by - l2], 5.8, far, foot);
    // far arm: hanging claw
    limb(ctx, bx - 8, by - 58, bx - 2, by - 42, 6, shade(WARDEN.mid, 0.8), WARDEN.dark);
    limb(ctx, bx - 2, by - 42, bx + 7, by - 32, 5, '#3a3d44', '#15171a');
    for (const a of [-0.5, 0, 0.5]) {
      line(ctx, [[bx + 8, by - 31], [bx + 10 + Math.cos(0.9 + a) * 6, by - 31 + Math.sin(0.9 + a) * 6]], '#15171a', 1.4);
    }
    // back thrusters
    box(ctx, bx - 21, by - 54, 6, 12, STEEL.mid, STEEL.darker, 2);
    // pelvis
    box(ctx, bx - 9, by - 36, 17, 7, '#3a3d44', WARDEN.black, 2);
    // hunched chest
    shaded(ctx, [[bx - 14, by - 35], [bx - 17, by - 54], [bx - 7, by - 65], [bx + 9, by - 63], [bx + 18, by - 51], [bx + 13, by - 36]], WARDEN.light, WARDEN.dark);
    seams(ctx, [[[bx - 14, by - 45], [bx + 3, by - 45]], [[bx - 5, by - 64], [bx - 6, by - 36]]]);
    bolts(ctx, [[bx - 12, by - 50], [bx - 12, by - 40], [bx - 2, by - 40]]);
    trim(ctx, [[bx - 14, by - 40], [bx + 2, by - 40], [bx + 2, by - 38], [bx - 14, by - 38]], team);
    // head between the shoulders
    box(ctx, bx + 1, by - 68, 9, 6, WARDEN.light, WARDEN.dark, 2.5);
    light(ctx, bx + 8, by - 65.5, 0.8, '#5ff0ff');
    // gold chest hatch = the canopy
    canopy(ctx, [[bx + 4, by - 61], [bx + 11, by - 59], [bx + 18, by - 50], [bx + 13, by - 40], [bx + 4, by - 43]], open, team, (pts) => {
      poly(ctx, pts, lin(ctx, pts[0][0], pts[0][1], pts[3][0], pts[3][1], ['#fbe7a6', WARDEN.gold, WARDEN.goldDark]));
      line(ctx, [[pts[0][0] + 2, pts[0][1] + 4], [pts[2][0] - 3, pts[2][1] - 0.5]], '#1c2d44', 1.4);
      seams(ctx, [[[pts[4][0] + 1, pts[4][1] - 3], [pts[3][0] - 1, pts[3][1] - 2]]]);
    });
    // big shoulder armour (near side)
    shaded(ctx, [[bx - 11, by - 56], [bx - 10, by - 66], [bx - 1, by - 70], [bx + 6, by - 64], [bx + 6, by - 56], [bx - 2, by - 52]], WARDEN.light, WARDEN.dark);
    trim(ctx, [[bx - 10, by - 62], [bx + 5, by - 62], [bx + 5, by - 60], [bx - 10, by - 60]], team);
    line(ctx, [[bx - 8, by - 67], [bx - 8, by - 72]], '#1d1f24', 0.8);
    line(ctx, [[bx - 5, by - 68], [bx - 5, by - 72.5]], '#1d1f24', 0.8);
    walkerLeg(ctx, [bx + 2, by - 31], [bx + 4 + f1, by - l1], 6.3, legs, foot);
  },
  arm(ctx, team) {
    // forearm holding a white-and-gold rifle
    box(ctx, 0, 1, 12, 11, WARDEN.light, WARDEN.dark, 3);
    box(ctx, 9, 3, 9, 8, '#3a3d44', WARDEN.black, 2);
    box(ctx, 14, 2, 18, 6, '#f2f0ea', '#a8a49a', 1.5);
    poly(ctx, [[18, 2], [26, 2], [24, 4], [18, 4]], WARDEN.gold, null);
    box(ctx, 30, 3.5, 9, 2.6, STEEL.dark, STEEL.darker, 0.8);
    box(ctx, 18, 7.5, 3, 4, '#2b2d31', '#111', 0.5);
    ctx.fillStyle = team;
    ctx.fillRect(2, 4, 5, 1.5);
    return { width: 40, height: 13, pivotX: 4, pivotY: 6 };
  },
};

// ─────────────────────────────── Breaker ───────────────────────────────
const BREAKER = { light: '#e04a3c', mid: '#b3231b', dark: '#5f110d', black: '#22242a' };

const breaker: Painter = {
  info: { width: 100, height: 96, shoulder: { x: 6, y: 50 }, thruster: { x: -26, y: 52 }, pods: { x: -6, y: 82 }, cockpit: { x: 17, y: 57 } },
  body(ctx, team, frame, open, bx, by) {
    const [f1, f2, l1, l2] = gait(frame, 6.5);
    const legs = { light: BREAKER.light, dark: BREAKER.dark };
    const far = { light: shade(BREAKER.mid, 0.75), dark: shade(BREAKER.dark, 0.75) };
    birdLeg(ctx, [bx - 6, by - 40], [bx - 2 + f2, by - l2], 6.2, far, (x, y) => clawFoot(ctx, x, y, 17, 6, { light: STEEL.mid, dark: STEEL.darker }));
    // fuel tank for the flamethrower
    box(ctx, bx - 33, by - 64, 10, 22, STEEL.light, STEEL.darker, 4.5);
    trim(ctx, [[bx - 33, by - 56], [bx - 23, by - 56], [bx - 23, by - 53], [bx - 33, by - 53]], BREAKER.mid);
    // two big launcher boxes on top
    for (const [ox, oy, tone] of [[-20, -86, 0.72], [-7, -84, 1]] as [number, number, number][]) {
      box(ctx, bx + ox, by + oy, 17, 19, shade(BREAKER.light, tone), shade(BREAKER.dark, tone), 1.5);
      box(ctx, bx + ox + 15, by + oy + 1, 4, 17, shade(BREAKER.mid, tone * 0.8), shade(BREAKER.dark, tone * 0.6), 0.8);
      ctx.fillStyle = '#121316';
      for (let r = 0; r < 5; r++) ctx.fillRect(bx + ox + 15.8, by + oy + 2.5 + r * 3, 2.4, 1.8);
      seams(ctx, [[[bx + ox + 2, by + oy + 6], [bx + ox + 14, by + oy + 6]], [[bx + ox + 2, by + oy + 12], [bx + ox + 14, by + oy + 12]]]);
      bolts(ctx, [[bx + ox + 2, by + oy + 2], [bx + ox + 13, by + oy + 2]]);
    }
    // hull
    shaded(ctx, [[bx - 24, by - 44], [bx - 23, by - 64], [bx + 8, by - 67], [bx + 22, by - 60], [bx + 27, by - 50], [bx + 15, by - 41]], BREAKER.light, BREAKER.dark);
    seams(ctx, [[[bx - 22, by - 54], [bx + 8, by - 54]], [[bx - 8, by - 66], [bx - 8, by - 43]]]);
    trim(ctx, [[bx - 22, by - 49], [bx + 6, by - 49], [bx + 6, by - 46.5], [bx - 22, by - 46.5]], team);
    bolts(ctx, [[bx - 20, by - 61], [bx - 11, by - 61], [bx - 20, by - 45]]);
    // twin guns under the nose (decoration)
    box(ctx, bx + 10, by - 47, 24, 2.2, STEEL.dark, STEEL.darker, 0.6);
    box(ctx, bx + 12, by - 44, 20, 1.8, STEEL.dark, STEEL.darker, 0.6);
    // glass canopy
    canopy(ctx, [[bx + 8, by - 66], [bx + 18, by - 62], [bx + 24, by - 54], [bx + 11, by - 55]], open, team, (pts) => glassFill(ctx, pts, 'smoke'));
    light(ctx, bx + 25, by - 50, 0.9, '#ffd166');
    birdLeg(ctx, [bx + 4, by - 40], [bx + 6 + f1, by - l1], 6.8, legs, (x, y) => clawFoot(ctx, x, y, 18, 6.5, { light: STEEL.light, dark: STEEL.darker }));
  },
  arm(ctx, team) {
    // flamethrower: arm block, long nozzle, blue pilot light
    box(ctx, 0, 0, 14, 15, BREAKER.light, BREAKER.dark, 3);
    ctx.fillStyle = team;
    ctx.fillRect(2, 10, 9, 1.6);
    box(ctx, 12, 4, 20, 6, STEEL.light, STEEL.darker, 1.5);
    poly(ctx, [[31, 3], [37, 1.5], [37, 12.5], [31, 11]], STEEL.mid);
    line(ctx, [[14, 11.5], [30, 11.5]], '#2b2d31', 1.2);
    light(ctx, 38, 7, 0.9, '#4fb3ff');
    return { width: 40, height: 16, pivotX: 5, pivotY: 7 };
  },
};

// ─────────────────────────────── Titan ───────────────────────────────
const TITAN = { light: '#6b737b', mid: '#454c53', dark: '#1f2327', rim: '#e3a13f' };

const titan: Painter = {
  info: { width: 124, height: 118, shoulder: { x: 10, y: 66 }, thruster: { x: -32, y: 60 }, pods: { x: 8, y: 98 }, cockpit: { x: 24, y: 78 } },
  body(ctx, team, frame, open, bx, by) {
    const [f1, f2, l1, l2] = gait(frame, 4);
    const legs = { light: '#7d858d', dark: TITAN.dark };
    const far = { light: shade(TITAN.mid, 0.85), dark: shade(TITAN.dark, 0.8) };
    const tread = frame * 1.5;
    walkerLeg(ctx, [bx - 10, by - 46], [bx - 12 + f2 * 0.5, by - 4 - l2 * 0.4], 9.5, far, (x, y) => trackUnit(ctx, x, y + 4, 32, 14, tread));
    // sensor wing on the back
    box(ctx, bx - 40, by - 100, 26, 8, TITAN.light, TITAN.dark, 2);
    light(ctx, bx - 37, by - 96, 1, '#ff4a3a');
    light(ctx, bx - 33, by - 96, 1, '#ff4a3a');
    poly(ctx, [[bx - 20, by - 92], [bx - 6, by - 92], [bx - 14, by - 84]], TITAN.mid);
    // back thrusters
    box(ctx, bx - 38, by - 72, 8, 18, STEEL.mid, STEEL.darker, 2);
    // armoured hull with a mottled, oily sheen
    const hull: Pt[] = [[bx - 30, by - 48], [bx - 32, by - 74], [bx - 16, by - 90], [bx + 14, by - 90], [bx + 30, by - 76], [bx + 32, by - 58], [bx + 20, by - 47]];
    shaded(ctx, hull, TITAN.light, TITAN.dark);
    ctx.save();
    ctx.beginPath();
    hull.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.clip();
    const sheen = ['rgba(150,120,170,0.16)', 'rgba(120,160,150,0.14)', 'rgba(200,170,120,0.12)'];
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = sheen[i % 3];
      const x = bx - 30 + ((i * 37) % 60);
      const y = by - 88 + ((i * 23) % 40);
      ctx.fillRect(x, y, 3 + (i % 4), 2 + (i % 3));
    }
    ctx.restore();
    seams(ctx, [[[bx - 28, by - 66], [bx + 10, by - 66]], [[bx - 12, by - 89], [bx - 12, by - 48]], [[bx + 8, by - 88], [bx + 8, by - 66]]]);
    trim(ctx, [[bx - 28, by - 56], [bx + 18, by - 56], [bx + 18, by - 53], [bx - 28, by - 53]], team);
    bolts(ctx, [[bx - 26, by - 70], [bx - 16, by - 70], [bx - 26, by - 50], [bx + 2, by - 62]]);
    // missile tube cluster with orange rims
    box(ctx, bx - 8, by - 104, 26, 16, TITAN.light, TITAN.dark, 2);
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 2; c++) {
        const tx = bx - 1 + c * 10;
        const ty = by - 99.5 + r * 7;
        ctx.fillStyle = TITAN.rim;
        ctx.beginPath();
        ctx.arc(tx, ty, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#121416';
        ctx.beginPath();
        ctx.arc(tx, ty, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // gatling on the side (decoration)
    box(ctx, bx + 12, by - 64, 10, 9, STEEL.mid, STEEL.darker, 2);
    for (let i = 0; i < 3; i++) box(ctx, bx + 20, by - 63 + i * 2.6, 16, 1.6, STEEL.dark, STEEL.darker, 0.5);
    // slit canopy at the front of the head
    canopy(ctx, [[bx + 12, by - 88], [bx + 22, by - 84], [bx + 28, by - 76], [bx + 15, by - 78]], open, team, (pts) => glassFill(ctx, pts, 'smoke'));
    light(ctx, bx + 26, by - 72, 0.9, team);
    walkerLeg(ctx, [bx + 6, by - 46], [bx + 6 + f1 * 0.5, by - l1 * 0.4], 10.5, legs, (x, y) => trackUnit(ctx, x, y, 34, 15, tread));
  },
  arm(ctx, team) {
    // heavy cannon: mantlet, long barrel, muzzle brake
    box(ctx, 0, 0, 18, 18, TITAN.light, TITAN.dark, 4);
    ctx.fillStyle = team;
    ctx.fillRect(3, 12, 10, 2);
    box(ctx, 16, 5.5, 34, 7, STEEL.light, STEEL.darker, 2);
    box(ctx, 26, 4.5, 3, 9, STEEL.mid, STEEL.darker, 0.6);
    box(ctx, 48, 4, 8, 10, STEEL.mid, STEEL.darker, 1.5);
    ctx.fillStyle = '#0d0e10';
    ctx.fillRect(50, 6.5, 1.2, 5);
    ctx.fillRect(53, 6.5, 1.2, 5);
    return { width: 57, height: 19, pivotX: 6, pivotY: 9 };
  },
};

const PAINTERS: Record<MechClassId, Painter> = { scout, striker, warden, breaker, titan };

export function mechArtInfo(classId: MechClassId): MechArtInfo {
  return PAINTERS[classId].info;
}

/** Body + legs for one walk frame (or the canopy-open pose), facing right. Origin = between the feet. */
export function paintMechBody(classId: MechClassId, team: string, frame: number, open = false): SpriteArt {
  const p = PAINTERS[classId];
  const [c, ctx] = canvas(p.info.width, p.info.height);
  const bx = p.info.width / 2;
  const by = p.info.height - 3;
  p.body(ctx, team, frame, open, bx, by);
  return { canvas: c, originX: bx / p.info.width, originY: by / p.info.height };
}

/** Weapon arm pointing right. Origin = the shoulder pivot. */
export function paintMechArm(classId: MechClassId, team: string): SpriteArt {
  const [c, ctx] = canvas(64, 24);
  const size = PAINTERS[classId].arm(ctx, team);
  const [out, octx] = canvas(size.width, size.height);
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.drawImage(c, 0, 0);
  return { canvas: out, originX: size.pivotX / size.width, originY: size.pivotY / size.height };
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
