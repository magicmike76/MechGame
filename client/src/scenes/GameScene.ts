import Phaser from 'phaser';
import {
  Obstacle,
  SIM_DT,
  Terrain,
  World,
  generateMap,
  mapPixelHeight,
  mapPixelWidth,
  pilotSpeedFactor,
  randomSeed,
  tileCenter,
  tileIndex,
  worldToTile,
  type GameMap,
  type Pilot,
  type PlayerInput,
} from '@mech/shared';
import { KeyboardMouseInput } from '../input/actions.ts';
import { Fx } from '../render/fx.ts';
import { Minimap } from '../render/minimap.ts';
import { TEAM_COLORS, groundTileIndex, obstacleTileIndex } from '../render/paint.ts';

const ZOOM_MIN = 1;
const ZOOM_MAX = 4;
const ZOOM_ON_FOOT = 2.5;

const TERRAIN_NAMES: Record<number, string> = {
  [Terrain.Grass]: 'Grass',
  [Terrain.Dirt]: 'Dirt',
  [Terrain.ShallowWater]: 'Shallow water',
  [Terrain.DeepWater]: 'Deep water (swimming)',
  [Terrain.Mud]: 'Mud',
  [Terrain.Sand]: 'Sand',
  [Terrain.Rock]: 'Hangar pad',
};

const hexToNumber = (hex: string) => parseInt(hex.slice(1), 16);

/** Phase 1 playground: a pilot exploring a generated jungle map with practice targets. */
export class GameScene extends Phaser.Scene {
  private map!: GameMap;
  private world!: World;
  private player!: Pilot;
  private controls!: KeyboardMouseInput;
  private fx!: Fx;
  private minimap!: Minimap;
  private uiCamera!: Phaser.Cameras.Scene2D.Camera;

  private playerSprite!: Phaser.GameObjects.Image;
  private targetSprites = new Map<number, Phaser.GameObjects.Image>();
  private worldOverlay!: Phaser.GameObjects.Graphics;
  private hud!: Phaser.GameObjects.Graphics;
  private infoText!: Phaser.GameObjects.Text;
  private helpText!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;

  private accumulator = 0;
  private lastFrameAt = 0;
  private zoom = ZOOM_ON_FOOT;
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
    this.world.addTrainingTargets(0, 8);
    this.accumulator = 0;
    this.lastFrameAt = 0;
    this.hits = 0;
    this.knockdowns = 0;
    this.targetSprites.clear();

    const worldObjects: Phaser.GameObjects.GameObject[] = [];
    worldObjects.push(...this.buildTilemap());
    worldObjects.push(...this.buildHangars());

    for (const t of this.world.targets) {
      const sprite = this.add.image(t.x, t.y, 'target').setDepth(20);
      this.targetSprites.set(t.id, sprite);
      worldObjects.push(sprite);
    }
    this.playerSprite = this.add.image(this.player.x, this.player.y, `pilot${this.player.slot}`).setOrigin(12 / 28, 0.5).setDepth(30);
    this.worldOverlay = this.add.graphics().setDepth(40);
    this.fx = new Fx(this);
    worldObjects.push(this.playerSprite, this.worldOverlay, this.fx.graphics);

    // Main camera follows the pilot around a map much bigger than the screen.
    const cam = this.cameras.main;
    cam.setBounds(0, 0, mapPixelWidth(this.map), mapPixelHeight(this.map));
    cam.setZoom(this.zoom);
    cam.startFollow(this.playerSprite, true, 0.12, 0.12);
    cam.setBackgroundColor('#0b130d');

    // A second, unzoomed camera draws the HUD on top.
    this.minimap = new Minimap(this, this.map);
    this.hud = this.add.graphics();
    const textStyle = { fontFamily: 'Segoe UI, Roboto, sans-serif', fontSize: '14px', color: '#e8eedd' };
    this.infoText = this.add.text(16, 14, '', { ...textStyle, fontSize: '15px' }).setShadow(1, 1, '#000', 2);
    this.statusText = this.add.text(16, 0, '', textStyle).setShadow(1, 1, '#000', 2);
    this.helpText = this.add
      .text(16, 0, '', { ...textStyle, fontFamily: 'Consolas, Menlo, monospace', fontSize: '13px', backgroundColor: 'rgba(0,0,0,0.55)', padding: { x: 10, y: 8 } })
      .setLineSpacing(3);
    const hudObjects = [...this.minimap.objects, this.hud, this.infoText, this.statusText, this.helpText];
    this.uiCamera = this.cameras.add(0, 0, this.scale.width, this.scale.height);
    cam.ignore(hudObjects);
    this.uiCamera.ignore(worldObjects);

    this.controls = new KeyboardMouseInput(this);
    // Exposed for automated play-tests and debugging in the browser console.
    (window as unknown as { mechArena: unknown }).mechArena = { world: this.world, player: this.player, scene: this };
    this.layout();
    this.scale.on('resize', this.layout, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.layout, this));
  }

  update(): void {
    const actions = this.controls.read(this.player.x, this.player.y);
    if (actions.newMap) {
      this.scene.restart({ seed: randomSeed() });
      return;
    }
    if (actions.toggleHelp) this.showHelp = !this.showHelp;
    if (actions.zoom !== 0) {
      this.zoom = Phaser.Math.Clamp(this.zoom * (actions.zoom > 0 ? 1.15 : 1 / 1.15), ZOOM_MIN, ZOOM_MAX);
      this.cameras.main.setZoom(this.zoom);
    }

    // Fixed-rate simulation: identical to what the multiplayer server will run.
    // Uses the real elapsed time (not Phaser's smoothed delta) so slow computers don't run in slow motion.
    const now = performance.now();
    const dt = this.lastFrameAt ? Math.min((now - this.lastFrameAt) / 1000, 0.25) : 0;
    this.lastFrameAt = now;
    this.accumulator += dt;
    const inputs = new Map<number, PlayerInput>([[this.player.id, actions.input]]);
    while (this.accumulator >= SIM_DT) {
      this.world.step(SIM_DT, inputs);
      this.accumulator -= SIM_DT;
    }
    for (const event of this.world.drainEvents()) {
      this.fx.handle(event);
      if (event.type === 'hit' && event.targetId !== this.player.id) this.hits++;
      if (event.type === 'destroyed' && event.targetId !== this.player.id) this.knockdowns++;
    }

    this.syncSprites();
    this.fx.update(dt, this.world.bullets);
    this.drawHud();
  }

  private buildTilemap(): Phaser.GameObjects.GameObject[] {
    const m = this.map;
    const tilemap = this.make.tilemap({ tileWidth: m.tileSize, tileHeight: m.tileSize, width: m.width, height: m.height });
    const tileset = tilemap.addTilesetImage('tiles', 'tiles', m.tileSize, m.tileSize, 1, 2)!;
    const ground = tilemap.createBlankLayer('ground', tileset)!;
    const obstacles = tilemap.createBlankLayer('obstacles', tileset)!;
    const groundRows: number[][] = [];
    const obstacleRows: number[][] = [];
    for (let y = 0; y < m.height; y++) {
      const g: number[] = [];
      const o: number[] = [];
      for (let x = 0; x < m.width; x++) {
        const i = tileIndex(m, x, y);
        g.push(groundTileIndex(m.terrain[i], m.variant[i]));
        o.push(m.obstacle[i] === Obstacle.None ? -1 : obstacleTileIndex(m.obstacle[i], m.variant[i]));
      }
      groundRows.push(g);
      obstacleRows.push(o);
    }
    ground.putTilesAt(groundRows, 0, 0);
    obstacles.putTilesAt(obstacleRows, 0, 0);
    ground.setDepth(0);
    obstacles.setDepth(10);
    return [ground, obstacles];
  }

  /** Hangar pads with 5 empty mech bays each (mechs arrive in Phase 2). */
  private buildHangars(): Phaser.GameObjects.GameObject[] {
    const objects: Phaser.GameObjects.GameObject[] = [];
    const ts = this.map.tileSize;
    this.map.spawns.forEach((s, slot) => {
      const color = hexToNumber(TEAM_COLORS[slot]);
      const cx = tileCenter(s.tx, ts);
      const cy = tileCenter(s.ty, ts);
      const g = this.add.graphics().setDepth(5);
      g.lineStyle(2, color, 0.85).strokeRect(cx - 5.5 * ts, cy - 5.5 * ts, 11 * ts, 11 * ts);
      for (let bay = 0; bay < 5; bay++) {
        const bx = cx - 5 * ts + bay * 2 * ts + 2;
        g.lineStyle(1, 0xe8e2c8, 0.45).strokeRect(bx, cy - 5 * ts + 2, 2 * ts - 4, 3 * ts);
      }
      const label = this.add
        .text(cx, cy + 4.2 * ts, `HANGAR ${slot + 1}`, { fontFamily: 'Segoe UI, Roboto, sans-serif', fontSize: '8px', color: TEAM_COLORS[slot], fontStyle: 'bold' })
        .setOrigin(0.5)
        .setResolution(4)
        .setDepth(6);
      objects.push(g, label);
    });
    return objects;
  }

  private syncSprites(): void {
    const p = this.player;
    const swimming = this.isOn(p.x, p.y, Terrain.DeepWater);
    this.playerSprite.setVisible(p.alive).setPosition(p.x, p.y).setRotation(p.angle);
    const bob = p.moving ? 1 + Math.sin(this.time.now * 0.025) * 0.05 : 1;
    this.playerSprite.setScale(swimming ? 0.8 : bob).setAlpha(swimming ? 0.75 : 1);

    const g = this.worldOverlay;
    g.clear();
    if (swimming && p.alive) {
      g.lineStyle(1, 0xcdefff, 0.5).strokeCircle(p.x, p.y, 7 + Math.sin(this.time.now * 0.01) * 1.2);
    }
    for (const t of this.world.targets) {
      const sprite = this.targetSprites.get(t.id)!;
      sprite.setVisible(t.alive);
      if (t.alive && t.hp < t.maxHp) {
        const w = 16;
        g.fillStyle(0x000000, 0.6).fillRect(t.x - w / 2 - 1, t.y - 15, w + 2, 4);
        g.fillStyle(0xe5484d, 1).fillRect(t.x - w / 2, t.y - 14, (w * t.hp) / t.maxHp, 2);
      }
    }
  }

  private isOn(x: number, y: number, terrain: number): boolean {
    const tx = worldToTile(x, this.map.tileSize);
    const ty = worldToTile(y, this.map.tileSize);
    return this.map.terrain[tileIndex(this.map, tx, ty)] === terrain;
  }

  private layout(): void {
    const { width, height } = this.scale;
    this.uiCamera.setSize(width, height);
    this.minimap.layout(width);
    this.statusText.setY(height - 34);
    this.helpText.setPosition(16, 80);
  }

  private drawHud(): void {
    const p = this.player;
    const cam = this.cameras.main;
    const { height } = this.scale;

    this.infoText.setText(`MECH ARENA  ·  Jungle  ·  Map seed ${this.map.seed}`);

    // health bar
    const g = this.hud;
    g.clear();
    const barW = 220;
    const barX = 16;
    const barY = height - 62;
    g.fillStyle(0x000000, 0.6).fillRoundedRect(barX - 3, barY - 3, barW + 6, 20, 4);
    g.fillStyle(0x3a3f36, 1).fillRect(barX, barY, barW, 14);
    g.fillStyle(p.hp > 50 ? 0x5bbf5a : p.hp > 25 ? 0xf5a524 : 0xe5484d, 1).fillRect(barX, barY, (barW * p.hp) / p.maxHp, 14);

    const tx = worldToTile(p.x, this.map.tileSize);
    const ty = worldToTile(p.y, this.map.tileSize);
    const i = tileIndex(this.map, tx, ty);
    let ground = TERRAIN_NAMES[this.map.terrain[i]] ?? '';
    if (this.map.obstacle[i] === Obstacle.Bush) ground += ' + bushes';
    const speed = Math.round(pilotSpeedFactor(this.map, p.x, p.y) * 100);
    const fps = Math.round(this.game.loop.actualFps);
    this.statusText.setText(
      `Pilot HP ${p.hp}/${p.maxHp}   ·   Ground: ${ground} (speed ${speed}%)   ·   Target hits ${this.hits} · knocked down ${this.knockdowns}   ·   ${fps} FPS`,
    );

    this.helpText.setVisible(this.showHelp).setText(
      [
        'CONTROLS',
        'WASD / Arrows   move',
        'Mouse           aim',
        'Left click      shoot',
        'Mouse wheel     zoom',
        'N               new random map',
        'H               hide this help',
        '',
        'Shoot the practice targets around your hangar.',
        'Water and mud slow you down; trees and rocks block',
        'movement and bullets. Mechs park in the hangar bays',
        'in the next step.',
      ].join('\n'),
    );

    const view = cam.worldView;
    this.minimap.draw(
      view,
      p.alive ? { x: p.x, y: p.y, color: hexToNumber(TEAM_COLORS[p.slot]) } : null,
      this.world.targets.filter((t) => t.alive),
      this.map.spawns.map((s, slot) => ({ x: tileCenter(s.tx, this.map.tileSize), y: tileCenter(s.ty, this.map.tileSize), color: hexToNumber(TEAM_COLORS[slot]) })),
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
