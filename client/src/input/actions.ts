import Phaser from 'phaser';
import type { PlayerInput } from '@mech/shared';
import { AIM_HEIGHT } from '../render/view.ts';

/**
 * All controls go through this action map. Keyboard + mouse is the first input source.
 * A gamepad source can be added later that fills in the same actions.
 */
export interface FrameActions {
  input: PlayerInput;
  zoom: number; // -1 zoom out, +1 zoom in, 0 none
  newMap: boolean;
  /** New map in the next environment (jungle → desert → swamp). */
  nextEnvironment: boolean;
  toggleHelp: boolean;
  toggleBots: boolean;
  /** Scoreboard shown while held. */
  scoreboard: boolean;
}

export class KeyboardMouseInput {
  private readonly keys: Record<string, Phaser.Input.Keyboard.Key>;
  private wheel = 0;

  constructor(private readonly scene: Phaser.Scene) {
    const kb = scene.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,UP,LEFT,DOWN,RIGHT,N,M,H,B,R,HOME,SPACE,E,TAB') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.addCapture('TAB,SPACE');
    scene.input.mouse?.disableContextMenu();
    scene.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      this.wheel += dy > 0 ? -1 : 1;
    });
  }

  /**
   * (groundX, groundY): where the player stands on the ground. The cursor is treated as pointing
   * at something standing at about chest height, so shots pass right through what's under the cursor.
   */
  read(groundX: number, groundY: number): FrameActions {
    const k = this.keys;
    const moveX = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
    const moveY = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
    const pointer = this.scene.input.activePointer;
    const world = this.scene.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const aimX = world.x;
    const aimY = world.y + AIM_HEIGHT;
    const zoom = Math.sign(this.wheel);
    this.wheel = 0;
    return {
      input: {
        moveX,
        moveY,
        aimAngle: Math.atan2(aimY - groundY, aimX - groundX),
        aimDistance: Math.hypot(aimX - groundX, aimY - groundY),
        fire: pointer.leftButtonDown(),
        fire2: pointer.rightButtonDown(),
        jet: k.SPACE.isDown,
        interact: Phaser.Input.Keyboard.JustDown(k.E),
        home: Phaser.Input.Keyboard.JustDown(k.HOME) || Phaser.Input.Keyboard.JustDown(k.R),
      },
      zoom,
      newMap: Phaser.Input.Keyboard.JustDown(k.N),
      nextEnvironment: Phaser.Input.Keyboard.JustDown(k.M),
      toggleHelp: Phaser.Input.Keyboard.JustDown(k.H),
      toggleBots: Phaser.Input.Keyboard.JustDown(k.B),
      scoreboard: k.TAB.isDown,
    };
  }
}
