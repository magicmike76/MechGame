import Phaser from 'phaser';
import { type Environment, type GameMap, Rng, Terrain, TERRAIN_COUNT, terrainAtWarped } from '@mech/shared';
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
const SIDE = 8; // extra columns classified either side of a chunk, for colour blending

type Rgb = [number, number, number];

/** Ground colours and grass tufts for one environment. */
interface GroundPalette {
  base: Record<number, Rgb>;
  bankTop: Rgb;
  bankBottom: Rgb;
  foam: Rgb;
  /** Tuft colours: roots, then two tip colours. */
  tuft: [string, string, string];
  /** Chance that a scattered tuft is kept, per ground type. */
  tuftOn: Partial<Record<number, number>>;
  /** Sharp edges between ground types (city kerbs) instead of soft blending. */
  crisp?: boolean;
}

const PALETTES: Record<Environment, GroundPalette> = {
  jungle: {
    base: {
      [Terrain.Grass]: [70, 112, 46],
      [Terrain.Dirt]: [112, 88, 56],
      [Terrain.ShallowWater]: [58, 128, 136],
      [Terrain.DeepWater]: [26, 70, 106],
      [Terrain.Mud]: [76, 60, 40],
      [Terrain.Sand]: [204, 178, 120],
      [Terrain.Rock]: [118, 119, 114],
    },
    bankTop: [122, 96, 62],
    bankBottom: [62, 46, 30],
    foam: [214, 236, 230],
    tuft: ['#2c4a1a', '#a6c46a', '#86ad4f'],
    tuftOn: { [Terrain.Grass]: 1, [Terrain.Mud]: 0.3, [Terrain.Dirt]: 0.15 },
  },
  desert: {
    base: {
      [Terrain.Grass]: [118, 126, 62], // green ring round an oasis
      [Terrain.Dirt]: [184, 144, 98], // hard-packed earth
      [Terrain.ShallowWater]: [62, 150, 148],
      [Terrain.DeepWater]: [28, 98, 122],
      [Terrain.Mud]: [132, 100, 66],
      [Terrain.Sand]: [214, 180, 124], // dunes
      [Terrain.Rock]: [160, 150, 136],
    },
    bankTop: [200, 164, 114],
    bankBottom: [122, 90, 58],
    foam: [230, 240, 226],
    tuft: ['#6b5a34', '#d8c482', '#bfa966'],
    tuftOn: { [Terrain.Grass]: 1, [Terrain.Dirt]: 0.07, [Terrain.Sand]: 0.02 },
  },
  swamp: {
    base: {
      [Terrain.Grass]: [62, 84, 42],
      [Terrain.Dirt]: [92, 80, 54],
      [Terrain.ShallowWater]: [66, 92, 64], // murky green
      [Terrain.DeepWater]: [32, 54, 44],
      [Terrain.Mud]: [74, 62, 42],
      [Terrain.Sand]: [150, 140, 100],
      [Terrain.Rock]: [108, 108, 100],
    },
    bankTop: [88, 74, 48],
    bankBottom: [44, 36, 24],
    foam: [146, 160, 112], // pond scum rather than white foam
    tuft: ['#1f2e14', '#7b9446', '#5c7638'],
    tuftOn: { [Terrain.Grass]: 1, [Terrain.Mud]: 0.45 },
  },
  snow: {
    base: {
      [Terrain.Grass]: [204, 214, 228], // packed snow
      [Terrain.Dirt]: [128, 118, 106], // frozen ground showing through
      [Terrain.ShallowWater]: [184, 216, 230], // ice near the shore
      [Terrain.DeepWater]: [92, 142, 180], // thick ice over deep water
      [Terrain.Mud]: [150, 146, 140],
      [Terrain.Sand]: [222, 230, 242], // deep snow drifts
      [Terrain.Rock]: [140, 144, 150],
      [Terrain.Ice]: [184, 216, 230],
    },
    bankTop: [214, 224, 236],
    bankBottom: [140, 156, 176],
    foam: [238, 245, 252], // snow blown onto the edge of the ice
    tuft: ['#4a4234', '#a89c7a', '#857a5c'], // dry grass poking through
    tuftOn: { [Terrain.Grass]: 0.05, [Terrain.Dirt]: 0.4 },
  },
  city: {
    base: {
      [Terrain.Grass]: [78, 124, 54], // park lawn
      [Terrain.Dirt]: [164, 160, 150], // pavement slabs
      [Terrain.ShallowWater]: [70, 128, 140], // ponds and fountains
      [Terrain.DeepWater]: [34, 78, 104],
      [Terrain.Mud]: [96, 82, 62],
      [Terrain.Sand]: [196, 176, 134],
      [Terrain.Rock]: [68, 70, 74], // asphalt
      [Terrain.Ice]: [184, 216, 230],
    },
    bankTop: [176, 172, 164], // concrete edging
    bankBottom: [104, 102, 98],
    foam: [214, 232, 236],
    tuft: ['#2c4a1a', '#a6c46a', '#86ad4f'],
    tuftOn: { [Terrain.Grass]: 0.6 },
    crisp: true,
  },
};

/** Flat colour of a ground type in an environment (used by the minimap). */
export function groundColor(env: Environment, terrain: number): Rgb {
  return (PALETTES[env] ?? PALETTES.jungle).base[terrain] ?? [0, 0, 0];
}

/** Sample offsets (dx, dy pairs) for blending land colours: the pixel itself twice, then two rings. */
const BLEND = [0, 0, 0, 0, 3, 0, -3, 0, 0, 3, 0, -3, 6, 2, -6, -2, 2, -6, -2, 6, 5, -4, -5, 4, 4, 5, -4, -5];

const isWater = (t: number) => t === Terrain.ShallowWater || t === Terrain.DeepWater;
/** Water and frozen water: lower than the land around it, with a bank at the edge. */
const isLow = (t: number) => isWater(t) || t === Terrain.Ice;

/** A seamless 128x128 detail texture per terrain type, as RGB values around 1.0 (multiplied onto the base colour). */
function paintDetailTextures(env: Environment): Float32Array[] {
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
        if (env === 'snow') {
          // Soft wind-smoothed snow with a little sparkle.
          blots(50, 8, 20, 6, 0.35, 0.6);
          blots(50, 8, 20, -7, 0.35, 0.6);
          blots(160, 0.5, 1.2, 60, 0.6);
          break;
        }
        if (env === 'city') {
          // Mown lawn: broad light and dark stripes.
          for (let x = 0; x < TEX; x += 32) {
            ctx.fillStyle = 'rgba(150,150,150,0.35)';
            ctx.fillRect(x, 0, 16, TEX);
          }
          blots(200, 1, 2, -25, 0.35);
          break;
        }
        blots(60, 6, 16, 18, 0.35);
        blots(60, 6, 16, -18, 0.35);
        blots(300, 1, 2.5, -30, 0.4);
        break;
      case Terrain.Ice: {
        // Smooth ice: pale streaks, white cracks with dark edges, trapped bubbles.
        blots(30, 10, 26, 8, 0.3, 0.35);
        blots(30, 10, 26, -10, 0.3, 0.35);
        for (let i = 0; i < 12; i++) {
          let x = rng.float(0, TEX);
          let y = rng.float(0, TEX);
          let a = rng.float(0, Math.PI * 2);
          const pts: [number, number][] = [[x, y]];
          for (let k = 0; k < 6; k++) {
            a += rng.float(-0.7, 0.7);
            x += Math.cos(a) * rng.float(5, 11);
            y += Math.sin(a) * rng.float(3, 7);
            pts.push([x, y]);
          }
          for (const [style, width, dy] of [['rgba(60,60,60,0.35)', 1.4, 0.6], ['rgba(235,235,235,0.6)', 0.7, 0]] as const) {
            ctx.strokeStyle = style;
            ctx.lineWidth = width;
            wrapped((ox, oy) => {
              ctx.beginPath();
              pts.forEach(([px, py], j) => (j ? ctx.lineTo(px + ox, py + oy + dy) : ctx.moveTo(px + ox, py + oy + dy)));
              ctx.stroke();
            });
          }
        }
        blots(40, 0.6, 1.4, 50, 0.5);
        break;
      }
      case Terrain.Dirt:
        if (env === 'city') {
          // Paving slabs, a few stained or cracked.
          blots(30, 4, 10, 8, 0.25);
          blots(30, 4, 10, -8, 0.25);
          for (let sy = 0; sy < TEX; sy += 16) {
            for (let sx = 0; sx < TEX; sx += 16) {
              const v = Math.round(128 + rng.float(-9, 9));
              ctx.fillStyle = `rgba(${v},${v},${v},0.5)`;
              ctx.fillRect(sx + 1, sy + 1, 15, 15);
            }
            ctx.fillStyle = 'rgba(80,80,80,0.55)';
            ctx.fillRect(0, sy, TEX, 1);
            for (let sx = 0; sx < TEX; sx += 16) ctx.fillRect(sx, sy, 1, 16);
          }
          blots(6, 2, 5, -30, 0.3); // gum and stains
          break;
        }
        blots(50, 5, 14, env === 'desert' ? 9 : 16, 0.4);
        blots(50, 5, 14, env === 'desert' ? -9 : -16, 0.4);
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
        if (env === 'desert') {
          // sun-baked cracks
          ctx.strokeStyle = 'rgba(70,70,70,0.45)';
          ctx.lineWidth = 0.8;
          for (let i = 0; i < 14; i++) {
            let x = rng.float(0, TEX);
            let y = rng.float(0, TEX);
            let a = rng.float(0, Math.PI * 2);
            const pts: [number, number][] = [[x, y]];
            for (let k = 0; k < 5; k++) {
              a += rng.float(-0.9, 0.9);
              x += Math.cos(a) * 7;
              y += Math.sin(a) * 7;
              pts.push([x, y]);
            }
            wrapped((ox, oy) => {
              ctx.beginPath();
              pts.forEach(([px, py], j) => (j ? ctx.lineTo(px + ox, py + oy) : ctx.moveTo(px + ox, py + oy)));
              ctx.stroke();
            });
          }
        }
        break;
      case Terrain.Mud:
        blots(60, 6, 18, -20, 0.4);
        // glossy wet puddles
        blots(25, 2, 6, 45, 0.35, 0.5);
        break;
      case Terrain.Sand:
        if (env === 'snow') {
          // Wind-carved drifts: a soft blue shadow under each bright ridge.
          for (let i = 0; i < 10; i++) {
            const y = rng.float(0, TEX);
            const amp = rng.float(1.5, 4.5);
            const ph = rng.float(0, 6);
            for (const [style, width, dy] of [['rgba(96,96,96,0.28)', 3.4, 2.4], ['rgba(166,166,166,0.4)', 1.2, 0]] as const) {
              ctx.strokeStyle = style;
              ctx.lineWidth = width;
              wrapped((ox, oy) => {
                ctx.beginPath();
                ctx.moveTo(ox, y + oy + dy);
                for (let x = 0; x <= TEX; x += 8) ctx.lineTo(x + ox, y + oy + dy + Math.sin(x * 0.05 + ph) * amp);
                ctx.stroke();
              });
            }
          }
          blots(120, 0.5, 1.2, 60, 0.6);
          break;
        }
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
        if (env === 'city') {
          // Asphalt: fine aggregate, darker patches, a few repaired cracks and oil stains.
          blots(40, 6, 18, 6, 0.3);
          blots(40, 6, 18, -6, 0.3);
          blots(900, 0.4, 0.9, 40, 0.35);
          blots(900, 0.4, 0.9, -40, 0.35);
          blots(5, 4, 8, -22, 0.35, 0.6);
          ctx.strokeStyle = 'rgba(60,60,60,0.3)';
          ctx.lineWidth = 1;
          for (let i = 0; i < 2; i++) {
            let x = rng.float(0, TEX);
            let y = rng.float(0, TEX);
            const pts: [number, number][] = [[x, y]];
            for (let k = 0; k < 5; k++) {
              x += rng.float(-10, 10);
              y += rng.float(4, 10);
              pts.push([x, y]);
            }
            wrapped((ox, oy) => {
              ctx.beginPath();
              pts.forEach(([px, py], j) => (j ? ctx.lineTo(px + ox, py + oy) : ctx.moveTo(px + ox, py + oy)));
              ctx.stroke();
            });
          }
          break;
        }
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
function paintTufts(colors: [string, string, string]): HTMLCanvasElement[] {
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
      g.addColorStop(0, colors[0]);
      g.addColorStop(1, v % 3 === 0 ? colors[1] : colors[2]);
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
  private readonly pal: GroundPalette;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly map: GameMap,
  ) {
    this.pal = PALETTES[map.environment] ?? PALETTES.jungle;
  }

  build(): Phaser.GameObjects.Image[] {
    const m = this.map;
    const W = m.width * m.tileSize;
    const H = m.height * m.tileSize;
    const detail = paintDetailTextures(m.environment);
    const tufts = paintTufts(this.pal.tuft);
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
        const cls = this.classify(cx - SIDE, cy - BANK - BANK_SHADOW, w + SIDE * 2, h + BANK + BANK_SHADOW + 8);
        const img = ctx.createImageData(w, h);
        this.paintChunk(img.data, cls, cx, cy, w, h, detail, light, deepness);
        ctx.putImageData(img, 0, 0);
        if (m.roads) this.paintRoadMarkings(ctx, cx, cy, w, h);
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
        out[y * w + x] = terrainAtWarped(m, wx + dxTop + (dxBot - dxTop) * ay, wy + dyTop + (dyBot - dyTop) * ay);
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
        const l = Math.max(0.72, Math.min(1.3, 1 + slope + variation));
        // Snow is bright already: gentler hills so the light doesn't burn out to white.
        out[y * m.width + x] = m.environment === 'snow' ? 1 + (l - 1) * 0.55 : l;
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
            sum += t === Terrain.DeepWater || t === Terrain.Ice ? 1 : 0;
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
    const clsW = w + SIDE * 2; // columns of cls either side of the chunk
    const clsH = h + top + 8;
    const at = (x: number, y: number) => {
      const cx2 = x + SIDE;
      return cls[Math.max(0, Math.min(clsH - 1, y + top)) * clsW + (cx2 < 0 ? 0 : cx2 >= clsW ? clsW - 1 : cx2)];
    };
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
        if (!isLow(t)) {
          const l = bilinear(light, wx, wy) * tex;
          // Blend colours where two land types meet, so dunes and mud fade into each other.
          let br = 0;
          let bg = 0;
          let bb = 0;
          let n = 0;
          for (let k = 0; k < (this.pal.crisp ? 2 : BLEND.length); k += 2) {
            const nt = at(x + BLEND[k], y + BLEND[k + 1]);
            const c = this.pal.base[isLow(nt) ? t : nt];
            br += c[0];
            bg += c[1];
            bb += c[2];
            n++;
          }
          r = (br / n) * l;
          g = (bg / n) * l;
          b = (bb / n) * l;
          if (this.pal.crisp) {
            // Kerbs: a pale raised edge on the pavement, a dark gutter on the road.
            const road = t === Terrain.Rock;
            const edge = (d: number) => (at(x - d, y) === Terrain.Rock) !== road || (at(x + d, y) === Terrain.Rock) !== road || (at(x, y - d) === Terrain.Rock) !== road || (at(x, y + d) === Terrain.Rock) !== road;
            if (!road && (edge(1) || edge(2))) {
              const lip = edge(1) ? 1.25 : 1.12;
              r = r * lip + 8;
              g = g * lip + 8;
              b = b * lip + 8;
            } else if (road && (edge(1) || edge(2) || edge(3))) {
              const dark = edge(1) ? 0.6 : edge(2) ? 0.75 : 0.88;
              r *= dark;
              g *= dark;
              b *= dark;
            }
          }
          // Lit lip where land meets water just below (south shore seen from above).
          if (isLow(at(x, y + 1)) || isLow(at(x, y + 2))) {
            r = r * 1.18 + 10;
            g = g * 1.18 + 10;
            b = b * 1.1 + 6;
          }
        } else {
          // Is there land just above? Then this pixel is the earth bank dropping into the water.
          let landAbove = 0;
          for (let k = 1; k <= top; k++) {
            if (!isLow(at(x, y - k))) {
              landAbove = k;
              break;
            }
          }
          if (landAbove > 0 && landAbove <= BANK) {
            const f = (landAbove - 1) / (BANK - 1);
            const l = bilinear(light, wx, wy) * (0.85 + 0.15 * tex);
            const top = this.pal.bankTop;
            const bot = this.pal.bankBottom;
            r = (top[0] + (bot[0] - top[0]) * f) * l;
            g = (top[1] + (bot[1] - top[1]) * f) * l;
            b = (top[2] + (bot[2] - top[2]) * f) * l;
          } else {
            const d = bilinear(deepness, wx, wy);
            const k = d * d * (3 - 2 * d);
            const s = this.pal.base[Terrain.ShallowWater];
            const dp = this.pal.base[Terrain.DeepWater];
            // Ice shows its cracks and streaks; water only shimmers.
            const shimmer = t === Terrain.Ice ? 0.75 + 0.25 * tex : 0.9 + 0.1 * tex;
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
            if (!isLow(at(x - 2, y)) || !isLow(at(x + 2, y)) || !isLow(at(x, y + 2)) || !isLow(at(x - 1, y)) || !isLow(at(x + 1, y)) || !isLow(at(x, y + 1))) {
              const foam = 0.45 + 0.25 * (tex - 1);
              const fc = this.pal.foam;
              r += (fc[0] - r) * foam;
              g += (fc[1] - g) * foam;
              b += (fc[2] - b) * foam;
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

  /** Dashed centre lines, zebra crossings and stop lines on the city's roads. */
  private paintRoadMarkings(ctx: CanvasRenderingContext2D, cx: number, cy: number, w: number, h: number): void {
    const m = this.map;
    const roads = m.roads!;
    const ts = m.tileSize;
    const onRoad = (x: number, y: number) => {
      const tx = Math.floor(x / ts);
      const ty = Math.floor(y / ts);
      return tx >= 0 && ty >= 0 && tx < m.width && ty < m.height && m.terrain[ty * m.width + tx] === Terrain.Rock;
    };
    const horizontal = roads.filter((r) => r.x1 - r.x0 > r.y1 - r.y0);
    const vertical = roads.filter((r) => r.x1 - r.x0 <= r.y1 - r.y0);
    // Is this point inside a crossing (where the other direction's road runs through)?
    const inCrossing = (x: number, y: number, pad: number) =>
      horizontal.some((r) => y > r.y0 - pad && y < r.y1 + pad) && vertical.some((r) => x > r.x0 - pad && x < r.x1 + pad);
    ctx.save();
    ctx.translate(-cx, -cy);
    ctx.beginPath();
    ctx.rect(cx, cy, w, h);
    ctx.clip();
    const paint = 'rgba(236,232,214,0.82)';
    const yellow = 'rgba(226,186,60,0.85)';
    for (const r of roads) {
      const across = r.x1 - r.x0 > r.y1 - r.y0;
      // Skip roads that don't touch this chunk.
      if (r.x1 < cx - 2 || r.x0 > cx + w + 2 || r.y1 < cy - 2 || r.y0 > cy + h + 2) continue;
      const mid = across ? (r.y0 + r.y1) / 2 : (r.x0 + r.x1) / 2;
      const len0 = across ? Math.max(r.x0, cx - 32) : Math.max(r.y0, cy - 32);
      const len1 = across ? Math.min(r.x1, cx + w + 32) : Math.min(r.y1, cy + h + 32);
      // Centre line: dashes, but none inside crossings.
      ctx.fillStyle = yellow;
      for (let a = Math.floor(len0 / 32) * 32; a < len1; a += 32) {
        const [x, y] = across ? [a + 8, mid] : [mid, a + 8];
        if (inCrossing(x, y, 22) || !onRoad(x, y)) continue;
        if (across) ctx.fillRect(a, mid - 1, 16, 2);
        else ctx.fillRect(mid - 1, a, 2, 16);
      }
      // Zebra crossings and stop lines either side of every crossing on this road.
      for (const o of across ? vertical : horizontal) {
        const o0 = across ? o.x0 : o.y0;
        const o1 = across ? o.x1 : o.y1;
        const width = across ? r.y1 - r.y0 : r.x1 - r.x0;
        const start = across ? r.y0 : r.x0;
        for (const [z0, dir] of [[o0 - 16, -1], [o1 + 4, 1]] as [number, number][]) {
          const [tx, ty] = across ? [z0 + 6, mid] : [mid, z0 + 6];
          if (!onRoad(tx, ty)) continue;
          ctx.fillStyle = paint;
          for (let s = 3; s < width - 3; s += 6) {
            if (across) ctx.fillRect(z0, start + s, 12, 3);
            else ctx.fillRect(start + s, z0, 3, 12);
          }
          // Stop line on the approaching side.
          const stop = dir < 0 ? z0 - 5 : z0 + 15;
          if (across) ctx.fillRect(stop, dir < 0 ? mid : start + 2, 2, width / 2 - 2);
          else ctx.fillRect(dir < 0 ? start + 2 : mid, stop, width / 2 - 2, 2);
        }
      }
    }
    ctx.restore();
  }

  private scatterTufts(ctx: CanvasRenderingContext2D, cls: Uint8Array, w: number, h: number, tufts: HTMLCanvasElement[], rng: Rng): void {
    const top = BANK + BANK_SHADOW;
    const count = Math.round((w * h) / 380);
    for (let i = 0; i < count; i++) {
      const x = rng.int(0, w - 1);
      const y = rng.int(0, h - 1);
      const cw = w + SIDE * 2;
      const t = cls[(y + top) * cw + x + SIDE];
      const keep = this.pal.tuftOn[t] ?? 0;
      if (keep <= 0 || (keep < 1 && !rng.chance(keep))) continue;
      // keep tufts away from the shoreline
      if (isLow(cls[Math.min(cls.length - 1, (y + top + 8) * cw + x + SIDE)] ?? 0)) continue;
      ctx.drawImage(tufts[rng.int(0, tufts.length - 1)], x - 5, y - 8);
    }
  }
}
