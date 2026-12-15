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
  overdrive: '#ff7a2e',
  repair: '#ffd23f',
  shield: '#6fd8ff',
  smoke: '#c9ced3',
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

/** Mech gear: a heavy-duty item on a small skid, sized to be scooped up by a mech. */
function paintGear(id: GearId): SpriteArt {
  const W = 20;
  const H = 18;
  const [c, ctx] = canvas(W, H);
  const cx = 10;
  const glow = PICKUP_COLORS[id];
  ctx.fillStyle = 'rgba(10,20,8,0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, 15, 8, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();
  // Skid.
  ctx.fillStyle = '#3d4246';
  ctx.fillRect(cx - 7, 13, 14, 2);
  ctx.fillStyle = '#5a6066';
  ctx.fillRect(cx - 7, 13, 14, 0.7);
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 0.5;
  if (id === 'overdrive') {
    // A finned power cell with a hot orange core.
    const body = ctx.createLinearGradient(cx - 4, 0, cx + 4, 0);
    body.addColorStop(0, '#4a4f55');
    body.addColorStop(0.5, '#8b929a');
    body.addColorStop(1, '#3a3e43');
    ctx.fillStyle = body;
    ctx.fillRect(cx - 4, 4, 8, 9);
    ctx.fillStyle = shade(glow, 0.2);
    ctx.fillRect(cx - 2.2, 5, 4.4, 7);
    ctx.fillStyle = '#fff1c8';
    ctx.fillRect(cx - 0.8, 5.5, 1.6, 6);
    ctx.fillStyle = '#2c3034';
    for (const y of [4, 7.5, 11]) ctx.fillRect(cx - 5, y, 10, 1.1);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx + 0.6, 1.2);
    ctx.lineTo(cx - 1.6, 3.4);
    ctx.lineTo(cx - 0.2, 3.4);
    ctx.lineTo(cx - 0.8, 5);
    ctx.lineTo(cx + 1.6, 2.6);
    ctx.lineTo(cx + 0.2, 2.6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeRect(cx - 4, 4, 8, 9);
  } else if (id === 'repair') {
    // A yellow toolbox with a wrench on the lid.
    ctx.fillStyle = '#e0b12a';
    ctx.beginPath();
    ctx.roundRect(cx - 6.5, 6, 13, 7, 1);
    ctx.fill();
    ctx.fillStyle = '#b68a16';
    ctx.fillRect(cx - 6.5, 11, 13, 2);
    ctx.fillStyle = '#f5d55e';
    ctx.fillRect(cx - 6.5, 6, 13, 1.2);
    ctx.strokeStyle = '#3b3a35';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 2.5, 6);
    ctx.lineTo(cx - 2.5, 4);
    ctx.lineTo(cx + 2.5, 4);
    ctx.lineTo(cx + 2.5, 6);
    ctx.stroke();
    ctx.strokeStyle = '#2e2e2a';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(cx - 3.5, 10.5);
    ctx.lineTo(cx + 2.5, 7.8);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 3.2, 7.5, 1.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.roundRect(cx - 6.5, 6, 13, 7, 1);
    ctx.stroke();
  } else if (id === 'shield') {
    // A field emitter: a squat base under a glowing blue dome.
    ctx.fillStyle = '#4a5058';
    ctx.fillRect(cx - 5, 10, 10, 3);
    ctx.fillStyle = '#6b737c';
    ctx.fillRect(cx - 5, 10, 10, 0.9);
    const dome = ctx.createRadialGradient(cx - 1.5, 6, 0.5, cx, 9, 6);
    dome.addColorStop(0, 'rgba(230,250,255,0.95)');
    dome.addColorStop(0.5, 'rgba(111,216,255,0.75)');
    dome.addColorStop(1, 'rgba(40,120,200,0.55)');
    ctx.fillStyle = dome;
    ctx.beginPath();
    ctx.arc(cx, 10, 5.5, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(200,245,255,0.9)';
    ctx.lineWidth = 0.4;
    for (const r of [2.2, 4]) {
      ctx.beginPath();
      ctx.arc(cx, 10, r, Math.PI, 0);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 0.5;
    ctx.strokeRect(cx - 5, 10, 10, 3);
  } else {
    // Smoke canisters with a wisp coming off them.
    for (const dx of [-3, 3]) {
      const body = ctx.createLinearGradient(cx + dx - 2.2, 0, cx + dx + 2.2, 0);
      body.addColorStop(0, '#5a6a4a');
      body.addColorStop(0.5, '#8a9a74');
      body.addColorStop(1, '#4a5a3c');
      ctx.fillStyle = body;
      ctx.fillRect(cx + dx - 2.2, 6, 4.4, 7);
      ctx.fillStyle = '#e8e8e2';
      ctx.fillRect(cx + dx - 2.2, 8.5, 4.4, 1.3);
      ctx.fillStyle = '#33382e';
      ctx.fillRect(cx + dx - 1.4, 5, 2.8, 1.2);
      ctx.strokeRect(cx + dx - 2.2, 6, 4.4, 7);
    }
    ctx.fillStyle = 'rgba(225,228,232,0.85)';
    for (const [x, y, r] of [
      [cx - 2.5, 3.4, 1.8],
      [cx - 0.5, 2, 2.2],
      [cx + 2, 2.8, 1.7],
    ]) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return { canvas: c, originX: cx / W, originY: 15 / H };
}

/** All pickup textures, keyed `pickup_<item>`. */
export function pickupTextures(): [string, SpriteArt][] {
  const out: [string, SpriteArt][] = [];
  for (const id of ['railgun', 'plasma', 'homing', 'mines', 'emp'] as SpecialWeaponId[]) out.push([`pickup_${id}`, paintCrate(id)]);
  for (const id of ['armor', 'speed', 'damage', 'fuel'] as UpgradeId[]) out.push([`pickup_${id}`, paintCore(id)]);
  for (const id of ['overdrive', 'repair', 'shield', 'smoke'] as GearId[]) out.push([`pickup_${id}`, paintGear(id)]);
  return out;
}
