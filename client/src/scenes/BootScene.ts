import Phaser from 'phaser';
import { TEAM_COLORS, paintPilot, paintTarget, paintTileset } from '../render/paint.ts';

/** Creates all placeholder textures once, then starts the game. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('boot');
  }

  create(): void {
    this.textures.addCanvas('tiles', paintTileset());
    TEAM_COLORS.forEach((color, slot) => this.textures.addCanvas(`pilot${slot}`, paintPilot(color)));
    this.textures.addCanvas('target', paintTarget());
    this.scene.start('game');
  }
}
