import Phaser from 'phaser';
import {
  type GameMap,
  type Pilot,
  type PlayerInput,
  type Prop,
  PropKind,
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
import { Fx } from '../render/fx.ts';
import { Minimap } from '../render/minimap.ts';
import { placeDecor } from '../render/decor.ts';
import { GroundRenderer } from '../render/ground.ts';
import { TEAM_COLORS } from '../render/sprites.ts';
import { DEPTH_GROUND_MARKINGS, DEPTH_WATER_FX, DEPTH_OVERLAY, GUN_HEIGHT, depthFor } from '../render/view.ts';
import { SPRITE_ORIGINS } from './BootScene.ts';

const ZOOM_MIN = 1;
const ZOOM_MAX = 4;
const ZOOM_ON_FOOT = 2.5;
/** Canopies you are standing behind become this see-through. */
const CANOPY_FADE_ALPHA = 0.4;

const TERRAIN_NAMES: Record<number, string> = {
  [Terrain.Grass]: 'Grass',
  [Terrain.Dirt]: 'Dirt',
  [Terrain.ShallowWater]: 'Shallow water',
  [Terrain.DeepWater]: 'Deep water (swimming)',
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

/** Places a sprite so its ground contact point sits at (x, y). */
function placeUpright(image: Phaser.GameObjects.Image, key: string): Phaser.GameObjects.Image {
  const o = SPRITE_ORIGINS.get(key);
  if (o) image.setOrigin(o.x, o.y);
  return image;
}

/** Phase 1 playground: a pilot exploring a generated jungle map with practice targets. */
export class GameScene extends Phaser.Scene {
  private map!: GameMap;
  private world!: World;
  private player!: Pilot;
  private controls!: KeyboardMouseInput;
  private fx!: Fx;
  private minimap!: Minimap;
  private uiCamera!: Phaser.Cameras.Scene2D.Camera;

  private pilotBody!: Phaser.GameObjects.Image;
  private pilotGun!: Phaser.GameObjects.Image;
  private propSprites = new Map<number, Phaser.GameObjects.Image>();
  private fadedProps = new Set<Phaser.GameObjects.Image>();
  private targetSprites = new Map<number, Phaser.GameObjects.Image>();
  private worldOverlay!: Phaser.GameObjects.Graphics;
  private waterFx!: Phaser.GameObjects.Graphics;
  private minimapDirty = false;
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
    this.propSprites.clear();
    this.fadedProps.clear();
    this.targetSprites.clear();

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
    const bodyKey = `pilot${this.player.slot}_0`;
    this.pilotBody = placeUpright(this.add.image(this.player.x, this.player.y, bodyKey), bodyKey);
    this.pilotGun = placeUpright(this.add.image(this.player.x, this.player.y, 'gun'), 'gun');
    this.worldOverlay = this.add.graphics().setDepth(DEPTH_OVERLAY);
    this.fx = new Fx(this);
    worldObjects.push(this.pilotBody, this.pilotGun, this.worldOverlay, this.fx.graphics);

    // Main camera follows the pilot around a map much bigger than the screen.
    const cam = this.cameras.main;
    cam.setBounds(0, 0, mapPixelWidth(this.map), mapPixelHeight(this.map));
    cam.setZoom(this.zoom);
    cam.startFollow(this.pilotBody, true, 0.12, 0.12, 0, 0);
    cam.setBackgroundColor('#0b130d');

    // A second, unzoomed camera draws the HUD on top.
    this.minimap = new Minimap(this, this.map);
    this.hud = this.add.graphics();
    const textStyle = { fontFamily: 'Segoe UI, Roboto, sans-serif', fontSize: '14px', color: '#e8eedd' };
    this.infoText = this.add.text(16, 14, '', { ...textStyle, fontSize: '15px' }).setShadow(1, 1, '#000', 2);
    this.statusText = this.add.text(16, 0, '', textStyle).setShadow(1, 1, '#000', 2);
    this.helpText = this.add
      .text(16, 0, '', {
        ...textStyle,
        fontFamily: 'Consolas, Menlo, monospace',
        fontSize: '13px',
        backgroundColor: 'rgba(0,0,0,0.55)',
        padding: { x: 10, y: 8 },
      })
      .setLineSpacing(3);
    const hudObjects = [...this.minimap.objects, this.hud, this.infoText, this.statusText, this.helpText];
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

  update(): void {
    const actions = this.controls.read(this.player.x, this.player.y - GUN_HEIGHT);
    if (actions.newMap) {
      // Show the "generating" message first, then build the new map on the next frames.
      document.getElementById('loading')?.classList.remove('hidden');
      this.scene.pause();
      setTimeout(() => this.scene.restart({ seed: randomSeed() }), 50);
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
      if (event.type === 'propHit') this.shakeTree(event.propId);
      if (event.type === 'propDestroyed') this.fellTree(event.propId, event.angle);
      if (event.type === 'hit' && event.targetId !== this.player.id) this.hits++;
      if (event.type === 'destroyed' && event.targetId !== this.player.id) this.knockdowns++;
    }

    this.syncPilot();
    this.syncTargets();
    this.fadeCanopiesNear(this.player);
    this.fx.update(dt, this.world.bullets);
    this.drawWater();
    if (this.minimapDirty) {
      this.minimap.paint();
      this.minimapDirty = false;
    }
    this.drawHud();
  }

  /** Trees, rocks and bushes as upright sprites, drawn front-to-back by their ground position. */
  private buildProps(): Phaser.GameObjects.GameObject[] {
    const objects: Phaser.GameObjects.GameObject[] = [];
    for (const p of this.map.props) {
      const key = `${PROP_TEXTURE[p.kind]}${p.variant}`;
      const image = placeUpright(this.add.image(p.x, p.y, key), key).setScale(p.scale).setDepth(depthFor(p.y));
      this.propSprites.set(p.id, image);
      objects.push(image);
    }
    return objects;
  }

  /** Hangar pads with 5 empty mech bays each (mechs arrive in Phase 2). */
  private buildHangars(): Phaser.GameObjects.GameObject[] {
    const objects: Phaser.GameObjects.GameObject[] = [];
    const ts = this.map.tileSize;
    this.map.spawns.forEach((s, slot) => {
      const color = hexToNumber(TEAM_COLORS[slot]);
      const cx = tileCenter(s.tx, ts);
      const cy = tileCenter(s.ty, ts);
      const g = this.add.graphics().setDepth(DEPTH_GROUND_MARKINGS);
      g.lineStyle(2, color, 0.85).strokeRect(cx - 5.5 * ts, cy - 5.5 * ts, 11 * ts, 11 * ts);
      for (let bay = 0; bay < 5; bay++) {
        const bx = cx - 5 * ts + bay * 2 * ts + 2;
        g.lineStyle(1, 0xe8e2c8, 0.45).strokeRect(bx, cy - 5 * ts + 2, 2 * ts - 4, 3 * ts);
      }
      const label = this.add
        .text(cx, cy + 4.2 * ts, `HANGAR ${slot + 1}`, {
          fontFamily: 'Segoe UI, Roboto, sans-serif',
          fontSize: '8px',
          color: TEAM_COLORS[slot],
          fontStyle: 'bold',
        })
        .setOrigin(0.5)
        .setResolution(4)
        .setDepth(DEPTH_GROUND_MARKINGS);
      objects.push(g, label);
    });
    return objects;
  }

  /** A hit tree shudders and drops a few leaves. */
  private shakeTree(propId: number): void {
    const sprite = this.propSprites.get(propId);
    const prop = this.map.props.find((p) => p.id === propId);
    if (!sprite || !prop) return;
    this.tweens.killTweensOf(sprite);
    sprite.x = prop.x;
    this.tweens.add({ targets: sprite, x: prop.x + 1.5, duration: 45, yoyo: true, repeat: 1 });
    this.fx.leaves(prop.x, prop.y, prop.height * 0.8, 4, prop.spread * 0.6);
  }

  /** A destroyed tree topples over (away from the shooter), leaving a stump. */
  private fellTree(propId: number, angle: number): void {
    const sprite = this.propSprites.get(propId);
    if (!sprite) return;
    this.propSprites.delete(propId);
    this.fadedProps.delete(sprite);
    this.tweens.killTweensOf(sprite);
    const scale = sprite.scaleX;
    const x = sprite.x;
    const y = sprite.y;
    this.fx.splinters(x, y);
    this.fx.leaves(x, y, 40 * scale, 16, 18 * scale);
    const stump = placeUpright(this.add.image(x, y, 'stump'), 'stump').setScale(scale).setDepth(depthFor(y) - 0.5);
    this.uiCamera.ignore(stump);
    sprite.setAlpha(1);
    const sideways = Math.abs(Math.cos(angle)) > 0.35;
    if (sideways) {
      this.tweens.add({
        targets: sprite,
        rotation: Math.sign(Math.cos(angle)) * 1.45,
        duration: 750,
        ease: 'Quad.easeIn',
        onComplete: () => {
          this.fx.leaves(x + Math.sign(Math.cos(angle)) * 30 * scale, y + 4, 6, 12, 14 * scale);
          this.tweens.add({ targets: sprite, alpha: 0, duration: 700, delay: 400, onComplete: () => sprite.destroy() });
        },
      });
    } else {
      // Falling toward or away from the camera: it shrinks down into the ground plane.
      this.tweens.add({
        targets: sprite,
        scaleY: scale * 0.15,
        y: y + (Math.sin(angle) > 0 ? 10 : -4),
        duration: 650,
        ease: 'Quad.easeIn',
        onComplete: () => this.tweens.add({ targets: sprite, alpha: 0, duration: 700, delay: 400, onComplete: () => sprite.destroy() }),
      });
    }
    this.minimapDirty = true;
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

  private syncPilot(): void {
    const p = this.player;
    const swimming = terrainAtPoint(this.map, p.x, p.y) === Terrain.DeepWater;
    const facingLeft = Math.cos(p.angle) < 0;
    const step = p.moving ? Math.floor(this.time.now / 140) % 2 : 0;
    const bodyKey = `pilot${p.slot}_${step}`;
    const sink = swimming ? 7 : 0;

    this.pilotBody
      .setTexture(bodyKey)
      .setVisible(p.alive)
      .setPosition(p.x, p.y + sink)
      .setFlipX(facingLeft)
      .setDepth(depthFor(p.y));
    // While swimming only the head and shoulders show above the water.
    if (swimming) this.pilotBody.setCrop(0, 0, 18, 13);
    else this.pilotBody.setCrop();

    // The gun is held at the shoulder and points at the mouse. When aiming up it is behind the body.
    const aimingUp = Math.sin(p.angle) < -0.3;
    this.pilotGun
      .setVisible(p.alive)
      .setPosition(p.x + (facingLeft ? -1 : 1), p.y - GUN_HEIGHT + sink * 0.6)
      .setRotation(p.angle)
      .setFlipY(facingLeft)
      .setDepth(depthFor(p.y) + (aimingUp ? -0.01 : 0.01));

    const g = this.worldOverlay;
    g.clear();
    if (swimming && p.alive) {
      g.lineStyle(1, 0xcdefff, 0.55).strokeEllipse(p.x, p.y + 1, 16 + Math.sin(this.time.now * 0.01) * 2, 6);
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

  /** Makes trees and big rocks see-through while the pilot is behind them, so they never hide you. */
  private fadeCanopiesNear(who: { x: number; y: number; alive: boolean }): void {
    const nowFaded = new Set<Phaser.GameObjects.Image>();
    if (who.alive) {
      this.map.propIndex.forEachIn(who.x - 60, who.y, who.x + 60, who.y + 130, (prop: Prop) => {
        if (prop.kind === PropKind.Bush) return;
        const behind = who.y < prop.y && who.y > prop.y - prop.height - 6;
        if (!behind || Math.abs(who.x - prop.x) > prop.spread + 4) return;
        const sprite = this.propSprites.get(prop.id);
        if (sprite) nowFaded.add(sprite);
      });
    }
    for (const s of this.fadedProps) if (!nowFaded.has(s)) s.setAlpha(1);
    for (const s of nowFaded) s.setAlpha(CANOPY_FADE_ALPHA);
    this.fadedProps = nowFaded;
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

    const g = this.hud;
    g.clear();
    const barW = 220;
    const barX = 16;
    const barY = height - 62;
    g.fillStyle(0x000000, 0.6).fillRoundedRect(barX - 3, barY - 3, barW + 6, 20, 4);
    g.fillStyle(0x3a3f36, 1).fillRect(barX, barY, barW, 14);
    g.fillStyle(p.hp > 50 ? 0x5bbf5a : p.hp > 25 ? 0xf5a524 : 0xe5484d, 1).fillRect(barX, barY, (barW * p.hp) / p.maxHp, 14);

    let ground = TERRAIN_NAMES[terrainAtPoint(this.map, p.x, p.y)] ?? '';
    if (inBush(this.map, p.x, p.y)) ground += ' + bushes';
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
        'Tree trunks and rocks block movement and bullets;',
        'leaves turn see-through when you walk behind them.',
        'Water, mud and bushes slow you down.',
      ].join('\n'),
    );

    this.minimap.draw(
      cam.worldView,
      p.alive ? { x: p.x, y: p.y, color: hexToNumber(TEAM_COLORS[p.slot]) } : null,
      this.world.targets.filter((t) => t.alive),
      this.map.spawns.map((s, slot) => ({
        x: tileCenter(s.tx, this.map.tileSize),
        y: tileCenter(s.ty, this.map.tileSize),
        color: hexToNumber(TEAM_COLORS[slot]),
      })),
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
