import { audio } from '../audio/engine.ts';
import { GameAudio } from '../audio/gameAudio.ts';
import { music } from '../audio/music.ts';
import { gamepad } from '../input/gamepad.ts';
import { AIM_ASSIST_STRENGTH, prefs } from '../prefs.ts';
import { settingsClosedFrame } from './SettingsScene.ts';
import Phaser from 'phaser';
import {
  type MatchStart,
  type ServerMessage,
  createMatch,
  BOARDING_SECONDS,
  PILOT_JETPACK,
  BotBrain,
  BOT_DIFFICULTIES,
  type BotDifficulty,
  type BotState,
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
  ENVIRONMENTS,
  type Environment,
  inBush,
  type Pickup,
  type Flag,
  CREATURES,
  WILDLIFE_LEVELS,
  type WildlifeLevel,
  XP,
  LEVEL_XP,
  MAX_LEVEL,
  GEAR,
  type GearId,
  PERKS,
  SPECIAL_WEAPONS,
  UPGRADES,
  UPGRADE_IDS,
  pickupName,
  Match,
  type MatchEvent,
  TEAM_SETUPS,
  mapPixelHeight,
  mapPixelWidth,
  pilotSpeedFactor,
  randomSeed,
  terrainAtPoint,
  tileCenter,
  type Structure,
  type Base,
  type BuildSpot,
  BUILD_MENU,
  CORE_MENU,
  CORE_SHIELD,
  CORE_UPGRADES,
  CORE_ARMOR_PER_LEVEL,
  CREDITS,
  PILOT,
  EMP_PLATE,
  SIEGE,
  STRUCTURES,
  STRUCTURE_MAX_LEVEL,
  TAR_PIT,
  levelScale,
  siegeScale,
  upgradeCost,
  SUDDEN_DEATH_SECONDS,
  HANGAR_CLEAR_TILES,
  creatureXp,
} from '@mech/shared';
import { type FrameActions, KeyboardMouseInput } from '../input/actions.ts';
import type { NetClient } from '../net/connection.ts';
import { OnlinePlay } from '../net/onlinePlay.ts';
import { propPrefix } from '../render/biomeArt.ts';
import { CAR_ART_RES, buildingStage, carKey, paintBuilding, paintRubble } from '../render/cityArt.ts';
import { Snowfall } from '../render/weather.ts';
import { placeDecor } from '../render/decor.ts';
import { Fx } from '../render/fx.ts';
import { GroundRenderer } from '../render/ground.ts';
import { ART_RES, type MechView as ArtView, WALK_FRAMES, mechArtInfo, wearFor, wearSuffix } from '../render/mechArt.ts';
import { PILOT_ART, PILOT_ART_RES, PILOT_FRAMES } from '../render/pilotArt.ts';
import { PICKUP_ART_RES, PICKUP_COLORS } from '../render/pickupArt.ts';
import { FLAG_ART_RES, FLAG_FRAMES } from '../render/flagArt.ts';
import { CREATURE_ART_RES, CREATURE_FRAMES, DEN_ART } from '../render/creatureArt.ts';
import { HANGAR_ART, STRUCT_ART_RES } from '../render/structureArt.ts';
import { type Column, Panel, type Section, type TableRow } from '../render/panel.ts';
import { Minimap } from '../render/minimap.ts';
import { TEAM_COLORS } from '../render/sprites.ts';
import { DEPTH_GROUND_MARKINGS, DEPTH_OVERLAY, DEPTH_SCORCH, DEPTH_SHADOWS, DEPTH_WATER_FX, AIM_HEIGHT, GUN_HEIGHT, depthFor } from '../render/view.ts';
import { SPRITE_ORIGINS, wearReady } from './BootScene.ts';
import { DIFFICULTY_NAMES, ENV_NAMES, type GameSettings, MODE_NAMES, TEAM_NAMES, fitTeamsToMode, loadSettings, pilotName, resolveEnvironment } from '../settings.ts';

const ZOOM_MIN = 0.6;
const ZOOM_MAX = 4;
const ZOOM_ON_FOOT = 2.5;
/** Player names over mechs and pilots: this tall on screen (px) at any zoom. */
const PLAYER_TAG_PX = 14;
/** Trees and rocks you are standing behind become this see-through. */
const CANOPY_FADE_ALPHA = 0.4;
/** How long the canopy stays open after someone climbs out (ms). */
const CANOPY_OPEN_MS = 650;
/** Climbing down from the cockpit (ms). */
const CLIMB_DOWN_MS = 500;

const TERRAIN_NAMES: Record<number, string> = {
  [Terrain.Grass]: 'Grass',
  [Terrain.Dirt]: 'Dirt',
  [Terrain.ShallowWater]: 'Shallow water',
  [Terrain.DeepWater]: 'Deep water',
  [Terrain.Mud]: 'Mud',
  [Terrain.Sand]: 'Sand',
  [Terrain.Rock]: 'Hangar pad',
  [Terrain.Ice]: 'Ice (slippery)',
};

/** Ground names that differ in the city (Rock is the road, except on a hangar pad). */
const CITY_TERRAIN_NAMES: Record<number, string> = {
  [Terrain.Grass]: 'Park',
  [Terrain.Dirt]: 'Pavement',
  [Terrain.Rock]: 'Road',
};

/** Ground names that differ in the snow. */
const SNOW_TERRAIN_NAMES: Record<number, string> = {
  [Terrain.Grass]: 'Snow',
  [Terrain.Dirt]: 'Frozen ground',
  [Terrain.Sand]: 'Deep snow',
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
  /** Team-colour stripes and lights, tinted with the pilot's colour (grey when empty). */
  trim: Phaser.GameObjects.Image;
  arm: Phaser.GameObjects.Image;
  armTrim: Phaser.GameObjects.Image;
  /** Team colour of the glowing outline currently applied (-1 = none). */
  glowColor: number;
  tag: Phaser.GameObjects.Text;
  /** How far it has sunk into deep water (px), smoothed. */
  sink: number;
  wadeTimer: number;
  /** Weapon kick-back (px), springs back to 0. */
  recoil: number;
  /** When the last white hit flash started (ms), so steady fire doesn't strobe. */
  flashAt: number;
  /** Lean into the walk (radians), smoothed. */
  lean: number;
  /** Which footfall of the walk cycle came last (for dust and thuds). */
  lastStep: number;
  /** Seconds until the next burst of steam, and how long the current one lasts. */
  steamIn: number;
  steamFor: number;
}

/** How heavy each mech moves: deeper footfalls, more sway, slower settling. */
const MECH_WEIGHT: Record<string, number> = { scout: 0.6, striker: 0.8, warden: 1, breaker: 1.1, titan: 1.4 };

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
  shadow: Phaser.GameObjects.Image;
  body: Phaser.GameObjects.Image;
  gun: Phaser.GameObjects.Image;
  tag: Phaser.GameObjects.Text;
  anim: PilotAnim | null;
}

interface BayView {
  label: Phaser.GameObjects.Text;
  mech: Mech;
}

/** Sprites of a core, turret, trap or wall. */
interface StructureView {
  parts: Phaser.GameObjects.Image[];
  /** Turret head (rotates to aim). */
  head: Phaser.GameObjects.Image | null;
  level: number;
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
  private sounds!: GameAudio;
  /** Controller: the highlighted line of the build/perk menu, and which menu it belongs to. */
  private padChoice = 0;
  private padMenu = '';
  private usingPad = false;
  private lastAim = { aimAngle: 0, aimDistance: 0 };
  /** The controller crosshair (drawn on the map). */
  private reticle!: Phaser.GameObjects.Graphics;
  private player!: Pilot;
  private bots: BotBrain[] = [];
  private botsEnabled = true;
  private difficulty: BotDifficulty = 'easy';
  private settings!: GameSettings;
  private match!: Match;
  /** Team of each slot (slot 0 is the player). */
  private teams: readonly number[] = [0, 1, 2, 3];
  private paused = false;
  /** Playing online: the connection and our predicted copy of the server's match (null in single player). */
  private net: NetClient | null = null;
  private online: OnlinePlay | null = null;
  private netUnsubscribe: (() => void) | null = null;
  /** Online, once the match is over: whether our stats were saved (null until the server says). */
  private overSaved: boolean | null = null;
  /** "+100" popups under the score line. */
  private scorePopups: { text: string; at: number }[] = [];
  private matchText!: Phaser.GameObjects.Text;
  private popupText!: Phaser.GameObjects.Text;
  private countdownText!: Phaser.GameObjects.Text;
  private overlayPanel!: Panel;
  private controls!: KeyboardMouseInput;
  private fx!: Fx;
  private snowfall: Snowfall | null = null;
  private minimap!: Minimap;
  private uiCamera!: Phaser.Cameras.Scene2D.Camera;
  private cameraTarget = { x: 0, y: 0 };

  private pilotViews = new Map<number, PilotView>();
  private propSprites = new Map<number, Phaser.GameObjects.Image>();
  private propKinds = new Map<number, PropKindId>();
  private fadedProps = new Set<Phaser.GameObjects.Image>();
  /** Buildings and cars by id (kept after they are destroyed, for the rubble and wreck), and each building's damage look. */
  private boxProps = new Map<number, Prop>();
  private buildingStages = new Map<number, number>();
  private targetSprites = new Map<number, Phaser.GameObjects.Image>();
  private mechViews = new Map<number, MechView>();
  private canopyOpenUntil = new Map<number, number>();
  private wrecks: { x: number; y: number; until: number; size: number }[] = [];
  private damageNumbers = new Map<number, DamageNumber>();
  private bays: BayView[] = [];
  private groundMarks!: Phaser.GameObjects.Graphics;
  private worldOverlay!: Phaser.GameObjects.Graphics;
  /** Force field bubbles and smoke screen clouds, drawn over everything in the world. */
  private defenseGfx!: Phaser.GameObjects.Graphics;
  /** When each mech's force field was last hit (it flares). */
  private readonly shieldHitAt = new Map<number, number>();
  private waterFx!: Phaser.GameObjects.Graphics;
  private hud!: Phaser.GameObjects.Graphics;
  /** Dashed outline of the player's home base (where repairs happen); brightens while healing. */
  private homeArea: Phaser.GameObjects.Container | null = null;
  private infoText!: Phaser.GameObjects.Text;
  private scoreText!: Phaser.GameObjects.Text;
  private helpPanel!: Panel;
  private statusText!: Phaser.GameObjects.Text;
  private promptText!: Phaser.GameObjects.Text;
  private mechPanelText!: Phaser.GameObjects.Text;
  private feedText!: Phaser.GameObjects.Text;
  private bannerText!: Phaser.GameObjects.Text;
  private deathText!: Phaser.GameObjects.Text;
  private scoreboardPanel!: Panel;
  private minimapDirty = false;

  private accumulator = 0;
  private lastFrameAt = 0;
  private pendingInteract = false;
  private pendingHome = false;
  private pendingThrow = false;
  private pendingPerk = 0;
  private pickupSprites = new Map<number, Phaser.GameObjects.Image>();
  private pickupLabels = new Map<number, Phaser.GameObjects.Text>();
  private flagSprites = new Map<number, Phaser.GameObjects.Image>();
  private creatureViews = new Map<number, { body: Phaser.GameObjects.Image; shadow: Phaser.GameObjects.Image }>();
  private lastWildWarning = 0;
  private structureViews = new Map<number, StructureView>();
  /** Spot pads lit up while the player stands on one. */
  private spotPads = new Map<number, Phaser.GameObjects.Image>();
  private pendingBuild = 0;
  private buildPanel!: Panel;
  /** Tesla arcs being drawn: points along the arc and when it fades. */
  private arcs: { points: { x: number; y: number }[]; until: number }[] = [];
  /** When each team's core was last hit (ms), for warnings. */
  private coreHitAt = new Map<number, number>();
  private lastCoreWarning = 0;
  private flagLabels = new Map<number, Phaser.GameObjects.Text>();
  private perkText!: Phaser.GameObjects.Text;
  private gearText!: Phaser.GameObjects.Text;
  private podSprites = new Map<number, Phaser.GameObjects.Image>();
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

  /**
   * From the lobby: `settings` (+ the environment it rolled). Restarts (N / M / play again) also
   * pass a seed. Opened straight from a link (?play=1): saved settings, with the map and bot
   * difficulty taken from the address bar if given.
   */
  create(data: { settings?: GameSettings; seed?: number; environment?: Environment; bots?: boolean; online?: { net: NetClient; start: MatchStart } }): void {
    const online = data.online;
    const fromLink = !data.settings && !online;
    this.settings = online?.start.settings ?? data.settings ?? settingsFromUrl();
    const seed = online?.start.seed ?? data.seed ?? (fromLink ? seedFromUrl() : undefined) ?? randomSeed();
    const environment = online?.start.environment ?? data.environment ?? (fromLink ? environmentFromUrl() : undefined) ?? resolveEnvironment(this.settings);
    this.difficulty = this.settings.difficulty;
    if (!online) writeMapToUrl(seed, environment, this.difficulty);
    this.botsEnabled = data.bots ?? true;
    this.paused = false;
    this.scorePopups = [];
    this.teams = TEAM_SETUPS[this.settings.teams].teams;
    // Single player: you in slot 0, bots in the rest. Online: whoever the server says.
    const slots = online?.start.slots ?? this.teams.map((_, slot) => ({ name: pilotName(slot, this.teams), bot: slot !== 0 }));
    const setup = createMatch(this.settings, environment, seed, slots);
    this.map = setup.map;
    this.world = setup.world;
    this.match = setup.match;
    this.bots = online ? [] : setup.brains.filter((b): b is BotBrain => b !== null);
    const mySlot = online ? Math.max(0, online.start.slots.findIndex((sl) => sl.playerId === online.net.you)) : 0;
    this.player = this.world.pilots.find((p) => p.slot === mySlot) ?? this.world.pilots[0];
    this.net = online?.net ?? null;
    this.online = online ? new OnlinePlay(online.net, setup, this.player.id) : null;
    this.sounds = new GameAudio(this.world, this.match, () => this.player, (id) => this.propKinds.get(id));
    audio.setAmbience(this.map.environment);
    music.set('battle');
    this.netUnsubscribe?.();
    this.netUnsubscribe = online ? online.net.on((msg) => this.onNetMessage(msg)) : null;
    // Snapshots that arrived while this scene was being set up.
    if (online) for (const msg of online.net.release()) this.onNetMessage(msg);
    this.overSaved = null;
    this.showHelp = prefs.helpAtStart;
    this.podSprites.clear();
    this.accumulator = 0;
    this.lastFrameAt = 0;
    this.pendingInteract = false;
    this.pendingHome = false;
    this.pendingThrow = false;
    this.pendingPerk = 0;
    this.pendingBuild = 0;
    this.structureViews.clear();
    this.spotPads.clear();
    this.arcs = [];
    this.coreHitAt.clear();
    this.lastCoreWarning = 0;
    this.pickupSprites.clear();
    this.pickupLabels.clear();
    this.flagSprites.clear();
    this.flagLabels.clear();
    this.creatureViews.clear();
    this.lastWildWarning = 0;
    this.killFeed = [];
    this.banner = null;
    this.lastDeath = null;
    this.hurt = 0;
    this.pilotViews.clear();
    this.propSprites.clear();
    this.propKinds.clear();
    this.fadedProps.clear();
    for (const id of this.buildingStages.keys()) this.dropBuildingTexture(id);
    this.boxProps.clear();
    this.buildingStages.clear();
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
      worldObjects.push(placeUpright(this.add.image(d.x, d.y, d.key), d.key).setScale(d.scale).setDepth(d.flat ? DEPTH_WATER_FX + 0.5 : depthFor(d.y)));
    }
    for (const pod of this.world.pods) {
      const key = pod.full ? 'pod_full' : 'pod_half';
      const sprite = placeUpright(this.add.image(pod.x, pod.y, key), key).setScale(1 / ART_RES).setDepth(depthFor(pod.y));
      this.podSprites.set(pod.id, sprite);
      worldObjects.push(sprite);
    }
    for (const flag of this.world.flags) {
      const key = `flag${flag.team % TEAM_COLORS.length}_0`;
      const sprite = placeUpright(this.add.image(flag.x, flag.y, key), key).setScale(1 / FLAG_ART_RES);
      const label = this.nameTag();
      this.flagSprites.set(flag.team, sprite);
      this.flagLabels.set(flag.team, label);
      worldObjects.push(sprite, label);
    }
    for (const pk of this.world.pickups) {
      const key = `pickup_${pk.item}`;
      const sprite = placeUpright(this.add.image(pk.x, pk.y, key), key).setScale(1 / PICKUP_ART_RES).setDepth(depthFor(pk.y));
      const label = this.nameTag();
      this.pickupSprites.set(pk.id, sprite);
      this.pickupLabels.set(pk.id, label);
      worldObjects.push(sprite, label);
    }
    for (const base of this.world.bases) {
      for (const spot of base.spots) {
        const pad = this.add.image(spot.x, spot.y, `spot${base.team % TEAM_COLORS.length}`).setScale(1 / STRUCT_ART_RES).setDepth(DEPTH_SCORCH + 2);
        this.spotPads.set(spot.id, pad);
        worldObjects.push(pad);
      }
      const key = `terminal${base.team % TEAM_COLORS.length}`;
      worldObjects.push(placeUpright(this.add.image(base.terminalX, base.terminalY, key), key).setScale(1 / STRUCT_ART_RES).setDepth(depthFor(base.terminalY)));
    }
    for (const den of this.world.dens) {
      const spot = this.denDecalSpot(den.x, den.y, den.species === 'alligator');
      worldObjects.push(this.add.image(spot.x, spot.y, `den_${den.species}`).setScale(1 / CREATURE_ART_RES).setDepth(DEPTH_SCORCH + 1));
    }
    for (const c of this.world.creatures) {
      const key = `creature_${c.species}_0`;
      const view = {
        shadow: this.add.image(c.x, c.y, 'shadow').setDepth(DEPTH_SHADOWS).setScale(c.radius * 0.03, c.radius * 0.016),
        body: placeUpright(this.add.image(c.x, c.y, key), key).setScale(1 / CREATURE_ART_RES),
      };
      this.creatureViews.set(c.id, view);
      worldObjects.push(view.shadow, view.body);
    }
    for (const t of this.world.targets) {
      const sprite = placeUpright(this.add.image(t.x, t.y, 'target'), 'target').setDepth(depthFor(t.y));
      this.targetSprites.set(t.id, sprite);
      worldObjects.push(sprite);
    }
    for (const m of this.world.mechs) worldObjects.push(...this.buildMechView(m));
    for (const p of this.world.pilots) worldObjects.push(...this.buildPilotView(p));
    this.worldOverlay = this.add.graphics().setDepth(DEPTH_OVERLAY - 1);
    this.defenseGfx = this.add.graphics().setDepth(DEPTH_OVERLAY - 3);
    worldObjects.push(this.defenseGfx);
    this.reticle = this.add.graphics().setDepth(DEPTH_OVERLAY + 5);
    this.fx = new Fx(this);
    this.fx.setEnvironment(this.map.environment);
    worldObjects.push(this.worldOverlay, this.reticle, ...this.fx.objects);
    this.snowfall = this.map.environment === 'snow' ? new Snowfall(this) : null;
    if (this.snowfall) worldObjects.push(this.snowfall.graphics);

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
    this.helpPanel = new Panel(this, { font: FONT, size: 13, rowHeight: 21, padding: 12, backgroundAlpha: 0.78 }).setOrigin(0, 0);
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
    this.scoreboardPanel = new Panel(this, { font: FONT, backgroundAlpha: 0.95 });
    this.matchText = this.add.text(0, 12, '', { ...textStyle, fontSize: '22px', fontStyle: 'bold' }).setOrigin(0.5, 0).setShadow(1, 1, '#000', 3);
    this.popupText = this.add.text(0, 66, '', { ...textStyle, fontSize: '18px', fontStyle: 'bold', color: '#f5c542', align: 'center' }).setOrigin(0.5, 0).setShadow(1, 1, '#000', 3).setLineSpacing(2);
    this.countdownText = this.add.text(0, 0, '', { ...textStyle, fontSize: '96px', fontStyle: 'bold', color: '#f5c542' }).setOrigin(0.5).setShadow(3, 3, '#000', 6);
    this.overlayPanel = new Panel(this, { font: FONT, size: 16, rowHeight: 30, padding: 26, backgroundAlpha: 0.95 });
    this.buildPanel = new Panel(this, { font: FONT, size: 13, rowHeight: 22, padding: 12, backgroundAlpha: 0.88 }).setOrigin(0.5, 1);
    this.perkText = this.add
      .text(0, 0, '', { ...textStyle, fontFamily: 'Consolas, Menlo, monospace', fontSize: '14px', align: 'left', backgroundColor: 'rgba(20,16,4,0.82)', padding: { x: 14, y: 10 } })
      .setOrigin(1, 1)
      .setLineSpacing(5)
      .setVisible(false);
    this.gearText = this.add.text(16, 0, '', { ...textStyle, fontSize: '13px' }).setShadow(1, 1, '#000', 2);
    const hudObjects = [
      this.perkText,
      this.gearText,
      ...this.minimap.objects,
      this.hud,
      this.infoText,
      this.scoreText,
      this.statusText,
      this.helpPanel.container,
      this.promptText,
      this.mechPanelText,
      this.feedText,
      this.bannerText,
      this.deathText,
      this.scoreboardPanel.container,
      this.matchText,
      this.popupText,
      this.countdownText,
      this.overlayPanel.container,
      this.buildPanel.container,
    ];
    this.uiCamera = this.cameras.add(0, 0, this.scale.width, this.scale.height);
    this.gradeCamera(cam);
    cam.ignore(hudObjects);
    this.uiCamera.ignore(worldObjects);

    this.controls = new KeyboardMouseInput(this);
    // Exposed for automated play-tests and debugging in the browser console.
    (window as unknown as { mechArena: unknown }).mechArena = { world: this.world, player: this.player, scene: this };
    this.layout();
    document.getElementById('loading')?.classList.add('hidden');
    this.scale.on('resize', this.layout, this);
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.layout, this);
      this.netUnsubscribe?.();
      this.netUnsubscribe = null;
      this.sounds.stop();
      audio.setAmbience(null);
    });
  }

  /** Messages from the server while playing online. */
  private onNetMessage(msg: ServerMessage): void {
    if (!this.online) return;
    switch (msg.type) {
      case 'snap':
        this.online.receive(msg.snap);
        break;
      case 'over':
        this.overSaved = msg.saved;
        break;
      case 'room':
        // The host took everyone back to the room for the next match.
        if (msg.room.phase === 'lobby') this.scene.start('online');
        break;
      case 'error':
        if (this.net?.lost) {
          this.showBanner('Lost the connection to the game server', '#ff6b5e', 4000);
          this.time.delayedCall(2500, () => this.scene.start('online'));
        } else this.showBanner(msg.message, '#ff9a7a', 3000);
        break;
    }
  }

  /** The team setup's name (online, without the single-player "you + a bot" note). */
  private setupName(): string {
    const name = TEAM_SETUPS[this.settings.teams].name;
    return this.online ? name.split('(')[0].trim() : name;
  }

  /** Online: leave the room and go back to the online menu. */
  private leaveOnline(): void {
    this.net?.leaveRoom();
    this.scene.start('online');
  }

  /** Any world object created after setup must be hidden from the HUD camera. */
  private addWorld<T extends Phaser.GameObjects.GameObject>(obj: T): T {
    this.uiCamera?.ignore(obj);
    return obj;
  }

  update(): void {
    const myMech = this.world.mechById(this.player.mechId);
    const ground = myMech ?? this.player;
    const over = this.match.phase === 'over';
    const actions = this.controls.read(ground.x, ground.y, over ? 'results' : this.paused ? 'pause' : 'none');
    // The settings screen is open on top (or just closed this frame): its keys aren't for the game.
    if (this.scene.isActive('settings') || this.game.loop.frame - settingsClosedFrame <= 1) {
      Object.assign(actions, { zoom: 0, newMap: false, nextEnvironment: false, toggleHelp: false, toggleBots: false, number: 0, scoreboard: false, pause: false, endMatch: false, lobby: false, confirm: false, settings: false, menuMove: 0, menuPick: false });
      actions.input = { ...actions.input, moveX: 0, moveY: 0, fire: false, fire2: false, jet: false, interact: false, home: false, throw: false };
    }
    if (actions.settings) this.scene.launch('settings', { from: 'game' });
    const practice = this.settings.mode === 'practice';
    this.usingPad = actions.usingPad;
    this.input.setDefaultCursor(actions.usingPad ? 'none' : 'crosshair');
    if (actions.usingPad) this.aimAssist(actions.input, ground.x, ground.y);
    this.lastAim = { aimAngle: actions.input.aimAngle, aimDistance: actions.input.aimDistance };
    // Controller: D-pad ↑ ↓ moves through the build or perk menu, Y picks (as its number key would).
    const padItems = this.padMenuItems();
    if (padItems.key !== this.padMenu) {
      this.padMenu = padItems.key;
      this.padChoice = 0;
    }
    if (padItems.count > 0) {
      if (actions.menuMove) this.padChoice = (this.padChoice + actions.menuMove + padItems.count) % padItems.count;
      if (actions.menuPick) actions.number = this.padChoice + 1;
    }
    // Results screen: Enter plays again on a new map, L goes back to the lobby.
    if (this.online) {
      // Online the match never stops for anyone: Esc just opens a menu. The host ends it or takes everyone back to the room.
      const host = this.net?.isHost ?? false;
      if (over && actions.confirm && host) this.net?.send({ type: 'toLobby' });
      if ((over || this.paused) && actions.lobby) return this.leaveOnline();
      if (!over && actions.pause) this.paused = !this.paused;
      if (this.paused && actions.endMatch && host) {
        this.paused = false;
        this.net?.send({ type: 'end' });
      }
    } else {
      if (over && actions.confirm) return this.restartMatch();
      if ((over || this.paused) && actions.lobby) return this.toLobby();
      if (!over && actions.pause) this.paused = !this.paused;
      if (this.paused && actions.endMatch) {
        this.paused = false;
        this.match.end();
      }
    }
    if (practice && !this.online && (actions.newMap || actions.nextEnvironment)) {
      // N: new map in a random environment. M: new map in the next environment.
      const current = ENVIRONMENTS.indexOf(this.map.environment);
      const environment = actions.nextEnvironment
        ? ENVIRONMENTS[(current + 1) % ENVIRONMENTS.length]
        : ENVIRONMENTS[Math.floor(Math.random() * ENVIRONMENTS.length)];
      // Show the "generating" message first, then build the new map.
      const loading = document.getElementById('loading');
      if (loading) {
        loading.textContent = `Generating ${environment}…`;
        loading.classList.remove('hidden');
      }
      this.scene.pause();
      setTimeout(() => this.scene.restart({ settings: { ...this.settings, difficulty: this.difficulty }, seed: randomSeed(), bots: this.botsEnabled, environment }), 50);
      return;
    }
    if (actions.toggleHelp) this.showHelp = !this.showHelp;
    if (practice && !this.online && actions.toggleBots) {
      this.botsEnabled = !this.botsEnabled;
      this.showBanner(this.botsEnabled ? 'Enemy bots ON' : 'Enemy bots OFF (they stay where they are)', '#e8eedd');
    }
    // Number keys: build at a build spot (Base Defense); otherwise 1 / 2 / 3 pick a perk while one
    // is waiting, or (in practice) set the bots' difficulty.
    const difficulty = actions.number >= 1 && actions.number <= 3 ? BOT_DIFFICULTIES[actions.number - 1] : null;
    if (actions.number && this.world.buildTargetFor(this.player)) {
      this.pendingBuild = actions.number;
    } else if (difficulty && this.player.perkOffers.length > 0) {
      this.pendingPerk = actions.number;
    } else if (practice && !this.online && difficulty && difficulty !== this.difficulty) {
      this.difficulty = difficulty;
      for (const bot of this.bots) bot.setDifficulty(this.difficulty);
      writeMapToUrl(this.map.seed, this.map.environment, this.difficulty);
      this.showBanner(`Bots: ${DIFFICULTY_NAMES[this.difficulty]}`, '#e8eedd', 1500);
    }
    this.showScoreboard = actions.scoreboard;
    if (actions.zoom !== 0) this.zoomScale = Phaser.Math.Clamp(this.zoomScale * (actions.zoom > 0 ? 1.15 : 1 / 1.15), 0.5, 2);
    // Fixed-rate simulation: identical to what the multiplayer server will run.
    // Uses the real elapsed time (not Phaser's smoothed delta) so slow computers don't run in slow motion.
    const now = performance.now();
    const realDt = this.lastFrameAt ? Math.min((now - this.lastFrameAt) / 1000, 0.25) : 0;
    this.lastFrameAt = now;
    if (this.online) {
      this.updateOnline(actions, realDt);
      return;
    }
    // Frozen while paused, during the countdown and after the final whistle.
    const live = this.match.running && !this.paused;
    const dt = this.paused ? 0 : realDt;
    if (live) {
      if (actions.input.interact) this.pendingInteract = true;
      if (actions.input.home) this.pendingHome = true;
      if (actions.input.throw) this.pendingThrow = true;
      this.accumulator += dt;
    }
    while (live && this.accumulator >= SIM_DT) {
      // A key press counts once, on the first simulation tick after it happened.
      const inputs = new Map<number, PlayerInput>([
        [this.player.id, { ...actions.input, interact: this.pendingInteract, home: this.pendingHome, throw: this.pendingThrow, perk: this.pendingPerk, build: this.pendingBuild }],
      ]);
      this.pendingThrow = false;
      this.pendingPerk = 0;
      this.pendingBuild = 0;
      this.pendingInteract = false;
      this.pendingHome = false;
      for (const bot of this.bots) inputs.set(bot.pilotId, this.botsEnabled ? bot.think(this.world, SIM_DT) : NO_INPUT);
      this.world.step(SIM_DT, inputs);
      this.accumulator -= SIM_DT;
    }
    for (const event of this.world.drainEvents()) this.handleEvent(event);
    this.match.update(dt);
    for (const event of this.match.drainEvents()) this.handleMatchEvent(event);
    this.render(dt);
  }

  /**
   * Online: load what the server sent, then play our own ticks straight away (they go to the server
   * too). The match never pauses; the server runs the clock.
   */
  private updateOnline(actions: FrameActions, dt: number): void {
    const online = this.online!;
    const { events, matchEvents } = online.catchUp();
    if (!online.ready) this.showBanner('Connecting to the match…', '#e8eedd', 500);
    else if (this.net && !this.net.connected) this.showBanner('Connection lost: reconnecting…', '#ff9a7a', 500);
    const live = this.match.running && online.ready;
    if (live) {
      if (actions.input.interact) this.pendingInteract = true;
      if (actions.input.home) this.pendingHome = true;
      if (actions.input.throw) this.pendingThrow = true;
      this.accumulator += dt;
    } else this.accumulator = 0;
    while (live && this.accumulator >= SIM_DT) {
      const input: PlayerInput = { ...actions.input, interact: this.pendingInteract, home: this.pendingHome, throw: this.pendingThrow, perk: this.pendingPerk, build: this.pendingBuild };
      this.pendingThrow = false;
      this.pendingPerk = 0;
      this.pendingBuild = 0;
      this.pendingInteract = false;
      this.pendingHome = false;
      for (const event of online.tick(input)) this.handleEvent(event);
      this.accumulator -= SIM_DT;
    }
    for (const event of events) this.handleEvent(event);
    for (const event of matchEvents) this.handleMatchEvent(event);
    // Draw with the corrections still gliding in.
    online.beginRender(dt);
    this.render(dt);
    online.endRender();
  }

  /** Brings every sprite and the HUD up to date with the world. */
  private render(dt: number): void {
    this.syncMechs(dt);
    this.drawDefenses();
    this.syncPilots();
    this.syncTargets();
    this.syncCreatures();
    this.syncPods();
    this.syncPickups();
    this.syncFlags();
    this.syncStructures();
    this.updateWrecks();
    const focus = this.world.mechById(this.player.mechId) ?? this.player;
    this.fadeCanopiesNear(focus.x, focus.y, this.player.alive);
    this.updateCamera();
    this.fx.update(dt, this.world.bullets);
    this.snowfall?.update(this.cameras.main.worldView, dt);
    this.drawWater();
    if (this.minimapDirty) {
      this.minimap.paint();
      this.minimapDirty = false;
    }
    this.hurt = Math.max(0, this.hurt - dt * 1.6);
    this.drawHud();
    this.drawReticle();
    if (this.paused && !this.online) audio.stopLoops();
    else {
      const view = this.cameras.main.worldView;
      this.sounds.frame({ centerX: view.centerX, centerY: view.centerY, width: view.width }, dt);
    }
  }

  /** The menu the controller's D-pad works on right now: the build menu, or a perk choice. */
  private padMenuItems(): { key: string; count: number } {
    if (this.match.phase === 'over' || this.paused) return { key: '', count: 0 };
    const at = this.world.buildTargetFor(this.player);
    if (at) {
      const built = at.spot ? this.world.structureById(at.spot.structureId) : this.world.coreOf(this.player.team);
      const key = `build:${at.spot?.id ?? 'terminal'}:${built?.id ?? 'empty'}`;
      return { key, count: built ? 2 : BUILD_MENU.length };
    }
    const offer = this.player.perkOffers[0];
    if (offer) return { key: `perk:${this.player.perkOffers.length}:${offer.join()}`, count: offer.length };
    return { key: '', count: 0 };
  }

  /**
   * Controller aim help: a thumbstick isn't a mouse, so the aim leans onto an enemy close to where
   * it points (within about 10°), at that enemy's distance (so grenades land on it).
   */
  private aimAssist(input: PlayerInput, x: number, y: number): void {
    const strength = AIM_ASSIST_STRENGTH[prefs.aimAssist];
    if (strength.pull === 0) return;
    const team = this.player.team;
    const range = 650;
    const candidates: { x: number; y: number }[] = [];
    // The aim point sits on the middle of a body as drawn (the shot then goes for that body).
    const body = (x: number, y: number, alt: number, height: number) => ({ x, y: y - alt - height * 0.5 + AIM_HEIGHT });
    // Nothing inside a smoke screen can be locked onto.
    const hidden = (x: number, y: number) => this.world.inSmoke(x, y);
    for (const p of this.world.pilots) if (p.alive && p.mechId === null && p.team !== team && !hidden(p.x, p.y)) candidates.push(body(p.x, p.y, p.altitude, PILOT.height));
    for (const m of this.world.mechs) if (m.alive && m.pilotId !== null && this.world.mechTeam(m) !== team && !hidden(m.x, m.y)) candidates.push(body(m.x, m.y, m.altitude, m.def.height));
    for (const c of this.world.creatures) if (c.alive) candidates.push(c);
    for (const t of this.world.targets) if (t.alive) candidates.push(t);
    for (const st of this.world.structures) if (st.alive && st.maxHp > 0 && st.team !== team) candidates.push(st);
    let best: { angle: number; dist: number; off: number } | null = null;
    for (const c of candidates) {
      const dist = Math.hypot(c.x - x, c.y - y);
      if (dist < 20 || dist > range) continue;
      const angle = Math.atan2(c.y - y, c.x - x);
      const off = Math.abs(Phaser.Math.Angle.Wrap(angle - input.aimAngle));
      // Wider for close things (they cover more of the view).
      const allowed = (0.17 + 18 / dist) * strength.angle;
      if (off > allowed) continue;
      if (!best || off / allowed + dist / range < best.off) best = { angle, dist, off: off / allowed + dist / range };
    }
    if (!best) return;
    input.aimAngle += Phaser.Math.Angle.Wrap(best.angle - input.aimAngle) * strength.pull;
    input.aimDistance = best.dist;
  }

  /** The key (or controller button) for the mech's defence. */
  private defenseKey(): string {
    return this.usingPad ? 'B' : 'G';
  }

  /** Force field bubbles round mechs, and smoke screen clouds thick enough to hide a mech. */
  private drawDefenses(): void {
    const g = this.defenseGfx.clear();
    const now = this.time.now;
    const t = now / 1000;
    for (const m of this.world.mechs) {
      if (!m.alive || m.shieldTime <= 0) continue;
      // Blinks as it runs out; flares when hit.
      if (m.shieldTime < 1 && Math.floor(t * 10) % 2 === 0) continue;
      const flare = Math.max(0, 1 - (now - (this.shieldHitAt.get(m.id) ?? -1e9)) / 250);
      const cy = m.y - m.altitude - m.def.height * 0.45;
      const rx = m.def.radius * 1.35 + 4;
      const ry = m.def.height * 0.62 + 6;
      const pulse = 0.5 + 0.5 * Math.sin(t * 6 + m.id);
      g.fillStyle(0x6fd8ff, 0.12 + 0.05 * pulse + 0.25 * flare).fillEllipse(m.x, cy, rx * 2, ry * 2);
      g.lineStyle(1.6, 0xbff2ff, 0.55 + 0.25 * pulse + 0.4 * flare).strokeEllipse(m.x, cy, rx * 2, ry * 2);
      g.lineStyle(1, 0xffffff, 0.35 + 0.4 * flare).strokeEllipse(m.x - rx * 0.25, cy - ry * 0.3, rx * 0.8, ry * 0.5);
    }
    for (const s of this.world.smokes) {
      const age = s.duration - s.life;
      const fade = Math.min(1, age / 0.4) * Math.min(1, s.life / 1.5);
      const spread = 0.55 + 0.45 * Math.min(1, age / 0.8);
      // A clump of puffs, each drifting slowly round the middle and gently swelling: a shadowed
      // underside, the body, then a lit top, back to front so the cloud looks rounded.
      const puffs: { x: number; y: number; r: number; a: number }[] = [];
      for (let i = 0; i < 16; i++) {
        const a = i * 2.4 + s.id + t * (0.15 + (i % 3) * 0.05);
        const d = s.radius * spread * (i < 5 ? 0.25 : i < 11 ? 0.55 : 0.8);
        const r = s.radius * spread * (i < 5 ? 0.55 : 0.45) * (1 + 0.06 * Math.sin(t * 1.3 + i));
        puffs.push({ x: s.x + Math.cos(a) * d, y: s.y - 20 + Math.sin(a) * d * 0.7, r, a: (i < 5 ? 0.92 : 0.75) * fade });
      }
      puffs.sort((p, q) => p.y - q.y);
      for (const p of puffs) {
        g.fillStyle(0x8e959b, p.a).fillCircle(p.x + p.r * 0.08, p.y + p.r * 0.12, p.r);
        g.fillStyle(0xc4c9cd, p.a).fillCircle(p.x, p.y, p.r * 0.92);
        g.fillStyle(0xe6e9eb, p.a * 0.8).fillCircle(p.x - p.r * 0.22, p.y - p.r * 0.25, p.r * 0.55);
      }
    }
  }

  /** Controller rumble: getting hit, big blasts nearby, losing your mech. */
  private rumbleFor(event: GameEvent): void {
    const me = this.player;
    const myMech = this.world.mechById(me.mechId);
    const focus = myMech ?? me;
    if (event.type === 'hit' && (event.targetId === me.id || event.targetId === myMech?.id)) {
      const scale = myMech ? myMech.maxHp : me.maxHp;
      gamepad.rumble(0.25 + Math.min(0.6, (event.damage / scale) * 6), 110);
    } else if (event.type === 'explosion') {
      const d = Math.hypot(event.x - focus.x, event.y - focus.y);
      if (d < 260) gamepad.rumble(0.7 * (1 - d / 260) * Math.min(1, event.radius / 40), 180);
    } else if (event.type === 'mechDestroyed' && event.pilotId === me.id) gamepad.rumble(1, 450);
    else if (event.type === 'shot' && myMech && event.ownerId === me.id && (event.kind === 'shell' || event.kind === 'rail' || event.kind === 'rocket')) gamepad.rumble(0.35, 90);
  }

  /** A key's name in menus, or its controller button while a controller is in use. */
  private padKey(key: string, button: string): string {
    return this.usingPad ? button : key;
  }

  /** The controller crosshair: where the shots go. */
  private drawReticle(): void {
    const g = this.reticle;
    g.clear();
    const ground = this.world.mechById(this.player.mechId) ?? this.player;
    if (!this.usingPad || !this.player.alive || this.match.phase === 'over') return;
    const { aimAngle, aimDistance } = this.lastAim;
    // Kept inside the view (aim assist can lock onto something near the edge).
    const view = this.cameras.main.worldView;
    const x = Phaser.Math.Clamp(ground.x + Math.cos(aimAngle) * aimDistance, view.left + 16, view.right - 16);
    const y = Phaser.Math.Clamp(ground.y + Math.sin(aimAngle) * aimDistance - AIM_HEIGHT, view.top + 16, view.bottom - 16);
    g.lineStyle(2, 0x000000, 0.5).strokeCircle(x, y, 11);
    g.lineStyle(1.5, 0xffffff, 0.95).strokeCircle(x, y, 10);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) g.lineBetween(x + dx * 6, y + dy * 6, x + dx * 15, y + dy * 15);
    g.fillStyle(0xffffff, 1).fillCircle(x, y, 1.5);
  }

  // ───────────────────────────── events ─────────────────────────────

  private handleEvent(event: GameEvent): void {
    this.sounds.event(event);
    if (this.usingPad) this.rumbleFor(event);
    this.fx.handle(event);
    const now = this.time.now;
    switch (event.type) {
      case 'propHit':
        if (this.boxProps.has(event.propId)) this.hitBoxProp(event.propId);
        else this.shakeTree(event.propId);
        break;
      case 'propDestroyed':
        this.removeProp(event.propId, event.angle);
        break;
      case 'explosion':
        this.scorch(event.x, event.y, event.radius);
        break;
      case 'shot':
        this.kickBack(event);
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
          const h = this.hatchOf(mech);
          view.anim = { fromX: h.hatchX, fromY: h.groundY, fromLift: h.lift, start: now, duration: CLIMB_DOWN_MS, arc: 0 };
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
      case 'podTaken': {
        this.fx.flash(event.x, event.y, event.full ? 0xffd166 : 0x5be37d, 10);
        const mine = event.targetId === this.player.id || event.targetId === this.player.mechId;
        const label = event.full ? 'FULL HEAL' : '+50% HEALTH';
        const text = this.addWorld(
          this.add
            .text(event.x, event.y - 22, label, { fontFamily: FONT, fontSize: mine ? '10px' : '8px', fontStyle: 'bold', color: event.full ? '#ffd166' : '#7dffa0', stroke: '#000', strokeThickness: 2 })
            .setOrigin(0.5)
            .setResolution(4)
            .setDepth(DEPTH_OVERLAY + 2),
        );
        this.floatAway(text);
        break;
      }
      case 'recalled': {
        const pilot = this.world.pilotById(event.pilotId);
        this.fx.flash(event.fromX, event.fromY, 0x9ad1ff, 8);
        if (pilot) this.fx.flash(pilot.x, pilot.y, 0x9ad1ff, 8);
        break;
      }
      case 'respawn':
        if (event.targetId === this.player.id) this.lastDeath = null;
        break;
      case 'pickupTaken': {
        const color = PICKUP_COLORS[event.item];
        this.fx.flash(event.x, event.y, hexToNumber(color), 10);
        const mine = event.takerId === this.player.id;
        const mech = this.world.mechById(event.mechId);
        let label = pickupName(event.item);
        if (event.kind === 'weapon' && mech?.special) label += `  ×${mech.special.shots}`;
        else if (event.kind === 'upgrade' && mech) {
          const id = event.item as keyof typeof UPGRADES;
          label = `${UPGRADES[id].name} ${'▮'.repeat(mech.upgrades[id])}`;
        }
        const text = this.addWorld(
          this.add
            .text(event.x, event.y - 24, label.toUpperCase(), { fontFamily: FONT, fontSize: mine ? '10px' : '8px', fontStyle: 'bold', color, stroke: '#000', strokeThickness: 2 })
            .setOrigin(0.5)
            .setResolution(4)
            .setDepth(DEPTH_OVERLAY + 2),
        );
        this.floatAway(text);
        if (mine && event.kind === 'weapon') this.showBanner(`${pickupName(event.item)}  (right click)\n${SPECIAL_WEAPONS[event.item as keyof typeof SPECIAL_WEAPONS].blurb}`, color, 3000);
        if (mine && event.kind === 'gear') {
          const item = event.item as GearId;
          const key = item === 'shield' || item === 'smoke' ? `  (${this.defenseKey()})` : '';
          this.showBanner(`${GEAR[item].name}${key}\n${GEAR[item].blurb}`, color, 2600);
        }
        break;
      }
      case 'repairKitUsed': {
        const mech = this.world.mechById(event.mechId);
        if (mech) this.fx.flash(mech.x, mech.y - mech.def.height * 0.5, 0xffd23f, mech.def.radius);
        if (mech && mech.pilotId === this.player.id) this.showBanner(`Repair kit used  +${Math.round(event.amount)}`, '#ffd866', 1500);
        break;
      }
      case 'forceField': {
        const mech = this.world.mechById(event.mechId);
        if (mech && event.up) this.fx.flash(mech.x, mech.y - mech.def.height * 0.5, 0x6fd8ff, mech.def.radius * 1.4);
        break;
      }
      case 'shieldHit':
        this.shieldHitAt.set(event.mechId, this.time.now);
        break;
      case 'smoke':
        this.fx.smokeBurst(event.x, event.y);
        break;
      case 'emp': {
        const mech = this.world.mechById(event.mechId);
        if (mech) this.fx.flash(mech.x, mech.y - mech.def.height * 0.5, 0x6f9bff, mech.def.radius);
        if (mech && mech.pilotId === this.player.id) this.showBanner(`EMP! Weapons and thrusters down for ${event.seconds} s`, '#8fb3ff', 2000);
        break;
      }
      case 'specialEmpty': {
        const mech = this.world.mechById(event.mechId);
        if (mech && mech.pilotId === this.player.id) this.showBanner('Crate weapon empty: back to your own secondary', '#e8eedd', 1800);
        break;
      }
      case 'levelUp': {
        const pilot = this.world.pilotById(event.pilotId);
        if (!pilot) break;
        this.fx.flash(pilot.x, pilot.y, 0xf5c542, 12);
        if (pilot.id === this.player.id) this.showBanner(`LEVEL ${event.level}!  Choose a perk with 1 / 2 / 3`, '#f5c542', 3000);
        break;
      }
      case 'flagTaken': {
        const who = event.pilotId === this.player.id ? 'You' : this.pilotName(event.pilotId);
        const ours = event.team === this.player.team;
        this.pushFeed(`${who} took the ${TEAM_NAMES[event.team]} flag`, ours || event.pilotId === this.player.id);
        if (event.pilotId === this.player.id) this.showBanner('You have their flag!  Bring it to your own flag', '#f5c542', 3000);
        else if (ours) this.showBanner(`${who} took your flag!`, '#ff6b5e', 2500);
        else this.showBanner(`${who} has the ${TEAM_NAMES[event.team]} flag!`, teamColor(this.player.team), 2000);
        break;
      }
      case 'flagDropped': {
        const who = event.pilotId === this.player.id ? 'You' : event.pilotId !== null ? this.pilotName(event.pilotId) : 'Someone';
        this.pushFeed(`${who} dropped the ${TEAM_NAMES[event.team]} flag`, event.team === this.player.team);
        if (event.team === this.player.team) this.showBanner('Your flag is down!  Touch it to send it home', '#ff6b5e', 2500);
        break;
      }
      case 'flagReturned': {
        const who = event.pilotId === null ? null : event.pilotId === this.player.id ? 'You' : this.pilotName(event.pilotId);
        this.pushFeed(who ? `${who} returned the ${TEAM_NAMES[event.team]} flag` : `The ${TEAM_NAMES[event.team]} flag went home`, event.team === this.player.team);
        const flag = this.world.flagOf(event.team);
        if (flag) this.fx.flash(flag.homeX, flag.homeY, hexToNumber(teamColor(event.team)), 12);
        break;
      }
      case 'flagCaptured': {
        const capturer = this.world.pilotById(event.pilotId);
        const who = event.pilotId === this.player.id ? 'You' : this.pilotName(event.pilotId);
        this.pushFeed(`${who} captured the ${TEAM_NAMES[event.team]} flag!`, true);
        this.fx.flash(event.x, event.y, 0xf5c542, 20);
        this.fx.explosion(event.x, event.y - 20, 18);
        if (capturer) {
          const scorer = TEAM_NAMES[capturer.team].toUpperCase();
          this.showBanner(`${scorer} TEAM SCORES!\n${who} captured the flag`, teamColor(capturer.team), 3000);
        }
        break;
      }
      case 'creatureAttack': {
        this.fx.bite(event.x, event.y - 8);
        const onMe = event.targetId === this.player.id || event.targetId === this.player.mechId;
        if (onMe && now - this.lastWildWarning > 8000) {
          this.lastWildWarning = now;
          const name = CREATURES[event.species].name.toLowerCase();
          this.showBanner(event.targetId === this.player.id ? `${article(name, true)} ${name} is attacking you!` : `${article(name, true)} ${name} is attacking your mech!`, '#ff9a7a', 1600);
        }
        break;
      }
      case 'creatureKilled': {
        const view = this.creatureViews.get(event.creatureId);
        if (view) {
          const corpse = this.addWorld(
            placeUpright(this.add.image(event.x, event.y, view.body.texture.key), view.body.texture.key)
              .setScale(1 / CREATURE_ART_RES)
              .setFlipX(view.body.flipX)
              .setTint(0x6a5040)
              .setDepth(depthFor(event.y) - 0.01),
          );
          this.tweens.add({ targets: corpse, scaleY: (1 / CREATURE_ART_RES) * 0.55, duration: 300 });
          this.tweens.add({ targets: corpse, alpha: 0, delay: 2500, duration: 1500, onComplete: () => corpse.destroy() });
        }
        this.fx.bite(event.x, event.y - 6);
        const name = CREATURES[event.species].name.toLowerCase();
        if (event.killerId === this.player.id) {
          this.pushFeed(`You killed ${article(name)} ${name}`, true);
          const text = this.addWorld(
            this.add
              .text(event.x, event.y - 24, `+${creatureXp(event.species)} XP`, { fontFamily: FONT, fontSize: '9px', fontStyle: 'bold', color: '#c9f27a', stroke: '#000', strokeThickness: 2 })
              .setOrigin(0.5)
              .setResolution(4)
              .setDepth(DEPTH_OVERLAY + 2),
          );
          this.floatAway(text);
        } else if (event.killerId !== null && event.species !== 'rat') this.pushFeed(`${this.pilotName(event.killerId)} killed ${article(name)} ${name}`, false);
        break;
      }
      case 'perkChosen':
        if (event.pilotId === this.player.id) this.showBanner(`Perk: ${PERKS[event.perk].name}\n${PERKS[event.perk].blurb}`, '#f5c542', 2500);
        break;
      case 'structureBuilt': {
        this.fx.flash(event.x, event.y, hexToNumber(teamColor(event.team)), 14);
        this.floatLabel(event.x, event.y - 34, `${STRUCTURES[event.kind].name.toUpperCase()} BUILT`, '#9ad1ff', event.pilotId === this.player.id);
        if (event.pilotId !== this.player.id && event.team === this.player.team) this.pushFeed(`${this.pilotName(event.pilotId)} built a ${STRUCTURES[event.kind].name.toLowerCase()}`, false);
        break;
      }
      case 'structureUpgraded': {
        this.fx.flash(event.x, event.y, 0xf5c542, 12);
        this.floatLabel(event.x, event.y - 34, `LEVEL ${event.level}`, '#f5c542', event.pilotId === this.player.id);
        break;
      }
      case 'structureSold':
        this.fx.flash(event.x, event.y, 0xc9d6b8, 10);
        this.floatLabel(event.x, event.y - 30, `SOLD  +${event.refund} CREDITS`, '#c9f27a', event.pilotId === this.player.id);
        break;
      case 'structureDestroyed':
        this.onStructureDestroyed(event);
        break;
      case 'coreUpgraded': {
        const core = this.world.coreOf(event.team);
        const what = `${CORE_UPGRADES[event.upgrade].name} level ${event.level}`;
        if (core) this.fx.flash(core.x, core.y - 30, hexToNumber(teamColor(event.team)), 22);
        if (event.pilotId === this.player.id) this.showBanner(`${what}!`, '#9ad1ff', 2000);
        else if (event.team === this.player.team) this.pushFeed(`${this.pilotName(event.pilotId)} bought ${what.toLowerCase()}`, false);
        break;
      }
      case 'coreHit': {
        this.coreHitAt.set(event.team, now);
        if (event.team === this.player.team && now - this.lastCoreWarning > 10000) {
          this.lastCoreWarning = now;
          this.showBanner('YOUR HANGAR IS UNDER ATTACK!', '#ff6b5e', 2200);
        }
        break;
      }
      case 'tesla':
        this.arcs.push({ points: [this.teslaTop(event.structureId), ...event.points], until: now + 160 });
        for (const pt of event.points) this.fx.emp(pt.x, pt.y);
        break;
      case 'buildFailed':
        if (event.pilotId === this.player.id) this.showBanner(event.reason, '#ff9a7a', 1600);
        break;
      case 'credits':
        if (event.pilotId === this.player.id) this.scorePopups.push({ text: `+${event.amount} credits  ${event.reason}`, at: now });
        break;
      case 'raid': {
        const name = `${CREATURES[event.species].name.toLowerCase()}s`;
        if (event.team === this.player.team) this.showBanner(`${event.count} ${name.toLowerCase()} are raiding your base!`, '#ff9a7a', 3000);
        else this.pushFeed(`${capitalize(name)} are raiding the ${TEAM_NAMES[event.team]} base`, false);
        break;
      }
      default:
        break;
    }
  }

  /** Small bold text over something in the world that floats up and fades. */
  private floatLabel(x: number, y: number, label: string, color: string, mine: boolean): void {
    const text = this.addWorld(
      this.add
        .text(x, y, label, { fontFamily: FONT, fontSize: mine ? '10px' : '8px', fontStyle: 'bold', color, stroke: '#000', strokeThickness: 2 })
        .setOrigin(0.5)
        .setResolution(4)
        .setDepth(DEPTH_OVERLAY + 2),
    );
    this.floatAway(text);
  }

  private onStructureDestroyed(event: Extract<GameEvent, { type: 'structureDestroyed' }>): void {
    const name = event.kind === 'core' ? 'hangar' : STRUCTURES[event.kind].name.toLowerCase();
    const ours = event.team === this.player.team;
    const whose = ours ? 'your' : `the ${TEAM_NAMES[event.team]}`;
    const killer = event.killerId === this.player.id ? 'You' : event.killerId !== null ? this.pilotName(event.killerId) : null;
    this.pushFeed(killer ? `${killer} destroyed ${whose} ${name}` : `${capitalize(whose)} ${name} was destroyed`, ours || event.killerId === this.player.id);
    if (event.kind === 'core') {
      for (let i = 0; i < 9; i++) this.time.delayedCall(i * 120, () => this.fx.explosion(event.x + (Math.random() - 0.5) * HANGAR_ART.width, event.y - Math.random() * 40, 40));
    } else if (event.killerId === this.player.id) this.showBanner(`You destroyed ${whose} ${name}!`, '#ffd166', 1600);
    else if (ours) this.showBanner(`Your ${name} was destroyed!`, '#ff9a7a', 1600);
  }

  /** Where a tesla coil's arc starts: the ball on top. */
  private teslaTop(id: number): { x: number; y: number } {
    const st = this.world.structureById(id);
    return st ? { x: st.x, y: st.y - st.height } : { x: 0, y: 0 };
  }

  /** The team using a hangar (corner), or null if none does. */
  private hangarTeam(hangar: number): number | null {
    return this.world.pilots.find((p) => p.hangar === hangar)?.team ?? null;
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
    if (event.attackerId === this.player.id && prefs.damageNumbers) {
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

  /** A light colour grade per biome and a soft vignette on the world (the HUD camera is left alone). */
  private gradeCamera(cam: Phaser.Cameras.Scene2D.Camera): void {
    if (!cam.postFX) return; // Canvas renderer: no post effects.
    cam.postFX.clear();
    const env = this.map.environment;
    const grade = cam.postFX.addColorMatrix();
    if (env === 'desert') {
      grade.saturate(0.08);
      grade.multiply([1.04, 0, 0, 0, 0.01, 0, 1, 0, 0, 0, 0, 0, 0.93, 0, 0, 0, 0, 0, 1, 0], true);
    } else if (env === 'snow') {
      // Cold and crisp: a touch less colour, a blue cast in the shadows.
      grade.saturate(-0.05);
      grade.multiply([0.97, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1.04, 0, 0.015, 0, 0, 0, 1, 0], true);
      grade.contrast(0.05, true);
    } else if (env === 'city') {
      // Slightly muted and contrasty, a little cool.
      grade.saturate(-0.06);
      grade.multiply([0.98, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1.03, 0, 0.005, 0, 0, 0, 1, 0], true);
      grade.contrast(0.07, true);
    } else if (env === 'swamp') {
      grade.saturate(-0.12);
      grade.multiply([0.96, 0, 0, 0, 0, 0, 1.02, 0, 0, 0, 0, 0, 0.96, 0, 0.01, 0, 0, 0, 1, 0], true);
    } else {
      grade.saturate(0.1);
      grade.contrast(0.04, true);
    }
    cam.postFX.addVignette(0.5, 0.5, 0.9, 0.28);
  }

  /** Weapon recoil on the mech that fired, spent shell casings, and a shove you feel when it's your mech's big gun. */
  private kickBack(event: Extract<GameEvent, { type: 'shot' }>): void {
    const kind = event.kind;
    const amount = kind === 'shell' || kind === 'rail' ? 4 : kind === 'rocket' || kind === 'grenade' || kind === 'plasma' || kind === 'emp' ? 2.5 : kind === 'bullet' ? 1.2 : 0;
    if (!amount) return;
    for (const m of this.world.mechs) {
      if (m.pilotId !== event.ownerId && m.id !== event.ownerId) continue;
      const v = this.mechViews.get(m.id);
      if (v) v.recoil = Math.min(5, v.recoil + amount);
      if (kind === 'bullet' || kind === 'shell') {
        // Casings fly out of the side of the gun, behind the muzzle, and drop to the ground.
        const back = event.angle + Math.PI;
        const x = event.x + Math.cos(back) * 10;
        const y = event.y + Math.sin(back) * 10 - event.height;
        this.fx.casing(x, y, Math.cos(event.angle) < 0 ? 1 : -1, kind === 'shell' ? 1.8 : 1);
      }
      return;
    }
  }

  /** A foot coming down: a puff of dust. */
  private footfall(m: Mech, view: ArtView, dir: number, step: number, weight: number): void {
    if (terrainAtPoint(this.map, m.x, m.y) === Terrain.DeepWater) return;
    const r = m.def.radius;
    const footX = view === 'side' ? m.x + dir * (step % 2 ? r * 0.3 : -r * 0.2) : m.x + (step % 2 ? r * 0.45 : -r * 0.45);
    this.fx.footDust(footX, m.y + 1, weight, this.map.environment);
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
        .setDepth(depthFor(mech.y) + 0.002),
    );
    this.tweens.add({ targets: wreck, alpha: 0, delay: 7000, duration: 2500, onComplete: () => wreck.destroy() });
    this.wrecks.push({ x: mech.x, y: mech.y - mech.def.height * 0.5, until: this.time.now + 8000, size: mech.def.radius / 12 });
    // A few secondary blasts as the ammo and fuel cook off.
    const r = mech.def.radius;
    const { x, y } = mech;
    const h = mech.def.height;
    for (let i = 0; i < 3; i++) {
      this.time.delayedCall(140 + i * 170 + Math.random() * 80, () => {
        this.fx.explosion(x + (Math.random() * 2 - 1) * r * 0.8, y - h * (0.2 + Math.random() * 0.5), r * (0.6 + Math.random() * 0.4));
        this.sounds.event({ type: 'explosion', x, y, radius: r * 0.5 });
      });
    }
    // The screen shakes only when it's your own mech.
    if (prefs.screenShake && event.pilotId === this.player.id) this.cameras.main.shake(250, 0.012);
    // The pilot is thrown out of the cockpit.
    if (event.pilotId !== null) {
      const pv = this.pilotViews.get(event.pilotId);
      if (pv) pv.anim = { fromX: mech.x, fromY: mech.y, fromLift: mech.def.height * 0.7, start: this.time.now, duration: 700, arc: 30 };
    }
    const owner = event.pilotId === this.player.id ? 'your' : event.pilotId !== null ? `${this.pilotName(event.pilotId)}'s` : 'an empty';
    const killer = event.killerId !== null ? this.pilotName(event.killerId) : null;
    const mine = event.killerId === this.player.id || event.pilotId === this.player.id;
    const beast = creatureNamed(event.weapon);
    const by = beast ? ` by ${article(beast)} ${beast}` : '';
    this.pushFeed(killer ? `${killer} destroyed ${owner} ${mech.def.name}  [${event.weapon}]` : `${owner[0].toUpperCase()}${owner.slice(1)} ${mech.def.name} was destroyed${by}`, mine);
    if (event.pilotId === this.player.id) {
      this.showBanner(`Your ${mech.def.name} was destroyed!\nDouble-tap R to jump back to your hangar for another mech. This one is back in ${MECH_COOLDOWN_SECONDS}s.`, '#ff9a7a', 4500);
    } else if (event.killerId === this.player.id) {
      this.showBanner(`You destroyed ${owner} ${mech.def.name}!`, '#ffd166');
    }
  }

  private onKilled(event: Extract<GameEvent, { type: 'killed' }>): void {
    const victim = event.victimId === this.player.id ? 'you' : this.pilotName(event.victimId);
    const killer = event.killerId !== null ? this.pilotName(event.killerId) : null;
    const mine = event.killerId === this.player.id || event.victimId === this.player.id;
    const beast = creatureNamed(event.weapon);
    if (beast) {
      const who = event.victimId === this.player.id ? 'You were' : `${victim} was`;
      this.pushFeed(`${who} killed by ${article(beast)} ${beast}`, mine);
    } else this.pushFeed(killer ? `${killer} killed ${victim}  [${event.weapon}]` : `${victim} died`, mine);
    if (event.victimId === this.player.id) this.lastDeath = beast ? { by: `${article(beast)} ${beast}`, weapon: '' } : { by: killer ?? 'unknown', weapon: event.weapon };
    else if (event.killerId === this.player.id) this.showBanner(`You killed ${victim}!`, '#ffd166');
  }

  private pushFeed(text: string, mine: boolean): void {
    this.killFeed.push({ text, at: this.time.now, mine });
    if (this.killFeed.length > 6) this.killFeed.shift();
  }

  private handleMatchEvent(event: MatchEvent): void {
    this.sounds.matchEvent(event);
    if (event.type === 'phase' && event.phase === 'over') music.set(null);
    if (event.type === 'scored') {
      const pilot = this.world.pilotById(event.pilotId);
      // Base Defense scores core damage bit by bit: the credits pop-ups say enough.
      if (!pilot || this.settings.mode === 'base') return;
      const what = this.settings.mode === 'ctf' ? 'capture' : 'mech destroyed';
      if (pilot.id === this.player.id) this.scorePopups.push({ text: `+${event.points}  ${what}`, at: this.time.now });
      else if (pilot.team === this.player.team) this.scorePopups.push({ text: `+${event.points}  ${pilot.name}`, at: this.time.now });
      return;
    }
    if (event.phase === 'playing') {
      const start = this.settings.mode === 'practice' ? 'Practice: no clock, play as long as you like' : this.settings.mode === 'base' ? 'Destroy the enemy hangar!\nBuild defences at the pads around yours' : 'FIGHT!';
      this.showBanner(start, '#f5c542', this.settings.mode === 'base' ? 3500 : 1500);
    }
    else if (event.phase === 'suddenDeath') this.showBanner(`SUDDEN DEATH\nTied at the buzzer: the next point wins (${SUDDEN_DEATH_SECONDS / 60} min, then a draw)`, '#ff6b5e', 4000);
    else if (event.phase === 'over') {
      this.showScoreboard = false;
      this.banner = null;
    }
  }

  /** Same settings, new map (new environment if it was set to random). */
  private restartMatch(): void {
    const environment = resolveEnvironment(this.settings);
    const loading = document.getElementById('loading');
    if (loading) {
      loading.textContent = `Generating ${environment}…`;
      loading.classList.remove('hidden');
    }
    this.scene.pause();
    setTimeout(() => this.scene.restart({ settings: { ...this.settings, difficulty: this.difficulty }, seed: randomSeed(), environment }), 50);
  }

  private toLobby(): void {
    const url = new URL(window.location.href);
    url.search = '';
    window.history.replaceState(null, '', url);
    this.scene.start('lobby');
  }

  /** "Blue team" in team games; the pilot's own name in free-for-all. */
  private teamLabel(team: number): string {
    const members = this.world.pilots.filter((p) => p.team === team);
    if (members.length === 1) return members[0].name;
    return `${TEAM_NAMES[team % TEAM_NAMES.length]} team`;
  }

  private showBanner(text: string, color: string, ms = 2500): void {
    this.banner = { text, color, until: this.time.now + ms };
  }

  // ───────────────────────────── building the scene ─────────────────────────────

  /** Trees, rocks and bushes as upright sprites, drawn front-to-back by their ground position. */
  private buildProps(): Phaser.GameObjects.GameObject[] {
    const objects: Phaser.GameObjects.GameObject[] = [];
    for (const p of this.map.props) {
      let image: Phaser.GameObjects.Image;
      if (p.box) {
        // Buildings and cars stand on the front edge of their footprint.
        this.boxProps.set(p.id, p);
        const front = p.y + p.box.hd;
        if (p.kind === PropKind.Building) {
          const key = this.buildingTexture(p, 0);
          image = placeUpright(this.add.image(p.x, front, key), key).setDepth(depthFor(front));
        } else {
          const key = carKey(p);
          image = placeUpright(this.add.image(p.x, front, key), key).setScale(1 / CAR_ART_RES).setDepth(depthFor(front));
        }
      } else {
        const key = `${propPrefix(this.map.environment)}${PROP_TEXTURE[p.kind]}${p.variant}`;
        image = placeUpright(this.add.image(p.x, p.y, key), key).setScale(p.scale).setDepth(depthFor(p.y));
      }
      this.propSprites.set(p.id, image);
      this.propKinds.set(p.id, p.kind);
      objects.push(image);
    }
    return objects;
  }

  /** A dashed outline around the home base, where mechs repair and pilots heal. */
  private buildHomeArea(slot: number, color: number, team: number): Phaser.GameObjects.Container {
    const r = this.world.homeBaseRect(slot);
    const g = this.add.graphics();
    g.fillStyle(color, 0.05).fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    g.lineStyle(2, color, 0.7);
    const dash = 10;
    const gap = 7;
    const line = (x0: number, y0: number, x1: number, y1: number) => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      for (let d = 0; d < len; d += dash + gap) {
        const a = d / len;
        const b = Math.min(1, (d + dash) / len);
        g.lineBetween(x0 + (x1 - x0) * a, y0 + (y1 - y0) * a, x0 + (x1 - x0) * b, y0 + (y1 - y0) * b);
      }
    };
    line(r.x0, r.y0, r.x1, r.y0);
    line(r.x1, r.y0, r.x1, r.y1);
    line(r.x1, r.y1, r.x0, r.y1);
    line(r.x0, r.y1, r.x0, r.y0);
    // Label on the side that faces the middle of the map.
    const front = -this.world.padBack(slot);
    const label = this.add
      .text((r.x0 + r.x1) / 2, front > 0 ? r.y1 - 7 : r.y0 + 7, '+ REPAIR AREA +', { fontFamily: FONT, fontSize: '9px', color: teamColor(team), fontStyle: 'bold' })
      .setOrigin(0.5)
      .setResolution(4)
      .setAlpha(0.85);
    this.homeArea = this.add.container(0, 0, [g, label]).setDepth(DEPTH_GROUND_MARKINGS).setAlpha(0.6);
    return this.homeArea;
  }

  /** Hangar pads with a marked bay for each of the five mechs. */
  private buildHangars(): Phaser.GameObjects.GameObject[] {
    const objects: Phaser.GameObjects.GameObject[] = [];
    const ts = this.map.tileSize;
    this.map.spawns.forEach((s, slot) => {
      const team = this.hangarTeam(slot);
      if (team === null) return; // no team uses this corner
      const color = hexToNumber(teamColor(team));
      const cx = tileCenter(s.tx, ts);
      const cy = tileCenter(s.ty, ts);
      const front = -this.world.padBack(slot); // +1: the open half of the pad is below the bays
      const g = this.add.graphics().setDepth(DEPTH_GROUND_MARKINGS);
      const pad = this.world.padHalf(slot);
      g.lineStyle(2, color, 0.85).strokeRect(cx - (pad.halfWidth + 0.5) * ts, cy - (pad.halfHeight + 0.5) * ts, (pad.halfWidth * 2 + 1) * ts, (pad.halfHeight * 2 + 1) * ts);
      const spacing = ((pad.halfWidth * 2 + 1) * ts) / MECH_ORDER.length;
      const bays = this.world.mechs.filter((m) => m.homeSlot === slot).map((m) => m.bay);
      bays.forEach((bay) => {
        const p = this.world.bayPosition(slot, bay);
        g.lineStyle(1, 0xe8e2c8, 0.5).strokeRect(p.x - spacing / 2 + 3, front > 0 ? p.y - 26 : p.y - 18, spacing - 6, 44);
        g.fillStyle(0xe8c547, 0.6).fillRect(p.x - spacing / 2 + 3, front > 0 ? p.y + 16 : p.y - 18, spacing - 6, 2);
      });
      const label = this.add
        .text(cx, cy + front * (pad.halfHeight - 0.8) * ts, `${TEAM_NAMES[team % TEAM_NAMES.length].toUpperCase()} HANGAR${slot === this.player.hangar ? ' (YOURS)' : ''}`, { fontFamily: FONT, fontSize: '9px', color: teamColor(team), fontStyle: 'bold' })
        .setOrigin(0.5)
        .setResolution(4)
        .setDepth(DEPTH_GROUND_MARKINGS);
      objects.push(g, label);
      if (slot === this.player.hangar) objects.push(this.buildHomeArea(slot, color, team));
    });
    for (const mech of this.world.mechs) {
      const p = this.world.bayPosition(mech.homeSlot, mech.bay);
      const front = -this.world.padBack(mech.homeSlot);
      const label = this.add
        .text(p.x, p.y + front * 24, mech.def.name.toUpperCase(), { fontFamily: FONT, fontSize: '6px', color: '#efe9d2', fontStyle: 'bold', align: 'center' })
        .setOrigin(0.5, front > 0 ? 0 : 1)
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

  /**
   * A name over a mech or a pilot on foot: white on a plate in the team's colour, so it reads on
   * any ground and shows the team at a glance. Kept the same size on screen at every zoom.
   */
  private playerTag(): Phaser.GameObjects.Text {
    return this.add
      .text(0, 0, '', { fontFamily: FONT, fontSize: `${PLAYER_TAG_PX}px`, fontStyle: 'bold', color: '#ffffff', padding: { x: 5, y: 2 } })
      .setOrigin(0.5, 1)
      .setResolution(2)
      .setShadow(1, 1, '#000000', 2)
      .setDepth(DEPTH_OVERLAY - 2)
      .setVisible(false);
  }

  /** Shows a player's name at (x, y) (the bottom of the tag). The plate is only repainted when the team changes. */
  private showPlayerTag(tag: Phaser.GameObjects.Text, name: string, team: number, x: number, y: number): void {
    if (tag.getData('team') !== team) {
      const c = hexToNumber(teamColor(team));
      // A little darker than the team colour, so white text stands out.
      const r = Math.round(((c >> 16) & 255) * 0.72);
      const g = Math.round(((c >> 8) & 255) * 0.72);
      const b = Math.round((c & 255) * 0.72);
      tag.setBackgroundColor(`rgba(${r}, ${g}, ${b}, 0.85)`).setData('team', team);
    }
    tag
      .setText(name)
      .setScale(1 / Math.max(0.1, this.cameras.main.zoom))
      .setPosition(x, y)
      .setVisible(true);
  }

  private buildMechView(m: Mech): Phaser.GameObjects.GameObject[] {
    const bodyKey = `mech_${m.classId}_front_0`;
    const armKey = `arm_${m.classId}`;
    const view: MechView = {
      shadow: this.add.image(m.x, m.y, 'shadow').setDepth(DEPTH_SHADOWS),
      body: placeUpright(this.add.image(m.x, m.y, bodyKey), bodyKey).setScale(1 / ART_RES),
      trim: placeUpright(this.add.image(m.x, m.y, `${bodyKey}_trim`), `${bodyKey}_trim`).setScale(1 / ART_RES),
      arm: placeUpright(this.add.image(m.x, m.y, armKey), armKey).setScale(1 / ART_RES),
      armTrim: placeUpright(this.add.image(m.x, m.y, `${armKey}_trim`), `${armKey}_trim`).setScale(1 / ART_RES),
      glowColor: -1,
      tag: this.playerTag(),
      sink: 0,
      wadeTimer: 0,
      recoil: 0,
      flashAt: -1e9,
      lean: 0,
      lastStep: 0,
      steamIn: 1 + Math.random() * 4,
      steamFor: 0,
    };
    this.mechViews.set(m.id, view);
    return [view.shadow, view.body, view.trim, view.arm, view.armTrim, view.tag];
  }

  private buildPilotView(p: Pilot): Phaser.GameObjects.GameObject[] {
    const bodyKey = `pilot${p.team % TEAM_COLORS.length}_front_0`;
    const view: PilotView = {
      shadow: this.add.image(p.x, p.y, 'shadow').setDepth(DEPTH_SHADOWS).setScale(0.24, 0.26),
      body: placeUpright(this.add.image(p.x, p.y, bodyKey), bodyKey).setScale(1 / PILOT_ART_RES),
      gun: placeUpright(this.add.image(p.x, p.y, 'gun'), 'gun').setScale(1.2),
      tag: this.playerTag(),
      anim: null,
    };
    this.pilotViews.set(p.id, view);
    return [view.shadow, view.body, view.gun, view.tag];
  }

  // ───────────────────────────── per-frame sync ─────────────────────────────

  /** Which way the mech is drawn: front when facing down the screen, back when facing up, else side. */
  private viewOf(m: Mech): ArtView {
    const s = Math.sin(m.aim);
    return s > 0.7 ? 'front' : s < -0.7 ? 'back' : 'side';
  }

  /** Where the pilot stands to climb in, and the cockpit hatch they climb to. */
  private hatchOf(m: Mech): { groundX: number; groundY: number; hatchX: number; lift: number; depth: number } {
    const info = mechArtInfo(m.classId);
    const view = this.viewOf(m);
    if (view === 'side') {
      const dir = Math.cos(m.aim) < 0 ? -1 : 1;
      return { groundX: m.x + dir * (m.def.radius + 3), groundY: m.y + 3, hatchX: m.x + dir * info.cockpit.x, lift: info.cockpit.y, depth: depthFor(m.y) + 0.05 };
    }
    if (view === 'front') return { groundX: m.x, groundY: m.y + m.def.radius * 0.45 + 3, hatchX: m.x, lift: info.cockpit.y, depth: depthFor(m.y) + 0.05 };
    return { groundX: m.x, groundY: m.y - 3, hatchX: m.x, lift: info.cockpit.y, depth: depthFor(m.y) - 0.05 };
  }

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
      v.trim.setVisible(m.alive);
      v.arm.setVisible(m.alive);
      v.armTrim.setVisible(m.alive);
      v.tag.setVisible(false);
      if (!m.alive) {
        v.sink = 0;
        continue;
      }
      const info = mechArtInfo(m.classId);
      const view = this.viewOf(m);
      const facingLeft = view === 'side' && Math.cos(m.aim) < 0;
      const dir = view === 'side' ? (facingLeft ? -1 : 1) : 0;
      const lift = m.altitude;
      const onGround = lift < 2;
      const wading = onGround && terrainAtPoint(this.map, m.x, m.y) === Terrain.DeepWater;
      v.sink += ((wading ? m.def.height * 0.2 : 0) - v.sink) * Math.min(1, dt * 5);
      const walking = m.moving && onGround;
      const cycle = m.stride / (m.def.radius * 0.45 * WALK_FRAMES); // walk cycles so far
      const frame = walking ? Math.floor(cycle * WALK_FRAMES) % WALK_FRAMES : 0;
      // Heavy walking: the body drops onto each footfall and rises between them, rolls a little
      // from foot to foot and leans into the direction it's going.
      const weight = MECH_WEIGHT[m.classId] ?? 1;
      const a = cycle * Math.PI * 2;
      const impact = walking ? Math.abs(Math.sin(a)) ** 6 : 0;
      const bob = walking ? (impact * 1.9 - (1 - impact) * 0.5) * weight : 0;
      const roll = walking ? Math.sin(a) * 0.022 * weight : 0;
      const speed = Math.hypot(m.vx, m.vy) / m.def.speed;
      const leanTo = view === 'side' && onGround ? dir * Math.min(1, speed) * 0.04 : 0;
      v.lean += (leanTo - v.lean) * Math.min(1, dt * (4 / weight));
      const rot = v.lean + (view === 'side' ? roll * 0.4 : roll);
      const step = walking ? Math.floor(a / Math.PI + 0.5) : v.lastStep;
      if (walking && step !== v.lastStep) this.footfall(m, view, dir, step, weight);
      v.lastStep = step;
      // Battle wear: worn below 70% armour, battered below 35% (once those textures are painted).
      let wear = wearFor(m.hp / m.maxHp);
      while (wear > 0 && !wearReady.has(`${m.classId}${wearSuffix(wear)}`)) wear--;
      const ws = wearSuffix(wear);
      const open = this.canopyOpen(m) && !m.moving && view !== 'back';
      const key = open ? `mech_${m.classId}_${view}_open${ws}` : `mech_${m.classId}_${view}_${frame}${ws}`;
      v.recoil = Math.max(0, v.recoil - dt * 40);
      // Firing shoves the whole body back a little (and the arm kicks in the side view).
      const kick = v.recoil * (view === 'side' ? 0.25 : 0.35);
      const bodyX = m.x - (view === 'side' ? dir * kick : 0);
      const bodyY = m.y - lift + bob + v.sink + (view === 'front' ? -kick : view === 'back' ? kick : 0);
      const pilot = this.world.pilotById(m.pilotId);
      const team = pilot ? hexToNumber(teamColor(pilot.team)) : 0x9aa1a8;
      v.body.setTexture(key).setPosition(bodyX, bodyY).setFlipX(facingLeft).setRotation(rot).setDepth(depthFor(m.y));
      v.trim.setTexture(`${key}_trim`).setPosition(bodyX, bodyY).setFlipX(facingLeft).setRotation(rot).setDepth(depthFor(m.y) + 0.001).setTint(team);
      // A glowing outline in the pilot's colour, so you can tell whose mech it is at a glance.
      const glow = pilot ? team : -1;
      if (glow !== v.glowColor && v.body.preFX) {
        v.body.preFX.clear();
        if (glow >= 0) v.body.preFX.addGlow(glow, 3, 0, false, 0.1, 10);
        v.glowColor = glow;
      }
      // Wading: the legs disappear under the water line.
      if (v.sink > 0.3) {
        const frameH = v.body.frame.height;
        const foot = (SPRITE_ORIGINS.get(key)?.y ?? 1) * frameH;
        const visibleH = Math.max(0, foot - v.sink * ART_RES);
        v.body.setCrop(0, 0, v.body.frame.width, visibleH);
        v.trim.setCrop(0, 0, v.body.frame.width, visibleH);
      } else {
        v.body.setCrop();
        v.trim.setCrop();
      }
      // Flash when hit.
      const now = this.time.now;
      if (m.lastHitAgo < 0.03 && now - v.flashAt > 220) v.flashAt = now;
      if (now - v.flashAt < 50) {
        v.body.setTintFill(0xffffff);
        v.trim.setTintFill(0xffffff);
      } else if (m.lastHitAgo < 0.12) v.body.setTint(0xff9a8a);
      else if (m.empTimer > 0) v.body.setTint(Math.floor(this.time.now / 90) % 3 === 0 ? 0xe0ecff : 0x8fa8ff);
      else v.body.clearTint();
      // The rotating weapon arm is only used in the side view (front/back views have their guns painted on).
      const showArm = view === 'side';
      v.arm.setVisible(showArm);
      v.armTrim.setVisible(showArm);
      if (showArm) {
        const aimingUp = Math.sin(m.aim) < -0.25;
        const armDepth = depthFor(m.y) + (aimingUp ? -0.01 : 0.01);
        const back = v.recoil;
        // The shoulder moves with the body's lean and roll; heavy guns also jerk the arm up a little.
        const sx = dir * info.shoulder.x;
        const sy = -info.shoulder.y;
        const shoulderX = bodyX + sx * Math.cos(rot) - sy * Math.sin(rot);
        const shoulderY = bodyY + sx * Math.sin(rot) + sy * Math.cos(rot);
        const jerk = -dir * back * 0.03;
        const armKey = `arm_${m.classId}${ws}`;
        v.arm.setTexture(armKey).setPosition(shoulderX - Math.cos(m.aim) * back, shoulderY - Math.sin(m.aim) * back * 0.7).setRotation(m.aim + jerk).setFlipY(facingLeft).setDepth(armDepth);
        v.armTrim.setTexture(`${armKey}_trim`).setPosition(v.arm.x, v.arm.y).setRotation(m.aim + jerk).setFlipY(facingLeft).setDepth(armDepth + 0.001).setTint(team);
      }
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
      if (lift > 0.5 && Math.random() < dt * 60) {
        this.fx.thruster(m.x + dir * info.thruster.x, m.y - info.thruster.y - lift + 10);
      }
      if (m.boosting && Math.random() < dt * 60) {
        const back = Math.atan2(-m.vy, -m.vx);
        this.fx.boost(m.x + dir * info.thruster.x, bodyY - info.thruster.y, m.y, back, m.def.radius / 14);
      }
      // Steam venting from the back in short bursts: more often after firing, all the time when badly hurt.
      v.steamIn -= dt * (v.recoil > 0.5 ? 3 : 1);
      if (v.steamIn <= 0) {
        v.steamFor = 0.4 + Math.random() * 0.5;
        v.steamIn = m.hp < m.maxHp * 0.35 ? 1 + Math.random() : 3 + Math.random() * 5;
      }
      if (v.steamFor > 0) {
        v.steamFor -= dt;
        if (Math.random() < dt * 30) {
          const vx = view === 'side' ? bodyX + dir * info.thruster.x : bodyX + (Math.random() < 0.5 ? -1 : 1) * m.def.radius * 0.35;
          const vy = bodyY - (view === 'side' ? info.thruster.y + 4 : m.def.height * 0.75);
          this.fx.steam(vx, vy, view === 'side' ? -dir : 0, m.def.radius / 14);
        }
      }
      // Sparks of repair on the home hangar pad.
      if (m.repairing && Math.random() < dt * 10) {
        this.fx.repair(m.x + (Math.random() - 0.5) * m.def.radius * 1.6, bodyY - Math.random() * m.def.height);
      }
      // Smoke pours out of badly damaged mechs.
      if (m.hp < m.maxHp * 0.4 && Math.random() < dt * (m.hp < m.maxHp * 0.2 ? 14 : 6)) {
        this.fx.smoke(m.x + (Math.random() - 0.5) * m.def.radius, bodyY - m.def.height * 0.7, m.def.radius / 14);
      }
      if (m.empTimer > 0) {
        if (Math.random() < 0.8) this.fx.emp(m.x + (Math.random() - 0.5) * m.def.radius * 1.6, bodyY - Math.random() * m.def.height);
        // Jagged electric arcs crawling over the body.
        const g = this.worldOverlay;
        for (let a = 0; a < 3; a++) {
          let px = m.x + (Math.random() - 0.5) * m.def.radius * 1.8;
          let py = bodyY - Math.random() * m.def.height;
          g.lineStyle(a === 0 ? 1.4 : 0.9, a === 0 ? 0xe0ecff : 0x7fa2ff, 0.9);
          g.beginPath();
          g.moveTo(px, py);
          for (let k = 0; k < 4; k++) {
            px += (Math.random() - 0.5) * 12;
            py += (Math.random() - 0.5) * 12;
            g.lineTo(px, py);
          }
          g.strokePath();
        }
      }

      // Team ring on the ground under piloted mechs.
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
        this.showPlayerTag(v.tag, pilot.name, pilot.team, m.x, top - 2);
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
      const sinA = Math.sin(p.angle);
      // Facing down the screen shows the front, up shows the back (jetpack), otherwise the side.
      const pose = sinA > 0.6 ? 'front' : sinA < -0.6 ? 'back' : 'side';
      const flying = p.altitude > 1;
      const step = p.moving && !flying ? Math.floor(now / 110) % PILOT_FRAMES : 0;
      const bodyKey = `pilot${p.team % TEAM_COLORS.length}_${pose}_${step}`;
      const sink = swimming && !flying ? 9 : 0;
      let x = p.x;
      let y = p.y + sink;
      let lift = p.altitude;
      let alpha = p.spawnShield > 0 ? 0.45 + 0.4 * Math.abs(Math.sin(now * 0.012)) : 1;
      let depth = depthFor(y);
      let flip = facingLeft;

      // Climbing in: run to the front of the mech, climb up to the open canopy, disappear inside.
      if (p.boarding) {
        const mech = this.world.mechById(p.boarding.mechId);
        if (mech) {
          const h = this.hatchOf(mech);
          const t = 1 - p.boarding.remaining / BOARDING_SECONDS;
          if (t < 0.35) {
            const k = t / 0.35;
            x = p.x + (h.groundX - p.x) * k;
            y = p.y + (h.groundY - p.y) * k;
            flip = h.groundX < p.x;
          } else {
            const k = Math.min(1, (t - 0.35) / 0.5);
            x = h.groundX + (h.hatchX - h.groundX) * k;
            y = h.groundY;
            lift = h.lift * k;
            flip = h.hatchX < h.groundX; // facing the mech while climbing
            if (t > 0.85) alpha = Math.max(0, (1 - t) / 0.15);
          }
          depth = h.depth;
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
          depth = depthFor(Math.max(y, v.anim.fromY)) + 0.05;
        }
      }

      const visible = p.alive && !inMech;
      const climbing = !!p.boarding || !!v.anim;
      v.body
        .setTexture(climbing ? `pilot${p.team % TEAM_COLORS.length}_side_0` : bodyKey)
        .setVisible(visible)
        .setAlpha(alpha)
        .setPosition(x, y - lift)
        .setFlipX(climbing || pose === 'side' ? flip : false)
        .setDepth(depth + (p.boarding ? 0.02 : 0));
      if (sink > 0 && !v.anim) v.body.setCrop(0, 0, PILOT_ART.width * PILOT_ART_RES, (PILOT_ART.footY - sink) * PILOT_ART_RES);
      else v.body.setCrop();
      v.shadow.setVisible(visible && !climbing && !swimming).setPosition(p.x, p.y).setAlpha(Math.max(0.25, 0.8 - p.altitude / 40));
      // The gun is held at the chest: beside the body in side view, in front of it facing down, behind it facing up.
      const gunX = pose === 'side' ? (facingLeft ? -2 : 2) : Math.cos(p.angle) * 3;
      v.gun
        .setVisible(visible && !climbing)
        .setPosition(x + gunX, y - lift - GUN_HEIGHT + sink * 0.6)
        .setRotation(p.angle)
        .setFlipY(facingLeft)
        .setDepth(depth + (pose === 'back' ? -0.01 : 0.01));
      if (p.jetting && visible) {
        const back = pose === 'side' ? (facingLeft ? 4 : -4) : 0;
        this.fx.thruster(x + back, y - lift - 9);
      }
      // Names over other pilots on foot.
      const showTag = visible && p.id !== this.player.id && !p.boarding;
      // Above the health bar (drawn 40 up when hurt).
      if (showTag) this.showPlayerTag(v.tag, p.name, p.team, x, y - lift - 42);
      else v.tag.setVisible(false);
      if (visible && p.id !== this.player.id && !p.boarding && p.hp < p.maxHp) {
        g.fillStyle(0x000000, 0.6).fillRect(x - 7, y - lift - 40, 14, 3);
        g.fillStyle(0xe5484d, 1).fillRect(x - 6, y - lift - 39.5, (12 * p.hp) / p.maxHp, 2);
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

  /** Health pods bob and glow; taken pods vanish until they reappear somewhere else. */
  private syncPods(): void {
    const now = this.time.now;
    for (const pod of this.world.pods) {
      const sprite = this.podSprites.get(pod.id)!;
      sprite.setVisible(pod.active);
      if (!pod.active) continue;
      const key = pod.full ? 'pod_full' : 'pod_half';
      const bob = Math.sin(now * 0.004 + pod.id) * 1.2;
      sprite.setTexture(key).setPosition(pod.x, pod.y - 2 + bob).setDepth(depthFor(pod.y));
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.006 + pod.id);
      this.groundMarks.lineStyle(1.2, pod.full ? 0xffd166 : 0x5be37d, 0.35 + pulse * 0.4).strokeEllipse(pod.x, pod.y, 16 + pulse * 4, 6 + pulse * 1.5);
    }
  }

  /** Flags: on their stand, riding on a carrier's back, or lying on the ground with a countdown. */
  private syncFlags(): void {
    const now = this.time.now;
    const frame = Math.floor(now / 140) % FLAG_FRAMES;
    for (const flag of this.world.flags) {
      const sprite = this.flagSprites.get(flag.team)!;
      const label = this.flagLabels.get(flag.team)!;
      const color = hexToNumber(teamColor(flag.team));
      // The stand: a plate with a team ring (pulsing when the flag is missing).
      const away = flag.state !== 'home';
      const pulse = 0.5 + 0.5 * Math.sin(now * (away ? 0.012 : 0.004));
      this.groundMarks.fillStyle(0x2a2d30, 0.85).fillEllipse(flag.homeX, flag.homeY, 26, 11);
      this.groundMarks.lineStyle(2, color, away ? 0.4 + pulse * 0.6 : 0.8).strokeEllipse(flag.homeX, flag.homeY, 30 + pulse * 6, 13 + pulse * 2);
      sprite.setTexture(`flag${flag.team % TEAM_COLORS.length}_${frame}`);
      if (flag.state === 'carried') {
        const m = this.world.mechById(flag.carrierId);
        if (m) {
          const v = this.mechViews.get(m.id);
          const top = (v ? v.body.y : m.y - m.altitude) - m.def.height * 0.45;
          sprite.setPosition(m.x - m.def.radius * 0.35, top).setRotation(-0.15).setScale(0.75 / FLAG_ART_RES).setDepth(depthFor(m.y) + 0.003);
        }
        label.setVisible(false);
      } else {
        const dropped = flag.state === 'dropped';
        sprite.setPosition(flag.x, flag.y).setRotation(dropped ? 0.5 : 0).setScale(1 / FLAG_ART_RES).setDepth(depthFor(flag.y));
        label.setVisible(dropped);
        if (dropped) label.setText(`returns in ${Math.ceil(flag.returnTimer)}`).setColor(teamColor(flag.team)).setPosition(flag.x, flag.y + 12);
      }
    }
  }

  /** Crates, cores and gear: a coloured ring on the ground, and a name when you're close. */
  private syncPickups(): void {
    const now = this.time.now;
    const focus = this.world.mechById(this.player.mechId) ?? this.player;
    // Only the nearest pickup within reach gets a name tag.
    let nearest: Pickup | null = null;
    let nearestD = 130;
    for (const pk of this.world.pickups) {
      const d = Math.hypot(focus.x - pk.x, focus.y - pk.y);
      if (pk.active && d < nearestD) {
        nearest = pk;
        nearestD = d;
      }
    }
    for (const pk of this.world.pickups) {
      const sprite = this.pickupSprites.get(pk.id)!;
      const label = this.pickupLabels.get(pk.id)!;
      sprite.setVisible(pk.active);
      if (!pk.active) {
        label.setVisible(false);
        continue;
      }
      const key = `pickup_${pk.item}`;
      if (sprite.texture.key !== key) placeUpright(sprite.setTexture(key), key);
      const bob = pk.kind === 'upgrade' ? Math.sin(now * 0.004 + pk.id) * 1.6 - 2 : 0;
      sprite.setPosition(pk.x, pk.y + bob).setDepth(depthFor(pk.y));
      const color = hexToNumber(PICKUP_COLORS[pk.item]);
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.005 + pk.id);
      this.groundMarks.lineStyle(1.2, color, 0.3 + pulse * 0.4).strokeEllipse(pk.x, pk.y, 20 + pulse * 4, 7 + pulse * 1.5);
      const near = pk === nearest;
      label.setVisible(near);
      if (near) label.setText(pickupName(pk.item)).setPosition(pk.x, pk.y - 20).setColor(PICKUP_COLORS[pk.item]);
    }
  }

  /** Where to draw a den: on the spot, or for an alligator nest on the nearest bit of dry land. */
  private denDecalSpot(x: number, y: number, needsLand: boolean): { x: number; y: number } {
    if (!needsLand) return { x, y };
    const wet = (px: number, py: number) => {
      const t = terrainAtPoint(this.map, px, py);
      return t === Terrain.DeepWater || t === Terrain.ShallowWater;
    };
    for (let r = 0; r <= 160; r += 8) {
      for (let k = 0; k < 16; k++) {
        const px = x + Math.cos((k / 16) * Math.PI * 2) * r;
        const py = y + Math.sin((k / 16) * Math.PI * 2) * r;
        // Room for the whole nest on dry ground.
        if (!wet(px, py) && !wet(px - DEN_ART.w * 0.3, py) && !wet(px + DEN_ART.w * 0.3, py)) return { x: px, y: py };
      }
    }
    return { x, y };
  }

  /** Tigers, scorpions and alligators: walk cycle, attack pose, hit flash, health bar; alligators lurk under water. */
  private syncCreatures(): void {
    const g = this.worldOverlay;
    const now = this.time.now;
    const stride: Record<string, number> = { tiger: 7, scorpion: 4, alligator: 6, wolf: 6, rat: 3 };
    for (const c of this.world.creatures) {
      const v = this.creatureViews.get(c.id);
      if (!v) continue;
      v.body.setVisible(c.alive);
      v.shadow.setVisible(c.alive && !c.submerged);
      if (!c.alive) continue;
      const frame = c.attacking > 0 ? 'attack' : c.moving ? String(Math.floor(c.stride / stride[c.species]) % CREATURE_FRAMES) : '0';
      const deep = terrainAtPoint(this.map, c.x, c.y) === Terrain.DeepWater;
      const sink = c.submerged ? 7 : deep ? (c.species === 'alligator' ? 3 : 7) : 0;
      const tex = this.textures.get(`creature_${c.species}_${frame}`).getSourceImage() as HTMLCanvasElement;
      const origin = SPRITE_ORIGINS.get(`creature_${c.species}_0`)!;
      v.body
        .setTexture(`creature_${c.species}_${frame}`)
        .setFlipX(Math.cos(c.facing) < 0)
        .setPosition(c.x, c.y + sink)
        .setDepth(depthFor(c.y))
        .setAlpha(c.submerged ? 0.85 : 1);
      // In the water only the top of the body shows.
      if (sink > 0) v.body.setCrop(0, 0, tex.width, tex.height * origin.y - (sink + (c.submerged ? 2 : 0)) * CREATURE_ART_RES);
      else v.body.setCrop();
      if (c.lastHitAgo < 0.08) v.body.setTintFill(0xffffff);
      else v.body.clearTint();
      v.shadow.setPosition(c.x, c.y + 1);
      if (c.submerged || deep) g.lineStyle(1, 0xcdefff, c.submerged ? 0.35 : 0.55).strokeEllipse(c.x, c.y + 1, c.radius * 2.4 + Math.sin(now * 0.006 + c.id) * 3, 7);
      if (c.hp < c.maxHp && !c.submerged) {
        const w = 18;
        const top = c.y + sink - c.height - 10;
        g.fillStyle(0x000000, 0.6).fillRect(c.x - w / 2 - 1, top, w + 2, 4);
        g.fillStyle(0xff8a3d, 1).fillRect(c.x - w / 2, top + 1, (w * c.hp) / c.maxHp, 2);
      }
    }
  }

  /** Sprites for each core, turret, trap and wall; turret heads follow their aim. */
  private syncStructures(): void {
    if (this.world.bases.length === 0) return;
    const g = this.worldOverlay;
    const now = this.time.now;
    const seen = new Set<number>();
    for (const st of this.world.structures) {
      seen.add(st.id);
      let view = this.structureViews.get(st.id);
      if (!view || view.level !== st.level) {
        if (view) for (const part of [...view.parts, view.head]) part?.destroy();
        view = this.buildStructureView(st);
        this.structureViews.set(st.id, view);
      }
      if (st.kind === 'core' && !st.alive && view.parts[0].texture.key !== 'hangar_ruin') view.parts[0].setTexture('hangar_ruin');
      if (!st.alive) continue;
      const flash = st.lastHitAgo < 0.07;
      for (const part of view.parts) {
        if (flash) part.setTintFill(0xffffff);
        else part.clearTint();
      }
      if (view.head) {
        const t = STRUCTURES[st.kind].turret!;
        // Recoil: the head kicks back a little when it fires.
        const kick = st.firedAgo < 0.08 ? 1.5 : 0;
        view.head
          .setPosition(st.x - Math.cos(st.aim) * kick, st.y - t.muzzle + 2 - Math.sin(st.aim) * kick * 0.6)
          .setRotation(st.aim)
          .setScale((1 / STRUCT_ART_RES) * (0.65 + 0.35 * Math.abs(Math.cos(st.aim))), 1 / STRUCT_ART_RES);
        if (flash) view.head.setTintFill(0xffffff);
        else view.head.clearTint();
      }
      if (st.kind === 'empPlate') {
        const key = `emp${st.team % TEAM_COLORS.length}_${st.timer > 0 ? 'off' : 'on'}`;
        if (view.parts[0].texture.key !== key) view.parts[0].setTexture(key);
      }
      // Health bar when damaged (the core's is on the HUD as well).
      if (st.maxHp > 0 && (st.hp < st.maxHp || st.kind === 'core')) {
        const w = st.kind === 'core' ? 120 : st.kind === 'wall' ? 30 : 20;
        const top = st.y - st.height - (st.kind === 'core' ? 22 : 8);
        g.fillStyle(0x000000, 0.6).fillRect(st.x - w / 2 - 1, top, w + 2, 4);
        g.fillStyle(hexToNumber(teamColor(st.team)), 1).fillRect(st.x - w / 2, top + 1, (w * st.hp) / st.maxHp, 2);
        if (st.shieldMax > 0) {
          g.fillStyle(0x000000, 0.6).fillRect(st.x - w / 2 - 1, top - 4, w + 2, 3);
          g.fillStyle(0x9ad1ff, 1).fillRect(st.x - w / 2, top - 3, (w * st.shield) / st.shieldMax, 1.5);
        }
      }
      // Core shield: a faint bubble while charged, brighter when it's soaking hits.
      if (st.kind === 'core' && st.shield > 1) {
        const hit = now - (this.coreHitAt.get(st.team) ?? -1e9) < 150;
        g.lineStyle(hit ? 2 : 1, 0x9ad1ff, (hit ? 0.8 : 0.25) * (0.5 + (0.5 * st.shield) / st.shieldMax));
        g.strokeEllipse(st.x, st.y - 22, HANGAR_ART.width + 40, 110);
      }
      // Tar slows enemies; EMP plates glow while charged.
      if (st.kind === 'tarPit') g.lineStyle(1, 0x000000, 0.25).strokeEllipse(st.x, st.y, TAR_PIT.radius[st.level - 1] * 2, TAR_PIT.radius[st.level - 1] * 1.1);
      if (st.kind === 'empPlate' && st.timer <= 0) g.lineStyle(1, 0x6fb7ff, 0.25 + 0.15 * Math.sin(now * 0.006)).strokeEllipse(st.x, st.y, EMP_PLATE.radius * 2.4, EMP_PLATE.radius * 1.2);
    }
    for (const [id, view] of this.structureViews) {
      if (seen.has(id)) continue;
      for (const part of [...view.parts, view.head]) part?.destroy();
      this.structureViews.delete(id);
    }
    // Build spot you're standing at: light it up and show the turret's reach.
    const at = this.world.buildTargetFor(this.player);
    for (const [id, pad] of this.spotPads) pad.setAlpha(at?.spot?.id === id ? 0.6 + 0.4 * Math.sin(now * 0.01) : 1);
    if (at?.spot) {
      const st = this.world.structureById(at.spot.structureId);
      const range = st ? STRUCTURES[st.kind].turret?.range : undefined;
      if (range) g.lineStyle(1, 0xffffff, 0.3).strokeEllipse(at.spot.x, at.spot.y, range * 2, range * 2);
    }
    // Tesla arcs: jagged lightning, re-rolled each frame.
    this.arcs = this.arcs.filter((a) => a.until > now);
    for (const arc of this.arcs) {
      for (const [width, color, alpha] of [[3, 0x6fb7ff, 0.5], [1.2, 0xffffff, 1]] as const) {
        g.lineStyle(width, color, alpha);
        g.beginPath();
        g.moveTo(arc.points[0].x, arc.points[0].y);
        for (let i = 1; i < arc.points.length; i++) {
          const a = arc.points[i - 1];
          const b = arc.points[i];
          for (let k = 1; k <= 5; k++) {
            const f = k / 5;
            const jag = k === 5 ? 0 : (Math.random() - 0.5) * 10;
            g.lineTo(a.x + (b.x - a.x) * f + jag, a.y + (b.y - a.y) * f + jag * 0.6);
          }
        }
        g.strokePath();
      }
    }
  }

  private buildStructureView(st: Structure): StructureView {
    const team = st.team % TEAM_COLORS.length;
    const scale = 1 / STRUCT_ART_RES;
    const upright = (key: string, x: number, y: number) => this.addWorld(placeUpright(this.add.image(x, y, key), key).setScale(scale).setDepth(depthFor(y)));
    const flat = (key: string, depth = DEPTH_SCORCH + 3) => this.addWorld(this.add.image(st.x, st.y, key).setScale(scale).setDepth(depth));
    const parts: Phaser.GameObjects.Image[] = [];
    let head: Phaser.GameObjects.Image | null = null;
    switch (st.kind) {
      case 'core': {
        // The hangar building: its ground line is its front edge. Doors face the camera when the pad is below it.
        const doors = st.y < this.world.spawnPoint(this.world.baseOf(st.team)!.slot).y;
        const key = st.alive ? `hangar${team}_${doors ? 'front' : 'back'}` : 'hangar_ruin';
        parts.push(upright(key, st.x, st.y + HANGAR_ART.depth / 2));
        break;
      }
      case 'wall':
        for (const b of st.blocks) parts.push(upright(`wall${team}_${st.level}`, b.x, b.y));
        break;
      case 'tesla':
        parts.push(upright(`tesla${team}`, st.x, st.y));
        break;
      case 'tarPit': {
        const pit = flat('tarpit');
        // The art's pool is about 35 px across its middle (at 1/3 scale).
        pit.setScale((TAR_PIT.radius[st.level - 1] / 35) * scale);
        parts.push(pit);
        break;
      }
      case 'empPlate':
        parts.push(flat(`emp${team}_on`));
        break;
      case 'mines':
        parts.push(upright(`minesign${team}`, st.x + 10, st.y - 6));
        break;
      default: {
        parts.push(upright(`pedestal${team}`, st.x, st.y));
        const key = `head_${st.kind}${team}`;
        const o = SPRITE_ORIGINS.get(key)!;
        head = this.addWorld(this.add.image(st.x, st.y, key).setOrigin(o.x, o.y).setScale(scale).setDepth(depthFor(st.y) + 0.001));
      }
    }
    return { parts, head, level: st.level };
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
    for (const w of this.wrecks) {
      if (Math.random() < 0.35) this.fx.smoke(w.x + (Math.random() - 0.5) * 10 * w.size, w.y, w.size);
      // Flames licking the wreck for the first few seconds.
      if (w.until - now > 4500 && Math.random() < 0.5) this.fx.fire(w.x + (Math.random() - 0.5) * 12 * w.size, w.y + 4 * w.size, w.size);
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
    const box = this.boxProps.get(propId);
    if (box && kind === PropKind.Building) {
      this.collapseBuilding(box, sprite);
      return;
    }
    if (box && kind === PropKind.Car) {
      // Burnt-out wreck, lying flat under everything that walks over it.
      const key = carKey(box, true);
      placeUpright(sprite.setTexture(key), key).setDepth(DEPTH_SCORCH + 1);
      this.minimapDirty = true;
      return;
    }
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

  /** Paints (once) the texture for a building at a damage stage. */
  private buildingTexture(prop: Prop, stage: number): string {
    const key = `bld${prop.id}_${stage}`;
    if (!this.textures.exists(key)) {
      const art = paintBuilding(prop, stage);
      this.textures.addCanvas(key, art.canvas);
      SPRITE_ORIGINS.set(key, { x: art.originX, y: art.originY });
    }
    this.buildingStages.set(prop.id, stage);
    return key;
  }

  private dropBuildingTexture(id: number): void {
    for (const stage of [0, 1, 2]) {
      const key = `bld${id}_${stage}`;
      if (this.textures.exists(key)) this.textures.remove(key);
      SPRITE_ORIGINS.delete(key);
    }
    const rubble = `rubble${id}`;
    if (this.textures.exists(rubble)) this.textures.remove(rubble);
  }

  /** A building or car was hit: dust off the wall, and a building shows more damage as it weakens. */
  private hitBoxProp(propId: number): void {
    const prop = this.boxProps.get(propId);
    const sprite = this.propSprites.get(propId);
    if (!prop || !sprite || prop.kind !== PropKind.Building) return;
    const stage = buildingStage(this.world.propHealth(prop) / prop.maxHp);
    if (stage > (this.buildingStages.get(propId) ?? 0)) {
      const key = this.buildingTexture(prop, stage);
      placeUpright(sprite.setTexture(key), key);
      this.fx.dust(prop.x + (Math.random() * 2 - 1) * prop.box!.hw * 0.7, prop.y + prop.box!.hd - prop.height * 0.4, 2);
      this.fx.dust(prop.x + (Math.random() * 2 - 1) * prop.box!.hw * 0.7, prop.y + prop.box!.hd - prop.height * 0.7, 2);
    }
  }

  /** A destroyed building sinks into a cloud of dust and leaves a heap of rubble. */
  private collapseBuilding(prop: Prop, sprite: Phaser.GameObjects.Image): void {
    const hw = prop.box!.hw;
    const hd = prop.box!.hd;
    const front = prop.y + hd;
    const key = `rubble${prop.id}`;
    if (!this.textures.exists(key)) {
      const art = paintRubble(prop);
      this.textures.addCanvas(key, art.canvas);
      SPRITE_ORIGINS.set(key, { x: art.originX, y: art.originY });
    }
    this.addWorld(placeUpright(this.add.image(prop.x, front, key), key).setDepth(DEPTH_SCORCH + 1));
    this.fx.collapse(prop.x, prop.y, hw, hd, prop.height);
    this.time.delayedCall(350, () => this.fx.collapse(prop.x, prop.y, hw * 0.8, hd * 0.8, prop.height * 0.5));
    this.minimapDirty = true;
    // It sinks straight down into its own footprint, shuddering, then fades into the dust.
    this.tweens.add({ targets: sprite, scaleY: 0.12, duration: 1300, ease: 'Quad.easeIn' });
    this.tweens.add({ targets: sprite, x: prop.x + 2, duration: 60, yoyo: true, repeat: 10 });
    this.tweens.add({ targets: sprite, alpha: 0, delay: 900, duration: 500, onComplete: () => sprite.destroy() });
  }

  private scorch(x: number, y: number, radius: number): void {
    const s = this.addWorld(this.add.image(x, y, 'scorch').setDepth(DEPTH_SCORCH).setScale(radius / 22, radius / 22));
    this.tweens.add({ targets: s, alpha: 0, delay: 12000, duration: 4000, onComplete: () => s.destroy() });
  }

  /** Makes trees and big rocks see-through while the pilot or their mech is behind them. */
  private fadeCanopiesNear(x: number, y: number, alive: boolean): void {
    const nowFaded = new Set<Phaser.GameObjects.Image>();
    if (alive) {
      this.map.propIndex.forEachIn(x - 70, y, x + 70, y + 180, (prop: Prop) => {
        if (prop.kind === PropKind.Bush || prop.kind === PropKind.Car) return;
        if (prop.box) {
          // Hidden behind a building: north of its footprint, within its height, and level with it.
          const back = prop.y - prop.box.hd;
          if (y < back && y > back - prop.height - 10 && Math.abs(x - prop.x) < prop.box.hw + 6) {
            const sprite = this.propSprites.get(prop.id);
            if (sprite) nowFaded.add(sprite);
          }
          return;
        }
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
    this.helpPanel.setPosition(16, 70, height - 196);
    this.promptText.setPosition(width / 2, height - 90);
    this.mechPanelText.setPosition(16, height - 180);
    this.scoreText.setX(width / 2);
    this.feedText.setPosition(width - 14, Math.min(200, Math.max(130, width * 0.14)) + 34);
    this.bannerText.setPosition(width / 2, height * 0.24);
    this.deathText.setPosition(width / 2, height * 0.42);
    this.scoreboardPanel.setPosition(width / 2, height / 2, height - 40);
    this.matchText.setX(width / 2);
    this.popupText.setPosition(width / 2, this.settings.mode === 'ctf' || this.settings.mode === 'base' ? 92 : 66);
    this.buildPanel.setPosition(width / 2, height - 104, height - 260);
    this.countdownText.setPosition(width / 2, height * 0.38);
    this.overlayPanel.setPosition(width / 2, height / 2, height - 40);
  }

  private drawHud(): void {
    const p = this.player;
    const cam = this.cameras.main;
    const { width, height } = this.scale;
    const now = this.time.now;
    const mech = this.world.mechById(p.mechId);
    const stats = this.world.statsFor(p.id);

    if (this.online && this.net) {
      const ping = this.net.connected ? `ping ${Math.round(this.net.rtt)} ms` : 'reconnecting…';
      this.infoText.setText(`MIKE'S MECH MADNESS  ·  ONLINE  ·  room ${this.net.room?.code ?? '—'}  ·  ${ENV_NAMES[this.map.environment]}  ·  ${ping}`);
    } else this.infoText.setText(`MIKE'S MECH MADNESS  ·  ${ENV_NAMES[this.map.environment]}${prefs.showInfo ? `  ·  seed ${this.map.seed}` : ''}  ·  ${this.botsEnabled ? `bots: ${DIFFICULTY_NAMES[this.difficulty]}` : 'bots off'}`);
    const match = this.match;
    const myScore = match.scoreOf(p.id);
    const teamScore = match.standings().find((t) => t.team === p.team)?.score ?? 0;
    const teamGame = this.world.pilots.some((o) => o.id !== p.id && o.team === p.team);
    const scoreLine = teamGame ? `Score ${myScore}  (team ${teamScore})` : `Score ${myScore}`;
    if (this.settings.mode === 'base') {
      const siege = siegeScale(this.world.time);
      const clock = formatClock(this.world.time);
      this.matchText.setText(siege > 1 ? `${clock}   SIEGE ×${siege.toFixed(2)}` : clock).setColor(siege > 1 ? '#ff6b5e' : '#e8eedd').setVisible(true);
      const own = this.world.coreOf(p.team);
      const theirBase = this.world.bases.find((b) => b.team !== p.team);
      const theirs = theirBase ? this.world.coreOf(theirBase.team) : undefined;
      const label = (c: Structure | undefined, who: string) => (c ? `${who} ${Math.ceil(c.hp)}${c.shield > 1 ? ` +${Math.ceil(c.shield)}` : ''}` : '');
      this.scoreText.setText(`${label(own, 'YOUR HANGAR')}${' '.repeat(18)}${label(theirs, 'ENEMY HANGAR')}`);
    } else if (this.settings.mode === 'ctf') {
      const standings = [...match.standings()].sort((a, b) => a.team - b.team);
      const clock = match.phase === 'suddenDeath' ? `SUDDEN DEATH ${formatClock(match.timeLeft)}` : formatClock(match.phase === 'countdown' ? match.duration : match.timeLeft);
      const low = match.phase === 'suddenDeath' || (match.phase === 'playing' && match.timeLeft <= 30);
      this.matchText.setText(clock).setColor(low ? '#ff6b5e' : '#e8eedd').setVisible(true);
      const score = standings.map((t) => `${TEAM_NAMES[t.team].toUpperCase()} ${t.score}`).join('   –   ');
      this.scoreText.setText(`${score}      first to ${match.captureLimit}\n${this.flagStatus()}`);
    } else if (match.timed) {
      const place = match.placeOf(p.team);
      const of = match.standings().length;
      const clock = match.phase === 'suddenDeath' ? `SUDDEN DEATH ${formatClock(match.timeLeft)}` : formatClock(match.phase === 'countdown' ? match.duration : match.timeLeft);
      const low = match.phase === 'suddenDeath' || (match.phase === 'playing' && match.timeLeft <= 30);
      this.matchText.setText(clock).setColor(low ? '#ff6b5e' : '#e8eedd').setVisible(true);
      this.scoreText.setText(`${scoreLine}   ·   ${ordinal(place)} of ${of}   ·   Kills ${stats.kills}   ·   Deaths ${stats.deaths}`);
    } else {
      this.matchText.setText('PRACTICE').setColor('#9fb39a').setVisible(true);
      this.scoreText.setText(`${scoreLine}   ·   Kills ${stats.kills}   ·   Deaths ${stats.deaths}`);
    }
    this.scorePopups = this.scorePopups.filter((pop) => now - pop.at < 2200);
    this.popupText.setText(this.scorePopups.map((pop) => pop.text).join('\n'));
    this.popupText.setAlpha(this.scorePopups.length ? Math.min(1, (2200 - (now - this.scorePopups[this.scorePopups.length - 1].at)) / 500) : 0);

    const g = this.hud;
    g.clear();
    // Red edges when hurt, brightest on the side the damage came from.
    if (this.hurt > 0.01) {
      const a = this.hurt * 0.45;
      const edge = Math.max(40, Math.min(width, height) * 0.16);
      // Soft gradients fading in from each edge.
      const c = 0xd0201a;
      const e = a * 0.75;
      g.fillGradientStyle(c, c, c, c, e, e, 0, 0).fillRect(0, 0, width, edge);
      g.fillGradientStyle(c, c, c, c, 0, 0, e, e).fillRect(0, height - edge, width, edge);
      g.fillGradientStyle(c, c, c, c, e, 0, e, 0).fillRect(0, 0, edge, height);
      g.fillGradientStyle(c, c, c, c, 0, e, 0, e).fillRect(width - edge, 0, edge, height);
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
    if (this.settings.mode === 'base') this.drawCoreBars(bar);

    if (mech) {
      // Mech panel: armour, weapons with reload bars (and ammo), jetpack / thruster fuel.
      const def = mech.def;
      const ups = UPGRADE_IDS.filter((u) => mech.upgrades[u] > 0).map((u) => `${UPGRADES[u].name} ${'▮'.repeat(mech.upgrades[u])}`);
      const lines = [`${def.name.toUpperCase()}  ·  ${def.heightFt} ft${ups.length ? `   ${ups.join('  ')}` : ''}`, 'Armour', `LMB  ${def.primary.name}`];
      const special = mech.special ? SPECIAL_WEAPONS[mech.special.id] : null;
      if (special) lines.push(`RMB  ${special.name} ×${mech.special!.shots}`);
      else if (def.secondary) lines.push(`RMB  ${def.secondary.name}`);
      if (def.jetpack) lines.push('SPACE  Jetpack fuel');
      if (def.thrusters) lines.push('SPACE  Thrusters');
      this.mechPanelText.setText(lines.join('\n')).setVisible(true);
      const x0 = 190;
      const rowY = (i: number) => height - 180 + i * 18.6 + 4;
      bar(x0, rowY(1), 160, 10, mech.hp / mech.maxHp, hpColor(mech.hp / mech.maxHp));
      bar(x0, rowY(2), 160, 6, 1 - mech.primaryCooldown / def.primary.interval, 0xe8c547);
      let row = 3;
      if (special) {
        bar(x0, rowY(row), 160, 6, 1 - mech.secondaryCooldown / special.interval, hexToNumber(PICKUP_COLORS[special.id]));
        row++;
      } else if (def.secondary) {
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
      const tank = this.world.fuelTank(mech);
      if (tank) bar(x0, rowY(row), 160, 6, mech.fuel / tank, mech.empTimer > 0 ? 0x6f9bff : mech.boosting ? 0xffb347 : 0x4fb3ff);
    } else {
      this.mechPanelText.setVisible(false);
    }

    // Level, XP and gear (above the mech panel when driving).
    const gear: string[] = [];
    if (mech?.overdrive) gear.push(GEAR.overdrive.name);
    if (mech && mech.repairKits > 0) gear.push(`Repair kit ×${mech.repairKits}`);
    if (mech?.defense) gear.push(`${GEAR[mech.defense].name} ×${mech.defenseCharges} (${this.defenseKey()})`);
    if (mech && mech.shieldTime > 0) gear.push(`Field up ${mech.shieldTime.toFixed(1)} s`);
    const gearY = mech ? height - 214 : height - 96;
    const credits = this.world.bases.length > 0 ? `◆ ${Math.floor(p.credits)} credits   ·   ` : '';
    this.gearText.setText(`${credits}Level ${p.level}${p.level >= MAX_LEVEL ? ' (max)' : ''}${gear.length ? `   ·   ${gear.join('  ·  ')}` : ''}`).setY(gearY);
    const lo = LEVEL_XP[p.level - 1];
    const hi = p.level < MAX_LEVEL ? LEVEL_XP[p.level] : lo + 1;
    bar(16, gearY + 20, 160, 4, p.level >= MAX_LEVEL ? 1 : (p.xp - lo) / (hi - lo), 0xf5c542);

    // Arrows at the screen edge pointing to flags that are off screen.
    if (this.world.flags.length > 0 && match.phase !== 'over') {
      const carrying = this.world.flagCarriedBy(p.mechId);
      for (const flag of this.world.flags) {
        const mineFlag = flag.team === p.team;
        if (flag.state === 'carried' && flag.carrierId === p.mechId) continue;
        if (mineFlag && flag.state === 'home' && !carrying) continue;
        const x = mineFlag && carrying ? flag.homeX : flag.x;
        const y = mineFlag && carrying ? flag.homeY : flag.y;
        this.edgeArrow(x, y - 20, hexToNumber(teamColor(flag.team)));
      }
    }

    // Arrows to the enemy core, and to ours while it's being hit.
    if (this.world.bases.length > 0 && match.phase !== 'over') {
      for (const base of this.world.bases) {
        const core = this.world.coreOf(base.team);
        if (!core?.alive) continue;
        const underAttack = now - (this.coreHitAt.get(base.team) ?? -1e9) < 3000;
        if (base.team !== p.team || underAttack) this.edgeArrow(core.x, core.y - 30, base.team === p.team ? 0xff3b30 : hexToNumber(teamColor(base.team)));
      }
    }

    // Perk choice card.
    const offer = p.perkOffers[0];
    if (offer && match.phase !== 'over') {
      const pad = (s: string, n: number) => s + ' '.repeat(Math.max(1, n - s.length));
      const lines = [this.usingPad ? 'LEVEL UP!  Choose a perk (D-pad ↑ ↓, then Y)' : `LEVEL UP!  Choose a perk (press 1, 2 or 3)`, ''];
      offer.forEach((id, i) => lines.push(`${this.usingPad && i === this.padChoice ? '▶' : i + 1}   ${pad(PERKS[id].name, 20)}${PERKS[id].blurb}`));
      if (p.perkOffers.length > 1) lines.push('', `(${p.perkOffers.length - 1} more waiting)`);
      this.perkText.setText(lines.join('\n')).setPosition(width - 16, height - 50).setVisible(true);
    } else this.perkText.setVisible(false);

    // Pilot jetpack fuel, under the health bar.
    if (!mech && p.alive && p.fuel < PILOT_JETPACK.fuel) bar(16, height - 44, 220, 5, p.fuel / PILOT_JETPACK.fuel, p.jetting ? 0xffb347 : 0x4fb3ff);

    // Prompt to climb in / out (or to head home).
    const boardable = this.world.boardableMech(p);
    const home = this.world.spawnPoint(p.hangar);
    const farFromHome = Math.hypot(home.x - p.x, home.y - p.y) > 500;
    const carryingFlag = this.world.flagCarriedBy(p.mechId);
    const buildAt = match.phase !== 'over' && !this.paused ? this.world.buildTargetFor(p) : null;
    if (buildAt) {
      const sections = this.buildSections(buildAt);
      if (this.usingPad) {
        // Controller: highlight the chosen line, and say how to choose.
        const table = sections.find((sec) => sec.type === 'table');
        if (table && table.type === 'table') table.rows = table.rows.map((r, i) => (i === this.padChoice ? { ...r, highlight: true, color: '#f5c542', dim: false } : r));
        sections.push({ type: 'text', text: 'D-pad ↑ ↓ choose   ·   Y build / pick', color: '#9fb39a' });
      }
      this.buildPanel.show(sections);
      this.promptText.setVisible(false);
    } else this.buildPanel.setVisible(false);
    if (buildAt) {
      // The build menu says it all.
    } else if (p.alive && !mech && p.held > 0) this.promptText.setText('An alligator has you!  Shoot it to break free').setVisible(true);
    else if (p.boarding) this.promptText.setText('Climbing in…').setVisible(true);
    else if (carryingFlag && match.phase !== 'over') {
      const own = this.world.flagOf(p.team);
      const wait = own && own.state !== 'home' ? '\nYour own flag must be home to score: get it back!' : '';
      this.promptText.setText(`You have the ${TEAM_NAMES[carryingFlag.team]} flag!  Bring it to your flag stand  (no jetpack while carrying)${wait}`).setVisible(true);
    }
    else if (boardable) {
      const d = boardable.def;
      const weapons = d.secondary ? `${d.primary.name} + ${d.secondary.name}` : d.primary.name;
      const extra = d.jetpack ? ' · Jetpack' : d.thrusters ? ' · Thrusters' : '';
      this.promptText.setText(`Press E to climb into the ${d.name.toUpperCase()} (${d.heightFt} ft)\n${d.role}\n${weapons}${extra}`).setVisible(true);
    } else if (mech && mech.repairing) {
      this.promptText.setText(`Repairing in your home base…  ${Math.round((mech.hp / mech.maxHp) * 100)}%`).setVisible(true);
    } else if (!mech && p.alive && p.hp < p.maxHp && this.world.inHomeBase(p.hangar, p.x, p.y)) {
      this.promptText.setText(`Healing in your home base…  ${Math.round((p.hp / p.maxHp) * 100)}%`).setVisible(true);
    } else if (mech && mech.altitude <= 2 && now % 6000 < 3000 && mech.hp === mech.maxHp && !mech.moving) {
      this.promptText.setText('Press E to climb out').setVisible(true);
    } else if (!mech && p.alive && farFromHome) {
      this.promptText.setText('On foot and far from home?  Double-tap R to jump back to your hangar').setVisible(true);
    } else this.promptText.setVisible(false);
    if (this.homeArea) {
      const healing = mech ? mech.repairing && mech.homeSlot === p.hangar : p.alive && p.hp < p.maxHp && this.world.inHomeBase(p.hangar, p.x, p.y);
      this.homeArea.setAlpha(healing ? 0.85 + 0.15 * Math.sin(now / 160) : 0.6);
    }

    const here = terrainAtPoint(this.map, p.x, p.y);
    const env = this.map.environment;
    const onPad = here === Terrain.Rock && this.map.spawns.some((s) => Math.hypot(p.x - tileCenter(s.tx, this.map.tileSize), p.y - tileCenter(s.ty, this.map.tileSize)) < HANGAR_CLEAR_TILES * this.map.tileSize);
    let ground = (env === 'snow' ? SNOW_TERRAIN_NAMES[here] : env === 'city' && !onPad ? CITY_TERRAIN_NAMES[here] : undefined) ?? TERRAIN_NAMES[here] ?? '';
    if (!mech && inBush(this.map, p.x, p.y)) ground += ' + bushes';
    if (mech && mech.altitude > 4) ground = 'Flying';
    const speed = mech ? Math.round((Math.hypot(mech.vx, mech.vy) / mech.def.speed) * 100) : Math.round(pilotSpeedFactor(this.map, p.x, p.y) * 100);
    const fps = Math.round(this.game.loop.actualFps);
    const who = (mech ? `In ${mech.def.name}` : p.alive ? 'On foot' : 'Down') + (p.alive && !mech && p.poisoned > 0 ? '  ·  POISONED (slowed)' : '');
    this.statusText.setText(`Pilot HP ${Math.ceil(p.hp)}/${p.maxHp}  ·  ${who}  ·  Ground: ${ground} (speed ${speed}%)${prefs.showInfo ? `  ·  ${fps} FPS` : ''}`);

    // Kill feed (newest at the bottom), fading out after 8 s.
    const feed = this.killFeed.filter((f) => now - f.at < 8000);
    this.feedText.setText(feed.map((f) => (f.mine ? `» ${f.text}` : f.text)).join('\n'));

    // Banner messages.
    if (this.banner && now < this.banner.until) {
      this.bannerText.setText(this.banner.text).setColor(this.banner.color).setVisible(true).setAlpha(Math.min(1, (this.banner.until - now) / 400));
    } else this.bannerText.setVisible(false);

    // Death screen.
    if (!p.alive && match.phase !== 'over') {
      g.fillStyle(0x1a0606, 0.45).fillRect(0, 0, width, height);
      const by = this.lastDeath ? `Killed by ${this.lastDeath.by}${this.lastDeath.weapon ? `  ·  ${this.lastDeath.weapon}` : ''}` : 'You were killed';
      this.deathText.setText(`${by}\n\nRespawning at your hangar in ${Math.max(1, Math.ceil(p.respawnTimer))}…`).setVisible(true);
    } else this.deathText.setVisible(false);

    // Scoreboard (hold Tab).
    if (this.showScoreboard && match.phase !== 'over' && !this.paused) {
      this.scoreboardPanel.show([
        { type: 'title', text: 'SCOREBOARD' },
        { type: 'text', text: `${MODE_NAMES[this.settings.mode]}  ·  ${this.setupName()}`, color: '#9fb39a' },
        { type: 'gap', height: 8 },
        this.scoreTable(true),
        {
          type: 'text',
          text: `Bots: ${DIFFICULTY_NAMES[this.difficulty]}${this.settings.mode === 'practice' ? '   (1 easy · 2 normal · 3 hard)' : ''}`,
          color: '#9fb39a',
          size: 13,
        },
      ]);
    } else this.scoreboardPanel.setVisible(false);

    // Countdown before the start.
    if (match.phase === 'countdown') {
      this.countdownText.setText(String(Math.max(1, Math.ceil(match.countdownLeft)))).setVisible(true);
      this.countdownText.setScale(1 + (match.countdownLeft % 1) * 0.4);
    } else this.countdownText.setVisible(false);

    // Pause menu and results screen.
    if (match.phase === 'over') {
      g.fillStyle(0x000000, 0.5).fillRect(0, 0, width, height);
      this.overlayPanel.show(this.resultsSections());
    } else if (this.paused && !this.scene.isActive('settings')) {
      g.fillStyle(0x000000, 0.5).fillRect(0, 0, width, height);
      const host = this.net?.isHost ?? false;
      const keys: [string, string][] = this.online
        ? [
            [this.padKey('Esc', 'Menu or A'), 'Back to the game (it keeps going while this is open)'],
            ...(host ? ([[this.padKey('Q', 'Y'), 'End the match for everyone (see results)']] as [string, string][]) : []),
            [this.padKey('L', 'X'), 'Leave the room'],
            [this.padKey('O', 'B'), 'Settings (sound, controller, screen)'],
            ['V', 'Sound on / off'],
          ]
        : [
            [this.padKey('Esc', 'Menu or A'), 'Resume'],
            [this.padKey('Q', 'Y'), match.competitive ? 'End the match now (see results)' : 'End practice (see results)'],
            [this.padKey('L', 'X'), 'Leave to the lobby'],
            [this.padKey('O', 'B'), 'Settings (sound, controller, screen)'],
            ['V', 'Sound on / off'],
          ];
      this.overlayPanel.show([
        { type: 'title', text: this.online ? 'MENU' : 'PAUSED', size: 30 },
        { type: 'text', text: `${MODE_NAMES[this.settings.mode]}  ·  ${ENV_NAMES[this.map.environment]}  ·  ${this.setupName()}`, color: '#9fb39a' },
        { type: 'gap', height: 12 },
        keyTable(keys),
      ]);
    } else this.overlayPanel.setVisible(false);

    if (this.showHelp && !this.scoreboardPanel.visible && !this.overlayPanel.visible && !this.buildPanel.visible && !this.scene.isActive('settings')) {
      this.helpPanel.show(this.helpSections());
    } else this.helpPanel.setVisible(false);

    const pilotsOnMap = this.world.pilots
      .filter((pl) => pl.alive && pl.mechId === null && pl.id !== p.id)
      .map((pl) => ({ x: pl.x, y: pl.y, color: hexToNumber(teamColor(pl.team)) }));
    this.minimap.draw(
      cam.worldView,
      p.alive && !mech ? { x: p.x, y: p.y, color: hexToNumber(teamColor(p.team)) } : null,
      this.world.targets.filter((t) => t.alive),
      this.map.spawns.flatMap((s, slot) => {
        const team = this.hangarTeam(slot);
        return team === null ? [] : [{ x: tileCenter(s.tx, this.map.tileSize), y: tileCenter(s.ty, this.map.tileSize), color: hexToNumber(teamColor(team)) }];
      }),
      this.world.mechs
        .filter((m) => m.alive && m.pilotId !== null)
        .map((m) => ({ x: m.x, y: m.y, color: hexToNumber(teamColor(this.world.mechTeam(m))), mine: m.pilotId === p.id })),
      pilotsOnMap,
      [
        ...this.world.pods.filter((pod) => pod.active).map((pod) => ({ x: pod.x, y: pod.y, color: pod.full ? 0xffd166 : 0x5be37d })),
        ...this.world.pickups.filter((pk) => pk.active).map((pk) => ({ x: pk.x, y: pk.y, color: hexToNumber(PICKUP_COLORS[pk.item]) })),
      ],
      this.world.flags.map((f) => ({ x: f.x, y: f.y, color: hexToNumber(teamColor(f.team)) })),
      this.world.structures.filter((st) => st.alive && st.maxHp > 0).map((st) => ({ x: st.x, y: st.y, color: hexToNumber(teamColor(st.team)), core: st.kind === 'core' })),
    );
  }

  /** Base Defense: both cores' health (and shields) under the clock. */
  private drawCoreBars(bar: (x: number, y: number, w: number, h: number, f: number, color: number) => void): void {
    const { width } = this.scale;
    const own = this.world.coreOf(this.player.team);
    const theirBase = this.world.bases.find((b) => b.team !== this.player.team);
    const theirs = theirBase ? this.world.coreOf(theirBase.team) : undefined;
    const w = Math.min(220, width * 0.18);
    const draw = (c: Structure | undefined, x: number) => {
      if (!c) return;
      bar(x, 66, w, 9, c.hp / c.maxHp, hexToNumber(teamColor(c.team)));
      if (c.shieldMax > 0) {
        const g = this.hud;
        g.fillStyle(0x9ad1ff, 1).fillRect(x, 77, w * (c.shield / c.shieldMax), 3);
      }
    };
    draw(own, width / 2 - w - 30);
    draw(theirs, width / 2 + 30);
  }

  /** The build menu for the spot (or terminal) the player is at. */
  private buildSections(at: { base: Base; spot: BuildSpot | null; terminal: boolean }): Section[] {
    const p = this.player;
    const credits = Math.floor(p.credits);
    const out: Section[] = [];
    const cost = (n: number) => `◆ ${n}`;
    if (at.terminal) {
      const core = this.world.structureById(at.base.coreId)!;
      out.push({ type: 'title', text: `HANGAR TERMINAL   ·   ◆ ${credits} credits`, size: 15 });
      const rows: TableRow[] = CORE_MENU.map((up, i) => {
        const level = up === 'armor' ? core.armor : core.shieldLevel;
        const maxed = level >= STRUCTURE_MAX_LEVEL;
        const price = maxed ? 0 : CORE_UPGRADES[up].cost[level];
        const now = up === 'armor' ? `${Math.round(level * CORE_ARMOR_PER_LEVEL * 100)}% less damage` : `${CORE_SHIELD.capacity[level]} shield`;
        const next = maxed ? 'top level' : up === 'armor' ? `→ ${Math.round((level + 1) * CORE_ARMOR_PER_LEVEL * 100)}%` : `→ ${CORE_SHIELD.capacity[level + 1]}`;
        return { cells: [String(i + 1), `${CORE_UPGRADES[up].name}  ${'▮'.repeat(level)}${'▯'.repeat(STRUCTURE_MAX_LEVEL - level)}`, maxed ? '—' : cost(price), `${now} ${next}`], dim: maxed || price > credits };
      });
      out.push({ type: 'table', columns: [{ label: 'Key', align: 'center', color: '#f5c542', bold: true }, { label: 'Upgrade' }, { label: 'Cost', align: 'right' }, { label: 'Effect', color: '#b9c7b3' }], rows });
      return out;
    }
    const spot = at.spot!;
    const built = this.world.structureById(spot.structureId);
    if (!built) {
      out.push({ type: 'title', text: `BUILD SPOT   ·   ◆ ${credits} credits`, size: 15 });
      const rows: TableRow[] = BUILD_MENU.map((kind, i) => ({
        cells: [String(i + 1), STRUCTURES[kind].name, cost(STRUCTURES[kind].cost), STRUCTURES[kind].blurb],
        dim: STRUCTURES[kind].cost > credits,
      }));
      out.push({ type: 'table', columns: [{ label: 'Key', align: 'center', color: '#f5c542', bold: true }, { label: 'Build' }, { label: 'Cost', align: 'right' }, { label: '', color: '#b9c7b3' }], rows });
      return out;
    }
    const def = STRUCTURES[built.kind];
    const next = built.kind === 'core' ? null : upgradeCost(built.kind, built.level);
    const hp = built.maxHp > 0 ? `   ·   ${Math.ceil(built.hp)}/${built.maxHp} HP` : '';
    out.push({ type: 'title', text: `${def.name.toUpperCase()}  ${'▮'.repeat(built.level)}${'▯'.repeat(STRUCTURE_MAX_LEVEL - built.level)}${hp}   ·   ◆ ${credits}`, size: 15 });
    const better = next === null ? 'top level' : this.upgradeBlurb(built);
    const refund = Math.floor(built.spent * CREDITS.refund * (built.maxHp > 0 ? built.hp / built.maxHp : 1));
    out.push({
      type: 'table',
      columns: [{ label: 'Key', align: 'center', color: '#f5c542', bold: true }, { label: 'Action' }, { label: 'Credits', align: 'right' }, { label: '', color: '#b9c7b3' }],
      rows: [
        { cells: ['1', next === null ? 'Upgrade' : `Upgrade to level ${built.level + 1}`, next === null ? '—' : cost(next), better], dim: next === null || next > credits },
        { cells: ['2', 'Sell', `+${refund}`, 'Frees the spot'] },
      ],
    });
    return out;
  }

  private upgradeBlurb(st: Structure): string {
    const def = STRUCTURES[st.kind];
    const hp = def.hp[st.level] > def.hp[st.level - 1] ? `HP ${def.hp[st.level - 1]} → ${def.hp[st.level]}` : '';
    const dmg = def.perLevel > 0 ? `damage +${Math.round((levelScale(st.kind, st.level + 1) / levelScale(st.kind, st.level) - 1) * 100)}%` : '';
    const extra =
      st.kind === 'tarPit'
        ? `wider and stickier`
        : st.kind === 'empPlate'
          ? `longer knock-out, faster recharge`
          : st.kind === 'mines'
            ? `more mines`
            : '';
    return [hp, dmg, extra].filter(Boolean).join(', ');
  }

  /** "Your flag: at home · Their flag: carried by Red Bot" */
  private flagStatus(): string {
    const describe = (f: Flag | undefined): string => {
      if (!f) return '?';
      if (f.state === 'home') return 'at home';
      if (f.state === 'dropped') return `DROPPED (${Math.ceil(f.returnTimer)} s)`;
      const carrier = this.world.mechById(f.carrierId);
      return carrier?.pilotId === this.player.id ? 'CARRIED BY YOU' : `TAKEN BY ${this.pilotName(carrier?.pilotId ?? null).toUpperCase()}`;
    };
    const own = this.world.flagOf(this.player.team);
    const theirs = this.world.flags.find((f) => f.team !== this.player.team);
    return `Your flag: ${describe(own)}      Their flag: ${describe(theirs)}`;
  }

  /** A triangle at the edge of the screen pointing to a spot in the world that's off screen. */
  private edgeArrow(x: number, y: number, color: number): void {
    const cam = this.cameras.main;
    const view = cam.worldView;
    const sx = (x - view.x) * cam.zoom;
    const sy = (y - view.y) * cam.zoom;
    const { width, height } = this.scale;
    const margin = 34;
    if (sx > margin && sx < width - margin && sy > margin && sy < height - margin) return;
    const cx = width / 2;
    const cy = height / 2;
    const a = Math.atan2(sy - cy, sx - cx);
    // Push the point out from the centre until it hits the inset screen rectangle.
    const tx = Math.cos(a) !== 0 ? (Math.sign(Math.cos(a)) * (cx - margin)) / Math.cos(a) : Infinity;
    const ty = Math.sin(a) !== 0 ? (Math.sign(Math.sin(a)) * (cy - margin)) / Math.sin(a) : Infinity;
    const t = Math.min(Math.abs(tx), Math.abs(ty));
    const px = cx + Math.cos(a) * t;
    const py = cy + Math.sin(a) * t;
    const pt = (r: number, da: number) => ({ x: px + Math.cos(a + da) * r, y: py + Math.sin(a + da) * r });
    const tip = pt(14, 0);
    const l = pt(10, 2.5);
    const r = pt(10, -2.5);
    const g = this.hud;
    g.fillStyle(0x000000, 0.7).fillTriangle(tip.x + 1, tip.y + 1, l.x + 1, l.y + 1, r.x + 1, r.y + 1);
    g.fillStyle(color, 1).fillTriangle(tip.x, tip.y, l.x, l.y, r.x, r.y);
    g.lineStyle(1.5, 0xffffff, 0.9).strokeTriangle(tip.x, tip.y, l.x, l.y, r.x, r.y);
  }

  /** The scoreboard / results table: pilots grouped by team, best first. */
  private scoreTable(withDoing: boolean): Section {
    const ctf = this.settings.mode === 'ctf';
    const base = this.settings.mode === 'base';
    const standings = this.match.standings();
    const teamGame = standings.some((t) => t.pilots.length > 1);
    const columns: Column[] = [
      ...(teamGame ? [] : [{ label: '#', align: 'center' as const, color: '#f5c542', bold: true }]),
      { label: 'Pilot' },
      { label: 'Lvl', align: 'center' },
      { label: ctf ? 'Caps' : base ? 'Hangar dmg' : 'Score', align: 'right', bold: true },
      ...(ctf ? [{ label: 'Returns', align: 'right' as const }] : []),
      ...(base ? [{ label: 'Built', align: 'right' as const }] : []),
      { label: 'Kills', align: 'right' },
      { label: 'Deaths', align: 'right' },
      { label: 'Damage', align: 'right' },
      ...(withDoing ? [{ label: 'Doing', color: '#b9c7b3' }] : []),
    ];
    const rows: TableRow[] = [];
    for (const t of standings) {
      const place = this.match.placeOf(t.team);
      const core = base ? this.world.coreOf(t.team) : undefined;
      const bandScore = core ? `·   hangar ${core.alive ? `${Math.round((core.hp / core.maxHp) * 100)}%` : 'DESTROYED'}` : `·   ${t.score}`;
      if (teamGame) rows.push({ band: true, cells: [ordinal(place), `${this.teamLabel(t.team).toUpperCase()}`, bandScore], color: teamColor(t.team) });
      for (const id of t.pilots) {
        const pl = this.world.pilotById(id)!;
        const s = this.world.statsFor(id);
        const brain = this.bots.find((b) => b.pilotId === id);
        const doing = brain ? (this.botsEnabled ? BOT_STATE_NAMES[brain.state] : 'paused') : '';
        const me = id === this.player.id;
        rows.push({
          highlight: me,
          color: teamColor(pl.team),
          cells: [
            ...(teamGame ? [] : [ordinal(place)]),
            pl.name,
            String(pl.level),
            String(this.match.scoreOf(id)),
            ...(ctf ? [String(s.flagReturns)] : []),
            ...(base ? [String(s.built)] : []),
            String(s.kills),
            String(s.deaths),
            String(Math.round(s.damageDealt)),
            ...(withDoing ? [doing] : []),
          ],
        });
      }
    }
    return { type: 'table', columns, rows };
  }

  /** The controls panel (H). */
  private helpSections(): Section[] {
    const group = (name: string): TableRow => ({ band: true, cells: [name], color: '#9fb39a' });
    const row = (key: string, what: string): TableRow => ({ cells: [key, what] });
    const rows: TableRow[] = [
      group('MOVING'),
      row('W A S D / Arrows', 'Move'),
      row('Mouse', 'Aim'),
      row('Mouse wheel', 'Zoom'),
      row('Space (on foot)', 'Pilot jetpack'),
      row('R R (double tap)', 'Jump back to your hangar (on foot)'),
      group('FIGHTING'),
      row('Left click', 'Shoot (main weapon)'),
      row('Right click', 'Mech secondary weapon'),
      row('G', 'Use your mech\'s force field or smoke screen (if it has one)'),
      row('1 / 2 / 3', 'Choose a perk when you level up'),
      ...(this.settings.mode === 'base' ? [row('1 – 8', 'At a build spot or your hangar terminal: build, upgrade, sell')] : []),
      group('MECHS'),
      row('E', 'Climb into / out of a mech'),
      row('Space (hold)', 'Jetpack (Scout, Striker), thrusters (others)'),
      group('GAME'),
      row('Tab (hold)', 'Scoreboard'),
      row('Esc', this.online ? 'Menu (end match / leave room)' : 'Pause / end match / lobby'),
      row('V', 'Sound on / off'),
      row('H', 'Hide this help'),
    ];
    if (this.usingPad || gamepad.connected)
      rows.push(
        group('CONTROLLER'),
        row('Left stick / right stick', 'Move / aim (the aim leans onto nearby enemies)'),
        row('RT / LT', 'Shoot / secondary weapon'),
        row('A (hold)', 'Jetpack or thrusters'),
        row('X', 'Climb into / out of a mech'),
        row('B', 'Force field / smoke screen'),
        row('LB LB (double tap)', 'Back to your hangar'),
        row('D-pad ↑ ↓, Y', 'Choose and pick in the build / perk menu'),
        row('D-pad ← →', 'Zoom'),
        row('View (hold) / Menu', 'Scoreboard / pause menu'),
      );
    if (this.settings.mode === 'practice')
      rows.push(group('PRACTICE'), row('B', 'Enemy bots on / off'), row('1 / 2 / 3', 'Bots easy / normal / hard'), row('N', 'New map, random environment'), row('M', 'New map, next environment'));
    const rules =
      this.settings.mode === 'base'
        ? [
            'Base Defense: destroy the enemy hangar to win. Earn credits',
            'over time and for kills; spend them at the pads around',
            'your hangar (turrets and traps) and at its terminal.',
            `From ${SIEGE.after / 60} minutes on, hangars take more and more damage.`,
          ]
        : this.settings.mode === 'ctf'
        ? [
            'Capture the Flag: drive a mech onto their flag and bring it',
            'to your own flag stand while yours is at home. No jetpack',
            'while carrying. Touch your dropped flag to send it home.',
          ]
        : ['Destroy a mech with a pilot inside: a kill, +100.  Lose your mech: a death.', 'Pilots on foot and empty mechs score nothing.'];
    if (this.world.creatures.length > 0) {
      const beast = { jungle: 'Tigers pounce', desert: 'Scorpions sting and spit poison', swamp: 'Alligators lurk in the water', snow: 'Wolves hunt in packs of three', city: 'Rats swarm out of the alleys' }[this.map.environment];
      rules.push(`${beast} and attack anyone near their dens.`, `Kill one for +${XP.creatureKilled} XP. They never enter a hangar.`);
      if (this.settings.mode === 'base') rules.push('Now and then a pack raids one of the bases.');
    }
    return [
      { type: 'title', text: 'CONTROLS', size: 17 },
      { type: 'table', header: false, columns: [{ label: 'Key', color: '#f5c542', bold: true }, { label: 'Action' }], rows },
      {
        type: 'text',
        align: 'left',
        size: 12,
        color: '#c9d4c4',
        text: [
          ...rules,
          'Your hangar repairs your mech and heals you. Health pods:',
          'green = half, gold = full. Crates = mech weapons, crystals =',
          'mech upgrades, small items = pilot gear.',
        ].join('\n'),
      },
    ];
  }

  private resultsSections(): Section[] {
    const m = this.match;
    const winner = m.winner();
    const mine = this.player.team;
    let title: string;
    let color = '#f5c542';
    if (!m.competitive) title = 'PRACTICE OVER';
    else if (winner === null) title = 'DRAW';
    else if (winner === mine) (title = 'VICTORY!'), (color = '#5be37d');
    else (title = 'DEFEAT'), (color = '#ff6b5e');
    // After a sudden death the clock was counting that down instead.
    const overtime = m.endReason === 'suddenDeath' || (m.endReason === 'time' && winner === null);
    const why =
      m.endReason === 'suddenDeath'
        ? 'won in sudden death'
        : m.endReason === 'captures'
          ? `first to ${m.captureLimit} captures`
          : m.endReason === 'core'
            ? 'hangar destroyed'
          : m.endReason === 'time'
            ? overtime
              ? 'still tied after sudden death'
              : "time's up"
            : 'match ended early';
    const sub = winner !== null ? `${this.teamLabel(winner)} ${this.teamLabel(winner) === 'You' ? 'win' : 'wins'}  ·  ${why}` : m.competitive ? `No winner  ·  ${why}` : '';
    const played = m.timed ? formatClock(overtime ? m.duration + SUDDEN_DEATH_SECONDS - m.timeLeft : m.duration - m.timeLeft) : m.competitive ? formatClock(this.world.time) : '';
    return [
      { type: 'title', text: title, color, size: 34 },
      ...(sub ? [{ type: 'text' as const, text: sub }] : []),
      { type: 'gap', height: 10 },
      this.scoreTable(false),
      {
        type: 'text',
        text: `${MODE_NAMES[this.settings.mode]}  ·  ${ENV_NAMES[this.map.environment]}  ·  ${this.setupName()}  ·  bots ${DIFFICULTY_NAMES[this.difficulty]}${played ? `  ·  played ${played}` : ''}`,
        color: '#9fb39a',
        size: 13,
      },
      ...(this.online && this.overSaved ? [{ type: 'text' as const, text: 'Your stats were saved', color: '#7dffa0', size: 13 }] : []),
      ...(this.online && m.competitive && m.endReason === 'ended' ? [{ type: 'text' as const, text: 'Ended early by the host: this match doesn\'t count for the Top 10', color: '#9fb39a', size: 13 }] : []),
      { type: 'gap', height: 10 },
      this.online
        ? keyTable(
            this.net?.isHost
              ? [
                  [this.padKey('Enter', 'A'), 'Back to the room for the next match'],
                  [this.padKey('L', 'X'), 'Leave the room'],
                ]
              : [
                  ['…', 'Waiting for the host to start the next match'],
                  [this.padKey('L', 'X'), 'Leave the room'],
                ],
          )
        : keyTable([
            [this.padKey('Enter', 'A'), 'Play again (new map)'],
            [this.padKey('L', 'X'), 'Back to the lobby'],
          ]),
    ];
  }
}

/** A two-column grid of keys and what they do. */
function keyTable(rows: [string, string][]): Section {
  return {
    type: 'table',
    header: false,
    columns: [{ label: 'Key', align: 'center', color: '#f5c542', bold: true }, { label: 'Action' }],
    rows: rows.map(([k, v]) => ({ cells: [k, v] })),
  };
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "a" or "an" for a word. */
function article(word: string, capital = false): string {
  const a = /^[aeiou]/i.test(word) ? 'an' : 'a';
  return capital ? a[0].toUpperCase() + a.slice(1) : a;
}

/** "tiger" if the weapon name is a creature's (they kill with their own name as the weapon). */
function creatureNamed(weapon: string): string | null {
  const def = Object.values(CREATURES).find((d) => d.name === weapon);
  return def ? def.name.toLowerCase() : null;
}

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function ordinal(n: number): string {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}

/** Settings for a game opened straight from a link: the saved ones, with ?bots= and ?mode= applied. */
function settingsFromUrl(): GameSettings {
  const s = loadSettings();
  const params = new URLSearchParams(window.location.search);
  s.difficulty = difficultyFromUrl() ?? s.difficulty;
  const mode = params.get('mode');
  if (mode === 'deathmatch' || mode === 'ctf' || mode === 'base' || mode === 'practice') s.mode = mode;
  const teams = params.get('teams');
  if (teams && teams in TEAM_SETUPS) s.teams = teams as GameSettings['teams'];
  fitTeamsToMode(s);
  const wild = params.get('wildlife');
  if (wild && WILDLIFE_LEVELS.includes(wild as WildlifeLevel)) s.wildlife = wild as WildlifeLevel;
  const caps = Number(params.get('caps'));
  if ([1, 3, 5].includes(caps)) s.captures = caps;
  return s;
}

function seedFromUrl(): number | undefined {
  const raw = new URLSearchParams(window.location.search).get('seed');
  if (raw === null) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.abs(Math.floor(n)) : undefined;
}

function difficultyFromUrl(): BotDifficulty | undefined {
  const raw = new URLSearchParams(window.location.search).get('bots');
  return BOT_DIFFICULTIES.find((d) => d === raw);
}

const BOT_STATE_NAMES: Record<BotState, string> = {
  getMech: 'getting a mech',
  heal: 'grabbing a health pod',
  goHome: 'heading home',
  defend: 'guarding the hangar',
  fight: 'fighting',
  hunt: 'hunting',
  retreat: 'retreating to heal',
  repair: 'repairing',
  roam: 'roaming',
  pickup: 'grabbing a pickup',
  carryFlag: 'carrying the flag home',
  returnFlag: 'returning our flag',
  chaseCarrier: 'chasing the flag carrier',
  attackFlag: 'going for the flag',
  escort: 'escorting the carrier',
  defendFlag: 'guarding the flag',
  build: 'building',
  attackBase: 'attacking their base',
  defendBase: 'guarding our hangar',
};

function environmentFromUrl(): Environment | undefined {
  const raw = new URLSearchParams(window.location.search).get('env');
  return ENVIRONMENTS.find((e) => e === raw);
}

/** Puts the seed and environment in the address bar so a map can be shared or replayed. */
function writeMapToUrl(seed: number, environment: Environment, difficulty: BotDifficulty): void {
  const url = new URL(window.location.href);
  url.searchParams.set('seed', String(seed));
  url.searchParams.set('env', environment);
  url.searchParams.set('bots', difficulty);
  url.searchParams.set('play', '1');
  window.history.replaceState(null, '', url);
}
