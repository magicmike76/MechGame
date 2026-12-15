import type { Bullet } from './types.ts';

/** The cursor is assumed to point at something about this high (chest height of a pilot). */
export const AIM_HEIGHT = 12;

/**
 * How high above the ground a projectile is drawn. It leaves the barrel and drops toward the
 * aim point (the body under the cursor, or chest height over open ground), so shots visibly go
 * where the cursor is. Rockets and grenades come down to the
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
  if (b.homing) return Math.max(b.endHeight, b.startHeight * (1 - t * 0.5));
  if (b.kind === 'grenade') return b.startHeight * (1 - t) + 4 * 40 * t * (1 - t);
  // Scorpion venom: a short, low lob.
  if (b.kind === 'venom') return b.startHeight * (1 - t) + 4 * 10 * t * (1 - t) + 4 * t;
  if (b.kind === 'rocket') return b.startHeight * (1 - t) + Math.max(3, b.endHeight - AIM_HEIGHT) * t;
  return b.startHeight + (b.endHeight - b.startHeight) * t;
}
