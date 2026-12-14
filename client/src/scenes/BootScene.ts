import Phaser from 'phaser';
import { MECH_ORDER, VARIANTS_PER_PROP } from '@mech/shared';
import { WALK_FRAMES, paintMechArm, paintMechBody, paintScorch, paintShadow } from '../render/mechArt.ts';
import {
  type SpriteArt,
  TEAM_COLORS,
  paintBush,
  paintFern,
  paintFlowers,
  paintGun,
  paintPilot,
  paintReeds,
  paintRock,
  paintStump,
  paintTarget,
  paintTree,
} from '../render/sprites.ts';

/** Where each sprite's ground contact point is, by texture key. */
export const SPRITE_ORIGINS = new Map<string, { x: number; y: number }>();

/** Creates all placeholder textures once, then starts the game. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('boot');
  }

  create(): void {
    const add = (key: string, art: SpriteArt) => {
      this.textures.addCanvas(key, art.canvas);
      SPRITE_ORIGINS.set(key, { x: art.originX, y: art.originY });
    };
    for (let v = 0; v < VARIANTS_PER_PROP; v++) {
      add(`tree${v}`, paintTree(v));
      add(`rock${v}`, paintRock(v));
      add(`bush${v}`, paintBush(v));
      add(`reeds${v}`, paintReeds(v));
      add(`fern${v}`, paintFern(v));
      add(`flowers${v}`, paintFlowers(v));
    }
    TEAM_COLORS.forEach((color, slot) => {
      add(`pilot${slot}_0`, paintPilot(color, 0));
      add(`pilot${slot}_1`, paintPilot(color, 1));
    });
    add('gun', paintGun());
    add('target', paintTarget());
    add('stump', paintStump());
    add('shadow', paintShadow());
    add('scorch', paintScorch());
    TEAM_COLORS.forEach((color, slot) => {
      for (const classId of MECH_ORDER) {
        for (let f = 0; f < WALK_FRAMES; f++) add(`mech_${classId}_${slot}_${f}`, paintMechBody(classId, color, f));
        add(`mech_${classId}_${slot}_open`, paintMechBody(classId, color, 0, true));
        add(`arm_${classId}_${slot}`, paintMechArm(classId, color));
      }
    });
    this.scene.start('game');
  }
}
