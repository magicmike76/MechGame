import Phaser from 'phaser';
import { PropKind, type GameMap } from '@mech/shared';
import { groundColor } from './ground.ts';

const PROP_COLORS: Record<string, [string, string, string]> = {
  // bush, tree, rock
  jungle: ['rgba(70,120,50,0.8)', 'rgba(22,58,22,0.95)', 'rgba(160,158,150,0.95)'],
  desert: ['rgba(120,118,70,0.8)', 'rgba(52,96,44,0.95)', 'rgba(150,92,58,0.95)'],
  swamp: ['rgba(48,72,36,0.8)', 'rgba(20,40,24,0.95)', 'rgba(110,112,100,0.95)'],
  snow: ['rgba(96,124,110,0.8)', 'rgba(30,62,48,0.95)', 'rgba(120,124,132,0.95)'],
  city: ['rgba(60,110,50,0.8)', 'rgba(30,72,30,0.95)', 'rgba(150,150,146,0.95)'],
};

/** Corner minimap: the whole map at 1 pixel per tile, with player, target and view markers. */
export class Minimap {
  readonly image: Phaser.GameObjects.Image;
  readonly overlay: Phaser.GameObjects.Graphics;
  readonly frame: Phaser.GameObjects.Graphics;
  size = 180;
  private readonly texture: Phaser.Textures.CanvasTexture;
  x = 0;
  y = 0;

  constructor(
    scene: Phaser.Scene,
    private readonly map: GameMap,
  ) {
    this.texture = Minimap.createTexture(scene, map);
    this.paint();
    this.frame = scene.add.graphics();
    this.image = scene.add.image(0, 0, 'minimap').setOrigin(0, 0).setAlpha(0.92);
    this.overlay = scene.add.graphics();
  }

  private static createTexture(scene: Phaser.Scene, map: GameMap): Phaser.Textures.CanvasTexture {
    const key = 'minimap';
    if (scene.textures.exists(key)) scene.textures.remove(key);
    return scene.textures.createCanvas(key, map.width, map.height)!;
  }

  /** Redraws the map picture (call after trees are destroyed). */
  paint(): void {
    const map = this.map;
    const tex = this.texture;
    const ctx = tex.getContext();
    const img = ctx.createImageData(map.width, map.height);
    for (let i = 0; i < map.width * map.height; i++) {
      const [r, g, b] = groundColor(map.environment, map.terrain[i]);
      img.data.set([r, g, b, 255], i * 4);
    }
    ctx.putImageData(img, 0, 0);
    // Props, drawn at their real size (1 minimap pixel = 1 tile).
    const k = 1 / map.tileSize;
    const [bush, tree, rock] = PROP_COLORS[map.environment] ?? PROP_COLORS.jungle;
    for (const p of map.props) {
      if (p.box) {
        // Buildings and cars, as their real footprint.
        ctx.fillStyle = p.kind === PropKind.Car ? 'rgba(200,190,170,0.9)' : 'rgba(64,62,66,0.95)';
        ctx.fillRect((p.x - p.box.hw) * k, (p.y - p.box.hd) * k, Math.max(0.8, p.box.hw * 2 * k), Math.max(0.8, p.box.hd * 2 * k));
        continue;
      }
      ctx.fillStyle = p.kind === PropKind.Bush ? bush : p.kind === PropKind.Tree ? tree : rock;
      const r = Math.max(0.6, (p.kind === PropKind.Rock ? p.spread * 0.8 : p.spread) * k);
      ctx.beginPath();
      ctx.arc(p.x * k, p.y * k, r, 0, Math.PI * 2);
      ctx.fill();
    }
    tex.refresh();
  }

  get objects(): Phaser.GameObjects.GameObject[] {
    return [this.frame, this.image, this.overlay];
  }

  layout(screenWidth: number): void {
    this.size = Math.round(Math.min(200, Math.max(130, screenWidth * 0.14)));
    this.x = screenWidth - this.size - 14;
    this.y = 14;
    this.image.setPosition(this.x, this.y).setDisplaySize(this.size, this.size);
    this.frame.clear();
    this.frame.fillStyle(0x000000, 0.55).fillRoundedRect(this.x - 5, this.y - 5, this.size + 10, this.size + 10, 6);
    this.frame.lineStyle(1, 0xc9d6b8, 0.6).strokeRoundedRect(this.x - 5, this.y - 5, this.size + 10, this.size + 10, 6);
  }

  draw(
    view: Phaser.Geom.Rectangle,
    player: { x: number; y: number; color: number } | null,
    targets: { x: number; y: number }[],
    hangars: { x: number; y: number; color: number }[],
    mechs: { x: number; y: number; color: number; mine: boolean }[] = [],
    pilots: { x: number; y: number; color: number }[] = [],
    pods: { x: number; y: number; color: number }[] = [],
    flags: { x: number; y: number; color: number }[] = [],
    structures: { x: number; y: number; color: number; core: boolean }[] = [],
  ): void {
    const s = this.size / (this.map.width * this.map.tileSize);
    const g = this.overlay;
    g.clear();
    for (const h of hangars) {
      g.fillStyle(h.color, 0.9).fillRect(this.x + h.x * s - 3, this.y + h.y * s - 3, 6, 6);
      g.lineStyle(1, 0x000000, 0.8).strokeRect(this.x + h.x * s - 3, this.y + h.y * s - 3, 6, 6);
    }
    g.fillStyle(0xff5a4f, 1);
    for (const t of targets) g.fillCircle(this.x + t.x * s, this.y + t.y * s, 1.3);
    for (const m of mechs) {
      const size = m.mine ? 5 : 3;
      g.fillStyle(0x000000, 1).fillRect(this.x + m.x * s - size / 2 - 1, this.y + m.y * s - size / 2 - 1, size + 2, size + 2);
      g.fillStyle(m.mine ? 0xffffff : m.color, 1).fillRect(this.x + m.x * s - size / 2, this.y + m.y * s - size / 2, size, size);
    }
    for (const p of pods) {
      const px = this.x + p.x * s;
      const py = this.y + p.y * s;
      g.fillStyle(0x000000, 0.8).fillRect(px - 2.5, py - 1, 5, 2).fillRect(px - 1, py - 2.5, 2, 5);
      g.fillStyle(p.color, 1).fillRect(px - 2, py - 0.5, 4, 1).fillRect(px - 0.5, py - 2, 1, 4);
    }
    for (const f of flags) {
      // A little flag: pole and pennant.
      const fx = this.x + f.x * s;
      const fy = this.y + f.y * s;
      g.lineStyle(2.4, 0x000000, 1).lineBetween(fx, fy + 1, fx, fy - 9);
      g.lineStyle(1.2, 0xffffff, 1).lineBetween(fx, fy, fx, fy - 8);
      g.fillStyle(0x000000, 1).fillTriangle(fx, fy - 9.5, fx + 8, fy - 6.5, fx, fy - 3.5);
      g.fillStyle(f.color, 1).fillTriangle(fx + 0.5, fy - 8.5, fx + 6.5, fy - 6.5, fx + 0.5, fy - 4.5);
    }
    for (const st of structures) {
      const sx = this.x + st.x * s;
      const sy = this.y + st.y * s;
      if (st.core) {
        // A diamond for a base core.
        g.fillStyle(0x000000, 1).fillTriangle(sx, sy - 6, sx + 6, sy, sx - 6, sy).fillTriangle(sx, sy + 6, sx + 6, sy, sx - 6, sy);
        g.fillStyle(st.color, 1).fillTriangle(sx, sy - 4.5, sx + 4.5, sy, sx - 4.5, sy).fillTriangle(sx, sy + 4.5, sx + 4.5, sy, sx - 4.5, sy);
      } else {
        g.fillStyle(0x000000, 0.9).fillRect(sx - 1.5, sy - 1.5, 3, 3);
        g.fillStyle(st.color, 1).fillRect(sx - 1, sy - 1, 2, 2);
      }
    }
    for (const p of pilots) {
      g.fillStyle(0x000000, 1).fillCircle(this.x + p.x * s, this.y + p.y * s, 2.2);
      g.fillStyle(p.color, 1).fillCircle(this.x + p.x * s, this.y + p.y * s, 1.5);
    }
    g.lineStyle(1, 0xffffff, 0.8).strokeRect(this.x + view.x * s, this.y + view.y * s, view.width * s, view.height * s);
    if (player) {
      g.fillStyle(0x000000, 1).fillCircle(this.x + player.x * s, this.y + player.y * s, 3.4);
      g.fillStyle(player.color, 1).fillCircle(this.x + player.x * s, this.y + player.y * s, 2.4);
    }
  }
}
