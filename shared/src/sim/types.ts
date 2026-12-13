/** What a player wants to do this tick. Produced by keyboard/mouse (or gamepad, or AI). */
export interface PlayerInput {
  /** Movement direction, each axis -1..1. */
  moveX: number;
  moveY: number;
  /** Facing / aim direction in radians (0 = right, clockwise in screen space). */
  aimAngle: number;
  fire: boolean;
}

export const NO_INPUT: PlayerInput = { moveX: 0, moveY: 0, aimAngle: 0, fire: false };

export interface Pilot {
  id: number;
  slot: number;
  name: string;
  x: number;
  y: number;
  angle: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  fireCooldown: number;
  /** True while the pilot is moving (used for the walk animation). */
  moving: boolean;
}

export interface Bullet {
  id: number;
  ownerId: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  damage: number;
}

/** Practice dummy near the hangar so shooting can be tried before there are enemies. */
export interface TrainingTarget {
  id: number;
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
}

export type GameEvent =
  | { type: 'shot'; ownerId: number; x: number; y: number; angle: number }
  | { type: 'impact'; x: number; y: number; surface: 'tree' | 'rock' | 'edge' | 'water' | 'ground' }
  | { type: 'hit'; targetId: number; x: number; y: number; damage: number }
  | { type: 'destroyed'; targetId: number; x: number; y: number }
  | { type: 'respawn'; targetId: number }
  | { type: 'propHit'; propId: number; x: number; y: number }
  /** A tree was shot down. angle = direction it falls (away from the shot). */
  | { type: 'propDestroyed'; propId: number; x: number; y: number; angle: number };
