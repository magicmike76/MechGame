import { Rng } from './rng.ts';

const SIZE = 256;

/** Seeded 2D value noise with fractal (fbm) layering. Output is roughly in [0, 1]. */
export class ValueNoise {
  private readonly perm = new Uint8Array(SIZE * 2);
  private readonly values = new Float32Array(SIZE);

  constructor(rng: Rng) {
    const p = new Uint8Array(SIZE);
    for (let i = 0; i < SIZE; i++) {
      p[i] = i;
      this.values[i] = rng.next();
    }
    for (let i = SIZE - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }
    for (let i = 0; i < SIZE * 2; i++) this.perm[i] = p[i & (SIZE - 1)];
  }

  private lattice(ix: number, iy: number): number {
    return this.values[this.perm[(ix & 255) + this.perm[iy & 255]]];
  }

  /** Single octave of smooth value noise in [0, 1]. */
  noise(x: number, y: number): number {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = this.lattice(x0, y0);
    const b = this.lattice(x0 + 1, y0);
    const c = this.lattice(x0, y0 + 1);
    const d = this.lattice(x0 + 1, y0 + 1);
    const top = a + (b - a) * sx;
    const bottom = c + (d - c) * sx;
    return top + (bottom - top) * sy;
  }

  /** Fractal noise: several octaves summed and normalised to [0, 1]. */
  fbm(x: number, y: number, octaves = 4, lacunarity = 2, gain = 0.5): number {
    let amplitude = 1;
    let frequency = 1;
    let sum = 0;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amplitude * this.noise(x * frequency, y * frequency);
      norm += amplitude;
      amplitude *= gain;
      frequency *= lacunarity;
    }
    return sum / norm;
  }
}
