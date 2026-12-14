import type { SpriteArt } from './sprites.ts';
import { shade } from './sprites.ts';

/**
 * The pilot on foot, painted at 2x resolution (shown at half scale) in three views like the mechs:
 * front (walking down the screen), back (walking up, jetpack showing) and side (facing right; the
 * game mirrors it for left). Four walk frames each. The flight suit's chest and shoulders are in the
 * team colour; helmet with a glass visor; small jetpack on the back.
 *
 * Measurements are in world px from the feet, y up. About 25 px tall (helmet top).
 */
export type PilotView = 'front' | 'side' | 'back';
export const PILOT_VIEWS: PilotView[] = ['front', 'side', 'back'];
export const PILOT_FRAMES = 4;
export const PILOT_ART_RES = 2;
/** Canvas size and the feet position inside it (world px). */
export const PILOT_ART = { width: 30, height: 32, footX: 15, footY: 30 };
/** Height of the hands / gun above the feet (world px). */
export const PILOT_GUN_HEIGHT = 15;

type Ctx = CanvasRenderingContext2D;

const SUIT = '#4a4d40'; // trousers, sleeves
const SUIT_DARK = '#2f3129';
const BOOT = '#1d1c17';
const STRAP = '#24241e';
const GLOVE = '#2a2924';
const METAL = ['#c4c8cc', '#8a9096', '#4f555b', '#2c3034'];
const VISOR = ['#9fd4ff', '#2d6a95', '#0e2638'];

export function paintPilotArt(teamColor: string, view: PilotView, frame: number): SpriteArt {
  const { width: W, height: H, footX, footY } = PILOT_ART;
  const c = document.createElement('canvas');
  c.width = W * PILOT_ART_RES;
  c.height = H * PILOT_ART_RES;
  const ctx = c.getContext('2d')!;
  ctx.scale(PILOT_ART_RES, PILOT_ART_RES);
  ctx.translate(footX, footY);
  ctx.scale(1, -1); // y up from the feet
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const phase = (frame / PILOT_FRAMES) * Math.PI * 2;
  if (view === 'side') paintSide(ctx, teamColor, phase);
  else paintFrontBack(ctx, teamColor, phase, view === 'back');
  return { canvas: c, originX: footX / W, originY: footY / H };
}

// ───────────────────────────── helpers (y up) ─────────────────────────────

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient, stroke = 'rgba(10,10,8,0.55)'): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 0.45;
  ctx.stroke();
}

function limb(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, w: number, color: string): void {
  ctx.strokeStyle = 'rgba(10,10,8,0.6)';
  ctx.lineWidth = w + 0.8;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.stroke();
}

function vgrad(ctx: Ctx, y0: number, y1: number, top: string, bottom: string): CanvasGradient {
  const g = ctx.createLinearGradient(0, y1, 0, y0);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  return g;
}

function hgrad(ctx: Ctx, x0: number, x1: number, left: string, right: string): CanvasGradient {
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  g.addColorStop(0, left);
  g.addColorStop(1, right);
  return g;
}

/** Helmet seen from the side (facing right): shell, team stripe, visor on the front. */
function helmetSide(ctx: Ctx, team: string, cx: number, cy: number): void {
  ctx.beginPath();
  ctx.arc(cx, cy, 3.3, 0, Math.PI * 2);
  const g = ctx.createRadialGradient(cx - 1.2, cy + 1.4, 0.3, cx, cy, 3.6);
  g.addColorStop(0, '#f1eee6');
  g.addColorStop(0.6, '#b9b6ac');
  g.addColorStop(1, '#6d6a62');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(10,10,8,0.6)';
  ctx.lineWidth = 0.45;
  ctx.stroke();
  // team stripe over the top
  ctx.strokeStyle = team;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, 2.9, Math.PI * 0.35, Math.PI * 0.9);
  ctx.stroke();
  // visor
  ctx.beginPath();
  ctx.moveTo(cx + 0.6, cy + 1.6);
  ctx.quadraticCurveTo(cx + 3.9, cy + 1.2, cx + 3.6, cy - 1.4);
  ctx.lineTo(cx + 1.2, cy - 1.2);
  ctx.closePath();
  const vg = ctx.createLinearGradient(cx + 1, cy + 1.6, cx + 3.6, cy - 1.4);
  vg.addColorStop(0, VISOR[0]);
  vg.addColorStop(0.4, VISOR[1]);
  vg.addColorStop(1, VISOR[2]);
  ctx.fillStyle = vg;
  ctx.fill();
  ctx.strokeStyle = 'rgba(5,10,15,0.7)';
  ctx.lineWidth = 0.4;
  ctx.stroke();
  // ear piece
  ctx.fillStyle = '#4c4a44';
  ctx.beginPath();
  ctx.arc(cx - 0.6, cy - 0.4, 0.9, 0, Math.PI * 2);
  ctx.fill();
}

/** Jetpack in side view (on the back, to the left when facing right). */
function jetpackSide(ctx: Ctx, x: number, y: number): void {
  roundRect(ctx, x - 3.2, y, 3.4, 7.2, 1.2, hgrad(ctx, x - 3.2, x, METAL[2], METAL[0]));
  // fuel cell bands
  ctx.fillStyle = METAL[3];
  ctx.fillRect(x - 3, y + 2.2, 3, 0.5);
  ctx.fillRect(x - 3, y + 4.8, 3, 0.5);
  // nozzle
  roundRect(ctx, x - 2.6, y - 1.3, 2, 1.5, 0.5, METAL[3]);
  // warning light
  ctx.fillStyle = '#ff9a3c';
  ctx.fillRect(x - 2.4, y + 6, 0.9, 0.7);
}

// ───────────────────────────── side view ─────────────────────────────

function paintSide(ctx: Ctx, team: string, phase: number): void {
  const swing = Math.sin(phase) * 0.55;
  const hipY = 12;
  const bob = Math.abs(Math.cos(phase)) * 0.5;
  const leg = (thigh: number, far: boolean) => {
    // Knee bends more on the leg swinging back.
    const bend = Math.max(0, -thigh) * 0.9 + 0.15;
    const kx = Math.sin(thigh) * 5.2;
    const ky = hipY - Math.cos(thigh) * 5.2 + bob;
    const shin = thigh - bend;
    const fx = kx + Math.sin(shin) * 5;
    const fy = Math.max(0.9, ky - Math.cos(shin) * 5);
    const color = far ? SUIT_DARK : SUIT;
    limb(ctx, 0, hipY + bob, kx, ky, 2.7, color);
    limb(ctx, kx, ky, fx, fy, 2.4, color);
    // knee pad
    ctx.fillStyle = far ? '#1f201b' : '#3a3c33';
    ctx.beginPath();
    ctx.arc(kx + 0.5, ky, 0.9, 0, Math.PI * 2);
    ctx.fill();
    // boot pointing forward
    roundRect(ctx, fx - 1.4, fy - 1.1, 3.6, 2, 0.7, far ? '#141410' : BOOT);
  };
  const by = bob;
  // far leg, far arm, jetpack
  leg(-swing, true);
  limb(ctx, -0.6, 18.4 + by, -0.6 - Math.sin(swing) * 3.5, 13.8 + by, 2, SUIT_DARK);
  jetpackSide(ctx, -2.8, 12.6 + by);
  // near leg
  leg(swing, false);
  // torso
  const torso = vgrad(ctx, 11.6 + by, 19.4 + by, shade(team, 1.15), shade(team, 0.62));
  roundRect(ctx, -3, 11.8 + by, 6.2, 7.8, 1.8, torso);
  // trousers top / belt
  roundRect(ctx, -3, 11.4 + by, 6.2, 1.5, 0.4, '#2b2a22');
  ctx.fillStyle = '#b5a46a';
  ctx.fillRect(1.6, 11.7 + by, 0.9, 0.9); // buckle
  // chest pocket and harness strap
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0.6, 15 + by, 2.2, 2);
  ctx.strokeStyle = STRAP;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-2.2, 19 + by);
  ctx.lineTo(1.8, 12.5 + by);
  ctx.stroke();
  // collar and neck
  ctx.fillStyle = SUIT_DARK;
  ctx.fillRect(-1.2, 19.2 + by, 2.6, 1.2);
  // shoulder pad (team colour)
  roundRect(ctx, -1.6, 17.2 + by, 3.6, 2.6, 1.2, shade(team, 0.95));
  helmetSide(ctx, team, 0.6, 22.2 + by);
}

// ───────────────────────────── front / back views ─────────────────────────────

function paintFrontBack(ctx: Ctx, team: string, phase: number, back: boolean): void {
  const s = Math.sin(phase);
  const bob = Math.abs(Math.cos(phase)) * 0.5;
  const hipY = 12 + bob;
  // Legs: the stepping leg lifts its foot; the near (front) one looks a touch longer.
  const legs = [
    { x: -1.8, lift: Math.max(0, s) * 1.8 },
    { x: 1.8, lift: Math.max(0, -s) * 1.8 },
  ];
  // Jetpack nozzles peeking out behind the shoulders (front view).
  if (!back) {
    roundRect(ctx, -5.8, 15.6 + bob, 1.6, 4.4, 0.6, METAL[2]);
    roundRect(ctx, 4.2, 15.6 + bob, 1.6, 4.4, 0.6, METAL[2]);
  }
  for (const l of legs) {
    const footY = 1 + l.lift;
    limb(ctx, l.x, hipY, l.x * 1.05, 6.6 + l.lift * 0.6, 2.8, back ? SUIT_DARK : SUIT);
    limb(ctx, l.x * 1.05, 6.6 + l.lift * 0.6, l.x * 1.08, footY + 0.6, 2.5, back ? SUIT_DARK : SUIT);
    if (!back) {
      ctx.fillStyle = '#3a3c33';
      ctx.beginPath();
      ctx.arc(l.x * 1.05, 6.8 + l.lift * 0.6, 1, 0, Math.PI * 2);
      ctx.fill();
    }
    roundRect(ctx, l.x * 1.08 - 1.6, footY - 0.4, 3.2, back ? 1.6 : 2.1, 0.8, BOOT);
  }
  // Arms hang at the sides and swing a little.
  const armSwing = s * 0.8;
  for (const side of [-1, 1]) {
    const sx = side * 4.1;
    const hy = 12.4 + bob + side * armSwing * (back ? -1 : 1);
    limb(ctx, sx, 18.6 + bob, sx + side * 0.6, hy, 2.1, SUIT);
    ctx.fillStyle = GLOVE;
    ctx.beginPath();
    ctx.arc(sx + side * 0.6, hy - 0.4, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
  // Torso
  const torso = hgrad(ctx, -4, 4, shade(team, 1.15), shade(team, 0.62));
  roundRect(ctx, -3.8, 11.8 + bob, 7.6, 7.8, 2, torso);
  roundRect(ctx, -3.8, 11.4 + bob, 7.6, 1.5, 0.4, '#2b2a22');
  // Shoulder pads
  roundRect(ctx, -5.2, 17.4 + bob, 3, 2.4, 1.1, shade(team, 0.9));
  roundRect(ctx, 2.2, 17.4 + bob, 3, 2.4, 1.1, shade(team, 0.9));
  if (back) {
    // Jetpack: twin fuel cells, nozzles at the bottom, straps over the shoulders.
    roundRect(ctx, -3.3, 12.4 + bob, 3.1, 7, 1.2, hgrad(ctx, -3.3, -0.2, METAL[1], METAL[0]));
    roundRect(ctx, 0.2, 12.4 + bob, 3.1, 7, 1.2, hgrad(ctx, 0.2, 3.3, METAL[1], METAL[2]));
    ctx.fillStyle = METAL[3];
    ctx.fillRect(-3.1, 15.2 + bob, 6.2, 0.6);
    roundRect(ctx, -2.6, 11 + bob, 1.8, 1.6, 0.5, METAL[3]);
    roundRect(ctx, 0.8, 11 + bob, 1.8, 1.6, 0.5, METAL[3]);
    ctx.fillStyle = '#ff9a3c';
    ctx.fillRect(-0.45, 18.2 + bob, 0.9, 0.7);
  } else {
    // Chest: harness straps in a Y, a buckle, a pocket.
    ctx.strokeStyle = STRAP;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-2.6, 19.3 + bob);
    ctx.lineTo(0, 15 + bob);
    ctx.lineTo(2.6, 19.3 + bob);
    ctx.moveTo(0, 15 + bob);
    ctx.lineTo(0, 12.6 + bob);
    ctx.stroke();
    ctx.fillStyle = '#b5a46a';
    ctx.fillRect(-0.6, 14.4 + bob, 1.2, 1.2);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(1.2, 13.3 + bob, 1.8, 1.4);
  }
  // Collar
  ctx.fillStyle = SUIT_DARK;
  ctx.fillRect(-1.4, 19.3 + bob, 2.8, 1.2);
  // Helmet
  const cy = 22.3 + bob;
  ctx.beginPath();
  ctx.arc(0, cy, 3.3, 0, Math.PI * 2);
  const g = ctx.createRadialGradient(-1.2, cy + 1.4, 0.3, 0, cy, 3.6);
  g.addColorStop(0, '#f1eee6');
  g.addColorStop(0.6, '#b9b6ac');
  g.addColorStop(1, '#6d6a62');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(10,10,8,0.6)';
  ctx.lineWidth = 0.45;
  ctx.stroke();
  // Team stripe down the middle
  ctx.fillStyle = team;
  ctx.fillRect(-0.5, cy + (back ? -2.6 : 1.4), 1, back ? 5.6 : 1.8);
  if (!back) {
    // Visor across the face
    ctx.beginPath();
    ctx.roundRect(-2.6, cy - 1.6, 5.2, 2.6, 1.2);
    const vg = ctx.createLinearGradient(-2, cy + 1, 2, cy - 1.6);
    vg.addColorStop(0, VISOR[0]);
    vg.addColorStop(0.35, VISOR[1]);
    vg.addColorStop(1, VISOR[2]);
    ctx.fillStyle = vg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(5,10,15,0.7)';
    ctx.lineWidth = 0.4;
    ctx.stroke();
    // chin guard
    ctx.fillStyle = '#7d7a72';
    ctx.fillRect(-1.6, cy - 3, 3.2, 0.9);
  } else {
    // Back of the helmet: a vent and the jetpack's top edge over the collar.
    ctx.fillStyle = 'rgba(40,40,36,0.6)';
    ctx.fillRect(-1.8, cy - 1.8, 3.6, 0.6);
  }
}
