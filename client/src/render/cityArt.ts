import { type Prop, Rng } from '@mech/shared';
import { type SpriteArt, groundShadow, makeCanvas, paintBush, paintTree } from './sprites.ts';

/**
 * City props, painted in code.
 *
 * Buildings and cars are boxes on the map. In the three-quarter view a box shows its roof (the
 * footprint, lifted by its height) above its front wall (the south face, facing the camera). Each
 * sprite's base point is the middle of the front wall's foot, so it sorts in front of anything
 * standing behind the building.
 *
 * Buildings are painted one by one (every footprint is different) and repainted as they take
 * damage: cracks and broken windows, then holes, soot and a broken roofline.
 */

type Ctx = CanvasRenderingContext2D;

/** Cars are painted at 2x and drawn at half scale, so their details stay crisp. */
export const CAR_ART_RES = 2;
/** Car body colours (index = texture variant). */
const CAR_COLORS = ['#b7322c', '#2f5f9e', '#e2e2dc', '#9aa1a8', '#e0b21f', '#22252a', '#3d6e45', '#7a3e74'];
export const CAR_COLOR_COUNT = CAR_COLORS.length;
/** Pixels of shadow cast to the right of a building. */
const SHADOW = 14;

interface BuildingStyle {
  wall: [string, string];
  roof: string;
  parapet: string;
  glass: [string, string];
  frame: string;
  /** Glass ribbon bands instead of separate windows. */
  ribbon?: boolean;
  /** Fully glazed curtain wall. */
  curtain?: boolean;
  brick?: boolean;
  shop?: boolean;
}

const STYLES: BuildingStyle[] = [
  // Red brick walk-up with shops on the ground floor.
  { wall: ['#9a5542', '#74392b'], roof: '#5d5f62', parapet: '#b48a72', glass: ['#2d3f52', '#6f8fae'], frame: '#e6dccb', brick: true, shop: true },
  // Concrete offices with ribbon windows.
  { wall: ['#a9adb1', '#80868c'], roof: '#7c8186', parapet: '#c3c7ca', glass: ['#28445e', '#7fa6c6'], frame: '#596169', ribbon: true },
  // Sandstone apartments with balconies.
  { wall: ['#cdb894', '#a48d68'], roof: '#6a6763', parapet: '#ddd0b4', glass: ['#334658', '#8aa4bb'], frame: '#f2ead8', shop: true },
  // Glass tower.
  { wall: ['#3f5f7b', '#223a52'], roof: '#4c5157', parapet: '#8a949e', glass: ['#2b4a66', '#9cc2de'], frame: '#9aa6b1', curtain: true },
];

/** Health left at which a building looks damaged (stage 1) and badly damaged (stage 2). */
export const BUILDING_DAMAGE_STAGES = [0.7, 0.35];

export function buildingStage(hpFraction: number): number {
  return hpFraction <= BUILDING_DAMAGE_STAGES[1] ? 2 : hpFraction <= BUILDING_DAMAGE_STAGES[0] ? 1 : 0;
}

/** Texture size and base point for a building (its sprite is placed at (x, y + hd)). */
function buildingFrame(prop: Prop): { W: number; H: number; w: number; d: number; h: number } {
  const w = Math.round(prop.box!.hw * 2);
  const d = Math.round(prop.box!.hd * 2);
  const h = Math.round(prop.height);
  return { W: w + SHADOW, H: d + h + 2, w, d, h };
}

/** A building at a damage stage (0 intact, 1 damaged, 2 badly damaged). */
export function paintBuilding(prop: Prop, stage: number): SpriteArt {
  const { W, H, w, d, h } = buildingFrame(prop);
  const [c, ctx] = makeCanvas(W, H);
  const style = STYLES[prop.variant % STYLES.length];
  const rng = new Rng(prop.id * 7919 + 13);
  const wallTop = d; // y where the front wall meets the roof edge
  const base = d + h; // y of the wall's foot

  // Shadow on the ground to the right (light from the upper left).
  const sh = ctx.createLinearGradient(w, 0, w + SHADOW, 0);
  sh.addColorStop(0, 'rgba(10,12,18,0.42)');
  sh.addColorStop(1, 'rgba(10,12,18,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.moveTo(w, h * 0.35);
  ctx.lineTo(w + SHADOW, h * 0.35 + SHADOW);
  ctx.lineTo(w + SHADOW, base);
  ctx.lineTo(w, base);
  ctx.closePath();
  ctx.fill();

  paintRoof(ctx, rng, style, w, d, h);
  paintFrontWall(ctx, rng, style, w, wallTop, h, base);
  if (stage > 0) paintDamage(ctx, new Rng(prop.id * 131 + 7), style, w, d, h, stage);
  return { canvas: c, originX: w / 2 / W, originY: base / H };
}

function paintRoof(ctx: Ctx, rng: Rng, style: BuildingStyle, w: number, d: number, h: number): void {
  // Flat roof with a light parapet round the edge and its inner shadow.
  ctx.fillStyle = style.parapet;
  ctx.fillRect(0, 0, w, d);
  const P = 3;
  const roof = ctx.createLinearGradient(0, 0, w, d);
  roof.addColorStop(0, shade(style.roof, 1.12));
  roof.addColorStop(1, shade(style.roof, 0.92));
  ctx.fillStyle = roof;
  ctx.fillRect(P, P, w - P * 2, d - P * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(P, P, w - P * 2, 2);
  ctx.fillRect(P, P, 2, d - P * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(0, 0, w, 1);
  // Gravel / tar speckle.
  for (let i = 0; i < (w * d) / 14; i++) {
    ctx.fillStyle = rng.chance(0.5) ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.08)';
    ctx.fillRect(rng.float(P, w - P), rng.float(P, d - P), 1, 1);
  }
  // Tar seams.
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 1;
  for (let x = P + 24; x < w - P; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, P);
    ctx.lineTo(x + 0.5, d - P);
    ctx.stroke();
  }
  // Rooftop equipment: AC units, vents, a stair hut, a water tank or a helipad on towers.
  const boxAt = (x: number, y: number, bw: number, bd: number, bh: number, col: string) => {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(x + 2, y + 2, bw + bh * 0.5, bd);
    ctx.fillStyle = shade(col, 1.15);
    ctx.fillRect(x, y - bh, bw, bd);
    ctx.fillStyle = shade(col, 0.75);
    ctx.fillRect(x, y - bh + bd, bw, bh);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(x, y - bh, bw, 1);
  };
  const free: [number, number, number, number][] = [];
  const place = (bw: number, bd: number): [number, number] | null => {
    for (let tries = 0; tries < 12; tries++) {
      const x = rng.float(P + 4, Math.max(P + 4, w - P - 4 - bw));
      const y = rng.float(P + 6, Math.max(P + 6, d - P - 4 - bd));
      if (free.every(([fx, fy, fw, fd]) => x + bw + 3 < fx || fx + fw + 3 < x || y + bd + 3 < fy || fy + fd + 3 < y)) {
        free.push([x, y, bw, bd]);
        return [x, y];
      }
    }
    return null;
  };
  if (h >= 150 && w >= 90 && d >= 90) {
    // Helipad.
    const cx = w * 0.62;
    const cy = d * 0.58;
    const r = Math.min(w, d) * 0.2;
    free.push([cx - r, cy - r, r * 2, r * 2]);
    ctx.fillStyle = '#3c4046';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e8c53a';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#f0f0ea';
    const k = r * 0.45;
    ctx.fillRect(cx - k, cy - k, k * 0.3, k * 2);
    ctx.fillRect(cx + k * 0.7, cy - k, k * 0.3, k * 2);
    ctx.fillRect(cx - k, cy - k * 0.15, k * 2, k * 0.3);
  }
  const hut = place(Math.min(26, w * 0.3), Math.min(18, d * 0.25));
  if (hut) {
    boxAt(hut[0], hut[1] + 8, Math.min(26, w * 0.3), Math.min(18, d * 0.25) - 8, 9, shade(style.parapet, 0.85));
    ctx.fillStyle = '#3a3330';
    ctx.fillRect(hut[0] + 4, hut[1] + Math.min(18, d * 0.25) - 8, 5, 8);
  }
  const units = Math.min(7, Math.round((w * d) / 9000) + 2);
  if (w * d > 40000 && !style.curtain) {
    // Rows of solar panels on big roofs.
    const pw = Math.min(90, w * 0.4);
    const at = place(pw, 34);
    if (at) {
      for (let row = 0; row < 3; row++) {
        for (let x = 0; x + 12 <= pw; x += 14) {
          ctx.fillStyle = 'rgba(0,0,0,0.3)';
          ctx.fillRect(at[0] + x + 1, at[1] + row * 12 + 2, 12, 8);
          ctx.fillStyle = '#26364f';
          ctx.fillRect(at[0] + x, at[1] + row * 12, 12, 8);
          ctx.fillStyle = 'rgba(160,190,230,0.35)';
          ctx.fillRect(at[0] + x, at[1] + row * 12, 12, 1.5);
          ctx.fillStyle = 'rgba(200,220,255,0.15)';
          ctx.fillRect(at[0] + x + 6, at[1] + row * 12, 0.6, 8);
        }
      }
    }
  }
  for (let i = 0; i < units; i++) {
    const at = place(10, 8);
    if (!at) break;
    boxAt(at[0], at[1] + 3, 10, 6, 5, '#a8adb2');
    // Fan grille.
    ctx.strokeStyle = 'rgba(40,40,40,0.7)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(at[0] + 5, at[1] + 1, 2.2, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (h >= 100 && rng.chance(0.6)) {
    const at = place(14, 14);
    if (at) {
      // Water tank on legs.
      const [x, y] = at;
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(x + 9, y + 12, 8, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#3b3430';
      ctx.lineWidth = 1;
      for (const lx of [x + 2, x + 12]) {
        ctx.beginPath();
        ctx.moveTo(lx, y + 12);
        ctx.lineTo(lx, y + 4);
        ctx.stroke();
      }
      const tank = ctx.createLinearGradient(x, 0, x + 14, 0);
      tank.addColorStop(0, '#8a6a4c');
      tank.addColorStop(0.4, '#a7845f');
      tank.addColorStop(1, '#5a4330');
      ctx.fillStyle = tank;
      ctx.fillRect(x, y - 6, 14, 10);
      ctx.fillStyle = '#6a5038';
      ctx.beginPath();
      ctx.moveTo(x - 1, y - 6);
      ctx.lineTo(x + 7, y - 11);
      ctx.lineTo(x + 15, y - 6);
      ctx.closePath();
      ctx.fill();
    }
  }
  for (let i = 0; i < units + 1; i++) {
    const at = place(4, 4);
    if (!at) break;
    ctx.fillStyle = '#5b6066';
    ctx.fillRect(at[0], at[1] - 3, 3, 5);
    ctx.fillStyle = '#2a2d31';
    ctx.fillRect(at[0], at[1] - 3, 3, 1);
  }
  if (!style.curtain && rng.chance(0.5)) {
    // Skylights.
    const at = place(Math.min(30, w * 0.3), 8);
    if (at) {
      for (let k = 0; k < 3; k++) {
        ctx.fillStyle = style.glass[0];
        ctx.fillRect(at[0] + k * 10, at[1], 8, 6);
        ctx.fillStyle = 'rgba(200,225,245,0.35)';
        ctx.fillRect(at[0] + k * 10, at[1], 8, 2);
      }
    }
  }
}

function paintFrontWall(ctx: Ctx, rng: Rng, style: BuildingStyle, w: number, top: number, h: number, base: number): void {
  const wall = ctx.createLinearGradient(0, top, 0, base);
  wall.addColorStop(0, style.wall[0]);
  wall.addColorStop(1, style.wall[1]);
  ctx.fillStyle = wall;
  ctx.fillRect(0, top, w, h);
  // Light from the left, falling off to the right.
  const side = ctx.createLinearGradient(0, 0, w, 0);
  side.addColorStop(0, 'rgba(255,250,235,0.1)');
  side.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = side;
  ctx.fillRect(0, top, w, h);
  if (style.brick) {
    ctx.fillStyle = 'rgba(40,20,14,0.22)';
    for (let y = top + 3; y < base; y += 3) ctx.fillRect(0, y, w, 0.6);
    for (let y = top; y < base; y += 6) for (let x = (y / 6) % 2 ? 0 : 4; x < w; x += 8) ctx.fillRect(x, y, 0.6, 3);
  }
  // Cornice along the top and the edge of the roof.
  ctx.fillStyle = style.parapet;
  ctx.fillRect(0, top, w, 3);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(0, top + 3, w, 1.5);

  const storeys = Math.max(1, Math.round(h / 26));
  const sh = h / storeys;
  const groundFloor = (k: number) => k === storeys - 1;
  for (let k = 0; k < storeys; k++) {
    const y0 = top + 4 + k * sh;
    if (style.curtain) {
      // Glass curtain wall: panels with mullions and a sky reflection.
      const g = ctx.createLinearGradient(0, y0, w * 0.6, y0 + sh);
      g.addColorStop(0, style.glass[1]);
      g.addColorStop(0.5, style.glass[0]);
      g.addColorStop(1, shade(style.glass[0], 0.75));
      ctx.fillStyle = g;
      ctx.fillRect(2, y0 + 2, w - 4, sh - 4);
      ctx.fillStyle = style.frame;
      for (let x = 2; x < w - 2; x += 12) ctx.fillRect(x, y0 + 2, 1, sh - 4);
      ctx.fillRect(2, y0 + sh - 3, w - 4, 1.5);
      if (groundFloor(k)) paintEntrance(ctx, w / 2, base, style);
      continue;
    }
    if (style.ribbon) {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(3, y0 + 4, w - 6, sh * 0.5 + 1);
      const g = ctx.createLinearGradient(0, y0 + 3, 0, y0 + 3 + sh * 0.5);
      g.addColorStop(0, style.glass[1]);
      g.addColorStop(1, style.glass[0]);
      ctx.fillStyle = g;
      ctx.fillRect(3, y0 + 3, w - 6, sh * 0.5);
      ctx.fillStyle = style.frame;
      for (let x = 3; x < w - 3; x += 10) ctx.fillRect(x, y0 + 3, 1, sh * 0.5);
      if (groundFloor(k)) paintEntrance(ctx, w * 0.3, base, style);
      continue;
    }
    if (groundFloor(k) && style.shop) {
      paintShopfront(ctx, rng, w, y0, base, style);
      continue;
    }
    // Separate windows with sills and a lit pane now and then.
    const ww = 6;
    const wh = Math.min(12, sh * 0.5);
    const cols = Math.max(1, Math.floor((w - 6) / 13));
    const gap = (w - cols * ww) / (cols + 1);
    for (let i = 0; i < cols; i++) {
      const x = gap + i * (ww + gap);
      const y = y0 + (sh - wh) * 0.4;
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(x - 1, y - 1, ww + 2, wh + 2);
      const lit = rng.chance(0.12);
      const g = ctx.createLinearGradient(x, y, x + ww, y + wh);
      g.addColorStop(0, lit ? '#f3dca0' : style.glass[1]);
      g.addColorStop(0.6, lit ? '#d7a85a' : style.glass[0]);
      ctx.fillStyle = g;
      ctx.fillRect(x, y, ww, wh);
      ctx.fillStyle = style.frame;
      ctx.fillRect(x + ww / 2 - 0.4, y, 0.8, wh);
      ctx.fillRect(x - 1, y + wh, ww + 2, 1.5);
      if (!style.brick && !groundFloor(k) && k > 0 && i % 2 === 0 && rng.chance(0.35)) {
        // A balcony.
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(x - 3, y + wh + 2, ww + 6, 3);
        ctx.strokeStyle = shade(style.frame, 0.8);
        ctx.lineWidth = 0.8;
        ctx.strokeRect(x - 3, y + wh - 3, ww + 6, 5);
      }
    }
    if (groundFloor(k)) paintEntrance(ctx, gap + Math.floor(cols / 2) * (ww + gap) + ww / 2, base, style);
  }
  // Ambient occlusion at the foot of the wall and a lit corner on the left.
  const ao = ctx.createLinearGradient(0, base - 8, 0, base);
  ao.addColorStop(0, 'rgba(0,0,0,0)');
  ao.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = ao;
  ctx.fillRect(0, base - 8, w, 8);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(0, top, 1.5, h);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(w - 1.5, top, 1.5, h);
  // Downpipe and a little grime streaking down from the roof.
  if (!style.curtain) {
    ctx.fillStyle = 'rgba(40,40,44,0.6)';
    ctx.fillRect(w - 5, top + 3, 1.6, h - 3);
    for (let i = 0; i < w / 10; i++) {
      const x = rng.float(0, w);
      const g = ctx.createLinearGradient(0, top, 0, top + rng.float(8, 26));
      g.addColorStop(0, 'rgba(30,26,22,0.18)');
      g.addColorStop(1, 'rgba(30,26,22,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, top + 4, rng.float(1, 3), 26);
    }
  }
}

function paintEntrance(ctx: Ctx, x: number, base: number, style: BuildingStyle): void {
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(x - 6, base - 15, 12, 15);
  ctx.fillStyle = shade(style.glass[0], 0.8);
  ctx.fillRect(x - 5, base - 14, 10, 14);
  ctx.fillStyle = 'rgba(200,225,245,0.35)';
  ctx.fillRect(x - 5, base - 14, 4, 14);
  ctx.fillStyle = style.frame;
  ctx.fillRect(x - 0.5, base - 14, 1, 14);
  ctx.fillRect(x - 7, base - 17, 14, 2);
}

const AWNINGS = ['#b8322c', '#2f6e5a', '#294f86', '#c58a1c', '#6a3d6e'];

function paintShopfront(ctx: Ctx, rng: Rng, w: number, y0: number, base: number, style: BuildingStyle): void {
  const shops = Math.max(1, Math.round(w / 44));
  const sw = w / shops;
  for (let i = 0; i < shops; i++) {
    const x = i * sw + 3;
    const ww = sw - 6;
    // Big display window and a door.
    const g = ctx.createLinearGradient(x, y0 + 10, x + ww, base);
    g.addColorStop(0, style.glass[1]);
    g.addColorStop(1, style.glass[0]);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x - 1, y0 + 9, ww + 2, base - y0 - 9);
    ctx.fillStyle = g;
    ctx.fillRect(x, y0 + 10, ww, base - y0 - 10);
    ctx.fillStyle = 'rgba(255,240,200,0.25)';
    ctx.fillRect(x + 2, base - 9, ww - 4, 4); // goods in the window
    ctx.fillStyle = style.frame;
    ctx.fillRect(x + ww * 0.7, y0 + 10, 1, base - y0 - 10);
    // Striped awning.
    const col = AWNINGS[rng.int(0, AWNINGS.length - 1)];
    for (let s = 0; s < ww + 4; s += 4) {
      ctx.fillStyle = (s / 4) % 2 ? '#efe9dc' : col;
      ctx.fillRect(x - 2 + s, y0 + 4, Math.min(4, ww + 4 - s), 6);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(x - 2, y0 + 10, ww + 4, 2);
    // Sign board.
    ctx.fillStyle = shade(col, 0.6);
    ctx.fillRect(x + ww * 0.15, y0, ww * 0.7, 4);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    for (let k = 0; k < 5; k++) ctx.fillRect(x + ww * 0.2 + k * ww * 0.12, y0 + 1.5, ww * 0.07, 1);
  }
}

/** Cracks, smashed windows and soot; at stage 2 also holes, exposed rebar and a broken roofline. */
function paintDamage(ctx: Ctx, rng: Rng, style: BuildingStyle, w: number, d: number, h: number, stage: number): void {
  const top = d;
  const base = d + h;
  const crack = (x: number, y: number, len: number, dirY: number) => {
    let a = dirY > 0 ? Math.PI / 2 + rng.float(-0.6, 0.6) : rng.float(0, Math.PI * 2);
    let px = x;
    let py = y;
    ctx.beginPath();
    ctx.moveTo(px, py);
    for (let i = 0; i < len; i++) {
      a += rng.float(-0.8, 0.8);
      px += Math.cos(a) * rng.float(3, 6);
      py += Math.sin(a) * rng.float(3, 6);
      ctx.lineTo(px, py);
    }
    ctx.strokeStyle = 'rgba(20,16,14,0.75)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.translate(0.6, 0.6);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
    ctx.translate(-0.6, -0.6);
  };
  const soot = (x: number, y: number, r: number, a: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y - r * 0.5, r);
    g.addColorStop(0, `rgba(14,12,10,${a})`);
    g.addColorStop(1, 'rgba(14,12,10,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y - r * 0.4, r * 0.8, r * 1.2, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  const smashed = (x: number, y: number, ww: number, wh: number) => {
    ctx.fillStyle = '#0e0d0c';
    ctx.beginPath();
    ctx.moveTo(x, y + rng.float(0, wh * 0.3));
    for (let k = 0; k < 6; k++) ctx.lineTo(x + rng.float(0, ww), y + rng.float(0, wh));
    ctx.closePath();
    ctx.fill();
  };
  // Front wall.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, w, h);
  ctx.clip();
  const n = Math.round((w * h) / (stage === 1 ? 900 : 450));
  for (let i = 0; i < n; i++) {
    const x = rng.float(4, w - 4);
    const y = rng.float(top + 4, base - 6);
    if (rng.chance(0.5)) smashed(x - 3, y - 4, 7, 8);
    if (rng.chance(0.6)) crack(x, y, rng.int(3, 7), 1);
    if (rng.chance(stage === 1 ? 0.25 : 0.5)) soot(x, y, rng.float(6, 14), stage === 1 ? 0.35 : 0.55);
  }
  if (stage === 2) {
    // Shell holes: dark cavities with broken lit edges and rebar.
    const holes = Math.max(1, Math.round(w / 40));
    for (let i = 0; i < holes; i++) {
      const x = rng.float(10, w - 10);
      const y = rng.float(top + 8, base - 14);
      const r = rng.float(5, 10);
      const pts: [number, number][] = [];
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2;
        const rr = r * rng.float(0.6, 1.2);
        pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.8]);
      }
      ctx.fillStyle = shade(style.wall[1], 0.7);
      ctx.beginPath();
      pts.forEach(([px, py], k) => (k ? ctx.lineTo(px + 1.5, py + 1.5) : ctx.moveTo(px + 1.5, py + 1.5)));
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#0c0b0a';
      ctx.beginPath();
      pts.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(150,110,80,0.9)';
      ctx.lineWidth = 0.7;
      for (let k = 0; k < 3; k++) {
        const yy = y + rng.float(-r * 0.5, r * 0.5);
        ctx.beginPath();
        ctx.moveTo(x - r * 0.8, yy);
        ctx.quadraticCurveTo(x, yy + rng.float(-3, 4), x + r * 0.8, yy + rng.float(-2, 2));
        ctx.stroke();
      }
      soot(x, y - r * 0.5, r * 2, 0.5);
      crack(x + r, y, 5, 1);
      crack(x - r, y, 5, 1);
    }
  }
  ctx.restore();
  // Roof: cracks and scorch, plus debris.
  const rn = Math.round((w * d) / (stage === 1 ? 2500 : 1100));
  for (let i = 0; i < rn; i++) {
    const x = rng.float(6, w - 6);
    const y = rng.float(6, d - 6);
    crack(x, y, rng.int(3, 6), 0);
    if (stage === 2 && rng.chance(0.5)) soot(x, y, rng.float(8, 16), 0.45);
    ctx.fillStyle = shade(style.parapet, 0.7);
    for (let k = 0; k < 4; k++) ctx.fillRect(x + rng.float(-6, 6), y + rng.float(-4, 4), rng.float(1, 2.5), rng.float(1, 2));
  }
  if (stage === 2) {
    // Bites out of the roofline: erase ragged chunks from the top edge and the top of the wall corners.
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    const bites = Math.max(1, Math.round(w / 60));
    for (let i = 0; i < bites; i++) {
      const x = rng.chance(0.5) ? rng.float(0, w * 0.25) : rng.float(w * 0.6, w);
      const r = rng.float(6, 12);
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const rr = r * rng.float(0.6, 1.2);
        const px = x + Math.cos(a) * rr;
        const py = Math.sin(a) * rr * 0.9;
        if (k) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

/** A heap of rubble left where a building stood (a flat decal, centred like the building). */
export function paintRubble(prop: Prop): SpriteArt {
  const w = Math.round(prop.box!.hw * 2);
  const d = Math.round(prop.box!.hd * 2);
  const W = w + 16;
  const H = d + 22;
  const [c, ctx] = makeCanvas(W, H);
  const style = STYLES[prop.variant % STYLES.length];
  const rng = new Rng(prop.id * 31 + 5);
  const ox = 8;
  const oy = 14;
  // Dust spread round the heap (soft edge), then the broken foundation slab.
  const dust = ctx.createRadialGradient(ox + w / 2, oy + d / 2, Math.min(w, d) * 0.3, ox + w / 2, oy + d / 2, Math.max(w, d) * 0.62);
  dust.addColorStop(0, 'rgba(120,114,104,0.5)');
  dust.addColorStop(1, 'rgba(120,114,104,0)');
  ctx.fillStyle = dust;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(96,92,86,0.75)';
  ctx.fillRect(ox + 2, oy + 2, w - 4, d - 4);
  // Stumps of the walls left standing along the edges.
  ctx.fillStyle = shade(style.wall[1], 0.9);
  for (let x = ox; x < ox + w - 4; x += rng.float(6, 16)) {
    const len = rng.float(3, 12);
    if (rng.chance(0.5)) ctx.fillRect(x, oy + d - 4, Math.min(len, ox + w - x), rng.float(2, 4));
    if (rng.chance(0.4)) ctx.fillRect(x, oy, Math.min(len, ox + w - x), rng.float(2, 3));
  }
  // Chunks: more in the middle, each with a lit top and a dark side.
  const count = Math.round((w * d) / 30);
  const tones = [style.wall[0], style.wall[1], style.parapet, '#8c8a86', '#6d6b67'];
  for (let i = 0; i < count; i++) {
    const u = (rng.next() + rng.next()) / 2;
    const v = (rng.next() + rng.next()) / 2;
    const x = ox + u * w;
    const y = oy + v * d;
    const s = rng.float(2, 7) * (1.1 - Math.abs(u - 0.5) - Math.abs(v - 0.5) * 0.6);
    const col = tones[rng.int(0, tones.length - 1)];
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(x + 1, y + 1, s, s * 0.7);
    ctx.fillStyle = shade(col, 0.75);
    ctx.fillRect(x, y - s * 0.3, s, s * 0.7);
    ctx.fillStyle = shade(col, 1.1);
    ctx.fillRect(x, y - s * 0.3, s, s * 0.3);
  }
  // Twisted rebar and a few broken beams.
  ctx.lineWidth = 0.8;
  for (let i = 0; i < Math.round(w / 12); i++) {
    const x = ox + rng.float(0.15, 0.85) * w;
    const y = oy + rng.float(0.2, 0.8) * d;
    ctx.strokeStyle = 'rgba(120,80,56,0.9)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + rng.float(-6, 6), y - rng.float(4, 10), x + rng.float(-8, 8), y - rng.float(6, 14));
    ctx.stroke();
  }
  for (let i = 0; i < Math.round(w / 30); i++) {
    const x = ox + rng.float(0.1, 0.7) * w;
    const y = oy + rng.float(0.3, 0.8) * d;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rng.float(-0.6, 0.6));
    ctx.fillStyle = '#4b4f55';
    ctx.fillRect(0, -2, rng.float(18, 30), 3);
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fillRect(0, -2, 20, 1);
    ctx.restore();
  }
  return { canvas: c, originX: (ox + w / 2) / W, originY: (oy + d) / H };
}

// ───────────────────────────── cars ─────────────────────────────

/**
 * A parked car. Horizontal cars show their side to the camera; vertical ones their back or front.
 * Footprint 26 x 14 (or 14 x 26) world px, about 12 px tall.
 */
export function paintCar(color: number, vertical: boolean, wreck = false): SpriteArt {
  const R = CAR_ART_RES;
  const fw = vertical ? 14 : 26; // footprint width
  const fd = vertical ? 26 : 14; // footprint depth
  const H0 = 7; // body height
  const H1 = 12; // roof height
  const pad = 3;
  const W = fw + pad * 2;
  const H = fd + H1 + pad * 2;
  const [c, ctx] = makeCanvas(W * R, H * R);
  ctx.scale(R, R);
  const gx = pad; // footprint left
  const gy = pad + H1; // footprint top on the ground (its back edge)
  const front = gy + fd; // ground line under the side facing the camera
  const body = wreck ? '#2a2725' : CAR_COLORS[color % CAR_COLORS.length];
  const glass = wreck ? '#0f0e0d' : '#2a3a48';

  groundShadow(ctx, gx + fw / 2 + 2, front - fd / 2 + 1, fw / 2 + 3, fd / 2 + 1, 0.4);
  if (wreck) {
    // Scorch round the wreck.
    const g = ctx.createRadialGradient(gx + fw / 2, front - fd / 2, 2, gx + fw / 2, front - fd / 2, Math.max(fw, fd) * 0.8);
    g.addColorStop(0, 'rgba(10,8,6,0.6)');
    g.addColorStop(1, 'rgba(10,8,6,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  if (vertical) {
    // Tyres peeking out under the bumper.
    ctx.fillStyle = '#121212';
    ctx.fillRect(gx - 0.5, front - 4, 3, 4);
    ctx.fillRect(gx + fw - 2.5, front - 4, 3, 4);
  }
  // Lower body: top face (bonnet and boot) then the face toward the camera.
  const topY = gy - H0;
  ctx.fillStyle = shade(body, 1.08);
  roundRect(ctx, gx, topY + 1, fw, fd, 2.5);
  ctx.fill();
  const side = ctx.createLinearGradient(0, front - H0, 0, front - 1);
  side.addColorStop(0, shade(body, 0.95));
  side.addColorStop(1, shade(body, 0.62));
  ctx.fillStyle = side;
  roundRect(ctx, gx, front - H0 - 1, fw, H0, 2);
  ctx.fill();
  if (!vertical) {
    // Wheels in dark arches along the side.
    for (const wx of [gx + 5.5, gx + fw - 5.5]) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.beginPath();
      ctx.ellipse(wx, front - 2.4, 3.6, 3.4, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#141414';
      ctx.beginPath();
      ctx.ellipse(wx, front - 2.4, 3, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = wreck ? '#3a3632' : '#9aa0a6';
      ctx.beginPath();
      ctx.ellipse(wx, front - 2.4, 1.4, 1.3, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Cabin, narrower than the body: roof on top, glass toward the camera.
  const cx0 = vertical ? gx + 1.5 : gx + 6;
  const cw = vertical ? fw - 3 : fw - 14;
  const cGroundBack = vertical ? gy + 8 : gy + 1.5;
  const cGroundFront = vertical ? gy + 19 : front - 1.5;
  const roofTop = cGroundBack - H1;
  const roofBottom = cGroundFront - H1;
  const glassBottom = cGroundFront - H0;
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.moveTo(cx0 + 0.5, roofBottom);
  ctx.lineTo(cx0 + cw - 0.5, roofBottom);
  ctx.lineTo(cx0 + cw + 1, glassBottom);
  ctx.lineTo(cx0 - 1, glassBottom);
  ctx.closePath();
  ctx.fill();
  if (!wreck) {
    ctx.fillStyle = 'rgba(190,220,240,0.35)';
    ctx.beginPath();
    ctx.moveTo(cx0 + 1, roofBottom + 0.5);
    ctx.lineTo(cx0 + cw * 0.45, roofBottom + 0.5);
    ctx.lineTo(cx0 + cw * 0.3, glassBottom);
    ctx.lineTo(cx0, glassBottom);
    ctx.closePath();
    ctx.fill();
    if (!vertical) {
      // Door pillar between the side windows.
      ctx.fillStyle = shade(body, 0.8);
      ctx.fillRect(cx0 + cw * 0.5 - 0.6, roofBottom, 1.2, glassBottom - roofBottom);
    }
  }
  // Windscreen and rear window, seen from above, either side of the roof.
  ctx.fillStyle = glass;
  if (vertical) {
    ctx.fillRect(cx0 + 0.5, roofTop - 3, cw - 1, 3);
  } else {
    ctx.beginPath();
    ctx.moveTo(cx0 + cw, roofTop + 0.5);
    ctx.lineTo(cx0 + cw + 4, roofTop + 2);
    ctx.lineTo(cx0 + cw + 4, roofBottom - 0.5);
    ctx.lineTo(cx0 + cw, roofBottom);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(cx0 - 2.5, roofTop + 1.5, 2.5, roofBottom - roofTop - 2);
    if (!wreck) {
      ctx.fillStyle = 'rgba(190,220,240,0.3)';
      ctx.fillRect(cx0 + cw + 0.5, roofTop + 2, 1.2, roofBottom - roofTop - 3);
    }
  }
  ctx.fillStyle = shade(body, wreck ? 0.9 : 1.2);
  roundRect(ctx, cx0, roofTop, cw, roofBottom - roofTop, 1.5);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(cx0 + 1, roofTop + 0.5, cw - 2, 1);
  if (!wreck) {
    if (vertical) {
      // Tail lights and number plate (the back faces the camera).
      ctx.fillStyle = '#c4231c';
      ctx.fillRect(gx + 1, front - H0 + 1, 3, 2);
      ctx.fillRect(gx + fw - 4, front - H0 + 1, 3, 2);
      ctx.fillStyle = '#e8e4d0';
      ctx.fillRect(gx + fw / 2 - 2.5, front - H0 + 2.5, 5, 2);
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(gx + 1, front - 2.5, fw - 2, 1.5);
    } else {
      // Door seams, handles, head and tail lights.
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      ctx.moveTo(gx + fw * 0.5, front - H0);
      ctx.lineTo(gx + fw * 0.5, front - 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(gx + fw * 0.4, front - H0 + 2, 1.5, 0.7);
      ctx.fillRect(gx + fw * 0.62, front - H0 + 2, 1.5, 0.7);
      ctx.fillStyle = '#f3efd0';
      ctx.fillRect(gx + fw - 1.5, front - H0, 1.5, 2);
      ctx.fillStyle = '#c4231c';
      ctx.fillRect(gx, front - H0, 1.5, 2);
    }
    if (color === 4) {
      // A taxi: roof sign.
      ctx.fillStyle = '#f7f1c8';
      ctx.fillRect(cx0 + cw / 2 - 2.5, roofTop + 1, 5, 2.5);
    }
  } else {
    // Charred paint, buckled panels and a few embers.
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = i % 3 ? 'rgba(80,60,44,0.6)' : 'rgba(140,90,50,0.5)';
      ctx.fillRect(gx + Math.random() * fw, topY + Math.random() * (fd + H0), 1.5, 1);
    }
    ctx.fillStyle = 'rgba(255,130,40,0.8)';
    ctx.fillRect(gx + fw * 0.3, front - H0 + 2, 1, 1);
    ctx.fillRect(gx + fw * 0.7, topY + 4, 1, 1);
  }
  return { canvas: c, originX: (gx + fw / 2) / W, originY: front / H };
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ───────────────────────────── street furniture ─────────────────────────────

/** Concrete road barrier (variants 0-1) or a concrete planter (2-3). Same footprint as a rock. */
function paintBarrier(variant: number): SpriteArt {
  const W = 44;
  const H = 40;
  const bx = 22;
  const by = 30;
  const [c, ctx] = makeCanvas(W, H);
  const rng = new Rng(9300 + variant * 11);
  groundShadow(ctx, bx + 3, by + 1, 17, 5, 0.38);
  if (variant < 2) {
    // A Jersey barrier: sloped concrete faces, a red and white band on top.
    const L = 15;
    ctx.fillStyle = '#a7a59f';
    ctx.fillRect(bx - L, by - 16, L * 2, 6); // top face
    const face = ctx.createLinearGradient(0, by - 10, 0, by);
    face.addColorStop(0, '#b9b6ae');
    face.addColorStop(0.5, '#96938b');
    face.addColorStop(1, '#6d6a64');
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.moveTo(bx - L, by - 10);
    ctx.lineTo(bx + L, by - 10);
    ctx.lineTo(bx + L + 2, by - 3);
    ctx.lineTo(bx + L + 2, by);
    ctx.lineTo(bx - L - 2, by);
    ctx.lineTo(bx - L - 2, by - 3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,38,34,0.5)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    for (let s = 0; s < 6; s++) {
      ctx.fillStyle = s % 2 ? '#f2efe6' : '#c4362c';
      ctx.fillRect(bx - L + s * 5, by - 10, 5, 2.5);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(bx - 0.5, by - 16, 1, 16);
    for (let i = 0; i < 20; i++) {
      ctx.fillStyle = rng.chance(0.5) ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.15)';
      ctx.fillRect(bx + rng.float(-L, L), by - rng.float(1, 15), 1, 1);
    }
  } else {
    // A square concrete planter with a clipped shrub.
    const L = 12;
    ctx.fillStyle = '#b3b0a8';
    ctx.fillRect(bx - L, by - 18, L * 2, 8);
    ctx.fillStyle = '#4b3a28';
    ctx.fillRect(bx - L + 2, by - 16.5, L * 2 - 4, 5);
    const face = ctx.createLinearGradient(0, by - 10, 0, by);
    face.addColorStop(0, '#a19e96');
    face.addColorStop(1, '#6f6c66');
    ctx.fillStyle = face;
    ctx.fillRect(bx - L, by - 10, L * 2, 10);
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(bx - L, by - 10, L * 2, 1);
    const leaves = variant === 2 ? ['#2f5a24', '#3f7330', '#5a8f42'] : ['#3a5a26', '#507a33', '#d8708a'];
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = leaves[Math.min(2, Math.floor(i / 9))];
      ctx.beginPath();
      ctx.arc(bx + rng.float(-8, 8), by - 18 + rng.float(-5, 2) - i * 0.12, rng.float(1.5, 3.2), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return { canvas: c, originX: bx / W, originY: by / H };
}

const HEDGE = [
  ['#1f4a1f', '#2b5e28', '#3b7534', '#5a9448'],
  ['#234a26', '#2f5f30', '#3f7640', '#5f955c'],
  ['#2a4a1c', '#375f24', '#4a7830', '#6b9645'],
  ['#1d4228', '#295634', '#386d45', '#579061'],
];

/** Park trees, clipped hedges, barriers and planters; and every car colour, intact and burnt out. */
export function cityTextures(variants: number): [string, SpriteArt][] {
  const out: [string, SpriteArt][] = [];
  for (let v = 0; v < variants; v++) {
    out.push([`city_tree${v}`, paintTree(v === 3 ? 1 : v)]);
    out.push([`city_rock${v}`, paintBarrier(v)]);
    out.push([`city_bush${v}`, paintBush(v, HEDGE, false)]);
  }
  for (let col = 0; col < CAR_COLOR_COUNT; col++) {
    out.push([`car_h${col}`, paintCar(col, false)]);
    out.push([`car_v${col}`, paintCar(col, true)]);
  }
  for (let v = 0; v < variants; v++) out.push([`litter${v}`, paintLitter(v)]);
  out.push(['manhole', paintManhole()]);
  out.push(['car_h_wreck', paintCar(0, false, true)]);
  out.push(['car_v_wreck', paintCar(0, true, true)]);
  return out;
}

/** Scraps of paper, a can, leaves (lies flat on the pavement). */
function paintLitter(variant: number): SpriteArt {
  const [c, ctx] = makeCanvas(16, 10);
  const rng = new Rng(9900 + variant * 5);
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(rng.float(3, 13), rng.float(3, 7));
    ctx.rotate(rng.float(0, 3));
    ctx.fillStyle = ['rgba(225,220,205,0.85)', 'rgba(150,110,60,0.7)', 'rgba(190,60,50,0.8)', 'rgba(120,140,90,0.7)'][(i + variant) % 4];
    ctx.fillRect(-1.5, -1, rng.float(2, 3.5), rng.float(1.2, 2));
    ctx.restore();
  }
  return { canvas: c, originX: 0.5, originY: 0.5 };
}

/** A round iron manhole cover set in the road. */
function paintManhole(): SpriteArt {
  const [c, ctx] = makeCanvas(14, 10);
  ctx.fillStyle = '#2d2e30';
  ctx.beginPath();
  ctx.ellipse(7, 5, 5.5, 3.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#4a4b4e';
  ctx.beginPath();
  ctx.ellipse(7, 4.8, 4.6, 3.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,20,20,0.7)';
  ctx.lineWidth = 0.5;
  for (let k = -2; k <= 2; k++) {
    ctx.beginPath();
    ctx.moveTo(3.5, 4.8 + k * 1.1);
    ctx.lineTo(10.5, 4.8 + k * 1.1);
    ctx.stroke();
  }
  return { canvas: c, originX: 0.5, originY: 0.5 };
}

/** Texture key for a car prop: its orientation and a colour picked from its id. */
export function carKey(prop: Prop, wreck = false): string {
  const dir = prop.box && prop.box.hd > prop.box.hw ? 'v' : 'h';
  return wreck ? `car_${dir}_wreck` : `car_${dir}${(prop.id * 7 + prop.variant) % CAR_COLOR_COUNT}`;
}

/** Darkens or lightens a colour ('#rrggbb' or 'rgb(r,g,b)') by a factor. */
function shade(color: string, f: number): string {
  let rgb: number[];
  if (color.startsWith('#')) {
    const n = parseInt(color.slice(1), 16);
    rgb = [n >> 16, (n >> 8) & 255, n & 255];
  } else rgb = (color.match(/\d+/g) ?? ['0', '0', '0']).map(Number);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `rgb(${ch(rgb[0])},${ch(rgb[1])},${ch(rgb[2])})`;
}
