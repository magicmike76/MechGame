import Phaser from 'phaser';
import { Rng } from '@mech/shared';
import { DEPTH_OVERLAY } from './view.ts';

/** Size of the square patch of flakes that repeats across the world (px). */
const PATCH = 420;
const FLAKES = 70;

interface Flake {
  x: number;
  y: number;
  /** Fall speed (px/s), sideways sway (px), sway rate and phase, size and opacity. */
  fall: number;
  sway: number;
  rate: number;
  phase: number;
  size: number;
  alpha: number;
}

/**
 * Light falling snow, drawn over the world (under the HUD). Purely visual and gentle: it never
 * hides what's going on. The flakes live in a small patch that repeats across the view, so the
 * cost stays the same at any zoom.
 */
export class Snowfall {
  readonly graphics: Phaser.GameObjects.Graphics;
  private readonly flakes: Flake[] = [];
  private time = 0;

  constructor(scene: Phaser.Scene) {
    this.graphics = scene.add.graphics().setDepth(DEPTH_OVERLAY - 2);
    const rng = new Rng(4242);
    for (let i = 0; i < FLAKES; i++) {
      const near = rng.chance(0.25);
      this.flakes.push({
        x: rng.float(0, PATCH),
        y: rng.float(0, PATCH),
        fall: near ? rng.float(46, 64) : rng.float(22, 38),
        sway: rng.float(3, 9),
        rate: rng.float(0.6, 1.4),
        phase: rng.float(0, Math.PI * 2),
        size: near ? rng.float(1.3, 1.9) : rng.float(0.7, 1.2),
        alpha: near ? rng.float(0.55, 0.75) : rng.float(0.35, 0.55),
      });
    }
  }

  update(view: Phaser.Geom.Rectangle, dt: number): void {
    this.time += dt;
    const g = this.graphics.clear();
    for (const f of this.flakes) {
      f.y = (f.y + f.fall * dt) % PATCH;
      f.x = (f.x + 6 * dt + PATCH) % PATCH; // a light breeze
    }
    const x0 = Math.floor(view.x / PATCH) * PATCH;
    const y0 = Math.floor(view.y / PATCH) * PATCH;
    for (let py = y0; py < view.bottom; py += PATCH) {
      for (let px = x0; px < view.right; px += PATCH) {
        for (const f of this.flakes) {
          const x = px + f.x + Math.sin(this.time * f.rate + f.phase) * f.sway;
          const y = py + f.y;
          if (x < view.x || y < view.y || x > view.right || y > view.bottom) continue;
          g.fillStyle(0xffffff, f.alpha).fillCircle(x, y, f.size);
        }
      }
    }
  }
}
