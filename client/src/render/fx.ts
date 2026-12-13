import Phaser from 'phaser';
import type { Bullet, GameEvent } from '@mech/shared';
import { DEPTH_OVERLAY, GUN_HEIGHT } from './view.ts';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: number;
  size: number;
  ring: boolean;
}

/** Lightweight effects: bullet tracers, muzzle flashes, impact puffs, splashes. */
export class Fx {
  readonly graphics: Phaser.GameObjects.Graphics;
  private particles: Particle[] = [];

  constructor(scene: Phaser.Scene) {
    this.graphics = scene.add.graphics().setDepth(DEPTH_OVERLAY);
  }

  /** Bullets fly at gun height, so their effects are drawn raised above the ground position. */
  handle(event: GameEvent): void {
    const up = GUN_HEIGHT;
    switch (event.type) {
      case 'shot':
        this.burst(event.x, event.y - up, 0xfff1a8, 3, 40, 0.06, 1.6, event.angle, 0.6);
        break;
      case 'impact':
        if (event.surface === 'water') {
          this.ring(event.x, event.y, 0xbfe8ff);
          this.burst(event.x, event.y, 0xd8f3ff, 4, 30, 0.3, 1);
        } else if (event.surface === 'tree') {
          this.burst(event.x, event.y - up, 0x8b6b3e, 5, 45, 0.35, 1.1);
          this.burst(event.x, event.y - up - 14, 0x6aa84f, 3, 25, 0.5, 1.2);
        } else if (event.surface === 'rock' || event.surface === 'edge') {
          this.burst(event.x, event.y - up, 0xffe08a, 4, 80, 0.15, 0.8);
          this.burst(event.x, event.y - up, 0xa9a79f, 4, 35, 0.35, 1.2);
        } else {
          this.burst(event.x, event.y, 0x7d6a4a, 4, 30, 0.3, 1);
        }
        break;
      case 'hit':
        this.burst(event.x, event.y - up, 0xffffff, 3, 60, 0.12, 1);
        this.burst(event.x, event.y - up, 0xd9534f, 5, 45, 0.3, 1.2);
        break;
      case 'destroyed':
        this.ring(event.x, event.y, 0xffc46b, 1.0);
        this.burst(event.x, event.y - up, 0xd9a066, 14, 70, 0.6, 1.8);
        break;
      case 'respawn':
      case 'propHit':
      case 'propDestroyed':
        break; // handled by the scene, which knows the tree's size
    }
  }

  update(dt: number, bullets: readonly Bullet[]): void {
    const g = this.graphics;
    g.clear();
    // tracers
    for (const b of bullets) {
      const tail = 0.018;
      g.lineStyle(1.4, 0xfff3b0, 0.9);
      g.lineBetween(b.x - b.vx * tail, b.y - b.vy * tail - GUN_HEIGHT, b.x, b.y - GUN_HEIGHT);
    }
    // particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      const k = p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.9;
      p.vy *= 0.9;
      if (p.ring) {
        g.lineStyle(1, p.color, k);
        g.strokeCircle(p.x, p.y, p.size * (1 + (1 - k) * 4));
      } else {
        g.fillStyle(p.color, k);
        g.fillCircle(p.x, p.y, p.size * (0.5 + k * 0.5));
      }
    }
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
        life,
        maxLife: life,
        color: Math.random() < 0.5 ? 0x4f8a35 : 0x77a84a,
        size: 1.2 + Math.random(),
        ring: false,
      });
    }
  }

  /** Wood chips and dust at the base when a tree breaks. */
  splinters(x: number, y: number): void {
    this.burst(x, y - 4, 0xc9a777, 10, 70, 0.5, 1.2);
    this.burst(x, y - 2, 0x8b7355, 8, 40, 0.8, 2.2);
  }

  private burst(
    x: number,
    y: number,
    color: number,
    count: number,
    speed: number,
    life: number,
    size: number,
    angle?: number,
    spread = Math.PI,
  ): void {
    for (let i = 0; i < count; i++) {
      const a = (angle ?? 0) + (Math.random() * 2 - 1) * spread;
      const s = speed * (0.4 + Math.random() * 0.6);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, maxLife: life, color, size, ring: false });
    }
  }

  private ring(x: number, y: number, color: number, life = 0.5): void {
    this.particles.push({ x, y, vx: 0, vy: 0, life, maxLife: life, color, size: 2, ring: true });
  }
}
