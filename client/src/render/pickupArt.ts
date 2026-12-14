import type { GearId, PickupItem, SpecialWeaponId, UpgradeId } from '@mech/shared';
import { type SpriteArt, makeCanvas, shade } from './sprites.ts';

/** Pickup art is painted at 3x and drawn at 1/3 scale, for crisp edges when zoomed in. */
export const PICKUP_ART_RES = 3;

type Ctx = CanvasRenderingContext2D;

/** Colour of each item's emblem / glow. */
export const PICKUP_COLORS: Record<PickupItem, string> = {
  railgun: '#5fe8ff',
  plasma: '#7dff7a',
  homing: '#ff9a3c',
  mines: '#ffd23f',
  emp: '#6f9bff',
  armor: '#9cc4ff',
  speed: '#4ff0d8',
  damage: '#ff5a4a',
  fuel: '#ffb13b',
  rifle: '#cfe6a0',
  medkit: '#ff4d4d',
  sticky: '#ffd23f',
};

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const [c, ctx] = makeCanvas(w * PICKUP_ART_RES, h * PICKUP_ART_RES);
  ctx.scale(PICKUP_ART_RES, PICKUP_ART_RES);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  return [c, ctx];
}

/** Weapon crate: an olive military box with a hazard band and a glowing emblem for the weapon inside. */
function paintCrate(id: SpecialWeaponId): SpriteArt {
  const W = 22;
  const H = 22;
  const [c, ctx] = canvas(W, H);
  const glow = PICKUP_COLORS[id];
  // Box: top face and front face (three-quarter view).
  const x = 3;
  const top = 6;
  const w = 16;
  ctx.fillStyle = '#5d6b3a';
  ctx.beginPath();
  ctx.moveTo(x + 2, top);
  ctx.lineTo(x + w - 2, top);
  ctx.lineTo(x + w, top + 4);
  ctx.lineTo(x, top + 4);
  ctx.closePath();
  ctx.fill();
  const front = ctx.createLinearGradient(0, top + 4, 0, top + 15);
  front.addColorStop(0, '#4f5d2f');
  front.addColorStop(1, '#343e1d');
  ctx.fillStyle = front;
  ctx.fillRect(x, top + 4, w, 11);
  // Hazard band.
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, top + 6.5, w, 2.6);
  ctx.clip();
  ctx.fillStyle = '#e7b52c';
  ctx.fillRect(x, top + 6.5, w, 2.6);
  ctx.fillStyle = '#1d1b16';
  for (let i = -2; i < w; i += 3) {
    ctx.beginPath();
    ctx.moveTo(x + i, top + 9.1);
    ctx.lineTo(x + i + 1.4, top + 9.1);
    ctx.lineTo(x + i + 2.8, top + 6.5);
    ctx.lineTo(x + i + 1.4, top + 6.5);
    ctx.fill();
  }
  ctx.restore();
  // Edges and bolts.
  ctx.strokeStyle = 'rgba(0,0,0,0.65)';
  ctx.lineWidth = 0.6;
  ctx.strokeRect(x, top + 4, w, 11);
  ctx.strokeStyle = 'rgba(255,255,230,0.35)';
  ctx.beginPath();
  ctx.moveTo(x + 2, top + 0.4);
  ctx.lineTo(x + w - 2, top + 0.4);
  ctx.stroke();
  ctx.fillStyle = '#9aa38a';
  for (const bx of [x + 1.3, x + w - 1.3]) for (const by of [top + 5.3, top + 13.7]) ctx.fillRect(bx - 0.5, by - 0.5, 1, 1);
  // Emblem on the front, below the band.
  emblem(ctx, id, x + w / 2, top + 12.2, glow);
  // Glow on the lid.
  const lid = ctx.createRadialGradient(x + w / 2, top + 2, 0, x + w / 2, top + 2, 7);
  lid.addColorStop(0, glow + 'aa');
  lid.addColorStop(1, glow + '00');
  ctx.fillStyle = lid;
  ctx.fillRect(x, top - 4, w, 9);
  return { canvas: c, originX: 11 / W, originY: (top + 15) / H };
}

function emblem(ctx: Ctx, id: SpecialWeaponId, cx: number, cy: number, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.9;
  switch (id) {
    case 'railgun':
      ctx.fillRect(cx - 4.5, cy - 0.7, 9, 1.4);
      ctx.fillRect(cx - 4.5, cy - 2, 2, 4);
      break;
    case 'plasma':
      ctx.beginPath();
      ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, 3.4, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'homing':
      for (const dx of [-2.2, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + dx, cy - 2.2);
        ctx.lineTo(cx + dx + 2, cy);
        ctx.lineTo(cx + dx, cy + 2.2);
        ctx.stroke();
      }
      break;
    case 'mines':
      ctx.beginPath();
      ctx.ellipse(cx, cy + 0.5, 3.6, 1.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff3b30';
      ctx.fillRect(cx - 0.6, cy - 0.4, 1.2, 1.2);
      break;
    case 'emp':
      ctx.beginPath();
      ctx.moveTo(cx + 0.8, cy - 2.8);
      ctx.lineTo(cx - 1.6, cy + 0.3);
      ctx.lineTo(cx + 0.4, cy + 0.3);
      ctx.lineTo(cx - 0.8, cy + 2.8);
      ctx.lineTo(cx + 1.8, cy - 0.6);
      ctx.lineTo(cx - 0.2, cy - 0.6);
      ctx.closePath();
      ctx.fill();
      break;
  }
}

/** Upgrade core: a glowing hexagonal crystal floating over a little steel base. */
function paintCore(id: UpgradeId): SpriteArt {
  const W = 18;
  const H = 24;
  const [c, ctx] = canvas(W, H);
  const color = PICKUP_COLORS[id];
  const cx = 9;
  // Base.
  ctx.fillStyle = '#4b5058';
  ctx.beginPath();
  ctx.ellipse(cx, 20, 6, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#6d737c';
  ctx.beginPath();
  ctx.ellipse(cx, 19.2, 5, 1.7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color + '66';
  ctx.beginPath();
  ctx.ellipse(cx, 19.2, 3.2, 1, 0, 0, Math.PI * 2);
  ctx.fill();
  // Halo.
  const halo = ctx.createRadialGradient(cx, 9, 0, cx, 9, 9);
  halo.addColorStop(0, color + '88');
  halo.addColorStop(1, color + '00');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, W, 18);
  // Crystal: elongated hexagon with a lit left side.
  const top = 2.5;
  const bottom = 16;
  const mid = (top + bottom) / 2;
  const hw = 4;
  ctx.fillStyle = shade(color, 0.55);
  ctx.beginPath();
  ctx.moveTo(cx, top);
  ctx.lineTo(cx + hw, mid - 3);
  ctx.lineTo(cx + hw, mid + 3);
  ctx.lineTo(cx, bottom);
  ctx.lineTo(cx - hw, mid + 3);
  ctx.lineTo(cx - hw, mid - 3);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, top);
  ctx.lineTo(cx, bottom);
  ctx.lineTo(cx - hw, mid + 3);
  ctx.lineTo(cx - hw, mid - 3);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.moveTo(cx - 0.6, top + 2);
  ctx.lineTo(cx - 2.8, mid - 2.2);
  ctx.lineTo(cx - 2.8, mid);
  ctx.lineTo(cx - 0.6, top + 4.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(cx, top);
  ctx.lineTo(cx + hw, mid - 3);
  ctx.lineTo(cx + hw, mid + 3);
  ctx.lineTo(cx, bottom);
  ctx.lineTo(cx - hw, mid + 3);
  ctx.lineTo(cx - hw, mid - 3);
  ctx.closePath();
  ctx.stroke();
  // Symbol.
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 0.8;
  const sy = mid + 0.5;
  if (id === 'armor') {
    ctx.beginPath();
    ctx.moveTo(cx - 1.8, sy - 2);
    ctx.lineTo(cx + 1.8, sy - 2);
    ctx.lineTo(cx + 1.6, sy + 0.4);
    ctx.lineTo(cx, sy + 2);
    ctx.lineTo(cx - 1.6, sy + 0.4);
    ctx.closePath();
    ctx.stroke();
  } else if (id === 'speed') {
    for (const dy of [-1.2, 1.2]) {
      ctx.beginPath();
      ctx.moveTo(cx - 1.4, sy + dy - 1);
      ctx.lineTo(cx + 0.6, sy + dy);
      ctx.lineTo(cx - 1.4, sy + dy + 1);
      ctx.stroke();
    }
  } else if (id === 'damage') {
    ctx.beginPath();
    ctx.arc(cx, sy, 1.8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillRect(cx - 0.4, sy - 3, 0.8, 1.6);
    ctx.fillRect(cx - 0.4, sy + 1.4, 0.8, 1.6);
  } else {
    ctx.beginPath();
    ctx.moveTo(cx, sy - 2.4);
    ctx.quadraticCurveTo(cx + 2, sy, cx + 1.2, sy + 1.4);
    ctx.quadraticCurveTo(cx, sy + 2.6, cx - 1.2, sy + 1.4);
    ctx.quadraticCurveTo(cx - 2, sy, cx, sy - 2.4);
    ctx.fill();
  }
  return { canvas: c, originX: cx / W, originY: 20 / H };
}

/** Pilot gear: smaller items lying on the ground. */
function paintGear(id: GearId): SpriteArt {
  const W = 18;
  const H = 16;
  const [c, ctx] = canvas(W, H);
  const cx = 9;
  ctx.fillStyle = 'rgba(10,20,8,0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, 13, 7, 2, 0, 0, Math.PI * 2);
  ctx.fill();
  if (id === 'medkit') {
    ctx.fillStyle = '#f1efe8';
    ctx.beginPath();
    ctx.roundRect(cx - 5.5, 5, 11, 8, 1.4);
    ctx.fill();
    ctx.fillStyle = '#d8d4ca';
    ctx.fillRect(cx - 5.5, 11, 11, 2);
    ctx.fillStyle = '#3c3a35';
    ctx.fillRect(cx - 2, 3.6, 4, 1.6);
    ctx.fillStyle = '#e23b3b';
    ctx.fillRect(cx - 0.9, 6, 1.8, 5);
    ctx.fillRect(cx - 2.5, 7.6, 5, 1.8);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.roundRect(cx - 5.5, 5, 11, 8, 1.4);
    ctx.stroke();
  } else if (id === 'sticky') {
    for (const [dx, dy] of [
      [-2.6, 0.6],
      [2.4, 0],
    ]) {
      const bx = cx + dx;
      const by = 9 + dy;
      ctx.fillStyle = '#2a2a26';
      ctx.beginPath();
      ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e7b52c';
      ctx.fillRect(bx - 3.2, by - 0.8, 6.4, 1.6);
      ctx.fillStyle = '#ff3b30';
      ctx.beginPath();
      ctx.arc(bx + 0.8, by - 1.8, 0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.arc(bx - 1.2, by - 1.4, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Rifle on a tan case.
    ctx.fillStyle = '#8a7a55';
    ctx.beginPath();
    ctx.roundRect(cx - 7, 8, 14, 5, 1);
    ctx.fill();
    ctx.fillStyle = '#6e6144';
    ctx.fillRect(cx - 7, 11.5, 14, 1.5);
    ctx.fillStyle = '#2c2f2a';
    ctx.fillRect(cx - 7.5, 5.6, 12, 1.8); // barrel + body
    ctx.fillRect(cx + 3.6, 5.2, 4, 2.8); // stock
    ctx.fillRect(cx - 1.5, 7.2, 1.6, 2.2); // grip
    ctx.fillRect(cx - 4.5, 7.2, 1.4, 2); // magazine
    ctx.fillStyle = '#9ec46b';
    ctx.fillRect(cx - 2.5, 4.6, 3.5, 1); // scope rail glow
  }
  return { canvas: c, originX: cx / W, originY: 13 / H };
}

/** All pickup textures, keyed `pickup_<item>`. */
export function pickupTextures(): [string, SpriteArt][] {
  const out: [string, SpriteArt][] = [];
  for (const id of ['railgun', 'plasma', 'homing', 'mines', 'emp'] as SpecialWeaponId[]) out.push([`pickup_${id}`, paintCrate(id)]);
  for (const id of ['armor', 'speed', 'damage', 'fuel'] as UpgradeId[]) out.push([`pickup_${id}`, paintCore(id)]);
  for (const id of ['rifle', 'medkit', 'sticky'] as GearId[]) out.push([`pickup_${id}`, paintGear(id)]);
  return out;
}
