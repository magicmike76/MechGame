import type { MechClassId } from '@mech/shared';
import { type SpriteArt, shade } from './sprites.ts';

/**
 * Placeholder mech art for the three-quarter view, painted in code. Each mech faces right
 * (the game mirrors it to face left), has 4 walking frames, and a separate weapon arm that
 * rotates toward the aim point. No ground shadow is baked in: the game draws the shadow
 * separately so it stays on the ground when a mech flies with its jetpack.
 *
 * Heights follow the game scale (1 px ≈ 0.5 ft): Scout 40 px (20 ft) … Titan 100 px (50 ft).
 */

type Ctx = CanvasRenderingContext2D;

export const WALK_FRAMES = 4;

/** Where the weapon arm attaches, measured from the feet (x forward, y up). */
export interface MechArtInfo {
  width: number;
  height: number;
  shoulder: { x: number; y: number };
  /** Where jetpack flames come out, from the feet (x forward, y up). */
  thruster?: { x: number; y: number };
  /** Rocket pods (Titan/Striker) for launch flashes, from the feet. */
  pods?: { x: number; y: number };
}

const METAL = { light: '#b9bcb6', mid: '#7f837d', dark: '#4a4d49', darker: '#2c2e2b' };

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function plate(ctx: Ctx, x: number, y: number, w: number, h: number, top: string, bottom: string, r = 2) {
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.strokeStyle = 'rgba(15,15,12,0.6)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
}

function poly(ctx: Ctx, pts: [number, number][], fill: string | CanvasGradient, stroke = 'rgba(15,15,12,0.6)') {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 0.8;
  ctx.stroke();
}

/** A leg from hip to foot with a knee. digitigrade = knee bends backward (bird-like). */
function leg(ctx: Ctx, hx: number, hy: number, fx: number, fy: number, width: number, color: string, digitigrade: boolean, foot: number) {
  const mx = (hx + fx) / 2 + (digitigrade ? -width * 1.1 : width * 0.7);
  const my = (hy + fy) / 2;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(10,10,8,0.65)';
  ctx.lineWidth = width + 1.6;
  ctx.beginPath();
  ctx.moveTo(hx, hy);
  ctx.lineTo(mx, my);
  ctx.lineTo(fx, fy - 1);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
  // knee joint
  ctx.fillStyle = METAL.dark;
  ctx.beginPath();
  ctx.arc(mx, my, width * 0.65, 0, Math.PI * 2);
  ctx.fill();
  // foot
  plate(ctx, fx - foot * 0.45, fy - width * 0.7, foot, width * 0.8, METAL.mid, METAL.darker, 1.5);
}

function cockpit(ctx: Ctx, x: number, y: number, w: number, h: number) {
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, '#bfe9ff');
  g.addColorStop(0.4, '#3d8fc4');
  g.addColorStop(1, '#123049');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(w, h) * 0.4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(10,20,30,0.8)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillRect(x + w * 0.2, y + h * 0.2, w * 0.25, h * 0.15);
}

function stripes(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = '#e8c547';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#1e1e1a';
  for (let i = -h; i < w + h; i += 4) {
    ctx.beginPath();
    ctx.moveTo(x + i, y + h);
    ctx.lineTo(x + i + 2, y + h);
    ctx.lineTo(x + i + 2 + h, y);
    ctx.lineTo(x + i + h, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function tubes(ctx: Ctx, x: number, y: number, cols: number, rows: number, r: number) {
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      ctx.fillStyle = '#151513';
      ctx.beginPath();
      ctx.arc(x + i * r * 2.3 + r, y + j * r * 2.3 + r, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c0392b';
      ctx.beginPath();
      ctx.arc(x + i * r * 2.3 + r, y + j * r * 2.3 + r, r * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Leg positions for a walk frame: [front foot offset, back foot offset, front lift, back lift]. */
function gait(frame: number, stride: number): [number, number, number, number] {
  const a = (frame / WALK_FRAMES) * Math.PI * 2;
  return [Math.sin(a) * stride, -Math.sin(a) * stride, Math.max(0, Math.cos(a)) * stride * 0.35, Math.max(0, -Math.cos(a)) * stride * 0.35];
}

interface Painter {
  info: MechArtInfo;
  body: (ctx: Ctx, team: string, frame: number, bx: number, by: number) => void;
  arm: (ctx: Ctx, team: string) => { width: number; height: number; pivotX: number; pivotY: number };
}

const PAINTERS: Record<MechClassId, Painter> = {
  scout: {
    info: { width: 46, height: 46, shoulder: { x: 3, y: 24 }, thruster: { x: -9, y: 26 } },
    body(ctx, team, frame, bx, by) {
      const [f1, f2, l1, l2] = gait(frame, 5);
      const hipY = by - 22;
      leg(ctx, bx - 2, hipY, bx - 2 + f2, by - l2, 3, shade(team, 0.55), true, 7);
      // jet thrusters on the back
      plate(ctx, bx - 13, hipY - 12, 5, 12, METAL.mid, METAL.darker, 2);
      ctx.fillStyle = '#ff9d3b';
      ctx.fillRect(bx - 12.5, hipY - 0.5, 4, 1.4);
      // round pod body
      const g = ctx.createRadialGradient(bx - 2, hipY - 12, 2, bx, hipY - 7, 13);
      g.addColorStop(0, shade(team, 1.35));
      g.addColorStop(1, shade(team, 0.6));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(bx, hipY - 7, 11, 8.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(10,10,8,0.7)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      cockpit(ctx, bx + 3, hipY - 12, 7, 6);
      stripes(ctx, bx - 8, hipY - 2.5, 9, 2);
      leg(ctx, bx + 2, hipY, bx + 2 + f1, by - l1, 3, shade(team, 0.75), true, 7);
    },
    arm(ctx) {
      plate(ctx, 0, 1, 6, 6, METAL.mid, METAL.dark, 2);
      ctx.fillStyle = METAL.darker;
      ctx.fillRect(5, 1.5, 13, 1.8);
      ctx.fillRect(5, 4.6, 13, 1.8);
      return { width: 19, height: 8, pivotX: 2, pivotY: 4 };
    },
  },
  striker: {
    info: { width: 62, height: 62, shoulder: { x: 4, y: 32 }, thruster: { x: -13, y: 34 }, pods: { x: -4, y: 50 } },
    body(ctx, team, frame, bx, by) {
      const [f1, f2, l1, l2] = gait(frame, 6);
      const hipY = by - 26;
      leg(ctx, bx - 3, hipY, bx - 3 + f2, by - l2, 4.2, shade(team, 0.5), false, 9);
      // jetpack
      plate(ctx, bx - 17, hipY - 18, 6, 15, METAL.mid, METAL.darker, 2);
      // torso: angular wedge
      const g = ctx.createLinearGradient(bx - 10, hipY - 22, bx + 10, hipY);
      g.addColorStop(0, shade(team, 1.3));
      g.addColorStop(1, shade(team, 0.6));
      poly(ctx, [[bx - 12, hipY - 2], [bx - 13, hipY - 18], [bx - 4, hipY - 23], [bx + 11, hipY - 19], [bx + 13, hipY - 6], [bx + 6, hipY]], g);
      cockpit(ctx, bx + 3, hipY - 18, 8, 6);
      stripes(ctx, bx - 10, hipY - 5, 12, 2.2);
      // missile pod on the shoulder
      plate(ctx, bx - 11, hipY - 30, 14, 9, METAL.light, METAL.dark, 2);
      tubes(ctx, bx - 9, hipY - 28.5, 3, 2, 1.5);
      leg(ctx, bx + 3, hipY, bx + 3 + f1, by - l1, 4.2, shade(team, 0.75), false, 9);
    },
    arm(ctx) {
      plate(ctx, 0, 1, 8, 7, METAL.mid, METAL.dark, 2);
      plate(ctx, 6, 2.5, 18, 3.6, METAL.dark, METAL.darker, 1);
      ctx.fillStyle = METAL.darker;
      ctx.fillRect(23, 2, 3, 4.6);
      return { width: 27, height: 10, pivotX: 3, pivotY: 4.5 };
    },
  },
  warden: {
    info: { width: 76, height: 78, shoulder: { x: 6, y: 40 } },
    body(ctx, team, frame, bx, by) {
      const [f1, f2, l1, l2] = gait(frame, 6);
      const hipY = by - 30;
      leg(ctx, bx - 5, hipY, bx - 5 + f2, by - l2, 6, shade(team, 0.5), false, 12);
      // boxy armoured torso
      plate(ctx, bx - 17, hipY - 28, 33, 27, shade(team, 1.25), shade(team, 0.6), 4);
      plate(ctx, bx - 15, hipY - 26, 10, 22, METAL.light, METAL.dark, 2);
      cockpit(ctx, bx + 4, hipY - 24, 10, 8);
      stripes(ctx, bx - 3, hipY - 7, 16, 3);
      // shield emitter dome
      const d = ctx.createRadialGradient(bx - 3, hipY - 33, 1, bx - 2, hipY - 30, 7);
      d.addColorStop(0, '#d6fbff');
      d.addColorStop(0.5, '#4fc3d8');
      d.addColorStop(1, '#1d5664');
      ctx.fillStyle = d;
      ctx.beginPath();
      ctx.arc(bx - 2, hipY - 29, 6, Math.PI, 0);
      ctx.fill();
      leg(ctx, bx + 5, hipY, bx + 5 + f1, by - l1, 6, shade(team, 0.75), false, 12);
    },
    arm(ctx) {
      plate(ctx, 0, 0, 11, 11, METAL.mid, METAL.dark, 3);
      plate(ctx, 9, 2.5, 20, 6, METAL.dark, METAL.darker, 1.5);
      plate(ctx, 27, 1.5, 6, 8, METAL.mid, METAL.darker, 1.5); // muzzle brake
      return { width: 34, height: 12, pivotX: 4, pivotY: 5.5 };
    },
  },
  breaker: {
    info: { width: 92, height: 92, shoulder: { x: 8, y: 44 }, pods: { x: -10, y: 70 } },
    body(ctx, team, frame, bx, by) {
      const [f1, f2, l1, l2] = gait(frame, 6);
      const hipY = by - 32;
      leg(ctx, bx - 7, hipY, bx - 7 + f2, by - l2, 8, shade(team, 0.5), false, 15);
      // fuel tank on the back
      plate(ctx, bx - 26, hipY - 30, 9, 24, '#a2462f', '#5a2316', 4);
      // hunched heavy torso
      const g = ctx.createLinearGradient(bx - 20, hipY - 38, bx + 18, hipY);
      g.addColorStop(0, shade(team, 1.25));
      g.addColorStop(1, shade(team, 0.55));
      poly(ctx, [[bx - 20, hipY - 2], [bx - 22, hipY - 30], [bx - 8, hipY - 40], [bx + 14, hipY - 34], [bx + 20, hipY - 14], [bx + 12, hipY]], g);
      cockpit(ctx, bx + 6, hipY - 30, 10, 7);
      stripes(ctx, bx - 14, hipY - 8, 22, 3.5);
      // grenade drum on the shoulder
      plate(ctx, bx - 16, hipY - 48, 14, 12, METAL.light, METAL.dark, 6);
      ctx.fillStyle = METAL.darker;
      ctx.fillRect(bx - 4, hipY - 45, 8, 5);
      leg(ctx, bx + 7, hipY, bx + 7 + f1, by - l1, 8, shade(team, 0.75), false, 15);
    },
    arm(ctx) {
      plate(ctx, 0, 0, 13, 14, METAL.mid, METAL.dark, 4);
      plate(ctx, 11, 4, 16, 6, METAL.dark, METAL.darker, 2);
      // flared nozzle with pilot light
      poly(ctx, [[26, 3], [32, 1], [32, 13], [26, 11]], METAL.mid);
      ctx.fillStyle = '#4fb3ff';
      ctx.beginPath();
      ctx.arc(33, 7, 1.4, 0, Math.PI * 2);
      ctx.fill();
      return { width: 35, height: 15, pivotX: 5, pivotY: 7 };
    },
  },
  titan: {
    info: { width: 112, height: 112, shoulder: { x: 10, y: 56 }, pods: { x: -6, y: 86 } },
    body(ctx, team, frame, bx, by) {
      const [f1, f2, l1, l2] = gait(frame, 5);
      const hipY = by - 40;
      // four legs: back pair first
      leg(ctx, bx - 16, hipY, bx - 22 + f2, by - 4 - l2, 9, shade(team, 0.42), false, 16);
      leg(ctx, bx + 14, hipY, bx + 20 + f1, by - 4 - l1, 9, shade(team, 0.42), false, 16);
      // massive hull
      const g = ctx.createLinearGradient(bx - 30, hipY - 44, bx + 26, hipY);
      g.addColorStop(0, shade(team, 1.2));
      g.addColorStop(1, shade(team, 0.5));
      poly(ctx, [[bx - 30, hipY], [bx - 32, hipY - 30], [bx - 18, hipY - 44], [bx + 20, hipY - 42], [bx + 30, hipY - 24], [bx + 26, hipY]], g);
      plate(ctx, bx - 26, hipY - 36, 18, 30, METAL.light, METAL.dark, 3);
      cockpit(ctx, bx + 10, hipY - 36, 13, 9);
      stripes(ctx, bx - 22, hipY - 6, 44, 4);
      // twin rocket pods on the shoulders
      plate(ctx, bx - 30, hipY - 60, 22, 16, METAL.light, METAL.dark, 3);
      tubes(ctx, bx - 28, hipY - 58, 4, 3, 1.9);
      plate(ctx, bx - 4, hipY - 58, 20, 14, METAL.mid, METAL.darker, 3);
      tubes(ctx, bx - 2, hipY - 56, 4, 2, 1.9);
      leg(ctx, bx - 10, hipY, bx - 14 + f1, by - l1, 10, shade(team, 0.75), false, 18);
      leg(ctx, bx + 10, hipY, bx + 14 + f2, by - l2, 10, shade(team, 0.75), false, 18);
    },
    arm(ctx) {
      plate(ctx, 0, 0, 16, 17, METAL.mid, METAL.dark, 4);
      plate(ctx, 14, 5, 30, 7, METAL.dark, METAL.darker, 2);
      plate(ctx, 40, 4, 7, 9, METAL.mid, METAL.darker, 2);
      return { width: 48, height: 18, pivotX: 6, pivotY: 8.5 };
    },
  },
};

export function mechArtInfo(classId: MechClassId): MechArtInfo {
  return PAINTERS[classId].info;
}

/** Body + legs for one walk frame, facing right. Origin = between the feet. */
export function paintMechBody(classId: MechClassId, team: string, frame: number): SpriteArt {
  const p = PAINTERS[classId];
  const [c, ctx] = canvas(p.info.width, p.info.height);
  const bx = p.info.width / 2;
  const by = p.info.height - 3;
  p.body(ctx, team, frame, bx, by);
  return { canvas: c, originX: bx / p.info.width, originY: by / p.info.height };
}

/** Weapon arm pointing right. Origin = the shoulder pivot. */
export function paintMechArm(classId: MechClassId, team: string): SpriteArt {
  const [c, ctx] = canvas(64, 24);
  const size = PAINTERS[classId].arm(ctx, team);
  const [out, octx] = canvas(Math.ceil(size.width), Math.ceil(size.height));
  octx.drawImage(c, 0, 0);
  return { canvas: out, originX: size.pivotX / out.width, originY: size.pivotY / out.height };
}

/** Soft ground shadow (drawn separately so it stays on the ground while flying). */
export function paintShadow(): SpriteArt {
  const [c, ctx] = canvas(64, 24);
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
  const [c, ctx] = canvas(48, 24);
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
