import Phaser from 'phaser';
import {
  BOARDING_SECONDS,
  type GameMap,
  type Mech,
  MECH_ORDER,
  type Pilot,
  type PlayerInput,
  type Prop,
  PropKind,
  type PropKindId,
  SIM_DT,
  Terrain,
  World,
  generateMap,
  inBush,
  mapPixelHeight,
  mapPixelWidth,
  pilotSpeedFactor,
  randomSeed,
  terrainAtPoint,
  tileCenter,
} from '@mech/shared';
import { KeyboardMouseInput } from '../input/actions.ts';
import { placeDecor } from '../render/decor.ts';
import { Fx } from '../render/fx.ts';
import { GroundRenderer } from '../render/ground.ts';
import { WALK_FRAMES, mechArtInfo } from '../render/mechArt.ts';
import { Minimap } from '../render/minimap.ts';
import { TEAM_COLORS } from '../render/sprites.ts';
import { DEPTH_GROUND_MARKINGS, DEPTH_OVERLAY, DEPTH_SCORCH, DEPTH_SHADOWS, DEPTH_WATER_FX, GUN_HEIGHT, depthFor } from '../render/view.ts';
import { SPRITE_ORIGINS } from './BootScene.ts';

const ZOOM_MIN = 0.6;
const ZOOM_MAX = 4;
const ZOOM_ON_FOOT = 2.5;
/** Trees and rocks you are standing behind become this see-through. */
const CANOPY_FADE_ALPHA = 0.4;

const TERRAIN_NAMES: Record<number, string> = {
  [Terrain.Grass]: 'Grass',
  [Terrain.Dirt]: 'Dirt',
  [Terrain.ShallowWater]: 'Shallow water',
  [Terrain.DeepWater]: 'Deep water',
  [Terrain.Mud]: 'Mud',
  [Terrain.Sand]: 'Sand',
  [Terrain.Rock]: 'Hangar pad',
};

const PROP_TEXTURE: Record<number, string> = {
  [PropKind.Tree]: 'tree',
  [PropKind.Rock]: 'rock',
  [PropKind.Bush]: 'bush',
};

const hexToNumber = (hex: string) => parseInt(hex.slice(1), 16);
const FONT = 'Segoe UI, Roboto, sans-serif';

/** Places a sprite so its ground contact point sits at (x, y). */
function placeUpright<T extends Phaser.GameObjects.Image>(image: T, key: string): T {
  const o = SPRITE_ORIGINS.get(key);
  if (o) image.setOrigin(o.x, o.y);
  return image;
}

interface MechView {
  shadow: Phaser.GameObjects.Image;
  body: Phaser.GameObjects.Image;
  arm: Phaser.GameObjects.Image;
}

interface BayView {
  label: Phaser.GameObjects.Text;
  mech: Mech;
}

/** The playground: a pilot, a generated jungle, four hangars with five mechs each, and practice targets. */
export class GameScene extends Phaser.Scene {
  private map!: GameMap;
  private world!: World;
  private player!: Pilot;
  private controls!: KeyboardMouseInput;
  private fx!: Fx;
  private minimap!: Minimap;
  private uiCamera!: Phaser.Cameras.Scene2D.Camera;
  private cameraTarget = { x: 0, y: 0 };

  private pilotBody!: Phaser.GameObjects.Image;
  private pilotGun!: Phaser.GameObjects.Image;
  private propSprites = new Map<number, Phaser.GameObjects.Image>();
  private propKinds = new Map<number, PropKindId>();
  private fadedProps = new Set<Phaser.GameObjects.Image>();
  private targetSprites = new Map<number, Phaser.GameObjects.Image>();
  private mechViews = new Map<number, MechView>();
  private bays: BayView[] = [];
  private worldOverlay!: Phaser.GameObjects.Graphics;
  private waterFx!: Phaser.GameObjects.Graphics;
  private hud!: Phaser.GameObjects.Graphics;
  private infoText!: Phaser.GameObjects.Text;
  private helpText!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;
  private promptText!: Phaser.GameObjects.Text;
  private mechPanelText!: Phaser.GameObjects.Text;
  private minimapDirty = false;

  private accumulator = 0;
  private lastFrameAt = 0;
  private pendingInteract = false;
  /** Mouse-wheel zoom adjustment, multiplied onto the automatic zoom. */
  private zoomScale = 1;
  private showHelp = true;
  private hits = 0;
  private knockdowns = 0;

  constructor() {
    super('game');
  }

  create(data: { seed?: number }): void {
    const seed = data.seed ?? seedFromUrl() ?? randomSeed();
    writeSeedToUrl(seed);
    this.map = generateMap('jungle', seed);
    this.world = new World(this.map);
    this.player = this.world.addPilot(0, 'Player 1');
    for (let slot = 0; slot < this.map.spawns.length; slot++) this.world.addHangarRoster(slot);
    this.world.addTrainingTargets(0, 8);
    this.accumulator = 0;
    this.lastFrameAt = 0;
    this.hits = 0;
    this.knockdowns = 0;
    this.pendingInteract = false;
    this.propSprites.clear();
    this.propKinds.clear();
    this.fadedProps.clear();
    this.targetSprites.clear();
    this.mechViews.clear();
    this.bays = [];

    const worldObjects: Phaser.GameObjects.GameObject[] = [];
    worldObjects.push(...new GroundRenderer(this, this.map).build());
    this.waterFx = this.add.graphics().setDepth(DEPTH_WATER_FX);
    worldObjects.push(this.waterFx);
    worldObjects.push(...this.buildHangars());
    worldObjects.push(...this.buildProps());
    for (const d of placeDecor(this.map)) {
      worldObjects.push(placeUpright(this.add.image(d.x, d.y, d.key), d.key).setScale(d.scale).setDepth(depthFor(d.y)));
    }
    for (const t of this.world.targets) {
      const sprite = placeUpright(this.add.image(t.x, t.y, 'target'), 'target').setDepth(depthFor(t.y));
      this.targetSprites.set(t.id, sprite);
      worldObjects.push(sprite);
    }
    for (const m of this.world.mechs) worldObjects.push(...this.buildMechView(m));

    const bodyKey = `pilot${this.player.slot}_0`;
    this.pilotBody = placeUpright(this.add.image(this.player.x, this.player.y, bodyKey), bodyKey);
    this.pilotGun = placeUpright(this.add.image(this.player.x, this.player.y, 'gun'), 'gun');
    this.worldOverlay = this.add.graphics().setDepth(DEPTH_OVERLAY - 1);
    this.fx = new Fx(this);
    worldObjects.push(this.pilotBody, this.pilotGun, this.worldOverlay, ...this.fx.objects);

    // Main camera follows the pilot (or their mech) around a map much bigger than the screen.
    const cam = this.cameras.main;
    cam.setBounds(0, 0, mapPixelWidth(this.map), mapPixelHeight(this.map));
    this.cameraTarget = { x: this.player.x, y: this.player.y - 10 };
    cam.setZoom(ZOOM_ON_FOOT);
    cam.startFollow(this.cameraTarget, true, 0.12, 0.12);
    cam.setBackgroundColor('#0b130d');

    // A second, unzoomed camera draws the HUD on top.
    this.minimap = new Minimap(this, this.map);
    this.hud = this.add.graphics();
    const textStyle = { fontFamily: FONT, fontSize: '14px', color: '#e8eedd' };
    this.infoText = this.add.text(16, 14, '', { ...textStyle, fontSize: '15px' }).setShadow(1, 1, '#000', 2);
    this.statusText = this.add.text(16, 0, '', textStyle).setShadow(1, 1, '#000', 2);
    this.promptText = this.add
      .text(0, 0, '', { ...textStyle, fontSize: '15px', align: 'center', backgroundColor: 'rgba(0,0,0,0.6)', padding: { x: 12, y: 8 } })
      .setOrigin(0.5, 1)
      .setLineSpacing(4);
    this.mechPanelText = this.add.text(0, 0, '', { ...textStyle, fontSize: '13px' }).setShadow(1, 1, '#000', 2).setLineSpacing(3);
    this.helpText = this.add
      .text(16, 0, '', { ...textStyle, fontFamily: 'Consolas, Menlo, monospace', fontSize: '13px', backgroundColor: 'rgba(0,0,0,0.55)', padding: { x: 10, y: 8 } })
      .setLineSpacing(3);
    const hudObjects = [...this.minimap.objects, this.hud, this.infoText, this.statusText, this.helpText, this.promptText, this.mechPanelText];
    this.uiCamera = this.cameras.add(0, 0, this.scale.width, this.scale.height);
    cam.ignore(hudObjects);
    this.uiCamera.ignore(worldObjects);

    this.controls = new KeyboardMouseInput(this);
    // Exposed for automated play-tests and debugging in the browser console.
    (window as unknown as { mechArena: unknown }).mechArena = { world: this.world, player: this.player, scene: this };
    this.layout();
    document.getElementById('loading')?.classList.add('hidden');
    this.scale.on('resize', this.layout, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.layout, this));
  }

  /** Any world object created after setup must be hidden from the HUD camera. */
  private addWorld<T extends Phaser.GameObjects.GameObject>(obj: T): T {
    this.uiCamera?.ignore(obj);
    return obj;
  }

  update(): void {
    const myMech = this.world.mechById(this.player.mechId);
    const ground = myMech ?? this.player;
    const actions = this.controls.read(ground.x, ground.y);
    if (actions.newMap) {
      // Show the "generating" message first, then build the new map.
      document.getElementById('loading')?.classList.remove('hidden');
      this.scene.pause();
      setTimeout(() => this.scene.restart({ seed: randomSeed() }), 50);
      return;
    }
    if (actions.toggleHelp) this.showHelp = !this.showHelp;
    if (actions.zoom !== 0) this.zoomScale = Phaser.Math.Clamp(this.zoomScale * (actions.zoom > 0 ? 1.15 : 1 / 1.15), 0.5, 2);
    if (actions.input.interact) this.pendingInteract = true;

    // Fixed-rate simulation: identical to what the multiplayer server will run.
    // Uses the real elapsed time (not Phaser's smoothed delta) so slow computers don't run in slow motion.
    const now = performance.now();
    const dt = this.lastFrameAt ? Math.min((now - this.lastFrameAt) / 1000, 0.25) : 0;
    this.lastFrameAt = now;
    this.accumulator += dt;
    while (this.accumulator >= SIM_DT) {
      // A key press counts once, on the first simulation tick after it happened.
      const input: PlayerInput = { ...actions.input, interact: this.pendingInteract };
      this.pendingInteract = false;
      this.world.step(SIM_DT, new Map([[this.player.id, input]]));
      this.accumulator -= SIM_DT;
    }
    for (const event of this.world.drainEvents()) {
      this.fx.handle(event);
      if (event.type === 'hit' && this.world.targets.some((t) => t.id === event.targetId)) this.hits++;
      if (event.type === 'destroyed' && event.targetId !== this.player.id) this.knockdowns++;
      if (event.type === 'propHit') this.shakeTree(event.propId);
      if (event.type === 'propDestroyed') this.removeProp(event.propId, event.angle);
      if (event.type === 'explosion') this.scorch(event.x, event.y, event.radius);
    }

    this.syncMechs(dt);
    this.syncPilot();
    this.syncTargets();
    const focus = this.world.mechById(this.player.mechId) ?? this.player;
    this.fadeCanopiesNear(focus.x, focus.y, this.player.alive);
    this.updateCamera();
    this.fx.update(dt, this.world.bullets);
    this.drawWater();
    if (this.minimapDirty) {
      this.minimap.paint();
      this.minimapDirty = false;
    }
    this.drawHud();
  }

  // ───────────────────────────── building the scene ─────────────────────────────

  /** Trees, rocks and bushes as upright sprites, drawn front-to-back by their ground position. */
  private buildProps(): Phaser.GameObjects.GameObject[] {
    const objects: Phaser.GameObjects.GameObject[] = [];
    for (const p of this.map.props) {
      const key = `${PROP_TEXTURE[p.kind]}${p.variant}`;
      const image = placeUpright(this.add.image(p.x, p.y, key), key).setScale(p.scale).setDepth(depthFor(p.y));
      this.propSprites.set(p.id, image);
      this.propKinds.set(p.id, p.kind);
      objects.push(image);
    }
    return objects;
  }

  /** Hangar pads with a marked bay for each of the five mechs. */
  private buildHangars(): Phaser.GameObjects.GameObject[] {
    const objects: Phaser.GameObjects.GameObject[] = [];
    const ts = this.map.tileSize;
    this.map.spawns.forEach((s, slot) => {
      const color = hexToNumber(TEAM_COLORS[slot]);
      const cx = tileCenter(s.tx, ts);
      const cy = tileCenter(s.ty, ts);
      const g = this.add.graphics().setDepth(DEPTH_GROUND_MARKINGS);
      g.lineStyle(2, color, 0.85).strokeRect(cx - 9.5 * ts, cy - 6.5 * ts, 19 * ts, 13 * ts);
      const spacing = (19 * ts) / MECH_ORDER.length;
      MECH_ORDER.forEach((_, bay) => {
        const p = this.world.bayPosition(slot, bay);
        g.lineStyle(1, 0xe8e2c8, 0.5).strokeRect(p.x - spacing / 2 + 3, p.y - 26, spacing - 6, 44);
        g.fillStyle(0xe8c547, 0.6).fillRect(p.x - spacing / 2 + 3, p.y + 16, spacing - 6, 2);
      });
      const label = this.add
        .text(cx, cy + 5.2 * ts, `HANGAR ${slot + 1}`, { fontFamily: FONT, fontSize: '9px', color: TEAM_COLORS[slot], fontStyle: 'bold' })
        .setOrigin(0.5)
        .setResolution(4)
        .setDepth(DEPTH_GROUND_MARKINGS);
      objects.push(g, label);
    });
    for (const mech of this.world.mechs) {
      const p = this.world.bayPosition(mech.homeSlot, mech.bay);
      const label = this.add
        .text(p.x, p.y + 24, mech.def.name.toUpperCase(), { fontFamily: FONT, fontSize: '6px', color: '#efe9d2', fontStyle: 'bold', align: 'center' })
        .setOrigin(0.5, 0)
        .setResolution(4)
        .setDepth(DEPTH_GROUND_MARKINGS);
      this.bays.push({ label, mech });
      objects.push(label);
    }
    return objects;
  }

  private buildMechView(m: Mech): Phaser.GameObjects.GameObject[] {
    const bodyKey = `mech_${m.classId}_${m.homeSlot}_0`;
    const armKey = `arm_${m.classId}_${m.homeSlot}`;
    const view: MechView = {
      shadow: this.add.image(m.x, m.y, 'shadow').setDepth(DEPTH_SHADOWS),
      body: placeUpright(this.add.image(m.x, m.y, bodyKey), bodyKey),
      arm: placeUpright(this.add.image(m.x, m.y, armKey), armKey),
    };
    const w = (m.def.radius * 2.6) / 64;
    view.shadow.setScale(w, w * 1.1);
    this.mechViews.set(m.id, view);
    return [view.shadow, view.body, view.arm];
  }

  // ───────────────────────────── per-frame sync ─────────────────────────────

  private syncMechs(dt: number): void {
    const g = this.worldOverlay;
    g.clear();
    for (const m of this.world.mechs) {
      const v = this.mechViews.get(m.id)!;
      v.shadow.setVisible(m.alive);
      v.body.setVisible(m.alive);
      v.arm.setVisible(m.alive);
      if (!m.alive) continue;
      const info = mechArtInfo(m.classId);
      const facingLeft = Math.cos(m.aim) < 0;
      const dir = facingLeft ? -1 : 1;
      const lift = m.altitude;
      const frame = m.moving && lift < 2 ? Math.floor(m.stride / (m.def.radius * 0.9)) % WALK_FRAMES : 0;
      const bob = m.moving && lift < 2 ? Math.abs(Math.sin((m.stride / (m.def.radius * 0.9)) * Math.PI * 0.5)) * 1.2 : 0;
      v.body
        .setTexture(`mech_${m.classId}_${m.homeSlot}_${frame}`)
        .setPosition(m.x, m.y - lift - bob)
        .setFlipX(facingLeft)
        .setDepth(depthFor(m.y));
      const aimingUp = Math.sin(m.aim) < -0.25;
      v.arm
        .setPosition(m.x + dir * info.shoulder.x, m.y - info.shoulder.y - lift - bob)
        .setRotation(m.aim)
        .setFlipY(facingLeft)
        .setDepth(depthFor(m.y) + (aimingUp ? -0.01 : 0.01));
      const shadowScale = Math.max(0.5, 1 - lift / 80);
      const w = ((m.def.radius * 2.6) / 64) * shadowScale;
      v.shadow.setPosition(m.x, m.y).setScale(w, w * 1.1).setAlpha(shadowScale);
      if (lift > 0.5 && info.thruster && Math.random() < dt * 60) {
        this.fx.thruster(m.x + dir * info.thruster.x, m.y - info.thruster.y - lift + 10);
      }
      // Armour bar above damaged mechs, and above whichever mech the player is driving.
      if (m.hp < m.maxHp || m.pilotId === this.player.id) {
        const w2 = Math.max(24, m.def.radius * 2);
        const top = m.y - m.def.height - lift - 8;
        g.fillStyle(0x000000, 0.6).fillRect(m.x - w2 / 2 - 1, top - 1, w2 + 2, 4);
        g.fillStyle(0x5bbf5a, 1).fillRect(m.x - w2 / 2, top, (w2 * m.hp) / m.maxHp, 2);
      }
    }
    for (const bay of this.bays) {
      const cd = this.world.mechCooldown(bay.mech);
      const name = bay.mech.def.name.toUpperCase();
      bay.label.setText(cd > 0 ? `${name}\nREADY IN ${Math.ceil(cd)}s` : name).setColor(cd > 0 ? '#ff9a7a' : '#efe9d2');
    }
  }

  private syncPilot(): void {
    const p = this.player;
    const inMech = p.mechId !== null;
    const swimming = !inMech && terrainAtPoint(this.map, p.x, p.y) === Terrain.DeepWater;
    const facingLeft = Math.cos(p.angle) < 0;
    const step = p.moving ? Math.floor(this.time.now / 140) % 2 : 0;
    const bodyKey = `pilot${p.slot}_${step}`;
    const sink = swimming ? 7 : 0;
    let x = p.x;
    let y = p.y + sink;
    let lift = 0;
    let alpha = 1;
    // Climbing in: the pilot runs up to the mech and climbs to the cockpit.
    if (p.boarding) {
      const mech = this.world.mechById(p.boarding.mechId);
      if (mech) {
        const t = 1 - p.boarding.remaining / BOARDING_SECONDS;
        x = p.x + (mech.x - p.x) * Math.min(1, t * 1.6);
        y = p.y + (mech.y + 1 - p.y) * Math.min(1, t * 1.6);
        lift = Math.max(0, t - 0.5) * 2 * mech.def.height * 0.6;
        alpha = t > 0.85 ? (1 - t) / 0.15 : 1;
      }
    }
    const visible = p.alive && !inMech;
    this.pilotBody
      .setTexture(bodyKey)
      .setVisible(visible)
      .setAlpha(alpha)
      .setPosition(x, y - lift)
      .setFlipX(facingLeft)
      .setDepth(depthFor(y) + (p.boarding ? 0.02 : 0));
    if (swimming) this.pilotBody.setCrop(0, 0, 18, 13);
    else this.pilotBody.setCrop();
    const aimingUp = Math.sin(p.angle) < -0.3;
    this.pilotGun
      .setVisible(visible && !p.boarding)
      .setPosition(x + (facingLeft ? -1 : 1), y - GUN_HEIGHT + sink * 0.6)
      .setRotation(p.angle)
      .setFlipY(facingLeft)
      .setDepth(depthFor(y) + (aimingUp ? -0.01 : 0.01));

    const g = this.worldOverlay;
    if (swimming && p.alive) g.lineStyle(1, 0xcdefff, 0.55).strokeEllipse(p.x, p.y + 1, 16 + Math.sin(this.time.now * 0.01) * 2, 6);
    // Highlight the mech you could climb into.
    const boardable = this.world.boardableMech(p);
    if (boardable) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time.now * 0.008);
      g.lineStyle(1.5, 0xfff1a8, 0.5 + pulse * 0.4).strokeEllipse(boardable.x, boardable.y, boardable.def.radius * 2.6, boardable.def.radius * 1.1);
    }
  }

  private syncTargets(): void {
    const g = this.worldOverlay;
    for (const t of this.world.targets) {
      const sprite = this.targetSprites.get(t.id)!;
      sprite.setVisible(t.alive);
      if (t.alive && t.hp < t.maxHp) {
        const w = 16;
        g.fillStyle(0x000000, 0.6).fillRect(t.x - w / 2 - 1, t.y - 27, w + 2, 4);
        g.fillStyle(0xe5484d, 1).fillRect(t.x - w / 2, t.y - 26, (w * t.hp) / t.maxHp, 2);
      }
    }
  }

  /** Zooms out smoothly for bigger mechs (they move faster across the map and see further). */
  private updateCamera(): void {
    const cam = this.cameras.main;
    const mech = this.world.mechById(this.player.mechId);
    const target = (mech ? mech.def.zoom : ZOOM_ON_FOOT) * this.zoomScale;
    const zoom = cam.zoom + (Phaser.Math.Clamp(target, ZOOM_MIN, ZOOM_MAX) - cam.zoom) * 0.08;
    cam.setZoom(zoom);
    if (mech) {
      this.cameraTarget.x = mech.x;
      this.cameraTarget.y = mech.y - mech.def.height * 0.4 - mech.altitude;
    } else {
      this.cameraTarget.x = this.player.x;
      this.cameraTarget.y = this.player.y - 10;
    }
  }

  // ───────────────────────────── trees, bushes, scorch marks ─────────────────────────────

  /** A hit tree shudders and drops a few leaves. */
  private shakeTree(propId: number): void {
    const sprite = this.propSprites.get(propId);
    const prop = this.map.props.find((p) => p.id === propId);
    if (!sprite || !prop || this.tweens.isTweening(sprite)) return;
    sprite.x = prop.x;
    this.tweens.add({ targets: sprite, x: prop.x + 1.5, duration: 45, yoyo: true, repeat: 1, onComplete: () => (sprite.x = prop.x) });
    this.fx.leaves(prop.x, prop.y, prop.height * 0.8, 3, prop.spread * 0.6);
  }

  /** A destroyed tree topples over (away from the cause), leaving a stump. A flattened bush just squashes. */
  private removeProp(propId: number, angle: number): void {
    const sprite = this.propSprites.get(propId);
    if (!sprite) return;
    const kind = this.propKinds.get(propId);
    this.propSprites.delete(propId);
    this.fadedProps.delete(sprite);
    this.tweens.killTweensOf(sprite);
    sprite.setAlpha(1);
    const scale = sprite.scaleX;
    const x = sprite.x;
    const y = sprite.y;
    this.minimapDirty = true;
    if (kind === PropKind.Bush) {
      this.fx.leaves(x, y, 6, 6, 8 * scale);
      this.tweens.add({ targets: sprite, scaleY: scale * 0.2, alpha: 0.5, duration: 200, onComplete: () => sprite.setDepth(DEPTH_SCORCH) });
      return;
    }
    this.fx.splinters(x, y);
    this.fx.leaves(x, y, 40 * scale, 16, 18 * scale);
    this.addWorld(placeUpright(this.add.image(x, y, 'stump'), 'stump').setScale(scale).setDepth(depthFor(y) - 0.5));
    const sideways = Math.abs(Math.cos(angle)) > 0.35;
    const fadeOut = () => this.tweens.add({ targets: sprite, alpha: 0, duration: 700, delay: 600, onComplete: () => sprite.destroy() });
    if (sideways) {
      const dir = Math.sign(Math.cos(angle));
      this.tweens.add({
        targets: sprite,
        rotation: dir * 1.45,
        duration: 750,
        ease: 'Quad.easeIn',
        onComplete: () => {
          this.fx.leaves(x + dir * 30 * scale, y + 4, 6, 12, 14 * scale);
          fadeOut();
        },
      });
    } else {
      // Falling toward or away from the camera: it shrinks down into the ground plane.
      this.tweens.add({ targets: sprite, scaleY: scale * 0.15, y: y + (Math.sin(angle) > 0 ? 10 : -4), duration: 650, ease: 'Quad.easeIn', onComplete: fadeOut });
    }
  }

  private scorch(x: number, y: number, radius: number): void {
    const s = this.addWorld(this.add.image(x, y, 'scorch').setDepth(DEPTH_SCORCH).setScale(radius / 22, radius / 22));
    this.tweens.add({ targets: s, alpha: 0, delay: 12000, duration: 4000, onComplete: () => s.destroy() });
  }

  /** Makes trees and big rocks see-through while the pilot or their mech is behind them. */
  private fadeCanopiesNear(x: number, y: number, alive: boolean): void {
    const nowFaded = new Set<Phaser.GameObjects.Image>();
    if (alive) {
      this.map.propIndex.forEachIn(x - 70, y, x + 70, y + 150, (prop: Prop) => {
        if (prop.kind === PropKind.Bush) return;
        const behind = y < prop.y && y > prop.y - prop.height - 6;
        if (!behind || Math.abs(x - prop.x) > prop.spread + 8) return;
        const sprite = this.propSprites.get(prop.id);
        if (sprite) nowFaded.add(sprite);
      });
    }
    for (const s of this.fadedProps) if (!nowFaded.has(s)) s.setAlpha(1);
    for (const s of nowFaded) s.setAlpha(CANOPY_FADE_ALPHA);
    this.fadedProps = nowFaded;
  }

  /** Small moving glints on open water. */
  private drawWater(): void {
    const g = this.waterFx;
    g.clear();
    const view = this.cameras.main.worldView;
    const ts = this.map.tileSize;
    const m = this.map;
    const tx0 = Math.max(1, Math.floor(view.x / ts));
    const ty0 = Math.max(1, Math.floor(view.y / ts));
    const tx1 = Math.min(m.width - 2, Math.ceil(view.right / ts));
    const ty1 = Math.min(m.height - 2, Math.ceil(view.bottom / ts));
    const t = this.time.now * 0.001;
    const water = (x: number, y: number) => {
      const v = m.terrain[y * m.width + x];
      return v === Terrain.ShallowWater || v === Terrain.DeepWater;
    };
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!water(tx, ty) || !water(tx - 1, ty) || !water(tx + 1, ty) || !water(tx, ty - 1) || !water(tx, ty + 1)) continue;
        const h = ((tx * 73856093) ^ (ty * 19349663)) >>> 0;
        const phase = t * (0.7 + (h % 7) * 0.08) + (h % 628) / 100;
        const a = Math.sin(phase);
        if (a <= 0.2) continue;
        const x = tx * ts + (h % 11) + Math.sin(phase * 0.5) * 3;
        const y = ty * ts + ((h >> 5) % 13);
        g.lineStyle(1, 0xe2f6ff, (a - 0.2) * 0.45);
        g.lineBetween(x, y, x + 4 + (h % 3), y);
      }
    }
  }

  // ───────────────────────────── HUD ─────────────────────────────

  private layout(): void {
    const { width, height } = this.scale;
    this.uiCamera.setSize(width, height);
    this.minimap.layout(width);
    this.statusText.setY(height - 34);
    this.helpText.setPosition(16, 48);
    this.promptText.setPosition(width / 2, height - 90);
    this.mechPanelText.setPosition(16, height - 160);
  }

  private drawHud(): void {
    const p = this.player;
    const cam = this.cameras.main;
    const { height } = this.scale;
    const mech = this.world.mechById(p.mechId);

    this.infoText.setText(`MECH ARENA  ·  Jungle  ·  Map seed ${this.map.seed}`);

    const g = this.hud;
    g.clear();
    const bar = (x: number, y: number, w: number, h: number, fraction: number, color: number) => {
      g.fillStyle(0x000000, 0.6).fillRoundedRect(x - 3, y - 3, w + 6, h + 6, 4);
      g.fillStyle(0x3a3f36, 1).fillRect(x, y, w, h);
      g.fillStyle(color, 1).fillRect(x, y, w * Math.max(0, Math.min(1, fraction)), h);
    };
    const hpColor = (f: number) => (f > 0.5 ? 0x5bbf5a : f > 0.25 ? 0xf5a524 : 0xe5484d);
    bar(16, height - 62, 220, 14, p.hp / p.maxHp, hpColor(p.hp / p.maxHp));

    if (mech) {
      // Mech panel: armour, weapons with reload bars, jetpack fuel.
      const lines = [`${mech.def.name.toUpperCase()}  ·  ${mech.def.heightFt} ft`, 'Armour', `LMB  ${mech.def.primary.name}`];
      if (mech.def.secondary) lines.push(`RMB  ${mech.def.secondary.name}`);
      if (mech.def.jetpack) lines.push('SPACE  Jetpack fuel');
      this.mechPanelText.setText(lines.join('\n')).setVisible(true);
      const x0 = 190;
      const rowY = (i: number) => height - 160 + i * 18.6 + 4;
      bar(x0, rowY(1), 160, 10, mech.hp / mech.maxHp, hpColor(mech.hp / mech.maxHp));
      bar(x0, rowY(2), 160, 6, 1 - mech.primaryCooldown / mech.def.primary.interval, 0xe8c547);
      let row = 3;
      if (mech.def.secondary) bar(x0, rowY(row++), 160, 6, 1 - mech.secondaryCooldown / mech.def.secondary.interval, 0xe8c547);
      if (mech.def.jetpack) bar(x0, rowY(row), 160, 6, mech.fuel / mech.def.jetpack.fuel, 0x4fb3ff);
    } else {
      this.mechPanelText.setVisible(false);
    }

    // Prompt to climb in / out.
    const boardable = this.world.boardableMech(p);
    if (p.boarding) this.promptText.setText('Climbing in…').setVisible(true);
    else if (boardable) {
      const d = boardable.def;
      const weapons = d.secondary ? `${d.primary.name} + ${d.secondary.name}` : d.primary.name;
      this.promptText.setText(`Press E to climb into the ${d.name.toUpperCase()} (${d.heightFt} ft)\n${d.role}\n${weapons}${d.jetpack ? ' · Jetpack' : ''}`).setVisible(true);
    } else if (mech && mech.altitude <= 2 && this.time.now % 6000 < 3000 && mech.hp === mech.maxHp && !mech.moving) {
      this.promptText.setText('Press E to climb out').setVisible(true);
    } else this.promptText.setVisible(false);

    let ground = TERRAIN_NAMES[terrainAtPoint(this.map, p.x, p.y)] ?? '';
    if (!mech && inBush(this.map, p.x, p.y)) ground += ' + bushes';
    if (mech && mech.altitude > 4) ground = 'Flying';
    const speed = mech
      ? Math.round((Math.hypot(mech.vx, mech.vy) / mech.def.speed) * 100)
      : Math.round(pilotSpeedFactor(this.map, p.x, p.y) * 100);
    const fps = Math.round(this.game.loop.actualFps);
    const who = mech ? `In ${mech.def.name}` : p.alive ? 'On foot' : `Respawning in ${Math.ceil(p.respawnTimer)}s`;
    this.statusText.setText(
      `Pilot HP ${Math.ceil(p.hp)}/${p.maxHp}  ·  ${who}  ·  Ground: ${ground} (speed ${speed}%)  ·  Target hits ${this.hits}  ·  ${fps} FPS`,
    );

    this.helpText.setVisible(this.showHelp).setText(
      [
        'CONTROLS',
        'WASD / Arrows   move',
        'Mouse           aim',
        'Left click      shoot (main weapon)',
        'Right click     mech secondary weapon',
        'E               climb into / out of a mech',
        'Space (hold)    jetpack (Scout, Striker)',
        'Mouse wheel     zoom',
        'N               new random map',
        'H               hide this help',
        '',
        'Walk up to a mech in your hangar and press E.',
        'Shoot trees to knock them down; rocks never break.',
        'Big mechs push trees over and flatten bushes.',
      ].join('\n'),
    );

    this.minimap.draw(
      cam.worldView,
      p.alive && !mech ? { x: p.x, y: p.y, color: hexToNumber(TEAM_COLORS[p.slot]) } : null,
      this.world.targets.filter((t) => t.alive),
      this.map.spawns.map((s, slot) => ({ x: tileCenter(s.tx, this.map.tileSize), y: tileCenter(s.ty, this.map.tileSize), color: hexToNumber(TEAM_COLORS[slot]) })),
      this.world.mechs.filter((m) => m.alive).map((m) => ({ x: m.x, y: m.y, color: hexToNumber(TEAM_COLORS[m.homeSlot]), mine: m.pilotId === p.id })),
    );
  }
}

function seedFromUrl(): number | undefined {
  const raw = new URLSearchParams(window.location.search).get('seed');
  if (raw === null) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.abs(Math.floor(n)) : undefined;
}

/** Puts the seed in the address bar so a map can be shared or replayed. */
function writeSeedToUrl(seed: number): void {
  const url = new URL(window.location.href);
  url.searchParams.set('seed', String(seed));
  window.history.replaceState(null, '', url);
}
