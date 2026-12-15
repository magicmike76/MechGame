import Phaser from 'phaser';
import { biomeTextures } from '../render/biomeArt.ts';
import { cityTextures } from '../render/cityArt.ts';
import { PILOT_FRAMES, PILOT_VIEWS, paintPilotArt } from '../render/pilotArt.ts';
import { pickupTextures } from '../render/pickupArt.ts';
import { FLAG_FRAMES, paintFlag } from '../render/flagArt.ts';
import { creatureTextures } from '../render/creatureArt.ts';
import { structureTextures } from '../render/structureArt.ts';
import { MECH_ORDER, type MechClassId, VARIANTS_PER_PROP } from '@mech/shared';
import { MECH_VIEWS, WALK_FRAMES, WEAR_LEVELS, wearSuffix, paintHealthPod, paintMechArm, paintMechBody, paintScorch, paintShadow } from '../render/mechArt.ts';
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

/** Every texture of one mech at one wear level, as [key, art] pairs, painted only as they're asked for. */
function* mechTextures(classId: MechClassId, wear: number): Generator<[string, SpriteArt]> {
  const style = { detail: true, wear };
  const w = wearSuffix(wear);
  for (const view of MECH_VIEWS) {
    for (const trim of [false, true]) {
      const suffix = trim ? '_trim' : '';
      for (let f = 0; f < WALK_FRAMES; f++) yield [`mech_${classId}_${view}_${f}${w}${suffix}`, paintMechBody(classId, view, f, false, trim, style)];
      if (view !== 'back') yield [`mech_${classId}_${view}_open${w}${suffix}`, paintMechBody(classId, view, 0, true, trim, style)];
    }
  }
  yield [`arm_${classId}${w}`, paintMechArm(classId, false, style)];
  yield [`arm_${classId}${w}_trim`, paintMechArm(classId, true, style)];
}

/** True once a mech's textures for a wear level are all painted. */
export const wearReady = new Set<string>();

/** Creates all placeholder textures once, then starts the game. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('boot');
  }

  /**
   * Paints the worn and battered mech textures a few at a time (a few milliseconds per frame), so
   * the game starts quickly. Until a set is finished, a damaged mech shows its fresh look.
   */
  private paintWearInBackground(add: (key: string, art: SpriteArt) => void): void {
    const jobs: [string, Generator<[string, SpriteArt]>][] = [];
    for (let wear = 1; wear < WEAR_LEVELS; wear++) for (const classId of MECH_ORDER) jobs.push([`${classId}${wearSuffix(wear)}`, mechTextures(classId, wear)]);
    const slice = () => {
      const until = performance.now() + 6;
      while (jobs.length && performance.now() < until) {
        const [name, gen] = jobs[0];
        const next = gen.next();
        if (next.done) {
          wearReady.add(name);
          jobs.shift();
        } else add(next.value[0], next.value[1]);
      }
      if (jobs.length) setTimeout(slice, 16);
    };
    setTimeout(slice, 200);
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
    // Mechs: three views x (walk frames + canopy open), each with a team-colour trim layer. The
    // fresh look is painted now; the worn and battered looks are painted in the background.
    for (const classId of MECH_ORDER) for (const [key, art] of mechTextures(classId, 0)) add(key, art);
    for (const [key, art] of pickupTextures()) add(key, art);
    for (const [key, art] of creatureTextures()) add(key, art);
    for (const [key, art] of structureTextures()) add(key, art);
    TEAM_COLORS.forEach((color, team) => {
      for (let f = 0; f < FLAG_FRAMES; f++) add(`flag${team}_${f}`, paintFlag(color, f));
    });
    add('pod_half', paintHealthPod(false));
    add('pod_full', paintHealthPod(true));
    this.paintWearInBackground(add);
    const params = new URLSearchParams(location.search);
    // ?room=CODE: an invite link (or a reload while in a room) goes to online play.
    this.scene.start(params.get('room') ? 'online' : params.get('play') === '1' ? 'game' : 'lobby');
  }
}
