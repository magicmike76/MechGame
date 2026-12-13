import Phaser from 'phaser';
import { type GameMap, Rng, Terrain, TERRAIN_COUNT } from '@mech/shared';
import { DEPTH_GROUND } from './view.ts';

/**
 * Paints the whole ground as one continuous image (split into chunks for the GPU), instead of
 * square tiles. Adds depth cues for the three-quarter view:
 *  - hills: gentle light and shade from the map's elevation (light from the upper left)
 *  - natural, curved boundaries (same lookup the game rules use)
 *  - earth banks dropping down into water on north shores, a lit lip on south shores,
 *    foam where water meets land, and water that darkens smoothly as it deepens
 *  - grass tufts with shaded roots and sunlit tips
 */
const CHUNK = 512;
const TEX = 128; // terrain detail textures are 128x128 and tile seamlessly
const BANK = 6; // px height of the earth bank face above the water
const BANK_SHADOW = 7; // px of shadow on the water below a bank

type Rgb = [number, number, number];

const BASE: Record<number, Rgb> = {
  [Terrain.Grass]: [70, 112, 46],
  [Terrain.Dirt]: [112, 88, 56],
  [Terrain.ShallowWater]: [58, 128, 136],
  [Terrain.DeepWater]: [26, 70, 106],
  [Terrain.Mud]: [76, 60, 40],
  [Terrain.Sand]: [204, 178, 120],
  [Terrain.Rock]: [118, 119, 114],
};
const BANK_TOP: Rgb = [122, 96, 62];
const BANK_BOTTOM: Rgb = [62, 46, 30];
const FOAM: Rgb = [214, 236, 230];

const isWater = (t: number) => t === Terrain.ShallowWater || t === Terrain.DeepWater;

/** A seamless 128x128 detail texture per terrain type, as RGB values around 1.0 (multiplied onto the base colour). */
function paintDetailTextures(): Float32Array[] {
  const out: Float32Array[] = [];
  const canvas = document.createElement('canvas');
  canvas.width = TEX;
  canvas.height = TEX;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  for (let t = 0; t < TERRAIN_COUNT; t++) {
    const rng = new Rng(900 + t * 77);
    ctx.fillStyle = 'rgb(128,128,128)';
    ctx.fillRect(0, 0, TEX, TEX);
    // Draw a shape at all wrap-around offsets so the texture tiles without seams.
    const wrapped = (draw: (ox: number, oy: number) => void) => {
      for (const ox of [-TEX, 0, TEX]) for (const oy of [-TEX, 0, TEX]) draw(ox, oy);
    };
    const blots = (count: number, rMin: number, rMax: number, light: number, alpha: number, squash = 1) => {
      for (let i = 0; i < count; i++) {
        const x = rng.float(0, TEX);
        const y = rng.float(0, TEX);
        const rx = rng.float(rMin, rMax);
        const v = Math.round(128 + light * rng.float(0.4, 1));
        ctx.fillStyle = `rgba(${v},${v},${v},${alpha})`;
        wrapped((ox, oy) => {
          ctx.beginPath();
          ctx.ellipse(x + ox, y + oy, rx, rx * squash, 0, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    };
    switch (t) {
      case Terrain.Grass:
        blots(60, 6, 16, 18, 0.35);
        blots(60, 6, 16, -18, 0.35);
        blots(300, 1, 2.5, -30, 0.4);
        break;
      case Terrain.Dirt:
        blots(50, 5, 14, 16, 0.4);
        blots(50, 5, 14, -16, 0.4);
        // pebbles: lit top, shadowed bottom
        for (let i = 0; i < 70; i++) {
          const x = rng.float(0, TEX);
          const y = rng.float(0, TEX);
          const r = rng.float(0.8, 1.8);
          wrapped((ox, oy) => {
            ctx.fillStyle = 'rgba(60,60,60,0.6)';
            ctx.beginPath();
            ctx.arc(x + ox + 0.4, y + oy + 0.6, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(190,190,190,0.7)';
            ctx.beginPath();
            ctx.arc(x + ox, y + oy, r * 0.8, 0, Math.PI * 2);
            ctx.fill();
          });
        }
        break;
      case Terrain.Mud:
        blots(60, 6, 18, -20, 0.4);
        // glossy wet puddles
        blots(25, 2, 6, 45, 0.35, 0.5);
        break;
      case Terrain.Sand:
        for (let i = 0; i < 30; i++) {
          const y = rng.float(0, TEX);
          ctx.strokeStyle = 'rgba(160,160,160,0.35)';
          ctx.lineWidth = 1.2;
          wrapped((ox, oy) => {
            ctx.beginPath();
            ctx.moveTo(ox, y + oy);
            for (let x = 0; x <= TEX; x += 8) ctx.lineTo(x + ox, y + oy + Math.sin(x * 0.08 + i) * 2);
            ctx.stroke();
          });
        }
        blots(40, 4, 12, 10, 0.3);
        break;
      case Terrain.ShallowWater:
      case Terrain.DeepWater:
        blots(40, 8, 22, 10, 0.3, 0.45);
        blots(40, 8, 22, -10, 0.3, 0.45);
        for (let i = 0; i < 26; i++) {
          const x = rng.float(0, TEX);
          const y = rng.float(0, TEX);
          ctx.strokeStyle = 'rgba(200,200,200,0.35)';
          ctx.lineWidth = 1;
          wrapped((ox, oy) => {
            ctx.beginPath();
            ctx.moveTo(x + ox, y + oy);
            ctx.quadraticCurveTo(x + ox + 5, y + oy - 2, x + ox + 10, y + oy);
            ctx.stroke();
          });
        }
        break;
      case Terrain.Rock: {
        // concrete slabs with bevelled seams
        blots(40, 4, 12, 10, 0.3);
        blots(40, 4, 12, -10, 0.3);
        for (let s = 0; s < TEX; s += 32) {
          ctx.fillStyle = 'rgba(70,70,70,0.6)';
          ctx.fillRect(s, 0, 1, TEX);
          ctx.fillRect(0, s, TEX, 1);
          ctx.fillStyle = 'rgba(190,190,190,0.45)';
          ctx.fillRect(s + 1, 0, 1, TEX);
          ctx.fillRect(0, s + 1, TEX, 1);
        }
        break;
      }
    }
    const data = ctx.getImageData(0, 0, TEX, TEX).data;
    const f = new Float32Array(TEX * TEX);
    for (let i = 0; i < TEX * TEX; i++) f[i] = data[i * 4] / 128;
    out.push(f);
  }
  return out;
}

/** Grass tuft: shaded roots, sunlit tips. Drawn onto the ground in many places. */
function paintTufts(): HTMLCanvasElement[] {
  const tufts: HTMLCanvasElement[] = [];
  for (let v = 0; v < 6; v++) {
    const c = document.createElement('canvas');
    c.width = 10;
    c.height = 9;
    const ctx = c.getContext('2d')!;
    const rng = new Rng(4400 + v);
    ctx.fillStyle = 'rgba(20,40,10,0.35)';
    ctx.beginPath();
    ctx.ellipse(5.5, 7.6, 3.6, 1.2, 0, 0, Math.PI * 2);
    ctx.fill();
    const blades = rng.int(4, 7);
    for (let b = 0; b < blades; b++) {
      const x = 5 + rng.float(-3, 3);
      const h = rng.float(3.5, 7);
      const lean = rng.float(-1.8, 1.8);
      const g = ctx.createLinearGradient(0, 8, 0, 8 - h);
      g.addColorStop(0, '#2c4a1a');
      g.addColorStop(1, v % 3 === 0 ? '#a6c46a' : '#86ad4f');
      ctx.strokeStyle = g;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, 8);
      ctx.quadraticCurveTo(x + lean * 0.3, 8 - h * 0.6, x + lean, 8 - h);
      ctx.stroke();
    }
    tufts.push(c);
  }
  return tufts;
}

export class GroundRenderer {
  readonly images: Phaser.GameObjects.Image[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly map: GameMap,
  ) {}

  build(): Phaser.GameObjects.Image[] {
    const m = this.map;
    const W = m.width * m.tileSize;
    const H = m.height * m.tileSize;
    const detail = paintDetailTextures();
    const tufts = paintTufts();
    const light = this.tileLighting();
    const deepness = this.tileDeepness();
    const rng = new Rng(m.seed ^ 0x9e3779b9);

    for (let cy = 0; cy < H; cy += CHUNK) {
      for (let cx = 0; cx < W; cx += CHUNK) {
        const key = `ground_${cx}_${cy}`;
        if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
        // Chunks overlap their neighbours by 2 px so no seam shows between them when zoomed.
        const w = Math.min(CHUNK + 2, W - cx);
        const h = Math.min(CHUNK + 2, H - cy);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d')!;
        const cls = this.classify(cx, cy - BANK - BANK_SHADOW, w, h + BANK + BANK_SHADOW + 2);
        const img = ctx.createImageData(w, h);
        this.paintChunk(img.data, cls, cx, cy, w, h, detail, light, deepness);
        ctx.putImageData(img, 0, 0);
        this.scatterTufts(ctx, cls, w, h, tufts, rng);
        this.scene.textures.addCanvas(key, canvas);
        const image = this.scene.add.image(cx, cy, key).setOrigin(0, 0).setDepth(DEPTH_GROUND);
        this.images.push(image);
      }
    }
    return this.images;
  }

  /** Terrain type per pixel for a rectangle (rows may start above the chunk for bank lookups). */
  private classify(x0: number, y0: number, w: number, h: number): Uint8Array {
    const m = this.map;
    const ts = m.tileSize;
    const warp = m.warp;
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const wy = y0 + y;
      const fy = Math.max(0, Math.min(warp.rows - 1.001, wy / warp.cell));
      const iy = Math.floor(fy);
      const ay = fy - iy;
      for (let x = 0; x < w; x++) {
        const wx = x0 + x;
        const fx = Math.max(0, Math.min(warp.cols - 1.001, wx / warp.cell));
        const ix = Math.floor(fx);
        const ax = fx - ix;
        const i = iy * warp.cols + ix;
        const dxTop = warp.dx[i] + (warp.dx[i + 1] - warp.dx[i]) * ax;
        const dxBot = warp.dx[i + warp.cols] + (warp.dx[i + warp.cols + 1] - warp.dx[i + warp.cols]) * ax;
        const dyTop = warp.dy[i] + (warp.dy[i + 1] - warp.dy[i]) * ax;
        const dyBot = warp.dy[i + warp.cols] + (warp.dy[i + warp.cols + 1] - warp.dy[i + warp.cols]) * ax;
        let tx = Math.floor((wx + dxTop + (dxBot - dxTop) * ay) / ts);
        let ty = Math.floor((wy + dyTop + (dyBot - dyTop) * ay) / ts);
        tx = tx < 0 ? 0 : tx >= m.width ? m.width - 1 : tx;
        ty = ty < 0 ? 0 : ty >= m.height ? m.height - 1 : ty;
        out[y * w + x] = m.terrain[ty * m.width + tx];
      }
    }
    return out;
  }

  /** Brightness per tile from hill slopes (light from the upper left) plus gentle large-scale variation. */
  private tileLighting(): Float32Array {
    const m = this.map;
    const out = new Float32Array(m.width * m.height);
    const e = (x: number, y: number) => m.elevation[Math.max(0, Math.min(m.height - 1, y)) * m.width + Math.max(0, Math.min(m.width - 1, x))];
    for (let y = 0; y < m.height; y++) {
      for (let x = 0; x < m.width; x++) {
        const gx = e(x + 1, y) - e(x - 1, y);
        const gy = e(x, y + 1) - e(x, y - 1);
        const slope = -(gx + gy) * 7; // facing the light = brighter
        const variation = (m.variant[y * m.width + x] - 1.5) * 0.012;
        out[y * m.width + x] = Math.max(0.72, Math.min(1.3, 1 + slope + variation));
      }
    }
    return out;
  }

  /** 0 (shallow) to 1 (deep) per tile, softened over neighbours so depth changes smoothly. */
  private tileDeepness(): Float32Array {
    const m = this.map;
    const out = new Float32Array(m.width * m.height);
    for (let y = 0; y < m.height; y++) {
      for (let x = 0; x < m.width; x++) {
        let sum = 0;
        let n = 0;
        for (let oy = -2; oy <= 2; oy++) {
          for (let ox = -2; ox <= 2; ox++) {
            const tx = Math.max(0, Math.min(m.width - 1, x + ox));
            const ty = Math.max(0, Math.min(m.height - 1, y + oy));
            const t = m.terrain[ty * m.width + tx];
            sum += t === Terrain.DeepWater ? 1 : 0;
            n++;
          }
        }
        out[y * m.width + x] = sum / n;
      }
    }
    return out;
  }

  private paintChunk(
    data: Uint8ClampedArray,
    cls: Uint8Array,
    cx: number,
    cy: number,
    w: number,
    h: number,
    detail: Float32Array[],
    light: Float32Array,
    deepness: Float32Array,
  ): void {
    const m = this.map;
    const ts = m.tileSize;
    const top = BANK + BANK_SHADOW; // rows of cls above the chunk
    const clsW = w;
    const clsH = h + top + 2;
    const at = (x: number, y: number) => cls[Math.min(clsH - 1, y + top) * clsW + (x < 0 ? 0 : x >= w ? w - 1 : x)];
    const bilinear = (field: Float32Array, wx: number, wy: number) => {
      const fx = Math.max(0, Math.min(m.width - 1.001, wx / ts - 0.5));
      const fy = Math.max(0, Math.min(m.height - 1.001, wy / ts - 0.5));
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const ax = fx - ix;
      const ay = fy - iy;
      const i = iy * m.width + ix;
      const a = field[i] + (field[i + 1] - field[i]) * ax;
      const b = field[i + m.width] + (field[i + m.width + 1] - field[i + m.width]) * ax;
      return a + (b - a) * ay;
    };

    for (let y = 0; y < h; y++) {
      const wy = cy + y;
      for (let x = 0; x < w; x++) {
        const wx = cx + x;
        const t = at(x, y);
        const tex = detail[t][(wy & (TEX - 1)) * TEX + (wx & (TEX - 1))];
        let r: number;
        let g: number;
        let b: number;
        if (!isWater(t)) {
          const l = bilinear(light, wx, wy) * tex;
          const base = BASE[t];
          r = base[0] * l;
          g = base[1] * l;
          b = base[2] * l;
          // Lit lip where land meets water just below (south shore seen from above).
          if (isWater(at(x, y + 1)) || isWater(at(x, y + 2))) {
            r = r * 1.18 + 10;
            g = g * 1.18 + 10;
            b = b * 1.1 + 6;
          }
        } else {
          // Is there land just above? Then this pixel is the earth bank dropping into the water.
          let landAbove = 0;
          for (let k = 1; k <= top; k++) {
            if (!isWater(at(x, y - k))) {
              landAbove = k;
              break;
            }
          }
          if (landAbove > 0 && landAbove <= BANK) {
            const f = (landAbove - 1) / (BANK - 1);
            const l = bilinear(light, wx, wy) * (0.85 + 0.15 * tex);
            r = (BANK_TOP[0] + (BANK_BOTTOM[0] - BANK_TOP[0]) * f) * l;
            g = (BANK_TOP[1] + (BANK_BOTTOM[1] - BANK_TOP[1]) * f) * l;
            b = (BANK_TOP[2] + (BANK_BOTTOM[2] - BANK_TOP[2]) * f) * l;
          } else {
            const d = bilinear(deepness, wx, wy);
            const k = d * d * (3 - 2 * d);
            const s = BASE[Terrain.ShallowWater];
            const dp = BASE[Terrain.DeepWater];
            const shimmer = 0.9 + 0.1 * tex;
            r = (s[0] + (dp[0] - s[0]) * k) * shimmer;
            g = (s[1] + (dp[1] - s[1]) * k) * shimmer;
            b = (s[2] + (dp[2] - s[2]) * k) * shimmer;
            if (landAbove > BANK) {
              // shadow cast by the bank onto the water
              const f = 1 - (landAbove - BANK) / BANK_SHADOW;
              const dark = 1 - 0.35 * f;
              r *= dark;
              g *= dark;
              b *= dark;
            }
            // Foam where water touches land at the sides or below.
            if (!isWater(at(x - 2, y)) || !isWater(at(x + 2, y)) || !isWater(at(x, y + 2)) || !isWater(at(x - 1, y)) || !isWater(at(x + 1, y)) || !isWater(at(x, y + 1))) {
              const foam = 0.45 + 0.25 * (tex - 1);
              r += (FOAM[0] - r) * foam;
              g += (FOAM[1] - g) * foam;
              b += (FOAM[2] - b) * foam;
            }
          }
        }
        const o = (y * w + x) * 4;
        data[o] = r;
        data[o + 1] = g;
        data[o + 2] = b;
        data[o + 3] = 255;
      }
    }
  }

  private scatterTufts(ctx: CanvasRenderingContext2D, cls: Uint8Array, w: number, h: number, tufts: HTMLCanvasElement[], rng: Rng): void {
    const top = BANK + BANK_SHADOW;
    const count = Math.round((w * h) / 380);
    for (let i = 0; i < count; i++) {
      const x = rng.int(0, w - 1);
      const y = rng.int(0, h - 1);
      const t = cls[(y + top) * w + x];
      if (t !== Terrain.Grass && !(t === Terrain.Mud && rng.chance(0.3)) && !(t === Terrain.Dirt && rng.chance(0.15))) continue;
      // keep tufts away from the shoreline
      if (isWater(cls[Math.min(cls.length - 1, (y + top + 8) * w + x)] ?? 0)) continue;
      ctx.drawImage(tufts[rng.int(0, tufts.length - 1)], x - 5, y - 8);
    }
  }
}
