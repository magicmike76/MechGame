import Phaser from 'phaser';
import { BOT_DIFFICULTIES, CAPTURE_LIMITS, ENVIRONMENTS, MATCH_MINUTES, MATCH_MODES, MECH_ORDER, TEAM_SETUPS, WILDLIFE_LEVELS, teamSetupsFor } from '@mech/shared';
import { audio } from '../audio/engine.ts';
import { music } from '../audio/music.ts';
import { PAD, gamepad } from '../input/gamepad.ts';
import { ART_RES } from '../render/mechArt.ts';
import {
  DIFFICULTY_NAMES,
  ENV_NAMES,
  type GameSettings,
  MODE_NAMES,
  TEAM_COLORS,
  TEAM_NAMES,
  WILDLIFE_NAMES,
  fitTeamsToMode,
  loadSettings,
  pilotName,
  resolveEnvironment,
  saveSettings,
} from '../settings.ts';

const FONT = 'Segoe UI, Roboto, sans-serif';


interface Row {
  label: string;
  value: () => string;
  change: (dir: number) => void;
  /** Greyed out (e.g. the clock in practice). */
  disabled?: () => boolean;
}

/**
 * The match lobby: pick the mode, environment, time limit, teams, bot difficulty and wildlife, then start.
 * Keyboard (arrows + Enter) or mouse. Play online (O) opens the online rooms.
 */
export class LobbyScene extends Phaser.Scene {
  private settings!: GameSettings;
  private rows: Row[] = [];
  private selected = 0;
  private rowTexts: { label: Phaser.GameObjects.Text; value: Phaser.GameObjects.Text; left: Phaser.GameObjects.Text; right: Phaser.GameObjects.Text }[] = [];
  private slotsText!: Phaser.GameObjects.Text;
  private startButton!: Phaser.GameObjects.Text;
  private onlineButton!: Phaser.GameObjects.Text;
  private settingsButton!: Phaser.GameObjects.Text;
  private controlsButton!: Phaser.GameObjects.Text;
  private mechs: Phaser.GameObjects.Image[] = [];
  private starting = false;

  constructor() {
    super('lobby');
  }

  create(): void {
    document.getElementById('loading')?.classList.add('hidden');
    this.settings = loadSettings();
    (window as unknown as { __lobby: unknown }).__lobby = this;
    this.starting = false;
    this.selected = 0;
    this.rowTexts = [];
    this.mechs = [];
    const s = this.settings;
    const cycle = <T>(list: readonly T[], current: T, dir: number): T => list[(list.indexOf(current) + dir + list.length) % list.length];
    const envs = ['random', ...ENVIRONMENTS] as const;
    this.rows = [
      {
        label: 'Mode',
        value: () => MODE_NAMES[s.mode],
        change: (d) => {
          s.mode = cycle(MATCH_MODES, s.mode, d);
          fitTeamsToMode(s);
        },
      },
      { label: 'Environment', value: () => (s.environment === 'random' ? 'Random' : ENV_NAMES[s.environment]), change: (d) => (s.environment = cycle(envs, s.environment, d)) },
      {
        label: 'Time limit',
        value: () => (s.mode === 'practice' ? 'none' : s.mode === 'base' ? 'until a hangar falls' : `${s.minutes} minutes`),
        change: (d) => (s.minutes = cycle(MATCH_MINUTES, s.minutes as (typeof MATCH_MINUTES)[number], d)),
        disabled: () => s.mode === 'practice' || s.mode === 'base',
      },
      {
        label: 'Captures to win',
        value: () => (s.mode === 'ctf' ? String(s.captures) : '—'),
        change: (d) => (s.captures = cycle(CAPTURE_LIMITS, s.captures as (typeof CAPTURE_LIMITS)[number], d)),
        disabled: () => s.mode !== 'ctf',
      },
      { label: 'Teams', value: () => TEAM_SETUPS[s.teams].name, change: (d) => (s.teams = cycle(teamSetupsFor(s.mode), s.teams, d)) },
      { label: 'Bots', value: () => DIFFICULTY_NAMES[s.difficulty], change: (d) => (s.difficulty = cycle(BOT_DIFFICULTIES, s.difficulty, d)) },
      { label: 'Wildlife', value: () => WILDLIFE_NAMES[s.wildlife], change: (d) => (s.wildlife = cycle(WILDLIFE_LEVELS, s.wildlife, d)) },
    ];
    music.set('menu');

    this.add.text(0, 0, "MIKE'S MECH MADNESS", { fontFamily: FONT, fontSize: '54px', color: '#e8eedd', fontStyle: 'bold' }).setOrigin(0.5).setName('title');
    this.add.text(0, 0, 'Set up a match', { fontFamily: FONT, fontSize: '16px', color: '#9fb39a' }).setOrigin(0.5).setName('subtitle');

    // The five mechs standing in a row behind the menu.
    for (const id of MECH_ORDER) this.mechs.push(this.add.image(0, 0, `mech_${id}_front_0`).setScale(1.3 / ART_RES).setOrigin(0.5, 1).setAlpha(0.9));

    this.rows.forEach((row, i) => {
      const label = this.add.text(0, 0, row.label, { fontFamily: FONT, fontSize: '20px', color: '#9fb39a' }).setOrigin(1, 0.5);
      const left = this.add.text(0, 0, '◀', { fontFamily: FONT, fontSize: '20px', color: '#e8eedd' }).setOrigin(0.5).setInteractive({ useHandCursor: true });
      const value = this.add.text(0, 0, '', { fontFamily: FONT, fontSize: '20px', color: '#ffffff', fontStyle: 'bold' }).setOrigin(0.5).setInteractive({ useHandCursor: true });
      const right = this.add.text(0, 0, '▶', { fontFamily: FONT, fontSize: '20px', color: '#e8eedd' }).setOrigin(0.5).setInteractive({ useHandCursor: true });
      left.on('pointerdown', () => this.change(i, -1));
      right.on('pointerdown', () => this.change(i, 1));
      value.on('pointerdown', () => this.change(i, 1));
      for (const t of [label, value]) t.on('pointerover', () => this.select(i));
      this.rowTexts.push({ label, value, left, right });
    });

    this.slotsText = this.add.text(0, 0, '', { fontFamily: FONT, fontSize: '16px', color: '#cfd8c8', align: 'center', lineSpacing: 6 }).setOrigin(0.5, 0);
    this.startButton = this.add
      .text(0, 0, '  START  ', { fontFamily: FONT, fontSize: '28px', color: '#0b130d', backgroundColor: '#f5c542', fontStyle: 'bold', padding: { x: 18, y: 8 } })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    this.startButton.on('pointerdown', () => this.start());
    this.startButton.on('pointerover', () => this.startButton.setBackgroundColor('#ffd866'));
    this.startButton.on('pointerout', () => this.startButton.setBackgroundColor('#f5c542'));
    this.onlineButton = this.add
      .text(0, 0, '  PLAY ONLINE  ', { fontFamily: FONT, fontSize: '18px', color: '#e8eedd', backgroundColor: '#2f4a33', fontStyle: 'bold', padding: { x: 14, y: 6 } })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    this.onlineButton.on('pointerdown', () => this.scene.start('online'));
    this.onlineButton.on('pointerover', () => this.onlineButton.setBackgroundColor('#3f6445'));
    this.onlineButton.on('pointerout', () => this.onlineButton.setBackgroundColor('#2f4a33'));
    const small = (label: string, action: () => void) => {
      const b = this.add
        .text(0, 0, label, { fontFamily: FONT, fontSize: '16px', color: '#cfd8c8', backgroundColor: '#1f2f22', fontStyle: 'bold', padding: { x: 12, y: 5 } })
        .setOrigin(0.5)
        .setInteractive({ useHandCursor: true });
      b.on('pointerdown', action);
      b.on('pointerover', () => b.setBackgroundColor('#2f4a33'));
      b.on('pointerout', () => b.setBackgroundColor('#1f2f22'));
      return b;
    };
    this.settingsButton = small('⚙  SETTINGS', () => this.openSettings('settings'));
    this.controlsButton = small('🎮  CONTROLS', () => this.openSettings('controls'));
    this.add
      .text(0, 0, '↑ ↓ choose  ·  ← → change  ·  Enter start  ·  O online  ·  S settings  ·  C controls  ·  V sound  ·  Controller: A start, Y online, X settings', { fontFamily: FONT, fontSize: '14px', color: '#7f8f7a' })
      .setOrigin(0.5)
      .setName('hint');

    const kb = this.input.keyboard!;
    kb.on('keydown-UP', () => this.select((this.selected + this.rows.length - 1) % this.rows.length));
    kb.on('keydown-DOWN', () => this.select((this.selected + 1) % this.rows.length));
    kb.on('keydown-LEFT', () => this.change(this.selected, -1));
    kb.on('keydown-RIGHT', () => this.change(this.selected, 1));
    kb.on('keydown-ENTER', () => this.start());
    kb.on('keydown-SPACE', () => this.start());
    kb.on('keydown-O', () => this.scene.start('online'));
    kb.on('keydown-S', () => this.openSettings('settings'));
    kb.on('keydown-C', () => this.openSettings('controls'));
    this.events.on('resume', () => this.refresh());

    this.scale.on('resize', this.layout, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.layout, this));
    this.layout();
    this.refresh();
  }

  /** Controller: D-pad or left stick to move and change (held: repeats), A starts, Y plays online. */
  private padHeld = { dir: '', next: 0 };
  update(time: number): void {
    const pad = gamepad.read(this.game.loop.frame);
    if (!pad.connected || this.starting) return;
    if (pad.pressed(PAD.A) || pad.pressed(PAD.Menu)) return this.start();
    if (pad.pressed(PAD.Y)) return void this.scene.start('online');
    if (pad.pressed(PAD.X)) return this.openSettings('settings');
    const dir =
      pad.down(PAD.Up) || pad.moveY < -0.6 ? 'up' : pad.down(PAD.Down) || pad.moveY > 0.6 ? 'down' : pad.down(PAD.Left) || pad.moveX < -0.6 ? 'left' : pad.down(PAD.Right) || pad.moveX > 0.6 ? 'right' : '';
    if (!dir) {
      this.padHeld.dir = '';
      return;
    }
    if (dir === this.padHeld.dir && time < this.padHeld.next) return;
    this.padHeld = { dir, next: time + (dir === this.padHeld.dir ? 140 : 380) };
    if (dir === 'up') this.select((this.selected + this.rows.length - 1) % this.rows.length);
    else if (dir === 'down') this.select((this.selected + 1) % this.rows.length);
    else this.change(this.selected, dir === 'left' ? -1 : 1);
  }

  private openSettings(page: 'settings' | 'controls'): void {
    if (this.starting) return;
    audio.play('uiClick');
    this.scene.pause();
    this.scene.launch('settings', { from: 'lobby', page });
  }

  private select(i: number): void {
    this.selected = i;
    this.refresh();
  }

  private change(i: number, dir: number): void {
    const row = this.rows[i];
    if (row.disabled?.()) return;
    this.selected = i;
    row.change(dir);
    audio.play('uiClick');
    saveSettings(this.settings);
    this.refresh();
  }

  private refresh(): void {
    this.rows.forEach((row, i) => {
      const t = this.rowTexts[i];
      const off = row.disabled?.() ?? false;
      const sel = i === this.selected;
      t.value.setText(row.value()).setColor(off ? '#5d6a58' : sel ? '#f5c542' : '#ffffff');
      t.label.setColor(sel ? '#e8eedd' : '#9fb39a');
      t.left.setVisible(!off).setColor(sel ? '#f5c542' : '#7f8f7a');
      t.right.setVisible(!off).setColor(sel ? '#f5c542' : '#7f8f7a');
    });
    // Who's playing, and on which team.
    const teams = TEAM_SETUPS[this.settings.teams].teams;
    // One line per team (teammates share a hangar), so up to eight pilots still fit.
    const teamIds = [...new Set(teams)];
    const lines = teamIds.map((team) => {
      const names = teams.map((t, slot) => (t === team ? pilotName(slot, teams) : null)).filter((n) => n !== null);
      return `${TEAM_NAMES[team]} team:   ${names.join(',  ')}`;
    });
    this.slotsText.setText(lines.join('\n'));
    this.slotsLegend(teamIds);
    this.placeStart();
  }

  private legend: Phaser.GameObjects.Rectangle[] = [];
  /** Small coloured squares beside each team line. */
  private slotsLegend(teams: readonly number[]): void {
    for (const r of this.legend) r.destroy();
    this.legend = [];
    const lineH = this.slotsText.height / teams.length;
    teams.forEach((team, i) => {
      const r = this.add.rectangle(this.slotsText.x - this.slotsText.width / 2 - 16, this.slotsText.y + lineH * (i + 0.5), 10, 10, Phaser.Display.Color.HexStringToColor(TEAM_COLORS[team]).color);
      this.legend.push(r);
    });
  }

  private layout(): void {
    const { width, height } = this.scale;
    const cx = width / 2;
    const top = Math.max(40, height * 0.08);
    (this.children.getByName('title') as Phaser.GameObjects.Text).setPosition(cx, top + 10);
    (this.children.getByName('subtitle') as Phaser.GameObjects.Text).setPosition(cx, top + 52);
    // Mechs along the bottom, left to right from small to big.
    const spacing = Math.min(170, width / 6);
    this.mechs.forEach((m, i) => m.setPosition(cx + (i - 2) * spacing, height - 10).setAlpha(0.85));
    const y0 = top + 100;
    // Rows closer together on short screens, so the buttons and hint still fit.
    const rowH = height < 820 ? 31 : 36;
    this.rows.forEach((_, i) => {
      const t = this.rowTexts[i];
      const y = y0 + i * rowH;
      t.label.setPosition(cx - 140, y);
      t.left.setPosition(cx - 100, y);
      t.value.setPosition(cx + 110, y);
      t.right.setPosition(cx + 320, y);
    });
    this.slotsText.setPosition(cx, y0 + this.rows.length * rowH + 6);
    this.refresh();
  }

  /** The start button and key hint go just under the pilot list, whose height depends on the teams. */
  private placeStart(): void {
    const cx = this.scale.width / 2;
    const below = this.slotsText.y + this.slotsText.displayHeight * (1 - this.slotsText.originY);
    this.startButton.setPosition(cx, below + 22 + this.startButton.displayHeight * this.startButton.originY);
    const under = this.startButton.y + this.startButton.displayHeight * (1 - this.startButton.originY);
    this.onlineButton.setPosition(cx - 80, under + 30);
    this.settingsButton.setPosition(cx + 70, under + 30);
    this.controlsButton.setPosition(this.settingsButton.x + this.settingsButton.width / 2 + 12 + this.controlsButton.width / 2, under + 30);
    this.onlineButton.setX(this.settingsButton.x - this.settingsButton.width / 2 - 12 - this.onlineButton.width / 2);
    // Centre the three as a group.
    const left = this.onlineButton.x - this.onlineButton.width / 2;
    const right = this.controlsButton.x + this.controlsButton.width / 2;
    const shift = cx - (left + right) / 2;
    for (const b of [this.onlineButton, this.settingsButton, this.controlsButton]) b.x += shift;
    (this.children.getByName('hint') as Phaser.GameObjects.Text).setPosition(cx, under + 66);
  }

  private start(): void {
    if (this.starting) return;
    this.starting = true;
    audio.play('confirm');
    saveSettings(this.settings);
    const environment = resolveEnvironment(this.settings);
    const loading = document.getElementById('loading');
    if (loading) {
      loading.textContent = `Generating ${environment}…`;
      loading.classList.remove('hidden');
    }
    // Let the "generating" message show before the map is built.
    setTimeout(() => this.scene.start('game', { settings: { ...this.settings }, environment }), 50);
  }
}
