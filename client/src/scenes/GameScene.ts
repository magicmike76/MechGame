import Phaser from 'phaser';
import {
  BOARDING_SECONDS,
  BotBrain,
  type GameEvent,
  type GameMap,
  type Mech,
  MECH_COOLDOWN_SECONDS,
  MECH_ORDER,
  NO_INPUT,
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
import { ART_RES, WALK_FRAMES, mechArtInfo } from '../render/mechArt.ts';
import { Minimap } from '../render/minimap.ts';
import { TEAM_COLORS } from '../render/sprites.ts';
import { DEPTH_GROUND_MARKINGS, DEPTH_OVERLAY, DEPTH_SCORCH, DEPTH_SHADOWS, DEPTH_WATER_FX, GUN_HEIGHT, depthFor } from '../render/view.ts';
import { SPRITE_ORIGINS } from './BootScene.ts';

const ZOOM_MIN = 0.6;
const ZOOM_MAX = 4;
const ZOOM_ON_FOOT = 2.5;
/** Trees and rocks you are standing behind become this see-through. */
const CANOPY_FADE_ALPHA = 0.4;
/** How long the canopy stays open after someone climbs out (ms). */
const CANOPY_OPEN_MS = 650;
/** Climbing down from the cockpit (ms). */
const CLIMB_DOWN_MS = 500;
const TEAM_NAMES = ['Blue', 'Red', 'Yellow', 'Green'];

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
const teamColor = (team: number) => TEAM_COLORS[((team % TEAM_COLORS.length) + TEAM_COLORS.length) % TEAM_COLORS.length];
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
  tag: Phaser.GameObjects.Text;
  /** How far it has sunk into deep water (px), smoothed. */
  sink: number;
  wadeTimer: number;
}

/** A short scripted move of a pilot sprite: climbing down from a cockpit or being thrown out. */
interface PilotAnim {
  fromX: number;
  fromY: number;
  fromLift: number;
  start: number;
  duration: number;
  arc: number;
}

interface PilotView {
  body: Phaser.GameObjects.Image;
  gun: Phaser.GameObjects.Image;
  tag: Phaser.GameObjects.Text;
  anim: PilotAnim | null;
}

interface BayView {
  label: Phaser.GameObjects.Text;
  mech: Mech;
}

interface DamageNumber {
  text: Phaser.GameObjects.Text;
  total: number;
  last: number;
}

/**
 * The battlefield: a generated jungle, four hangars with five mechs each, the player and up to
 * three computer opponents (sparring bots), practice targets, and the combat HUD.
 */
export class GameScene extends Phaser.Scene {
  private map!: GameMap;
  private world!: World;
  private player!: Pilot;
  private bots: BotBrain[] = [];
  private botsEnabled = true;
  private controls!: KeyboardMouseInput;
  private fx!: Fx;
  private minimap!: Minimap;
  private uiCamera!: Phaser.Cameras.Scene2D.Camera;
  private cameraTarget = { x: 0, y: 0 };

  private pilotViews = new Map<number, PilotView>();
  private propSprites = new Map<number, Phaser.GameObjects.Image>();
  private propKinds = new Map<number, PropKindId>();
  private fadedProps = new Set<Phaser.GameObjects.Image>();
  private targetSprites = new Map<number, Phaser.GameObjects.Image>();
  private mechViews = new Map<number, MechView>();
  private canopyOpenUntil = new Map<number, number>();
  private wrecks: { x: number; y: number; until: number; size: number }[] = [];
  private damageNumbers = new Map<number, DamageNumber>();
  private bays: BayView[] = [];
  private groundMarks!: Phaser.GameObjects.Graphics;
  private worldOverlay!: Phaser.GameObjects.Graphics;
  private waterFx!: Phaser.GameObjects.Graphics;
  private hud!: Phaser.GameObjects.Graphics;
  private infoText!: Phaser.GameObjects.Text;
  private scoreText!: Phaser.GameObjects.Text;
  private helpText!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;
  private promptText!: Phaser.GameObjects.Text;
  private mechPanelText!: Phaser.GameObjects.Text;
  private feedText!: Phaser.GameObjects.Text;
  private bannerText!: Phaser.GameObjects.Text;
  private deathText!: Phaser.GameObjects.Text;
  private scoreboardText!: Phaser.GameObjects.Text;
  private minimapDirty = false;

  private accumulator = 0;
  private lastFrameAt = 0;
  private pendingInteract = false;
  /** Mouse-wheel zoom adjustment, multiplied onto the automatic zoom. */
  private zoomScale = 1;
  private showHelp = true;
  private showScoreboard = false;
  private killFeed: { text: string; at: number; mine: boolean }[] = [];
  private banner: { text: string; until: number; color: string } | null = null;
  private lastDeath: { by: string; weapon: string } | null = null;
  /** Red screen-edge flash when the player is hurt, and where the damage came from. */
  private hurt = 0;
  private hurtFrom: { x: number; y: number } | null = null;

  constructor() {
    super('game');
  }

  create(data: { seed?: number; bots?: boolean }): void {
    const seed = data.seed ?? seedFromUrl() ?? randomSeed();
    writeSeedToUrl(seed);
    this.botsEnabled = data.bots ?? true;
    this.map = generateMap('jungle', seed);
    this.world = new World(this.map);
    this.player = this.world.addPilot(0, 'You');
    this.bots = [];
    for (let slot = 1; slot < this.map.spawns.length; slot++) {
      const bot = this.world.addPilot(slot, `${TEAM_NAMES[slot]} Bot`, { bot: true });
      this.bots.push(new BotBrain(bot.id, seed * 31 + slot));
    }
    for (let slot = 0; slot < this.map.spawns.length; slot++) this.world.addHangarRoster(slot);
    this.world.addTrainingTargets(0, 6);
    this.accumulator = 0;
    this.lastFrameAt = 0;
    this.pendingInteract = false;
    this.killFeed = [];
    this.banner = null;
    this.lastDeath = null;
    this.hurt = 0;
    this.pilotViews.clear();
    this.propSprites.clear();
    this.propKinds.clear();
    this.fadedProps.clear();
    this.targetSprites.clear();
    this.mechViews.clear();
    this.canopyOpenUntil.clear();
    this.damageNumbers.clear();
    this.wrecks = [];
    this.bays = [];

    const worldObjects: Phaser.GameObjects.GameObject[] = [];
    worldObjects.push(...new GroundRenderer(this, this.map).build());
    this.waterFx = this.add.graphics().setDepth(DEPTH_WATER_FX);
    this.groundMarks = this.add.graphics().setDepth(DEPTH_SHADOWS + 1);
    worldObjects.push(this.waterFx, this.groundMarks);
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
    for (const p of this.world.pilots) worldObjects.push(...this.buildPilotView(p));
    this.worldOverlay = this.add.graphics().setDepth(DEPTH_OVERLAY - 1);
    this.fx = new Fx(this);
    worldObjects.push(this.worldOverlay, ...this.fx.objects);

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
    this.scoreText = this.add.text(0, 40, '', { ...textStyle, fontSize: '16px', fontStyle: 'bold' }).setOrigin(0.5, 0).setShadow(1, 1, '#000', 3);
    this.statusText = this.add.text(16, 0, '', textStyle).setShadow(1, 1, '#000', 2);
    this.promptText = this.add
      .text(0, 0, '', { ...textStyle, fontSize: '15px', align: 'center', backgroundColor: 'rgba(0,0,0,0.6)', padding: { x: 12, y: 8 } })
      .setOrigin(0.5, 1)
      .setLineSpacing(4);
    this.mechPanelText = this.add.text(0, 0, '', { ...textStyle, fontSize: '13px' }).setShadow(1, 1, '#000', 2).setLineSpacing(3);
    this.helpText = this.add
      .text(16, 0, '', { ...textStyle, fontFamily: 'Consolas, Menlo, monospace', fontSize: '13px', backgroundColor: 'rgba(0,0,0,0.55)', padding: { x: 10, y: 8 } })
      .setLineSpacing(3);
    this.feedText = this.add.text(0, 0, '', { ...textStyle, fontSize: '13px', align: 'right' }).setOrigin(1, 0).setShadow(1, 1, '#000', 3).setLineSpacing(4);
    this.bannerText = this.add
      .text(0, 0, '', { ...textStyle, fontSize: '20px', fontStyle: 'bold', align: 'center' })
      .setOrigin(0.5)
      .setShadow(2, 2, '#000', 4);
    this.deathText = this.add
      .text(0, 0, '', { ...textStyle, fontSize: '22px', align: 'center' })
      .setOrigin(0.5)
      .setShadow(2, 2, '#000', 4)
      .setLineSpacing(10);
    this.scoreboardText = this.add
      .text(0, 0, '', { ...textStyle, fontFamily: 'Consolas, Menlo, monospace', fontSize: '15px', backgroundColor: 'rgba(0,0,0,0.75)', padding: { x: 18, y: 14 } })
      .setOrigin(0.5)
      .setLineSpacing(6);
    const hudObjects = [
      ...this.minimap.objects,
      this.hud,
      this.infoText,
      this.scoreText,
      this.statusText,
      this.helpText,
      this.promptText,
      this.mechPanelText,
      this.feedText,
      this.bannerText,
      this.deathText,
      this.scoreboardText,
    ];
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
      setTimeout(() => this.scene.restart({ seed: randomSeed(), bots: this.botsEnabled }), 50);
      return;
    }
    if (actions.toggleHelp) this.showHelp = !this.showHelp;
    if (actions.toggleBots) {
      this.botsEnabled = !this.botsEnabled;
      this.showBanner(this.botsEnabled ? 'Enemy bots ON' : 'Enemy bots OFF (they stay where they are)', '#e8eedd');
    }
    this.showScoreboard = actions.scoreboard;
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
      const inputs = new Map<number, PlayerInput>([[this.player.id, { ...actions.input, interact: this.pendingInteract }]]);
      this.pendingInteract = false;
      for (const bot of this.bots) inputs.set(bot.pilotId, this.botsEnabled ? bot.think(this.world, SIM_DT) : NO_INPUT);
      this.world.step(SIM_DT, inputs);
      this.accumulator -= SIM_DT;
    }
    for (const event of this.world.drainEvents()) this.handleEvent(event);

    this.syncMechs(dt);
    this.syncPilots();
    this.syncTargets();
    this.updateWrecks();
    const focus = this.world.mechById(this.player.mechId) ?? this.player;
    this.fadeCanopiesNear(focus.x, focus.y, this.player.alive);
    this.updateCamera();
    this.fx.update(dt, this.world.bullets);
    this.drawWater();
    if (this.minimapDirty) {
      this.minimap.paint();
      this.minimapDirty = false;
    }
    this.hurt = Math.max(0, this.hurt - dt * 1.6);
    this.drawHud();
  }

  // ───────────────────────────── events ─────────────────────────────

  private handleEvent(event: GameEvent): void {
    this.fx.handle(event);
    const now = this.time.now;
    switch (event.type) {
      case 'propHit':
        this.shakeTree(event.propId);
        break;
      case 'propDestroyed':
        this.removeProp(event.propId, event.angle);
        break;
      case 'explosion':
        this.scorch(event.x, event.y, event.radius);
        break;
      case 'hit':
        this.onHit(event);
        break;
      case 'boarded':
        this.canopyOpenUntil.set(event.mechId, now + 200);
        break;
      case 'exited': {
        const mech = this.world.mechById(event.mechId);
        const view = this.pilotViews.get(event.pilotId);
        if (mech && view) {
          const info = mechArtInfo(mech.classId);
          const dir = Math.cos(mech.aim) < 0 ? -1 : 1;
          view.anim = { fromX: mech.x + dir * info.cockpit.x, fromY: mech.y, fromLift: info.cockpit.y, start: now, duration: CLIMB_DOWN_MS, arc: 0 };
          this.canopyOpenUntil.set(mech.id, now + CANOPY_OPEN_MS);
        }
        break;
      }
      case 'mechDestroyed':
        this.onMechDestroyed(event);
        break;
      case 'killed':
        this.onKilled(event);
        break;
      case 'respawn':
        if (event.targetId === this.player.id) this.lastDeath = null;
        break;
      default:
        break;
    }
  }

  private pilotName(id: number | null): string {
    return this.world.pilotById(id)?.name ?? 'Nobody';
  }

  private onHit(event: Extract<GameEvent, { type: 'hit' }>): void {
    const myMech = this.world.mechById(this.player.mechId);
    // The player got hurt: flash the screen edges and show where it came from.
    if (event.targetId === this.player.id || (myMech && event.targetId === myMech.id)) {
      const scale = myMech ? myMech.maxHp : this.player.maxHp;
      this.hurt = Math.min(1, this.hurt + 0.25 + (event.damage / scale) * 4);
      const attacker = this.world.pilotById(event.attackerId);
      if (attacker) {
        const src = this.world.mechById(attacker.mechId) ?? attacker;
        this.hurtFrom = { x: src.x, y: src.y };
      }
    }
    // The player hit something: floating damage numbers (merged for rapid fire).
    if (event.attackerId === this.player.id) {
      const now = this.time.now;
      const existing = this.damageNumbers.get(event.targetId);
      if (existing && now - existing.last < 300 && existing.text.active) {
        existing.total += event.damage;
        existing.last = now;
        existing.text.setText(String(Math.round(existing.total))).setPosition(event.x, event.y - 18).setAlpha(1);
        this.tweens.killTweensOf(existing.text);
        this.floatAway(existing.text);
        return;
      }
      const isMech = this.world.mechs.some((m) => m.id === event.targetId);
      const text = this.addWorld(
        this.add
          .text(event.x, event.y - 18, String(Math.round(event.damage)), {
            fontFamily: FONT,
            fontSize: '9px',
            fontStyle: 'bold',
            color: isMech ? '#ffd166' : '#ffffff',
            stroke: '#000',
            strokeThickness: 2,
          })
          .setOrigin(0.5)
          .setResolution(4)
          .setDepth(DEPTH_OVERLAY + 2),
      );
      this.damageNumbers.set(event.targetId, { text, total: event.damage, last: now });
      this.floatAway(text);
    }
  }

  private floatAway(text: Phaser.GameObjects.Text): void {
    this.tweens.add({ targets: text, y: text.y - 16, alpha: 0, delay: 250, duration: 650, onComplete: () => text.destroy() });
  }

  private onMechDestroyed(event: Extract<GameEvent, { type: 'mechDestroyed' }>): void {
    const mech = this.world.mechById(event.mechId);
    const view = this.mechViews.get(event.mechId);
    if (!mech || !view) return;
    // Leave a burning wreck for a while.
    const wreck = this.addWorld(
      placeUpright(this.add.image(mech.x, mech.y, view.body.texture.key), view.body.texture.key)
        .setScale(1 / ART_RES)
        .setFlipX(view.body.flipX)
        .setTint(0x3a3430)
        .setDepth(depthFor(mech.y)),
    );
    this.tweens.add({ targets: wreck, alpha: 0, delay: 7000, duration: 2500, onComplete: () => wreck.destroy() });
    this.wrecks.push({ x: mech.x, y: mech.y - mech.def.height * 0.5, until: this.time.now + 8000, size: mech.def.radius / 12 });
    this.cameras.main.shake(250, mech.pilotId === this.player.id || event.pilotId === this.player.id ? 0.012 : 0.004);
    // The pilot is thrown out of the cockpit.
    if (event.pilotId !== null) {
      const pv = this.pilotViews.get(event.pilotId);
      if (pv) pv.anim = { fromX: mech.x, fromY: mech.y, fromLift: mech.def.height * 0.7, start: this.time.now, duration: 700, arc: 30 };
    }
    const owner = event.pilotId === this.player.id ? 'your' : event.pilotId !== null ? `${this.pilotName(event.pilotId)}'s` : 'an empty';
    const killer = event.killerId !== null ? this.pilotName(event.killerId) : null;
    const mine = event.killerId === this.player.id || event.pilotId === this.player.id;
    this.pushFeed(killer ? `${killer} destroyed ${owner} ${mech.def.name}  [${event.weapon}]` : `${owner} ${mech.def.name} was destroyed`, mine);
    if (event.pilotId === this.player.id) {
      this.showBanner(`Your ${mech.def.name} was destroyed!\nRun to your hangar for another mech (this one is back in ${MECH_COOLDOWN_SECONDS}s).`, '#ff9a7a', 4500);
    } else if (event.killerId === this.player.id) {
      this.showBanner(`You destroyed ${owner} ${mech.def.name}!`, '#ffd166');
    }
  }

  private onKilled(event: Extract<GameEvent, { type: 'killed' }>): void {
    const victim = event.victimId === this.player.id ? 'you' : this.pilotName(event.victimId);
    const killer = event.killerId !== null ? this.pilotName(event.killerId) : null;
    const mine = event.killerId === this.player.id || event.victimId === this.player.id;
    this.pushFeed(killer ? `${killer} killed ${victim}  [${event.weapon}]` : `${victim} died`, mine);
    if (event.victimId === this.player.id) this.lastDeath = { by: killer ?? 'unknown', weapon: event.weapon };
    else if (event.killerId === this.player.id) this.showBanner(`You killed ${victim}!`, '#ffd166');
  }

  private pushFeed(text: string, mine: boolean): void {
    this.killFeed.push({ text, at: this.time.now, mine });
    if (this.killFeed.length > 6) this.killFeed.shift();
  }

  private showBanner(text: string, color: string, ms = 2500): void {
    this.banner = { text, color, until: this.time.now + ms };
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
        .text(cx, cy + 5.2 * ts, `HANGAR ${slot + 1}${slot === 0 ? ' (YOURS)' : ''}`, { fontFamily: FONT, fontSize: '9px', color: TEAM_COLORS[slot], fontStyle: 'bold' })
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

  private nameTag(): Phaser.GameObjects.Text {
    return this.add
      .text(0, 0, '', { fontFamily: FONT, fontSize: '7px', fontStyle: 'bold', color: '#ffffff', stroke: '#000', strokeThickness: 2 })
      .setOrigin(0.5, 1)
      .setResolution(4)
      .setDepth(DEPTH_OVERLAY - 2)
      .setVisible(false);
  }

  private buildMechView(m: Mech): Phaser.GameObjects.GameObject[] {
    const bodyKey = `mech_${m.classId}_${m.homeSlot}_0`;
    const armKey = `arm_${m.classId}_${m.homeSlot}`;
    const view: MechView = {
      shadow: this.add.image(m.x, m.y, 'shadow').setDepth(DEPTH_SHADOWS),
      body: placeUpright(this.add.image(m.x, m.y, bodyKey), bodyKey).setScale(1 / ART_RES),
      arm: placeUpright(this.add.image(m.x, m.y, armKey), armKey).setScale(1 / ART_RES),
      tag: this.nameTag(),
      sink: 0,
      wadeTimer: 0,
    };
    this.mechViews.set(m.id, view);
    return [view.shadow, view.body, view.arm, view.tag];
  }

  private buildPilotView(p: Pilot): Phaser.GameObjects.GameObject[] {
    const bodyKey = `pilot${p.slot % TEAM_COLORS.length}_0`;
    const view: PilotView = {
      body: placeUpright(this.add.image(p.x, p.y, bodyKey), bodyKey),
      gun: placeUpright(this.add.image(p.x, p.y, 'gun'), 'gun'),
      tag: this.nameTag(),
      anim: null,
    };
    this.pilotViews.set(p.id, view);
    return [view.body, view.gun, view.tag];
  }

  // ───────────────────────────── per-frame sync ─────────────────────────────

  private canopyOpen(m: Mech): boolean {
    return m.reservedBy !== null || this.time.now < (this.canopyOpenUntil.get(m.id) ?? 0);
  }

  private syncMechs(dt: number): void {
    const g = this.worldOverlay;
    const marks = this.groundMarks;
    g.clear();
    marks.clear();
    for (const m of this.world.mechs) {
      const v = this.mechViews.get(m.id)!;
      v.shadow.setVisible(m.alive);
      v.body.setVisible(m.alive);
      v.arm.setVisible(m.alive);
      v.tag.setVisible(false);
      if (!m.alive) {
        v.sink = 0;
        continue;
      }
      const info = mechArtInfo(m.classId);
      const facingLeft = Math.cos(m.aim) < 0;
      const dir = facingLeft ? -1 : 1;
      const lift = m.altitude;
      const onGround = lift < 2;
      const wading = onGround && terrainAtPoint(this.map, m.x, m.y) === Terrain.DeepWater;
      v.sink += ((wading ? m.def.height * 0.2 : 0) - v.sink) * Math.min(1, dt * 5);
      const frame = m.moving && onGround ? Math.floor(m.stride / (m.def.radius * 0.9)) % WALK_FRAMES : 0;
      const bob = m.moving && onGround ? Math.abs(Math.sin((m.stride / (m.def.radius * 0.9)) * Math.PI * 0.5)) * 1.2 : 0;
      const key = this.canopyOpen(m) && !m.moving ? `mech_${m.classId}_${m.homeSlot}_open` : `mech_${m.classId}_${m.homeSlot}_${frame}`;
      const bodyY = m.y - lift - bob + v.sink;
      v.body.setTexture(key).setPosition(m.x, bodyY).setFlipX(facingLeft).setDepth(depthFor(m.y));
      // Wading: the legs disappear under the water line.
      if (v.sink > 0.3) {
        const frameH = v.body.frame.height;
        const foot = (SPRITE_ORIGINS.get(key)?.y ?? 1) * frameH;
        v.body.setCrop(0, 0, v.body.frame.width, Math.max(0, foot - v.sink * ART_RES));
      } else v.body.setCrop();
      // Flash when hit.
      if (m.lastHitAgo < 0.07) v.body.setTint(0xffb0a0);
      else v.body.clearTint();
      const aimingUp = Math.sin(m.aim) < -0.25;
      v.arm
        .setPosition(m.x + dir * info.shoulder.x, bodyY - info.shoulder.y)
        .setRotation(m.aim)
        .setFlipY(facingLeft)
        .setDepth(depthFor(m.y) + (aimingUp ? -0.01 : 0.01));
      const shadowScale = Math.max(0.5, 1 - lift / 80);
      const w = ((m.def.radius * 2.6) / 64) * shadowScale;
      v.shadow.setPosition(m.x, m.y).setScale(w, w * 1.1).setAlpha(wading ? 0 : shadowScale);
      if (wading) {
        g.lineStyle(1, 0xd8f3ff, 0.55).strokeEllipse(m.x, m.y, m.def.radius * 2.4, m.def.radius * 0.8);
        v.wadeTimer -= dt;
        if (m.moving && v.wadeTimer <= 0) {
          this.fx.wade(m.x, m.y, m.def.radius * 2);
          v.wadeTimer = 0.25;
        }
      }

      // Jetpack flames, or ground-thruster jets blowing backward.
      if (lift > 0.5 && info.thruster && Math.random() < dt * 60) {
        this.fx.thruster(m.x + dir * info.thruster.x, m.y - info.thruster.y - lift + 10);
      }
      if (m.boosting && info.thruster && Math.random() < dt * 60) {
        const back = Math.atan2(-m.vy, -m.vx);
        this.fx.boost(m.x + dir * info.thruster.x, bodyY - info.thruster.y, m.y, back, m.def.radius / 14);
      }
      // Smoke pours out of badly damaged mechs.
      if (m.hp < m.maxHp * 0.4 && Math.random() < dt * (m.hp < m.maxHp * 0.2 ? 14 : 6)) {
        this.fx.smoke(m.x + (Math.random() - 0.5) * m.def.radius, bodyY - m.def.height * 0.7, m.def.radius / 14);
      }

      // Team ring on the ground under piloted mechs.
      const pilot = this.world.pilotById(m.pilotId);
      if (pilot && !wading) {
        marks.lineStyle(1.5, hexToNumber(teamColor(pilot.team)), 0.75).strokeEllipse(m.x, m.y, m.def.radius * 2.3, m.def.radius * 0.95);
      }
      // Armour bar and name above other players' mechs; armour bar above your own and damaged ones.
      const top = bodyY - m.def.height - 6;
      if (m.hp < m.maxHp || pilot) {
        const w2 = Math.max(24, m.def.radius * 2);
        const f = m.hp / m.maxHp;
        g.fillStyle(0x000000, 0.6).fillRect(m.x - w2 / 2 - 1, top - 1, w2 + 2, 4);
        g.fillStyle(f > 0.5 ? 0x5bbf5a : f > 0.25 ? 0xf5a524 : 0xe5484d, 1).fillRect(m.x - w2 / 2, top, w2 * f, 2);
      }
      if (pilot && pilot.id !== this.player.id) {
        v.tag.setText(pilot.name).setColor(teamColor(pilot.team)).setPosition(m.x, top - 2).setVisible(true);
      }
    }
    for (const bay of this.bays) {
      const cd = this.world.mechCooldown(bay.mech);
      const name = bay.mech.def.name.toUpperCase();
      bay.label.setText(cd > 0 ? `${name}\nREADY IN ${Math.ceil(cd)}s` : name).setColor(cd > 0 ? '#ff9a7a' : '#efe9d2');
    }
  }

  private syncPilots(): void {
    const g = this.worldOverlay;
    const now = this.time.now;
    for (const p of this.world.pilots) {
      const v = this.pilotViews.get(p.id)!;
      const inMech = p.mechId !== null;
      const swimming = !inMech && terrainAtPoint(this.map, p.x, p.y) === Terrain.DeepWater;
      const facingLeft = Math.cos(p.angle) < 0;
      const step = p.moving ? Math.floor(now / 140) % 2 : 0;
      const bodyKey = `pilot${p.slot % TEAM_COLORS.length}_${step}`;
      const sink = swimming ? 7 : 0;
      let x = p.x;
      let y = p.y + sink;
      let lift = 0;
      let alpha = p.spawnShield > 0 ? 0.45 + 0.4 * Math.abs(Math.sin(now * 0.012)) : 1;
      let depth = depthFor(y);
      let flip = facingLeft;

      // Climbing in: run to the front of the mech, climb up to the open canopy, disappear inside.
      if (p.boarding) {
        const mech = this.world.mechById(p.boarding.mechId);
        if (mech) {
          const info = mechArtInfo(mech.classId);
          const dir = Math.cos(mech.aim) < 0 ? -1 : 1;
          const frontX = mech.x + dir * (mech.def.radius + 3);
          const frontY = mech.y + 3;
          const t = 1 - p.boarding.remaining / BOARDING_SECONDS;
          if (t < 0.35) {
            const k = t / 0.35;
            x = p.x + (frontX - p.x) * k;
            y = p.y + (frontY - p.y) * k;
            flip = frontX < p.x;
          } else {
            const k = Math.min(1, (t - 0.35) / 0.5);
            x = frontX + (mech.x + dir * info.cockpit.x - frontX) * k;
            y = frontY;
            lift = info.cockpit.y * k;
            flip = dir > 0 ? true : false; // facing the mech while climbing
            if (t > 0.85) alpha = Math.max(0, (1 - t) / 0.15);
          }
          depth = depthFor(mech.y) + 0.05;
        }
      }
      // Climbing down (or being thrown out of a destroyed mech).
      if (v.anim) {
        const k = (now - v.anim.start) / v.anim.duration;
        if (k >= 1 || !p.alive || inMech) v.anim = null;
        else {
          x = v.anim.fromX + (p.x - v.anim.fromX) * k;
          y = v.anim.fromY + (p.y + sink - v.anim.fromY) * k;
          lift = v.anim.fromLift * (1 - k) + v.anim.arc * 4 * k * (1 - k);
          depth = Math.max(depthFor(y), depthFor(v.anim.fromY) + 0.05);
        }
      }

      const visible = p.alive && !inMech;
      v.body.setTexture(bodyKey).setVisible(visible).setAlpha(alpha).setPosition(x, y - lift).setFlipX(flip).setDepth(depth + (p.boarding ? 0.02 : 0));
      if (swimming && !v.anim) v.body.setCrop(0, 0, 18, 13);
      else v.body.setCrop();
      const aimingUp = Math.sin(p.angle) < -0.3;
      v.gun
        .setVisible(visible && !p.boarding && !v.anim)
        .setPosition(x + (facingLeft ? -1 : 1), y - GUN_HEIGHT + sink * 0.6)
        .setRotation(p.angle)
        .setFlipY(facingLeft)
        .setDepth(depth + (aimingUp ? -0.01 : 0.01));
      // Names over other pilots on foot.
      const showTag = visible && p.id !== this.player.id && !p.boarding;
      v.tag.setVisible(showTag);
      if (showTag) v.tag.setText(p.name).setColor(teamColor(p.team)).setPosition(x, y - lift - 17);
      if (visible && p.id !== this.player.id && !p.boarding && p.hp < p.maxHp) {
        g.fillStyle(0x000000, 0.6).fillRect(x - 7, y - 27, 14, 3);
        g.fillStyle(0xe5484d, 1).fillRect(x - 6, y - 26.5, (12 * p.hp) / p.maxHp, 2);
      }
      if (swimming && p.alive) g.lineStyle(1, 0xcdefff, 0.55).strokeEllipse(p.x, p.y + 1, 16 + Math.sin(now * 0.01) * 2, 6);
    }
    // Highlight the mech you could climb into.
    const boardable = this.world.boardableMech(this.player);
    if (boardable) {
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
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

  private updateWrecks(): void {
    const now = this.time.now;
    this.wrecks = this.wrecks.filter((w) => w.until > now);
    for (const w of this.wrecks) if (Math.random() < 0.35) this.fx.smoke(w.x + (Math.random() - 0.5) * 10 * w.size, w.y, w.size);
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
    } else if (this.player.alive) {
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
    this.helpText.setPosition(16, 70);
    this.promptText.setPosition(width / 2, height - 90);
    this.mechPanelText.setPosition(16, height - 180);
    this.scoreText.setX(width / 2);
    this.feedText.setPosition(width - 14, Math.min(200, Math.max(130, width * 0.14)) + 34);
    this.bannerText.setPosition(width / 2, height * 0.24);
    this.deathText.setPosition(width / 2, height * 0.42);
    this.scoreboardText.setPosition(width / 2, height / 2);
  }

  private drawHud(): void {
    const p = this.player;
    const cam = this.cameras.main;
    const { width, height } = this.scale;
    const now = this.time.now;
    const mech = this.world.mechById(p.mechId);
    const stats = this.world.statsFor(p.id);

    this.infoText.setText(`MECH ARENA  ·  Jungle  ·  seed ${this.map.seed}${this.botsEnabled ? '' : '  ·  bots off'}`);
    this.scoreText.setText(`Kills ${stats.kills}   ·   Mechs destroyed ${stats.mechsDestroyed}   ·   Deaths ${stats.deaths}`);

    const g = this.hud;
    g.clear();
    // Red edges when hurt, brightest on the side the damage came from.
    if (this.hurt > 0.01) {
      const a = this.hurt * 0.45;
      const edge = Math.max(24, Math.min(width, height) * 0.08);
      g.fillStyle(0xd0201a, a * 0.6).fillRect(0, 0, width, edge).fillRect(0, height - edge, width, edge).fillRect(0, 0, edge, height).fillRect(width - edge, 0, edge, height);
      const focus = mech ?? p;
      if (this.hurtFrom) {
        const ang = Math.atan2(this.hurtFrom.y - focus.y, this.hurtFrom.x - focus.x);
        const r = Math.min(width, height) * 0.22;
        g.lineStyle(6, 0xff3b30, this.hurt);
        g.beginPath();
        g.arc(width / 2, height / 2, r, ang - 0.3, ang + 0.3);
        g.strokePath();
      }
    }

    const bar = (x: number, y: number, w: number, h: number, fraction: number, color: number) => {
      g.fillStyle(0x000000, 0.6).fillRoundedRect(x - 3, y - 3, w + 6, h + 6, 4);
      g.fillStyle(0x3a3f36, 1).fillRect(x, y, w, h);
      g.fillStyle(color, 1).fillRect(x, y, w * Math.max(0, Math.min(1, fraction)), h);
    };
    const hpColor = (f: number) => (f > 0.5 ? 0x5bbf5a : f > 0.25 ? 0xf5a524 : 0xe5484d);
    bar(16, height - 62, 220, 14, p.hp / p.maxHp, hpColor(p.hp / p.maxHp));

    if (mech) {
      // Mech panel: armour, weapons with reload bars (and ammo), jetpack / thruster fuel.
      const def = mech.def;
      const lines = [`${def.name.toUpperCase()}  ·  ${def.heightFt} ft`, 'Armour', `LMB  ${def.primary.name}`];
      if (def.secondary) lines.push(`RMB  ${def.secondary.name}`);
      if (def.jetpack) lines.push('SPACE  Jetpack fuel');
      if (def.thrusters) lines.push('SPACE  Thrusters');
      this.mechPanelText.setText(lines.join('\n')).setVisible(true);
      const x0 = 190;
      const rowY = (i: number) => height - 180 + i * 18.6 + 4;
      bar(x0, rowY(1), 160, 10, mech.hp / mech.maxHp, hpColor(mech.hp / mech.maxHp));
      bar(x0, rowY(2), 160, 6, 1 - mech.primaryCooldown / def.primary.interval, 0xe8c547);
      let row = 3;
      if (def.secondary) {
        const ammo = def.secondary.ammo;
        if (ammo) {
          // One pip per round.
          const pw = 160 / ammo.max;
          for (let i = 0; i < ammo.max; i++) {
            g.fillStyle(0x000000, 0.6).fillRect(x0 + i * pw - 1, rowY(row) - 2, pw - 1, 10);
            g.fillStyle(i < mech.secondaryAmmo ? 0xff8a3d : 0x3a3f36, 1).fillRect(x0 + i * pw + 1, rowY(row), pw - 5, 6);
          }
        } else bar(x0, rowY(row), 160, 6, 1 - mech.secondaryCooldown / def.secondary.interval, 0xe8c547);
        row++;
      }
      const tank = def.jetpack?.fuel ?? def.thrusters?.fuel;
      if (tank) bar(x0, rowY(row), 160, 6, mech.fuel / tank, mech.boosting ? 0xffb347 : 0x4fb3ff);
    } else {
      this.mechPanelText.setVisible(false);
    }

    // Prompt to climb in / out.
    const boardable = this.world.boardableMech(p);
    if (p.boarding) this.promptText.setText('Climbing in…').setVisible(true);
    else if (boardable) {
      const d = boardable.def;
      const weapons = d.secondary ? `${d.primary.name} + ${d.secondary.name}` : d.primary.name;
      const extra = d.jetpack ? ' · Jetpack' : d.thrusters ? ' · Thrusters' : '';
      this.promptText.setText(`Press E to climb into the ${d.name.toUpperCase()} (${d.heightFt} ft)\n${d.role}\n${weapons}${extra}`).setVisible(true);
    } else if (mech && mech.altitude <= 2 && now % 6000 < 3000 && mech.hp === mech.maxHp && !mech.moving) {
      this.promptText.setText('Press E to climb out').setVisible(true);
    } else this.promptText.setVisible(false);

    let ground = TERRAIN_NAMES[terrainAtPoint(this.map, p.x, p.y)] ?? '';
    if (!mech && inBush(this.map, p.x, p.y)) ground += ' + bushes';
    if (mech && mech.altitude > 4) ground = 'Flying';
    const speed = mech ? Math.round((Math.hypot(mech.vx, mech.vy) / mech.def.speed) * 100) : Math.round(pilotSpeedFactor(this.map, p.x, p.y) * 100);
    const fps = Math.round(this.game.loop.actualFps);
    const who = mech ? `In ${mech.def.name}` : p.alive ? 'On foot' : 'Down';
    this.statusText.setText(`Pilot HP ${Math.ceil(p.hp)}/${p.maxHp}  ·  ${who}  ·  Ground: ${ground} (speed ${speed}%)  ·  ${fps} FPS`);

    // Kill feed (newest at the bottom), fading out after 8 s.
    const feed = this.killFeed.filter((f) => now - f.at < 8000);
    this.feedText.setText(feed.map((f) => (f.mine ? `» ${f.text}` : f.text)).join('\n'));

    // Banner messages.
    if (this.banner && now < this.banner.until) {
      this.bannerText.setText(this.banner.text).setColor(this.banner.color).setVisible(true).setAlpha(Math.min(1, (this.banner.until - now) / 400));
    } else this.bannerText.setVisible(false);

    // Death screen.
    if (!p.alive) {
      g.fillStyle(0x1a0606, 0.45).fillRect(0, 0, width, height);
      const by = this.lastDeath ? `Killed by ${this.lastDeath.by}  ·  ${this.lastDeath.weapon}` : 'You were killed';
      this.deathText.setText(`${by}\n\nRespawning at your hangar in ${Math.max(1, Math.ceil(p.respawnTimer))}…`).setVisible(true);
    } else this.deathText.setVisible(false);

    // Scoreboard (hold Tab).
    if (this.showScoreboard) {
      const rows = this.world.pilots
        .map((pl) => ({ pl, s: this.world.statsFor(pl.id) }))
        .sort((a, b) => b.s.kills + b.s.mechsDestroyed - (a.s.kills + a.s.mechsDestroyed));
      const pad = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s + ' '.repeat(n - s.length));
      const lines = ['SCOREBOARD', '', `${pad('Pilot', 14)}${pad('Kills', 7)}${pad('Mechs', 7)}${pad('Deaths', 8)}Damage`];
      for (const { pl, s } of rows) {
        lines.push(`${pad(pl.name, 14)}${pad(String(s.kills), 7)}${pad(String(s.mechsDestroyed), 7)}${pad(String(s.deaths), 8)}${Math.round(s.damageDealt)}`);
      }
      this.scoreboardText.setText(lines.join('\n')).setVisible(true);
    } else this.scoreboardText.setVisible(false);

    this.helpText.setVisible(this.showHelp).setText(
      [
        'CONTROLS',
        'WASD / Arrows   move',
        'Mouse           aim',
        'Left click      shoot (main weapon)',
        'Right click     mech secondary weapon',
        'E               climb into / out of a mech',
        'Space (hold)    jetpack (Scout, Striker)',
        '                thrusters (Warden, Breaker, Titan)',
        'Tab (hold)      scoreboard',
        'Mouse wheel     zoom',
        'B               enemy bots on / off',
        'N               new random map',
        'H               hide this help',
        '',
        'Three enemy bots take mechs from their hangars',
        'and come for you. Grab a mech from your hangar!',
      ].join('\n'),
    );

    const pilotsOnMap = this.world.pilots
      .filter((pl) => pl.alive && pl.mechId === null && pl.id !== p.id)
      .map((pl) => ({ x: pl.x, y: pl.y, color: hexToNumber(teamColor(pl.team)) }));
    this.minimap.draw(
      cam.worldView,
      p.alive && !mech ? { x: p.x, y: p.y, color: hexToNumber(TEAM_COLORS[p.slot]) } : null,
      this.world.targets.filter((t) => t.alive),
      this.map.spawns.map((s, slot) => ({ x: tileCenter(s.tx, this.map.tileSize), y: tileCenter(s.ty, this.map.tileSize), color: hexToNumber(TEAM_COLORS[slot]) })),
      this.world.mechs
        .filter((m) => m.alive && m.pilotId !== null)
        .map((m) => ({ x: m.x, y: m.y, color: hexToNumber(teamColor(this.world.mechTeam(m))), mine: m.pilotId === p.id })),
      pilotsOnMap,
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
