import { type SpriteArt, makeCanvas, shade } from './sprites.ts';

/** Flag art is painted at 3x and drawn at 1/3 scale. */
export const FLAG_ART_RES = 3;
/** Frames of the cloth waving. */
export const FLAG_FRAMES = 4;

/**
 * A tall team flag on a metal pole: the cloth waves (frame 0..FLAG_FRAMES-1). The ground
 * contact point is the foot of the pole.
 */
export function paintFlag(color: string, frame: number): SpriteArt {
  const W = 30;
  const H = 46;
  const [c, ctx] = makeCanvas(W * FLAG_ART_RES, H * FLAG_ART_RES);
  ctx.scale(FLAG_ART_RES, FLAG_ART_RES);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const poleX = 6;
  const foot = 44;
  const top = 4;
  // Pole with a highlight and a gold knob.
  ctx.strokeStyle = '#3e4247';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(poleX, foot);
  ctx.lineTo(poleX, top);
  ctx.stroke();
  ctx.strokeStyle = '#a9b0b8';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(poleX - 0.4, foot - 1);
  ctx.lineTo(poleX - 0.4, top + 1);
  ctx.stroke();
  ctx.fillStyle = '#f5c542';
  ctx.beginPath();
  ctx.arc(poleX, top - 0.5, 1.5, 0, Math.PI * 2);
  ctx.fill();
  // Cloth: a waving quad built from a few strips.
  const phase = (frame / FLAG_FRAMES) * Math.PI * 2;
  const clothTop = top + 1;
  const clothH = 13;
  const len = 21;
  const strips = 12;
  const wave = (u: number) => Math.sin(u * 4.2 - phase) * 1.6 * u + u * 1.2;
  for (let i = 0; i < strips; i++) {
    const u0 = i / strips;
    const u1 = (i + 1) / strips;
    const x0 = poleX + 0.8 + u0 * len;
    const x1 = poleX + 0.8 + u1 * len;
    const y0 = clothTop + wave(u0);
    const y1 = clothTop + wave(u1);
    // Light and shade follow the slope of the wave.
    const slope = wave(u1) - wave(u0);
    ctx.fillStyle = shade(color, 1 - slope * 0.35);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1 + 0.2, y1);
    ctx.lineTo(x1 + 0.2, y1 + clothH * (1 - u1 * 0.12));
    ctx.lineTo(x0, y0 + clothH * (1 - u0 * 0.12));
    ctx.closePath();
    ctx.fill();
  }
  // Emblem: a white chevron near the pole.
  const ex = poleX + 6;
  const ey = clothTop + wave(0.25) + clothH * 0.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(ex - 2.5, ey - 2.5);
  ctx.lineTo(ex + 1, ey);
  ctx.lineTo(ex - 2.5, ey + 2.5);
  ctx.stroke();
  // Outline of the cloth.
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(poleX + 0.8, clothTop);
  for (let i = 1; i <= strips; i++) ctx.lineTo(poleX + 0.8 + (i / strips) * len, clothTop + wave(i / strips));
  for (let i = strips; i >= 0; i--) ctx.lineTo(poleX + 0.8 + (i / strips) * len, clothTop + wave(i / strips) + clothH * (1 - (i / strips) * 0.12));
  ctx.closePath();
  ctx.stroke();
  return { canvas: c, originX: poleX / W, originY: foot / H };
}
