/**
 * Game controllers (Xbox-style and others the browser knows), read with the standard Gamepad API
 * button layout: no setup needed. Polled once a frame; works in every scene.
 *
 *   Left stick  move              Right stick  aim
 *   RT          fire              LT           secondary weapon
 *   A           jetpack/thrusters X            climb in/out of a mech
 *   B           throw sticky bomb LB twice     back to your hangar
 *   D-pad ↑ ↓   choose in the build/perk menu, Y picks it
 *   D-pad ← →   zoom              View (hold)  scoreboard
 *   Menu        pause menu
 */

import { prefs } from '../prefs.ts';

/** Standard mapping button numbers. */
export const PAD = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  View: 8,
  Menu: 9,
  L3: 10,
  R3: 11,
  Up: 12,
  Down: 13,
  Left: 14,
  Right: 15,
} as const;

const DEADZONE = 0.22;
const TRIGGER = 0.35;

export interface PadState {
  connected: boolean;
  /** Left stick (movement), with the dead zone taken out: length 0..1. */
  moveX: number;
  moveY: number;
  /** Right stick (aim): length 0..1 (0 = centred). */
  aimX: number;
  aimY: number;
  /** Held now, and pressed this frame. */
  down: (button: number) => boolean;
  pressed: (button: number) => boolean;
  /** Anything touched this frame (to switch the aim to the controller). */
  active: boolean;
}

/** Takes out the dead zone and rescales, so a light touch does nothing and a full push is 1. */
function stick(x: number, y: number): [number, number] {
  const len = Math.hypot(x, y);
  if (len < DEADZONE) return [0, 0];
  const scaled = Math.min(1, (len - DEADZONE) / (0.92 - DEADZONE));
  return [(x / len) * scaled, (y / len) * scaled];
}

export class GamepadReader {
  private prev: boolean[] = [];
  private now: boolean[] = [];
  private lastFrame = -1;
  private state: PadState = { connected: false, moveX: 0, moveY: 0, aimX: 0, aimY: 0, down: () => false, pressed: () => false, active: false };

  /** The first controller plugged in (or null). */
  private pad(): Gamepad | null {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  /** Reads the controller; call once a frame (further calls in the same frame return the same). */
  read(frame: number): PadState {
    if (frame === this.lastFrame) return this.state;
    this.lastFrame = frame;
    const pad = this.pad();
    this.prev = this.now;
    if (!pad) {
      this.now = [];
      this.state = { ...this.state, connected: false, moveX: 0, moveY: 0, aimX: 0, aimY: 0, down: () => false, pressed: () => false, active: false };
      return this.state;
    }
    const now = pad.buttons.map((b, i) => (i === PAD.LT || i === PAD.RT ? b.value > TRIGGER : b.pressed));
    this.now = now;
    const prev = this.prev;
    const [moveX, moveY] = stick(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
    const [aimX, aimY] = stick(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
    this.state = {
      connected: true,
      moveX,
      moveY,
      aimX,
      aimY,
      down: (b) => now[b] === true,
      pressed: (b) => now[b] === true && prev[b] !== true,
      active: now.some(Boolean) || moveX !== 0 || moveY !== 0 || aimX !== 0 || aimY !== 0,
    };
    return this.state;
  }

  /** A controller is plugged in (and has been touched: browsers only report one after a button press). */
  get connected(): boolean {
    return this.state.connected;
  }

  /** A short rumble (if the controller and browser support it). */
  rumble(strength: number, ms: number): void {
    if (!prefs.rumble) return;
    const pad = this.pad();
    const actuator = (pad as (Gamepad & { vibrationActuator?: { playEffect?: (type: string, params: object) => Promise<unknown> } }) | null)?.vibrationActuator;
    if (!actuator?.playEffect) return;
    const s = Math.max(0, Math.min(1, strength));
    actuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: s, weakMagnitude: s * 0.6 }).catch(() => undefined);
  }
}

/** The one reader shared by all scenes (so presses aren't seen twice). */
export const gamepad = new GamepadReader();
