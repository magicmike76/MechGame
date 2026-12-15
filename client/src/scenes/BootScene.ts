import Phaser from 'phaser';
import { biomeTextures } from '../render/biomeArt.ts';
import { cityTextures } from '../render/cityArt.ts';
import { PILOT_FRAMES, PILOT_VIEWS, paintPilotArt } from '../render/pilotArt.ts';
import { pickupTextures } from '../render/pickupArt.ts';
import { FLAG_FRAMES, paintFlag } from '../render/flagArt.ts';
import { creatureTextures } from '../render/creatureArt.ts';
import { structureTextures } from '../render/structureArt.ts';
import { MECH_ORDER, VARIANTS_PER_PROP } from '@mech/shared';
import { MECH_VIEWS, WALK_FRAMES, paintHealthPod, paintMechArm, paintMechBody, paintScorch, paintShadow } from '../render/mechArt.ts';
import {
  type SpriteArt,
  TEAM_COLORS,
  paintBush,
  paintFern,
  paintFlowers,
  paintGun,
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
    for (const [key, art] of biomeTextures(VARIANTS_PER_PROP)) add(key, art);
    for (const [key, art] of cityTextures(VARIANTS_PER_PROP)) add(key, art);
    TEAM_COLORS.forEach((color, slot) => {
      for (const view of PILOT_VIEWS) for (let f = 0; f < PILOT_FRAMES; f++) add(`pilot${slot}_${view}_${f}`, paintPilotArt(color, view, f));
    });
    add('gun', paintGun());
    add('target', paintTarget());
    add('stump', paintStump());
    add('shadow', paintShadow());
    add('scorch', paintScorch());
    // Mechs: three views x (4 walk frames + canopy open), each with a team-colour trim layer.
    for (const classId of MECH_ORDER) {
      for (const view of MECH_VIEWS) {
        for (const trim of [false, true]) {
          const suffix = trim ? '_trim' : '';
          for (let f = 0; f < WALK_FRAMES; f++) add(`mech_${classId}_${view}_${f}${suffix}`, paintMechBody(classId, view, f, false, trim));
          if (view !== 'back') add(`mech_${classId}_${view}_open${suffix}`, paintMechBody(classId, view, 0, true, trim));
        }
      }
      add(`arm_${classId}`, paintMechArm(classId, false));
      add(`arm_${classId}_trim`, paintMechArm(classId, true));
    }
    for (const [key, art] of pickupTextures()) add(key, art);
    for (const [key, art] of creatureTextures()) add(key, art);
    for (const [key, art] of structureTextures()) add(key, art);
    TEAM_COLORS.forEach((color, team) => {
      for (let f = 0; f < FLAG_FRAMES; f++) add(`flag${team}_${f}`, paintFlag(color, f));
    });
    add('pod_half', paintHealthPod(false));
    add('pod_full', paintHealthPod(true));
    const params = new URLSearchParams(location.search);
    // ?room=CODE: an invite link (or a reload while in a room) goes to online play.
    this.scene.start(params.get('room') ? 'online' : params.get('play') === '1' ? 'game' : 'lobby');
  }
}
