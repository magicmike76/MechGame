import type { Bullet } from '@mech/shared';

/**
 * Three-quarter view: the ground is seen from above, while standing things (pilots, trees,
 * rocks, mechs) are drawn upright, so you see their sides and height. Things lower on the
 * screen are drawn in front of things higher up.
 */

/** Height of the pilot's gun above the ground (px). */
export const GUN_HEIGHT = 15;

/** The cursor is assumed to point at something about this high (chest height of a pilot). */
export const AIM_HEIGHT = 12;

/** Draw order for something standing at ground position y. */
export const depthFor = (y: number) => y;

/** Draw order for things that are always on top (effects, health bars). */
export const DEPTH_OVERLAY = 1_000_000;
export const DEPTH_GROUND = -100;
export const DEPTH_WATER_FX = -90;
export const DEPTH_GROUND_MARKINGS = -50;
export const DEPTH_SCORCH = -45;
export const DEPTH_SHADOWS = -40;

/**
 * How high above the ground a projectile is drawn. It leaves the barrel and drops toward the
 * aim point, so shots visibly go where the cursor is. Rockets and grenades come down to the
 * ground there (grenades in an arc).
 */
export function bulletHeight(b: Bullet): number {
  const t = Math.min(1, b.traveled / b.aimDistance);
  if (b.kind === 'mine') return 1;
  if (b.kind === 'sticky') {
    if (b.stuckTo !== null) return 20;
    if (b.life <= 0) return 2;
    return b.startHeight * (1 - t) + 2 + 4 * 22 * t * (1 - t);
  }
  // Homing missiles fly level, sinking only a little.
  if (b.homing) return Math.max(AIM_HEIGHT, b.startHeight * (1 - t * 0.5));
  if (b.kind === 'grenade') return b.startHeight * (1 - t) + 4 * 40 * t * (1 - t);
  // Scorpion venom: a short, low lob.
  if (b.kind === 'venom') return b.startHeight * (1 - t) + 4 * 10 * t * (1 - t) + 4 * t;
  if (b.kind === 'rocket') return b.startHeight * (1 - t) + 3 * t;
  return b.startHeight + (AIM_HEIGHT - b.startHeight) * t;
}
