import Phaser from 'phaser';
import type { PlayerInput } from '@mech/shared';
import { AIM_HEIGHT } from '../render/view.ts';
import { AIM_REACH_SCALE, prefs } from '../prefs.ts';
import { PAD, gamepad } from './gamepad.ts';

/**
 * All controls go through this action map: keyboard + mouse and a game controller, both at once.
 * Whichever was used last aims (the mouse cursor, or the right stick).
 */
export interface FrameActions {
  input: PlayerInput;
  zoom: number; // -1 zoom out, +1 zoom in, 0 none
  newMap: boolean;
  /** New map in the next environment (jungle → desert → swamp → snow). */
  nextEnvironment: boolean;
  toggleHelp: boolean;
  toggleBots: boolean;
  /** A number key 1..8 pressed this frame (0 = none): builds, perks, or (1-3 in practice) the bots' difficulty. */
  number: number;
  /** Scoreboard shown while held. */
  scoreboard: boolean;
  /** Esc / P: pause menu. */
  pause: boolean;
  /** Q: end the match (from the pause menu). */
  endMatch: boolean;
  /** L: back to the lobby (from the pause menu or results). */
  lobby: boolean;
  /** Enter: play again (on the results screen). */
  confirm: boolean;
  /** O (or B on a controller) in the pause menu: the settings screen. */
  settings: boolean;
  /** Aiming with a controller (draw our own crosshair, hide the mouse cursor). */
  usingPad: boolean;
  /** Controller D-pad ↑ ↓ in the build/perk menu (-1 / +1), and Y to pick. */
  menuMove: number;
  menuPick: boolean;
}

/** What's on screen, so controller buttons can mean menu choices instead of game actions. */
export type MenuContext = 'none' | 'pause' | 'results';

export class KeyboardMouseInput {
  private readonly keys: Record<string, Phaser.Input.Keyboard.Key>;
  private wheel = 0;
  /** When R or Home was last pressed (ms), to detect a double-tap. */
  private lastHomeTap = -Infinity;
  /** Same for the controller's LB. */
  private lastPadHomeTap = -Infinity;
  /** Aiming with the controller (until the mouse moves or clicks). */
  private padAim = false;
  private lastPointer = { x: -1, y: -1 };
  /** Controller aim: direction and how far out (kept when the stick is let go). */
  private padAngle: number | null = null;
  private padDistance = 220;
  /** A double-tap happened since the last read. */
  private homeTapped = false;

  constructor(private readonly scene: Phaser.Scene) {
    const kb = scene.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,UP,LEFT,DOWN,RIGHT,N,M,H,B,R,HOME,SPACE,E,TAB,ONE,TWO,THREE,FOUR,FIVE,SIX,SEVEN,EIGHT,ESC,P,Q,L,ENTER,G,O') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.addCapture('TAB,SPACE');
    // Double-tap R (or Home) within half a second: jump back to your hangar. Timed from the
    // key events themselves, so a slow frame between the taps doesn't matter.
    const tap = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const now = performance.now();
      if (now - this.lastHomeTap < 500) {
        this.homeTapped = true;
        this.lastHomeTap = -Infinity;
      } else this.lastHomeTap = now;
    };
    kb.on('keydown-R', tap);
    kb.on('keydown-HOME', tap);
    scene.events.once('shutdown', () => {
      kb.off('keydown-R', tap);
      kb.off('keydown-HOME', tap);
    });
    scene.input.mouse?.disableContextMenu();
    scene.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      this.wheel += dy > 0 ? -1 : 1;
    });
  }

  /**
   * (groundX, groundY): where the player stands on the ground. The cursor is treated as pointing
   * at something standing at about chest height, so shots pass right through what's under the cursor.
   */
  read(groundX: number, groundY: number, menu: MenuContext = 'none'): FrameActions {
    const k = this.keys;
    const pad = gamepad.read(this.scene.game.loop.frame);
    // In a menu, controller buttons answer the menu instead of playing.
    const play = menu === 'none';
    const pressed = (b: number) => pad.pressed(b);
    const keyMoveX = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
    const keyMoveY = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
    const moveX = Math.max(-1, Math.min(1, keyMoveX + pad.moveX));
    const moveY = Math.max(-1, Math.min(1, keyMoveY + pad.moveY));
    const pointer = this.scene.input.activePointer;

    // Who aims: the controller once it's touched, the mouse again once it moves or clicks.
    if (pad.active) this.padAim = true;
    if (pointer.x !== this.lastPointer.x || pointer.y !== this.lastPointer.y || pointer.leftButtonDown() || pointer.rightButtonDown()) {
      if (this.lastPointer.x >= 0) this.padAim = false;
      this.lastPointer = { x: pointer.x, y: pointer.y };
    }
    let aimAngle: number;
    let aimDistance: number;
    if (this.padAim) {
      if (pad.aimX !== 0 || pad.aimY !== 0) {
        this.padAngle = Math.atan2(pad.aimY, pad.aimX);
        // Light push: close in; full push: near the edge of the view (whatever the zoom).
        const view = this.scene.cameras.main.worldView;
        const reach = Math.min(view.width, view.height) / 2;
        this.padDistance = reach * (0.3 + (AIM_REACH_SCALE[prefs.aimReach] - 0.3) * Math.min(1, Math.hypot(pad.aimX, pad.aimY)));
      } else if (this.padAngle === null && (moveX !== 0 || moveY !== 0)) this.padAngle = Math.atan2(moveY, moveX);
      aimAngle = this.padAngle ?? 0;
      aimDistance = this.padDistance;
    } else {
      const world = this.scene.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const aimX = world.x;
      const aimY = world.y + AIM_HEIGHT;
      aimAngle = Math.atan2(aimY - groundY, aimX - groundX);
      aimDistance = Math.hypot(aimX - groundX, aimY - groundY);
    }

    // LB twice quickly: back to your hangar (like R R).
    if (play && pressed(PAD.LB)) {
      const now = performance.now();
      if (now - this.lastPadHomeTap < 500) {
        this.homeTapped = true;
        this.lastPadHomeTap = -Infinity;
      } else this.lastPadHomeTap = now;
    }
    const home = this.homeTapped;
    this.homeTapped = false;
    const zoom = Math.sign(this.wheel) || (pressed(PAD.Right) ? 1 : pressed(PAD.Left) ? -1 : 0);
    this.wheel = 0;
    return {
      input: {
        moveX,
        moveY,
        aimAngle,
        aimDistance,
        fire: pointer.leftButtonDown() || (play && pad.down(PAD.RT)),
        fire2: pointer.rightButtonDown() || (play && pad.down(PAD.LT)),
        jet: k.SPACE.isDown || (play && pad.down(PAD.A)),
        interact: Phaser.Input.Keyboard.JustDown(k.E) || (play && pressed(PAD.X)),
        home,
        throw: Phaser.Input.Keyboard.JustDown(k.G) || (play && pressed(PAD.B)),
        perk: 0,
        build: 0,
      },
      zoom,
      newMap: Phaser.Input.Keyboard.JustDown(k.N),
      nextEnvironment: Phaser.Input.Keyboard.JustDown(k.M),
      toggleHelp: Phaser.Input.Keyboard.JustDown(k.H),
      toggleBots: Phaser.Input.Keyboard.JustDown(k.B),
      number: 1 + ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT'].findIndex((name) => Phaser.Input.Keyboard.JustDown(k[name])),
      scoreboard: k.TAB.isDown || pad.down(PAD.View),
      // Pause menu: Menu or A resumes, Y ends the match, X leaves. Results: A plays on, X leaves.
      pause: Phaser.Input.Keyboard.JustDown(k.ESC) || Phaser.Input.Keyboard.JustDown(k.P) || pressed(PAD.Menu) || (menu === 'pause' && pressed(PAD.A)),
      endMatch: Phaser.Input.Keyboard.JustDown(k.Q) || (menu === 'pause' && pressed(PAD.Y)),
      lobby: Phaser.Input.Keyboard.JustDown(k.L) || (menu !== 'none' && pressed(PAD.X)),
      confirm: Phaser.Input.Keyboard.JustDown(k.ENTER) || (menu === 'results' && pressed(PAD.A)),
      settings: Phaser.Input.Keyboard.JustDown(k.O) && menu === 'pause' ? true : menu === 'pause' && pressed(PAD.B),
      usingPad: this.padAim,
      menuMove: play ? (pressed(PAD.Down) ? 1 : pressed(PAD.Up) ? -1 : 0) : 0,
      menuPick: play && pressed(PAD.Y),
    };
  }
}
