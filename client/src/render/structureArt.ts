import { type SpriteArt, TEAM_COLORS, makeCanvas, shade } from './sprites.ts';

/** Base Defense art is painted at 3x and drawn at 1/3 scale. */
export const STRUCT_ART_RES = 3;

type Ctx = CanvasRenderingContext2D;

const STEEL = { light: '#c4cbd2', mid: '#8b949d', dark: '#59616a', darker: '#353b42' };
const CONCRETE = { light: '#cfc8b8', mid: '#a59d8c', dark: '#736c5e' };

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const [c, ctx] = makeCanvas(w * STRUCT_ART_RES, h * STRUCT_ART_RES);
  ctx.scale(STRUCT_ART_RES, STRUCT_ART_RES);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  return [c, ctx];
}

function shadow(ctx: Ctx, x: number, y: number, rx: number, ry: number, alpha = 0.35): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, rx);
  g.addColorStop(0, `rgba(8,12,6,${alpha})`);
  g.addColorStop(1, 'rgba(8,12,6,0)');
  ctx.fillStyle = g;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  ctx.translate(-x, -y);
  ctx.beginPath();
  ctx.arc(x, y, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * An upright cylinder seen from the three-quarter view: side lit from the left, a lighter top.
 * (cx, bottom) is the middle of its base; it rises to `top`.
 */
function cylinder(ctx: Ctx, cx: number, top: number, bottom: number, rx: number, ry: number, color: string, topColor = shade(color, 1.25)): void {
  const side = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0);
  side.addColorStop(0, shade(color, 0.75));
  side.addColorStop(0.3, shade(color, 1.18));
  side.addColorStop(0.65, color);
  side.addColorStop(1, shade(color, 0.5));
  ctx.fillStyle = side;
  ctx.beginPath();
  ctx.moveTo(cx - rx, top);
  ctx.lineTo(cx - rx, bottom);
  ctx.ellipse(cx, bottom, rx, ry, 0, Math.PI, 0, true);
  ctx.lineTo(cx + rx, top);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.fillStyle = topColor;
  ctx.beginPath();
  ctx.ellipse(cx, top, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

/** A band around a cylinder (a coloured stripe on its side). */
function band(ctx: Ctx, cx: number, y: number, h: number, rx: number, ry: number, color: string): void {
  const g = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0);
  g.addColorStop(0, shade(color, 0.7));
  g.addColorStop(0.35, shade(color, 1.2));
  g.addColorStop(1, shade(color, 0.55));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, y + h, rx, ry, 0, 0, Math.PI);
  ctx.ellipse(cx, y, rx, ry, 0, Math.PI, 0, true);
  ctx.closePath();
  ctx.fill();
}

function glow(ctx: Ctx, x: number, y: number, r: number, color: string, alpha = 0.8): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(255,255,255,${alpha})`);
  g.addColorStop(0.25, hexA(color, alpha * 0.8));
  g.addColorStop(1, hexA(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Hangar building size: its footprint matches the row of blocks the simulation uses (about 280 x 40 px). */
export const HANGAR_ART = { width: 284, depth: 40 };

/**
 * The hangar building that is a team's base in Base Defense: a long, low hall with an arched,
 * ribbed roof. `front`: its big open doors face the camera (it stands at the top edge of its pad,
 * mechs parked in front); otherwise we see its plain back wall. `ruined`: a burnt-out shell.
 * Ground contact: the middle of its front edge.
 */
export function paintHangar(color: string, front: boolean, ruined: boolean): SpriteArt {
  const { width: bw, depth } = HANGAR_ART;
  const W = bw + 16;
  const H = 104;
  const [c, ctx] = canvas(W, H);
  const cx = W / 2;
  const ground = H - 6;
  const x0 = cx - bw / 2;
  const x1 = cx + bw / 2;
  const wallH = ruined ? 14 : 26;
  const eave = ground - wallH;
  const roofH = ruined ? 18 : depth + 14; // the roof, seen from above at an angle, plus the arch
  const top = eave - roofH;
  shadow(ctx, cx, ground + 1, bw / 2 + 6, 10, 0.45);
  const wall = ruined ? '#4a4642' : front ? CONCRETE.mid : CONCRETE.dark;

  // Roof: a ribbed half-cylinder, lit along the middle.
  const roof = ctx.createLinearGradient(0, top, 0, eave);
  if (ruined) {
    roof.addColorStop(0, '#2c2926');
    roof.addColorStop(1, '#3d3935');
  } else {
    roof.addColorStop(0, STEEL.dark);
    roof.addColorStop(0.35, STEEL.light);
    roof.addColorStop(0.7, STEEL.mid);
    roof.addColorStop(1, STEEL.dark);
  }
  ctx.fillStyle = roof;
  ctx.beginPath();
  ctx.moveTo(x0, eave);
  ctx.lineTo(x0, top + 8);
  ctx.quadraticCurveTo(x0, top, x0 + 8, top);
  ctx.lineTo(x1 - 8, top);
  ctx.quadraticCurveTo(x1, top, x1, top + 8);
  ctx.lineTo(x1, eave);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // Ribs across the roof.
  ctx.strokeStyle = ruined ? 'rgba(0,0,0,0.5)' : 'rgba(40,46,52,0.45)';
  ctx.lineWidth = 0.8;
  for (let x = x0 + 14; x < x1 - 6; x += 14) {
    ctx.beginPath();
    ctx.moveTo(x, top + 1);
    ctx.lineTo(x, eave);
    ctx.stroke();
  }
  if (ruined) {
    // Holes burnt through the roof, and broken ribs sticking up.
    ctx.fillStyle = '#141210';
    for (const [x, w] of [[x0 + 40, 46], [cx - 10, 60], [x1 - 70, 38]]) {
      ctx.beginPath();
      ctx.moveTo(x, eave - 2);
      ctx.lineTo(x + w * 0.2, top + 4);
      ctx.lineTo(x + w * 0.55, top + 9);
      ctx.lineTo(x + w * 0.8, top + 2);
      ctx.lineTo(x + w, eave - 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = '#5b5650';
    ctx.lineWidth = 1.4;
    for (const [x, dx] of [[x0 + 52, -6], [cx + 8, 5], [cx + 30, -4], [x1 - 58, 6]]) {
      ctx.beginPath();
      ctx.moveTo(x, eave - 4);
      ctx.lineTo(x + dx, top - 8);
      ctx.stroke();
    }
  } else {
    // Team stripe along the ridge, and skylights.
    ctx.fillStyle = hexA(color, 0.85);
    ctx.fillRect(x0 + 6, top + roofH * 0.3, bw - 12, 2.2);
    for (let x = x0 + 24; x < x1 - 24; x += 42) {
      ctx.fillStyle = 'rgba(160,210,240,0.55)';
      ctx.fillRect(x, top + roofH * 0.48, 16, 5);
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.lineWidth = 0.5;
      ctx.strokeRect(x, top + roofH * 0.48, 16, 5);
    }
  }

  // Long wall facing us.
  const wg = ctx.createLinearGradient(0, eave, 0, ground);
  wg.addColorStop(0, shade(wall, 1.12));
  wg.addColorStop(1, shade(wall, 0.8));
  ctx.fillStyle = wg;
  ctx.fillRect(x0, eave, bw, wallH);
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 0.8;
  ctx.strokeRect(x0, eave, bw, wallH);
  // Wall panels.
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = 0.6;
  for (let x = x0 + 20; x < x1; x += 20) {
    ctx.beginPath();
    ctx.moveTo(x, eave + 1);
    ctx.lineTo(x, ground);
    ctx.stroke();
  }
  if (ruined) {
    // Scorch marks and rubble along the foot.
    ctx.fillStyle = 'rgba(10,8,6,0.55)';
    for (const x of [x0 + 30, cx - 40, cx + 50, x1 - 30]) {
      ctx.beginPath();
      ctx.ellipse(x, eave + wallH * 0.4, 18, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 16; i++) {
      const x = x0 + 8 + ((i * 53) % (bw - 16));
      ctx.fillStyle = i % 2 ? '#5b5650' : '#6d6862';
      ctx.beginPath();
      ctx.arc(x, ground - 1 + (i % 3), 2 + (i % 3), 0, Math.PI * 2);
      ctx.fill();
    }
    return { canvas: c, originX: cx / W, originY: ground / H };
  }
  // Team band under the eave.
  ctx.fillStyle = color;
  ctx.fillRect(x0, eave, bw, 2.5);
  if (front) {
    // Wide open doors: a dark hall inside, the door leaves slid aside.
    const dw = bw * 0.62;
    const dh = wallH - 5;
    const g = ctx.createLinearGradient(0, ground - dh, 0, ground);
    g.addColorStop(0, '#0e1114');
    g.addColorStop(1, '#2a3036');
    ctx.fillStyle = g;
    ctx.fillRect(cx - dw / 2, ground - dh, dw, dh);
    // Lamps hanging inside.
    for (let x = cx - dw / 2 + 16; x < cx + dw / 2; x += 30) glow(ctx, x, ground - dh + 4, 6, '#ffe7a3', 0.45);
    for (const sx of [-1, 1]) {
      const lx = cx + sx * (dw / 2 + 12);
      ctx.fillStyle = shade(STEEL.mid, 0.95);
      ctx.fillRect(lx - 12, ground - dh, 24, dh);
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 0.6;
      ctx.strokeRect(lx - 12, ground - dh, 24, dh);
      // Hazard stripes along the door edge.
      for (let y = ground - dh; y < ground - 2; y += 4) {
        ctx.fillStyle = (y / 4) % 2 < 1 ? '#e8c547' : '#2a2a2a';
        ctx.fillRect(cx + sx * (dw / 2 + 0.5) - (sx > 0 ? 0 : 2), y, 2, 2);
      }
    }
    // Team emblem over the doors.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, eave + 2.5, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, eave + 2.5, 3.2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Back wall: small windows, vents and pipes.
    for (let x = x0 + 18; x < x1 - 18; x += 36) {
      ctx.fillStyle = 'rgba(255,226,150,0.7)';
      ctx.fillRect(x, eave + 7, 8, 5);
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 0.5;
      ctx.strokeRect(x, eave + 7, 8, 5);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      for (let k = 0; k < 3; k++) ctx.fillRect(x + 16, eave + 6 + k * 3, 8, 1.2);
    }
    ctx.strokeStyle = STEEL.darker;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x0 + 4, ground - 5);
    ctx.lineTo(x1 - 4, ground - 5);
    ctx.stroke();
  }
  // Warning lights at the corners.
  for (const x of [x0 + 3, x1 - 3]) glow(ctx, x, eave - 2, 5, color, 0.8);
  return { canvas: c, originX: cx / W, originY: ground / H };
}

/** A round turret pedestal with a team stripe. Ground contact: the middle of its base. */
export function paintPedestal(color: string): SpriteArt {
  const W = 30;
  const H = 26;
  const [c, ctx] = canvas(W, H);
  const cx = W / 2;
  const ground = 21;
  shadow(ctx, cx, ground + 1, 14, 5);
  cylinder(ctx, cx, ground - 6, ground, 12, 4.6, STEEL.dark, STEEL.mid);
  cylinder(ctx, cx, ground - 11, ground - 6, 9, 3.6, STEEL.mid, STEEL.light);
  band(ctx, cx, ground - 9.5, 2, 9, 3.6, color);
  // Bolts around the foot.
  ctx.fillStyle = STEEL.darker;
  for (const a of [0.4, 1.2, 1.95, 2.75]) ctx.fillRect(cx + Math.cos(a) * 10.5 - 0.6, ground - 3 + Math.sin(a) * 3.5, 1.2, 1.2);
  return { canvas: c, originX: cx / W, originY: ground / H };
}

/** Turret heads, seen from above and pointing right (rotated to aim); origin = the pivot. */
export function paintTurretHead(kind: 'mgTurret' | 'rocketTurret' | 'flakTurret', color: string): SpriteArt {
  if (kind === 'mgTurret') {
    const [c, ctx] = canvas(30, 18);
    const px = 10;
    const py = 9;
    for (const dy of [-2.6, 2.6]) {
      ctx.fillStyle = STEEL.darker;
      ctx.fillRect(px + 4, py + dy - 1.1, 22, 2.2);
      ctx.fillStyle = STEEL.mid;
      ctx.fillRect(px + 4, py + dy - 1.1, 22, 0.8);
      ctx.fillStyle = '#20242a';
      ctx.fillRect(px + 24, py + dy - 1.5, 3, 3);
    }
    housing(ctx, px, py, 7.5, color);
    return { canvas: c, originX: px / 30, originY: py / 18 };
  }
  if (kind === 'rocketTurret') {
    const [c, ctx] = canvas(30, 24);
    const px = 11;
    const py = 12;
    ctx.fillStyle = '#5d6b48';
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.roundRect(px - 8, py - 9, 22, 18, 2.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#7d8c62';
    ctx.fillRect(px - 7, py - 8, 20, 4);
    // Four tubes, open at the front.
    for (const dy of [-4.2, 4.2]) {
      for (const oy of [-1.8, 1.8]) {
        ctx.fillStyle = '#2b2f26';
        ctx.beginPath();
        ctx.arc(px + 14, py + dy + oy, 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e15b2c';
        ctx.beginPath();
        ctx.arc(px + 14.2, py + dy + oy, 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = color;
    ctx.fillRect(px - 7, py - 1, 6, 2);
    return { canvas: c, originX: px / 30, originY: py / 24 };
  }
  // Flak: twin long barrels behind a sloped shield.
  const [c, ctx] = canvas(36, 22);
  const px = 11;
  const py = 11;
  for (const dy of [-3.2, 3.2]) {
    ctx.fillStyle = STEEL.darker;
    ctx.fillRect(px + 2, py + dy - 1, 30, 2);
    ctx.fillStyle = STEEL.light;
    ctx.fillRect(px + 2, py + dy - 1, 30, 0.6);
    ctx.fillStyle = STEEL.dark;
    ctx.fillRect(px + 29, py + dy - 1.6, 4, 3.2);
  }
  ctx.fillStyle = STEEL.mid;
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(px - 8, py - 8);
  ctx.lineTo(px + 6, py - 9.5);
  ctx.lineTo(px + 9, py);
  ctx.lineTo(px + 6, py + 9.5);
  ctx.lineTo(px - 8, py + 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = STEEL.light;
  ctx.fillRect(px - 6, py - 7, 10, 2.5);
  ctx.fillStyle = color;
  ctx.fillRect(px - 6, py - 1, 8, 2);
  return { canvas: c, originX: px / 36, originY: py / 22 };
}

function housing(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, 0, x, y, r);
  g.addColorStop(0, STEEL.light);
  g.addColorStop(0.7, STEEL.mid);
  g.addColorStop(1, STEEL.dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x - 1.5, y, 2, 0, Math.PI * 2);
  ctx.fill();
}

/** Tesla coil: copper rings stacked on a rod, a glowing ball on top. Ground contact: its base. */
export function paintTesla(color: string): SpriteArt {
  const W = 32;
  const H = 54;
  const [c, ctx] = canvas(W, H);
  const cx = W / 2;
  const ground = 49;
  shadow(ctx, cx, ground + 1, 14, 5);
  cylinder(ctx, cx, ground - 6, ground, 12, 4.6, STEEL.dark, STEEL.mid);
  band(ctx, cx, ground - 4, 1.8, 12, 4.6, color);
  cylinder(ctx, cx, ground - 32, ground - 6, 2.2, 1, STEEL.mid);
  for (const [y, r] of [[ground - 11, 8], [ground - 18, 7], [ground - 25, 6], [ground - 31, 5]]) cylinder(ctx, cx, y - 2.2, y, r, r * 0.38, '#b8733a', '#e0a066');
  const by = ground - 38;
  glow(ctx, cx, by, 10, '#9fd3ff', 0.55);
  const g = ctx.createRadialGradient(cx - 2, by - 2, 0, cx, by, 5.5);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.5, STEEL.light);
  g.addColorStop(1, STEEL.dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, by, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 0.5;
  ctx.stroke();
  return { canvas: c, originX: cx / W, originY: ground / H };
}

/** One block of a wall: a concrete slab with a team stripe. Ground contact: the middle of its foot. */
export function paintWallBlock(color: string, level: number): SpriteArt {
  const W = 28;
  const H = 36;
  const [c, ctx] = canvas(W, H);
  const cx = W / 2;
  const ground = 31;
  const w = 23;
  const topH = 6;
  const faceTop = ground - 19;
  shadow(ctx, cx, ground + 1, 14, 4.5);
  const base = level >= 3 ? '#8f969c' : level === 2 ? '#a7a08f' : CONCRETE.mid;
  // Front face.
  const g = ctx.createLinearGradient(0, faceTop, 0, ground);
  g.addColorStop(0, shade(base, 1.05));
  g.addColorStop(1, shade(base, 0.72));
  ctx.fillStyle = g;
  ctx.fillRect(cx - w / 2, faceTop, w, ground - faceTop);
  // Top face.
  ctx.fillStyle = shade(base, 1.25);
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, faceTop);
  ctx.lineTo(cx - w / 2 + 2, faceTop - topH);
  ctx.lineTo(cx + w / 2 - 2, faceTop - topH);
  ctx.lineTo(cx + w / 2, faceTop);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 0.6;
  ctx.strokeRect(cx - w / 2, faceTop, w, ground - faceTop);
  ctx.stroke();
  // Team stripe, plating at higher levels, and a few rivets.
  ctx.fillStyle = color;
  ctx.fillRect(cx - w / 2, faceTop + 4, w, 2.4);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(cx - w / 2, faceTop + 6.4, w, 0.6);
  if (level >= 2) {
    ctx.fillStyle = 'rgba(40,46,52,0.35)';
    ctx.fillRect(cx - w / 2 + 2, faceTop + 9, w - 4, ground - faceTop - 11);
  }
  ctx.fillStyle = 'rgba(30,30,30,0.6)';
  for (const x of [-8, 0, 8]) ctx.fillRect(cx + x - 0.6, ground - 4, 1.2, 1.2);
  // Chips on the corners.
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.moveTo(cx - 6, faceTop + 10);
  ctx.lineTo(cx - 3, faceTop + 13);
  ctx.lineTo(cx - 4, faceTop + 16);
  ctx.stroke();
  return { canvas: c, originX: cx / W, originY: ground / H };
}

/** A build spot: a flat steel pad with team-coloured corners. Centre = the spot. */
export function paintSpotPad(color: string): SpriteArt {
  const W = 48;
  const H = 26;
  const [c, ctx] = canvas(W, H);
  const cx = W / 2;
  const cy = H / 2;
  const rx = 21;
  const ry = 10;
  ctx.fillStyle = 'rgba(60,66,72,0.55)';
  ctx.strokeStyle = 'rgba(20,24,28,0.7)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i / 8) * Math.PI * 2;
    const x = cx + Math.cos(a) * rx;
    const y = cy + Math.sin(a) * ry;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = hexA(color, 0.9);
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx - 3, ry - 2, 0, a - 0.3, a + 0.3);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(cx - 5, cy);
  ctx.lineTo(cx + 5, cy);
  ctx.moveTo(cx, cy - 2.5);
  ctx.lineTo(cx, cy + 2.5);
  ctx.stroke();
  return { canvas: c, originX: 0.5, originY: 0.5 };
}

/** The core terminal: a kiosk with a glowing screen. Ground contact: its foot. */
export function paintTerminal(color: string): SpriteArt {
  const W = 22;
  const H = 32;
  const [c, ctx] = canvas(W, H);
  const cx = W / 2;
  const ground = 28;
  shadow(ctx, cx, ground + 1, 9, 3.5);
  ctx.fillStyle = STEEL.dark;
  ctx.fillRect(cx - 5, ground - 3, 10, 3);
  ctx.fillStyle = STEEL.mid;
  ctx.fillRect(cx - 2, ground - 15, 4, 12);
  ctx.fillStyle = STEEL.light;
  ctx.fillRect(cx - 2, ground - 15, 1.2, 12);
  // Screen housing, tilted toward the viewer.
  ctx.fillStyle = STEEL.darker;
  ctx.beginPath();
  ctx.moveTo(cx - 9, ground - 25);
  ctx.lineTo(cx + 9, ground - 25);
  ctx.lineTo(cx + 8, ground - 14);
  ctx.lineTo(cx - 8, ground - 14);
  ctx.closePath();
  ctx.fill();
  const g = ctx.createLinearGradient(0, ground - 24, 0, ground - 15);
  g.addColorStop(0, shade(color, 1.4));
  g.addColorStop(1, shade(color, 0.6));
  ctx.fillStyle = g;
  ctx.fillRect(cx - 7.5, ground - 23.5, 15, 8);
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillRect(cx - 6, ground - 22, 6, 0.8);
  ctx.fillRect(cx - 6, ground - 20.4, 9, 0.8);
  ctx.fillRect(cx - 6, ground - 18.8, 4, 0.8);
  glow(ctx, cx, ground - 20, 10, color, 0.25);
  return { canvas: c, originX: cx / W, originY: ground / H };
}

/** A pool of tar: glossy black blobs. Flat on the ground; drawn scaled to the pit's radius (art radius 30). */
export function paintTarPit(): SpriteArt {
  const W = 70;
  const H = 40;
  const [c, ctx] = canvas(W, H);
  const cx = W / 2;
  const cy = H / 2;
  const blobs: [number, number, number][] = [
    [0, 0, 22],
    [-16, 3, 14],
    [15, -2, 15],
    [6, 6, 12],
    [-8, -6, 11],
  ];
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, 0.55);
  ctx.fillStyle = 'rgba(24,18,12,0.55)';
  for (const [x, y, r] of blobs) {
    ctx.beginPath();
    ctx.arc(x, y, r + 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#120e0a';
  for (const [x, y, r] of blobs) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // Glossy highlights and bubbles.
  ctx.fillStyle = 'rgba(160,170,190,0.28)';
  for (const [x, y, rx, ry] of [[-6, -4, 9, 2], [12, -3, 5, 1.4], [-18, 2, 4, 1.2]]) {
    ctx.beginPath();
    ctx.ellipse(cx + x, cy + y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(120,110,100,0.5)';
  ctx.lineWidth = 0.6;
  for (const [x, y, r] of [[4, 3, 1.6], [-12, 4, 1.1], [18, 2, 1.2]]) {
    ctx.beginPath();
    ctx.arc(cx + x, cy + y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  return { canvas: c, originX: 0.5, originY: 0.5 };
}

/** EMP plate: a steel disc with blue rings. Flat on the ground; centre = the plate. */
export function paintEmpPlate(color: string, charged: boolean): SpriteArt {
  const W = 44;
  const H = 24;
  const [c, ctx] = canvas(W, H);
  const cx = W / 2;
  const cy = H / 2;
  ctx.fillStyle = STEEL.darker;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1.5, 19, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createLinearGradient(0, cy - 9, 0, cy + 9);
  g.addColorStop(0, STEEL.light);
  g.addColorStop(1, STEEL.dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 19, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  const blue = charged ? '#6fb7ff' : '#4a5866';
  ctx.strokeStyle = blue;
  ctx.lineWidth = 1.2;
  for (const k of [0.75, 0.45]) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, 19 * k, 9 * k, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (charged) glow(ctx, cx, cy, 7, '#8fc8ff', 0.7);
  ctx.fillStyle = charged ? '#e8f4ff' : '#59616a';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 3, 1.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) ctx.fillRect(cx + Math.cos(a) * 16 - 1, cy + Math.sin(a) * 7.6 - 0.7, 2, 1.4);
  return { canvas: c, originX: 0.5, originY: 0.5 };
}

/** A warning sign on a post, marking a mine field. Ground contact: the foot of the post. */
export function paintMineSign(color: string): SpriteArt {
  const W = 18;
  const H = 26;
  const [c, ctx] = canvas(W, H);
  const cx = W / 2;
  const ground = 23;
  shadow(ctx, cx, ground + 0.5, 5, 2);
  ctx.fillStyle = '#6b5236';
  ctx.fillRect(cx - 0.8, ground - 14, 1.6, 14);
  ctx.fillStyle = '#f5c542';
  ctx.strokeStyle = '#1d1a14';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(cx, ground - 22);
  ctx.lineTo(cx + 7, ground - 11);
  ctx.lineTo(cx - 7, ground - 11);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#1d1a14';
  ctx.fillRect(cx - 0.7, ground - 19, 1.4, 4.5);
  ctx.fillRect(cx - 0.7, ground - 13.6, 1.4, 1.3);
  ctx.fillStyle = color;
  ctx.fillRect(cx - 2, ground - 9.5, 4, 1.4);
  return { canvas: c, originX: cx / W, originY: ground / H };
}

/** Every Base Defense texture, by key. */
export function structureTextures(): [string, SpriteArt][] {
  const out: [string, SpriteArt][] = [];
  TEAM_COLORS.forEach((color, team) => {
    out.push([`hangar${team}_front`, paintHangar(color, true, false)]);
    out.push([`hangar${team}_back`, paintHangar(color, false, false)]);
    out.push([`pedestal${team}`, paintPedestal(color)]);
    for (const kind of ['mgTurret', 'rocketTurret', 'flakTurret'] as const) out.push([`head_${kind}${team}`, paintTurretHead(kind, color)]);
    out.push([`tesla${team}`, paintTesla(color)]);
    for (let level = 1; level <= 3; level++) out.push([`wall${team}_${level}`, paintWallBlock(color, level)]);
    out.push([`spot${team}`, paintSpotPad(color)]);
    out.push([`terminal${team}`, paintTerminal(color)]);
    out.push([`emp${team}_on`, paintEmpPlate(color, true)]);
    out.push([`emp${team}_off`, paintEmpPlate(color, false)]);
    out.push([`minesign${team}`, paintMineSign(color)]);
  });
  out.push(['hangar_ruin', paintHangar('#888888', true, true)]);
  out.push(['tarpit', paintTarPit()]);
  return out;
}
