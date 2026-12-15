import Phaser from 'phaser';
import type { Bullet, Environment, GameEvent } from '@mech/shared';
import { DEPTH_OVERLAY, bulletHeight } from './view.ts';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Upward drift (smoke rises, sparks fall). */
  rise: number;
  life: number;
  maxLife: number;
  color: number;
  size: number;
  /** Size multiplier reached at the end of its life. */
  grow: number;
  ring: boolean;
  additive: boolean;
  /** Drawn as a short line along its velocity (sparks). */
  streak: boolean;
  /** Downward pull (debris arcs up, then falls). */
  gravity: number;
  /** Colour it fades toward over its life (-1 = keeps its colour). */
  color2: number;
  /** Soft halo around additive particles. */
  halo: boolean;
  /** Velocity kept per 1/60 s (0.9 = quick slow-down). */
  drag: number;
  /** Ring line width. */
  width: number;
  /** Ring height/width ratio (flat on the ground = 0.5). */
  flat: number;
  /** Part of its life spent fading in (smoke appears after the fire). */
  fadeIn: number;
}

interface BurstOpts {
  angle?: number;
  spread?: number;
  rise?: number;
  grow?: number;
  additive?: boolean;
  streak?: boolean;
  gravity?: number;
  color2?: number;
  halo?: boolean;
  drag?: number;
  /** Random start offset radius. */
  jitter?: number;
  /** Upward kick at the start (debris thrown into the air). */
  lift?: number;
  fadeIn?: number;
}

function lerpColor(a: number, b: number, t: number): number {
  const r = ((a >> 16) & 255) + ((((b >> 16) & 255) - ((a >> 16) & 255)) * t);
  const g = ((a >> 8) & 255) + ((((b >> 8) & 255) - ((a >> 8) & 255)) * t);
  const bl = (a & 255) + (((b & 255) - (a & 255)) * t);
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
}

/** Lightweight effects: tracers, rockets, flames, muzzle flashes, impacts, explosions, leaves. */
export class Fx {
  readonly graphics: Phaser.GameObjects.Graphics;
  readonly glow: Phaser.GameObjects.Graphics;
  private particles: Particle[] = [];
  /** Colours of falling leaves (or cactus bits, or swamp foliage). */
  private leafColors: [number, number] = [0x4f8a35, 0x77a84a];

  constructor(scene: Phaser.Scene) {
    this.graphics = scene.add.graphics().setDepth(DEPTH_OVERLAY);
    this.glow = scene.add.graphics().setDepth(DEPTH_OVERLAY + 1).setBlendMode(Phaser.BlendModes.ADD);
  }

  setEnvironment(env: Environment): void {
    this.leafColors = env === 'desert' ? [0x6d8f4a, 0xa89a62] : env === 'swamp' ? [0x3f5a2a, 0x8a9474] : env === 'snow' ? [0x2f5a40, 0xeef4f8] : env === 'city' ? [0x4a7a34, 0x8aa84e] : [0x4f8a35, 0x77a84a];
  }

  get objects(): Phaser.GameObjects.GameObject[] {
    return [this.graphics, this.glow];
  }

  handle(event: GameEvent): void {
    switch (event.type) {
      case 'shot': {
        const y = event.y - event.height;
        if (event.kind === 'flame') break;
        if (event.kind === 'mine' || event.kind === 'sticky') break;
        if (event.kind === 'venom') {
          this.burst(event.x, y, 0xa6e22e, 5, 35, 0.3, 1.4, { angle: event.angle, spread: 0.7 });
          break;
        }
        if (event.kind === 'rail') {
          this.burst(event.x, y, 0xbff6ff, 8, 90, 0.12, 1.8, { angle: event.angle, spread: 0.3, additive: true });
          break;
        }
        if (event.kind === 'plasma' || event.kind === 'emp') {
          this.burst(event.x, y, event.kind === 'plasma' ? 0x9dff8a : 0x8fb3ff, 7, 50, 0.2, 2.2, { angle: event.angle, spread: 0.6, additive: true });
          break;
        }
        const big = event.kind === 'shell' || event.kind === 'rocket' || event.kind === 'grenade';
        this.muzzle(event.x, y, event.angle, big ? 1.6 : 1);
        if (big) this.burst(event.x, y, 0x9a9a92, 6, 30, 0.8, 2.6, { angle: event.angle, spread: 0.7, rise: 12, grow: 2.4, color2: 0xc8c4ba });
        break;
      }
      case 'impact': {
        const y = event.y - event.height;
        if (event.surface === 'water') {
          this.ring(event.x, event.y, 0xbfe8ff);
          this.burst(event.x, event.y, 0xd8f3ff, 4, 30, 0.3, 1);
        } else if (event.surface === 'tree') {
          this.burst(event.x, y, 0x8b6b3e, 5, 45, 0.35, 1.1);
        } else if (event.surface === 'rock' || event.surface === 'edge' || event.surface === 'mech') {
          this.burst(event.x, y, 0xfff0b0, 5, 140, 0.16, 0.9, { additive: true, streak: true, gravity: 120, color2: 0xff7a1a });
          this.burst(event.x, y, 0xfff6d8, 1, 0, 0.06, 3, { additive: true, halo: true, grow: 1.4 });
          this.burst(event.x, y, 0xa9a79f, 3, 35, 0.4, 1.3, { rise: 8, grow: 1.8 });
        } else {
          this.burst(event.x, event.y, 0x7d6a4a, 4, 30, 0.3, 1);
        }
        break;
      }
      case 'hit':
        this.burst(event.x, event.y - 8, 0xffffff, 3, 110, 0.12, 0.9, { additive: true, streak: true, color2: 0xffb347 });
        break;
      case 'destroyed':
        this.ring(event.x, event.y, 0xffc46b, 0.6, 3, 1.6);
        this.burst(event.x, event.y - 10, 0xd9a066, 10, 70, 0.7, 2, { rise: 6, grow: 2, color2: 0x9a8a70 });
        this.burst(event.x, event.y - 8, 0x5a5048, 6, 90, 0.7, 1.1, { gravity: 240, lift: 70, drag: 0.97 });
        break;
      case 'explosion':
        this.explosion(event.x, event.y, event.radius);
        break;
      default:
        break; // tree/mech events are handled by the scene
    }
  }

  /** Fireball, flash, shockwave, sparks, debris and a column of smoke. */
  explosion(x: number, y: number, radius: number): void {
    const s = Math.max(0.5, radius / 30);
    const n = (k: number) => Math.round(k * Math.min(2.2, s)) + 2;
    // A white-hot flash, then the fireball cooling from yellow to deep red.
    this.burst(x, y - 6 * s, 0xffffff, 1, 0, 0.1, radius * 0.42, { additive: true, halo: true, grow: 1.4 });
    this.burst(x, y - 6 * s, 0xfff6d0, n(8), 90 * s, 0.28, 6 * s, { additive: true, halo: true, grow: 1.6, color2: 0xffa040, jitter: 5 * s });
    this.burst(x, y - 8 * s, 0xffc060, n(12), 100 * s, 0.6, 5.5 * s, { additive: true, halo: true, rise: 26, grow: 1.5, color2: 0xa02a0a, jitter: 8 * s });
    // Solid flames that burn down into soot (visible even on bright sand).
    this.burst(x, y - 10 * s, 0xff8a2a, n(10), 60 * s, 0.9, 4.6 * s, { rise: 24, grow: 1.7, color2: 0x3a2a22, jitter: 7 * s });
    this.burst(x, y - 8 * s, 0xffd27a, n(6), 50 * s, 0.5, 3.2 * s, { additive: true, halo: true, rise: 30, grow: 1.2, color2: 0xff5a10, jitter: 6 * s });
    // Shockwave along the ground and a thin bright ring.
    this.ring(x, y, 0xfff0c8, 0.35, radius * 0.25, 3, 0.5);
    this.ring(x, y, 0xd8c8a8, 0.7, radius * 0.2, 1.4, 0.5);
    // Sparks and burning bits thrown out.
    this.burst(x, y - 6 * s, 0xfff0b0, n(12), 260 * s, 0.4, 1.1, { additive: true, streak: true, gravity: 160, color2: 0xff6a10, drag: 0.95 });
    this.burst(x, y - 4 * s, 0x2e261e, n(8), 130 * s, 0.9, 1.4 * s, { gravity: 280, lift: 120 * s, drag: 0.97 });
    // Smoke rolling up once the fire dies down, dark at first and greying out.
    this.burst(x, y - 12 * s, 0x3a3530, n(10), 45 * s, 2.2, 5 * s, { rise: 22, grow: 2.6, color2: 0x9a958c, jitter: 9 * s, fadeIn: 0.25 });
    this.burst(x, y, 0x9a8a70, n(6), 80 * s, 1, 3.4 * s, { rise: 4, grow: 2.6, color2: 0xc0b49c, fadeIn: 0.15 });
    // Embers drifting up afterwards.
    this.burst(x, y - 10 * s, 0xff9a3b, n(6), 35 * s, 1.4, 0.9, { additive: true, rise: 30, grow: 0.3, jitter: 10 * s });
  }

  /** Muzzle flash: a hot core, a cone of flame along the barrel and a few sparks. */
  muzzle(x: number, y: number, angle: number, size: number): void {
    this.burst(x, y, 0xfff6d0, 1, 0, 0.05, 3.2 * size, { additive: true, halo: true, grow: 0.6 });
    this.burst(x, y, 0xffd27a, Math.round(3 * size) + 1, 70 * size, 0.07, 2 * size, { angle, spread: 0.3, additive: true, grow: 0.3, color2: 0xff7a1a });
    this.burst(x, y, 0xfff0b0, Math.round(2 * size), 160, 0.08, 0.8, { angle, spread: 0.5, additive: true, streak: true });
  }

  /** Flames out of a jetpack nozzle at (x, y). */
  thruster(x: number, y: number): void {
    this.burst(x, y, 0xffb347, 2, 30, 0.18, 2.2, { angle: Math.PI / 2, spread: 0.35, additive: true, rise: -60, grow: 0.3 });
    if (Math.random() < 0.3) this.burst(x, y + 6, 0x8a8a84, 1, 15, 0.7, 2.5, { rise: 10, grow: 2 });
  }

  /** Ground thrusters: a flame jet blowing backward (direction = where the flame points) and kicked-up dust. */
  boost(x: number, y: number, groundY: number, direction: number, size: number): void {
    this.burst(x, y, 0xffc46b, 2, 60 * size, 0.16, 2 * size, { angle: direction, spread: 0.25, additive: true, grow: 0.3 });
    this.burst(x, y, 0x6fb7ff, 1, 40 * size, 0.1, 1.4 * size, { angle: direction, spread: 0.15, additive: true, grow: 0.2 });
    if (Math.random() < 0.5) this.burst(x, groundY, 0xa89878, 1, 30, 0.7, 2.5 * size, { angle: direction, spread: 0.6, rise: 8, grow: 2.5 });
  }

  /** Green repair sparks drifting up. */
  repair(x: number, y: number): void {
    this.burst(x, y, 0x7dffa0, 1, 10, 0.6, 1.1, { additive: true, rise: 25, grow: 0.3 });
  }

  /** Burst of light where a health pod is taken or a pilot is recalled. */
  /** A creature's bite or claw: a spray of dark red flecks. */
  bite(x: number, y: number): void {
    this.burst(x, y, 0xb3261e, 7, 55, 0.35, 1.2);
    this.burst(x, y, 0xffe2d8, 3, 70, 0.1, 0.8, { additive: true });
  }

  flash(x: number, y: number, color: number, size: number): void {
    this.ring(x, y, color, 0.6, size);
    this.burst(x, y - 6, color, 12, 50, 0.6, 1.4, { additive: true, rise: 30, grow: 0.4 });
  }

  /** Blue electric crackle on a mech knocked out by an EMP. */
  emp(x: number, y: number): void {
    this.burst(x, y, Math.random() < 0.5 ? 0x8fb3ff : 0xe0ecff, 3, 80, 0.14, 1.3, { additive: true });
  }

  /** Small flames on a burning wreck. */
  fire(x: number, y: number, size: number): void {
    this.burst(x, y, 0xffd27a, 1, 10, 0.45, 1.8 * size, { additive: true, halo: true, rise: 34, grow: 0.2, color2: 0xc0300c });
  }

  /** Dark smoke rising from a badly damaged mech. */
  smoke(x: number, y: number, size: number): void {
    this.burst(x, y, Math.random() < 0.5 ? 0x3c3a37 : 0x56524c, 1, 8, 1.4, 2 * size, { rise: 22, grow: 3 });
    if (Math.random() < 0.15) this.burst(x, y, 0xff9a3b, 1, 20, 0.25, 1.2, { additive: true, rise: 20 });
  }

  /** Water pushed aside by a wading mech. */
  wade(x: number, y: number, width: number): void {
    this.ring(x, y, 0xd8f3ff, 0.7, width * 0.35);
    this.burst(x, y, 0xe2f6ff, 2, 25, 0.35, 1);
  }

  /** Leaves fluttering down from a canopy at the given height above (x, y). */
  leaves(x: number, y: number, height: number, count: number, spread: number): void {
    for (let i = 0; i < count; i++) {
      const life = 0.6 + Math.random() * 0.8;
      this.particles.push({
        x: x + (Math.random() * 2 - 1) * spread,
        y: y - height * (0.5 + Math.random() * 0.5),
        vx: (Math.random() * 2 - 1) * 20,
        vy: 25 + Math.random() * 30,
        rise: 0,
        life,
        maxLife: life,
        color: Math.random() < 0.5 ? this.leafColors[0] : this.leafColors[1],
        size: 1.2 + Math.random(),
        grow: 1,
        ...PLAIN,
      });
    }
  }

  /** Concrete dust and chips knocked off a building. */
  dust(x: number, y: number, size: number): void {
    this.burst(x, y, 0xb4aea2, 4, 30, 0.7, 1.6 * size, { rise: 6, grow: 2.2, color2: 0x8a857c });
    this.burst(x, y, 0x77726a, 3, 60, 0.5, 0.9, { gravity: 200, lift: 40 });
  }

  /** A building coming down: a wall of dust rolling out from the footprint, chunks flying, smoke rising. */
  collapse(x: number, y: number, hw: number, hd: number, height: number): void {
    const n = Math.round(Math.min(30, (hw + hd) / 6));
    for (let i = 0; i < n; i++) {
      const px = x + (Math.random() * 2 - 1) * hw;
      const py = y + hd - Math.random() * hd * 2;
      this.burst(px, py - Math.random() * height * 0.5, 0xb0a898, 3, 55, 1.6, 4.5, { rise: 10, grow: 3, color2: 0x7e776c, drag: 0.94 });
      this.burst(px, py - height * 0.3, 0x5c5852, 2, 110, 0.9, 1.4, { gravity: 260, lift: 90, drag: 0.98 });
    }
    // Dust rolling outward along the ground at the foot of the walls.
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      this.burst(x + Math.cos(a) * hw, y + Math.sin(a) * hd, 0xc2baa9, 1, 90, 1.8, 5, { angle: a, spread: 0.3, rise: 4, grow: 3.5, drag: 0.92 });
    }
  }

  /** Dust kicked up by a mech's foot coming down (snow powder in the snow, spray off wet ground looks the same). */
  footDust(x: number, y: number, weight: number, env: Environment): void {
    const color = env === 'snow' ? 0xeef3f8 : env === 'desert' ? 0xd2b482 : env === 'city' ? 0xa9a49a : 0x9a8a6a;
    const n = Math.round(3 + weight * 3);
    this.burst(x, y - 1, color, n, 34 * weight, 0.55, 1.4 + weight, { spread: Math.PI, rise: 3, grow: 2.2, drag: 0.88 });
  }

  /** A puff of steam from a vent, drifting up and back (dir = -1 left, 1 right, 0 straight up). */
  steam(x: number, y: number, dir: number, size: number): void {
    const angle = dir === 0 ? -Math.PI / 2 : dir > 0 ? -0.5 : Math.PI + 0.5;
    this.burst(x, y, 0xf0f3f5, 1, 22, 1, 1.4 * size, { angle, spread: 0.35, rise: 18, grow: 2.6, drag: 0.95, color2: 0xc9cfd4 });
  }

  /** A spent shell casing thrown out of a gun, tumbling down to the ground. */
  casing(x: number, y: number, dir: number, size: number): void {
    this.burst(x, y, 0xe0b85a, 1, 70, 0.45, 0.8 * size, { angle: dir > 0 ? -1.1 : Math.PI + 1.1, spread: 0.35, gravity: 420, drag: 0.98, grow: 0, color2: 0x9a7432 });
  }

  /** Wood chips and dust at the base when a tree breaks. */
  splinters(x: number, y: number): void {
    this.burst(x, y - 4, 0xc9a777, 10, 70, 0.5, 1.2);
    this.burst(x, y - 2, 0x8b7355, 8, 40, 0.8, 2.2, { grow: 1.8 });
  }

  update(dt: number, bullets: readonly Bullet[]): void {
    const g = this.graphics;
    const glow = this.glow;
    g.clear();
    glow.clear();
    for (const b of bullets) {
      const h = bulletHeight(b);
      const x = b.x;
      const y = b.y - h;
      switch (b.kind) {
        case 'bullet': {
          const tail = 0.022;
          glow.lineStyle(3, 0xff9a3b, 0.25);
          glow.lineBetween(x - b.vx * tail, y - b.vy * tail, x, y);
          glow.lineStyle(1.2, 0xfff6d0, 0.95);
          glow.lineBetween(x - b.vx * tail * 0.7, y - b.vy * tail * 0.7, x, y);
          break;
        }
        case 'shell': {
          const tail = 0.03;
          glow.lineStyle(5, 0xff8a2a, 0.25);
          glow.lineBetween(x - b.vx * tail, y - b.vy * tail, x, y);
          glow.lineStyle(2.2, 0xffd27a, 0.95);
          glow.lineBetween(x - b.vx * tail * 0.75, y - b.vy * tail * 0.75, x, y);
          glow.fillStyle(0xffb347, 0.35).fillCircle(x, y, 3.2);
          glow.fillStyle(0xffffff, 1).fillCircle(x, y, 1.4);
          break;
        }
        case 'rocket':
        case 'grenade': {
          if (b.kind === 'rocket') {
            const tx = x - b.vx * 0.012;
            const ty = y - b.vy * 0.012;
            this.burst(tx, ty, 0xd8d4ca, 1, 6, 0.9, 1.5, { rise: 5, grow: 2.8, color2: 0x8f8b83 });
            if (Math.random() < 0.5) this.burst(tx, ty, 0xffb347, 1, 20, 0.12, 1.4, { angle: Math.atan2(-b.vy, -b.vx), spread: 0.3, additive: true, grow: 0.3 });
            glow.fillStyle(0xff8a2a, 0.35).fillCircle(tx, ty, 4.5);
            glow.fillStyle(0xfff0b0, 1).fillCircle(tx, ty, 1.8);
          }
          g.fillStyle(0x000000, 0.25).fillEllipse(x, b.y, 4, 2); // shadow on the ground
          g.fillStyle(b.kind === 'rocket' ? 0xd8d8d0 : 0x4a5a32, 1).fillCircle(x, y, b.kind === 'rocket' ? 1.8 : 2.2);
          break;
        }
        case 'rail': {
          // Long bright streak with a white core.
          glow.lineStyle(3, 0x5fe8ff, 0.5);
          glow.lineBetween(x - b.vx * 0.04, y - b.vy * 0.04, x, y);
          glow.lineStyle(1.2, 0xffffff, 1);
          glow.lineBetween(x - b.vx * 0.025, y - b.vy * 0.025, x, y);
          break;
        }
        case 'plasma':
        case 'emp': {
          const plasma = b.kind === 'plasma';
          const pulse = 1 + 0.25 * Math.sin(b.traveled * 0.2);
          g.fillStyle(0x000000, 0.2).fillEllipse(x, b.y, 6, 2.5);
          glow.fillStyle(plasma ? 0x4dff6a : 0x4f7bff, 0.45).fillCircle(x, y, 7.5 * pulse);
          glow.fillStyle(plasma ? 0xcfffc4 : 0xd8e4ff, 1).fillCircle(x, y, 3.4);
          if (Math.random() < 0.6) this.burst(x, y, plasma ? 0x7dff7a : 0x8fb3ff, 1, 20, 0.25, 1.2, { additive: true, grow: 0.2 });
          break;
        }
        case 'mine': {
          const armed = b.fuse <= 0;
          g.fillStyle(0x000000, 0.3).fillEllipse(x, b.y + 0.5, 9, 3.5);
          g.fillStyle(0x3d4232, 1).fillEllipse(x, b.y - 0.5, 8, 3.6);
          g.fillStyle(0x59604a, 1).fillEllipse(x, b.y - 1, 5, 2.2);
          const blink = armed ? (Math.floor(b.life * 3) % 2 === 0 ? 1 : 0.25) : 0.15;
          glow.fillStyle(armed ? 0xff3b30 : 0x7dff7a, blink).fillCircle(x, b.y - 1.4, 0.9);
          break;
        }
        case 'sticky': {
          if (b.stuckTo === null) g.fillStyle(0x000000, 0.25).fillEllipse(x, b.y, 4, 2);
          g.fillStyle(0x2a2a26, 1).fillCircle(x, y, 2.2);
          g.fillStyle(0xe7b52c, 1).fillRect(x - 2.2, y - 0.5, 4.4, 1);
          const fast = b.fuse < 0.8;
          const on = Math.floor(b.fuse * (fast ? 10 : 4)) % 2 === 0;
          glow.fillStyle(0xff3b30, on ? 1 : 0.2).fillCircle(x + 0.6, y - 1.4, on ? 1.4 : 0.8);
          break;
        }
        case 'venom': {
          g.fillStyle(0x000000, 0.22).fillEllipse(x, b.y, 4, 1.8);
          glow.fillStyle(0x9be22e, 0.4).fillCircle(x, y, 3.6);
          g.fillStyle(0xc8f25a, 1).fillCircle(x, y, 1.9);
          if (Math.random() < 0.5) this.burst(x, y, 0x8fd62a, 1, 10, 0.35, 0.9);
          break;
        }
        case 'flame': {
          const t = Math.min(1, b.traveled / 160);
          glow.fillStyle(t < 0.4 ? 0xffe08a : 0xff7a1a, 0.55 * (1 - t * 0.6)).fillCircle(x, y, 2 + t * 6);
          break;
        }
      }
    }
    const frames = dt * 60;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      const k = p.life / p.maxLife;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += (p.vy - p.rise) * dt;
      const drag = Math.pow(p.drag, frames);
      p.vx *= drag;
      p.vy = p.gravity ? p.vy : p.vy * drag;
      const size = p.size * (p.grow + (1 - p.grow) * k);
      const target = p.additive ? glow : g;
      const color = p.color2 >= 0 ? lerpColor(p.color, p.color2, 1 - k) : p.color;
      if (p.ring) {
        const r = size * (1 + (1 - k) * 4);
        target.lineStyle(p.width * (0.4 + k * 0.6), color, k);
        target.strokeEllipse(p.x, p.y, r * 2, r * 2 * p.flat);
      } else if (p.streak) {
        const len = 0.035;
        target.lineStyle(size * 1.2, color, Math.min(1, k * 1.5));
        target.lineBetween(p.x - p.vx * len, p.y - p.vy * len, p.x, p.y);
      } else {
        const alpha = Math.min(1, k * 1.2, p.fadeIn > 0 ? (1 - k) / p.fadeIn : 1);
        if (p.halo) target.fillStyle(color, alpha * 0.3).fillCircle(p.x, p.y, size * 1.8);
        target.fillStyle(color, alpha);
        target.fillCircle(p.x, p.y, size);
      }
    }
  }

  private burst(x: number, y: number, color: number, count: number, speed: number, life: number, size: number, opts: BurstOpts = {}): void {
    const spread = opts.spread ?? Math.PI;
    const jitter = opts.jitter ?? 0;
    for (let i = 0; i < count; i++) {
      const a = (opts.angle ?? 0) + (Math.random() * 2 - 1) * spread;
      const s = speed * (0.4 + Math.random() * 0.6);
      const l = life * (0.7 + Math.random() * 0.6);
      const ja = Math.random() * Math.PI * 2;
      const jr = Math.random() * jitter;
      this.particles.push({
        x: x + Math.cos(ja) * jr,
        y: y + Math.sin(ja) * jr * 0.6,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s * 0.7 - (opts.lift ?? 0) * (0.5 + Math.random() * 0.5),
        rise: opts.rise ?? 0,
        life: l,
        maxLife: l,
        color,
        size: size * (0.75 + Math.random() * 0.5),
        grow: opts.grow ?? 0.5,
        ring: false,
        additive: opts.additive ?? false,
        streak: opts.streak ?? false,
        gravity: opts.gravity ?? 0,
        color2: opts.color2 ?? -1,
        halo: opts.halo ?? false,
        drag: opts.drag ?? 0.9,
        width: 1.2,
        flat: 0.5,
        fadeIn: opts.fadeIn ?? 0,
      });
    }
  }

  private ring(x: number, y: number, color: number, life = 0.5, size = 2, width = 1.2, flat = 0.5): void {
    this.particles.push({ x, y, vx: 0, vy: 0, rise: 0, life, maxLife: life, color, size, grow: 1, ...PLAIN, ring: true, width, flat });
  }
}

const PLAIN = { ring: false, additive: false, streak: false, gravity: 0, color2: -1, halo: false, drag: 0.9, width: 1.2, flat: 0.5, fadeIn: 0 };
