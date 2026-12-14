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
    this.leafColors = env === 'desert' ? [0x6d8f4a, 0xa89a62] : env === 'swamp' ? [0x3f5a2a, 0x8a9474] : [0x4f8a35, 0x77a84a];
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
        this.burst(event.x, y, 0xfff1a8, big ? 6 : 3, big ? 60 : 40, 0.07, big ? 2.6 : 1.6, { angle: event.angle, spread: 0.6, additive: true });
        if (big) this.burst(event.x, y, 0x9a9a92, 5, 25, 0.6, 2.5, { rise: 12, grow: 2.2 });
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
          this.burst(event.x, y, 0xffe08a, 5, 90, 0.14, 0.9, { additive: true });
          this.burst(event.x, y, 0xa9a79f, 3, 35, 0.35, 1.2);
        } else {
          this.burst(event.x, event.y, 0x7d6a4a, 4, 30, 0.3, 1);
        }
        break;
      }
      case 'hit':
        this.burst(event.x, event.y - 8, 0xffffff, 2, 50, 0.1, 1, { additive: true });
        break;
      case 'destroyed':
        this.ring(event.x, event.y, 0xffc46b, 0.8);
        this.burst(event.x, event.y - 10, 0xd9a066, 14, 70, 0.6, 1.8);
        break;
      case 'explosion':
        this.explosion(event.x, event.y, event.radius);
        break;
      default:
        break; // tree/mech events are handled by the scene
    }
  }

  explosion(x: number, y: number, radius: number): void {
    const s = radius / 30;
    this.ring(x, y, 0xffd28a, 0.45, radius * 0.25);
    this.burst(x, y - 6 * s, 0xfff3c0, Math.round(10 * s) + 4, 120 * s, 0.18, 4 * s, { additive: true, grow: 1.6 });
    this.burst(x, y - 8 * s, 0xff8a2a, Math.round(16 * s) + 6, 90 * s, 0.45, 3.5 * s, { additive: true, rise: 20, grow: 1.4 });
    this.burst(x, y - 10 * s, 0x5a5650, Math.round(12 * s) + 4, 40 * s, 1.4, 4 * s, { rise: 18, grow: 2.8 });
    this.burst(x, y, 0x3b2f22, Math.round(8 * s) + 3, 110 * s, 0.6, 1.4 * s, { rise: -30 });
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
        ring: false,
        additive: false,
      });
    }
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
          const tail = 0.02;
          glow.lineStyle(1.4, 0xfff3b0, 0.9);
          glow.lineBetween(x - b.vx * tail, y - b.vy * tail, x, y);
          break;
        }
        case 'shell': {
          const tail = 0.025;
          glow.lineStyle(2.4, 0xffc46b, 0.95);
          glow.lineBetween(x - b.vx * tail, y - b.vy * tail, x, y);
          glow.fillStyle(0xffffff, 1).fillCircle(x, y, 1.3);
          break;
        }
        case 'rocket':
        case 'grenade': {
          if (b.kind === 'rocket') {
            if (Math.random() < 0.8) this.burst(x, y, 0xb9b6ad, 1, 6, 0.6, 1.6, { rise: 6, grow: 2.4 });
            glow.fillStyle(0xffb347, 0.9).fillCircle(x - b.vx * 0.012, y - b.vy * 0.012, 2.2);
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
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      const k = p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += (p.vy - p.rise) * dt;
      p.vx *= 0.9;
      p.vy *= 0.9;
      const size = p.size * (p.grow + (1 - p.grow) * k);
      const target = p.additive ? glow : g;
      if (p.ring) {
        target.lineStyle(1.2, p.color, k);
        target.strokeEllipse(p.x, p.y, size * (1 + (1 - k) * 4) * 2, size * (1 + (1 - k) * 4));
      } else {
        target.fillStyle(p.color, Math.min(1, k * 1.2));
        target.fillCircle(p.x, p.y, size);
      }
    }
  }

  private burst(
    x: number,
    y: number,
    color: number,
    count: number,
    speed: number,
    life: number,
    size: number,
    opts: { angle?: number; spread?: number; rise?: number; grow?: number; additive?: boolean } = {},
  ): void {
    const spread = opts.spread ?? Math.PI;
    for (let i = 0; i < count; i++) {
      const a = (opts.angle ?? 0) + (Math.random() * 2 - 1) * spread;
      const s = speed * (0.4 + Math.random() * 0.6);
      const l = life * (0.7 + Math.random() * 0.6);
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s * 0.7,
        rise: opts.rise ?? 0,
        life: l,
        maxLife: l,
        color,
        size,
        grow: opts.grow ?? 0.5,
        ring: false,
        additive: opts.additive ?? false,
      });
    }
  }

  private ring(x: number, y: number, color: number, life = 0.5, size = 2): void {
    this.particles.push({ x, y, vx: 0, vy: 0, rise: 0, life, maxLife: life, color, size, grow: 1, ring: true, additive: false });
  }
}
