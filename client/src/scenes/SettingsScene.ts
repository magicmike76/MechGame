import Phaser from 'phaser';
import { audio } from '../audio/engine.ts';
import { PAD, gamepad } from '../input/gamepad.ts';
import { AIM_ASSISTS, AIM_REACHES, prefs, resetPrefs, setPrefs } from '../prefs.ts';

const FONT = 'Segoe UI, Roboto, sans-serif';

/** The frame the settings screen was closed on (the key that closed it mustn't also act in the game). */
export let settingsClosedFrame = -10;

type Page = 'settings' | 'controls';

interface Row {
  label: string;
  value?: () => string;
  /** ← / → (or a click on the value). */
  change?: (dir: number) => void;
  /** Enter / A on a button row. */
  activate?: () => void;
}

/** 0..1 shown as ten bars. */
function bars(v: number): string {
  const n = Math.round(v * 10);
  return n === 0 ? 'off' : '▮'.repeat(n) + '▯'.repeat(10 - n);
}
const stepVolume = (v: number, dir: number) => Math.max(0, Math.min(1, Math.round(v * 10 + dir) / 10));
const cycle = <T>(list: readonly T[], current: T, dir: number): T => list[(list.indexOf(current) + dir + list.length) % list.length];
const onOff = (v: boolean) => (v ? 'On' : 'Off');
const title = (s: string) => s[0].toUpperCase() + s.slice(1);

/** What each action is on the keyboard/mouse and on a controller. */
const CONTROLS: ([string] | [string, string, string])[] = [
  ['MOVING'],
  ['Move', 'W A S D / arrows', 'Left stick'],
  ['Aim', 'Mouse', 'Right stick'],
  ['Jetpack (on foot) / jetpack or thrusters (mech)', 'Space (hold)', 'A (hold)'],
  ['Back to your hangar (on foot)', 'R R (double tap)', 'LB LB (double tap)'],
  ['Zoom', 'Mouse wheel', 'D-pad ← →'],
  ['FIGHTING'],
  ['Shoot', 'Left click', 'RT'],
  ['Secondary weapon (mech)', 'Right click', 'LT'],
  ['Force field / smoke screen (in a mech)', 'G', 'B'],
  ['Choose a perk', '1 / 2 / 3', 'D-pad ↑ ↓, then Y'],
  ['Build / upgrade / sell (Base Defense)', '1 – 7', 'D-pad ↑ ↓, then Y'],
  ['MECHS'],
  ['Climb into / out of a mech', 'E', 'X'],
  ['GAME'],
  ['Scoreboard', 'Tab (hold)', 'View (hold)'],
  ['Pause menu', 'Esc', 'Menu'],
  ['Settings (from the pause menu)', 'O', 'B'],
  ['Sound on / off', 'V', '—'],
  ['Controls help in a match', 'H', '—'],
];

/**
 * Settings and the controls list, shown over the lobby or over a match (the match keeps going
 * online). Mouse, keyboard (↑ ↓ ← →, Enter, Esc, Tab) or controller (D-pad/stick, A, B, LB/RB).
 */
export class SettingsScene extends Phaser.Scene {
  private from = 'lobby';
  private page: Page = 'settings';
  private rows: Row[] = [];
  private selected = 0;
  private objects: Phaser.GameObjects.GameObject[] = [];
  private rowTexts: { label: Phaser.GameObjects.Text; value?: Phaser.GameObjects.Text; left?: Phaser.GameObjects.Text; right?: Phaser.GameObjects.Text }[] = [];
  private padHeld = { dir: '', next: 0 };

  constructor() {
    super('settings');
  }

  create(data: { from?: string; page?: Page }): void {
    this.from = data.from ?? 'lobby';
    this.page = data.page ?? 'settings';
    this.selected = 0;
    this.padHeld = { dir: '', next: 0 };
    const kb = this.input.keyboard!;
    kb.on('keydown-UP', () => this.move(-1));
    kb.on('keydown-DOWN', () => this.move(1));
    kb.on('keydown-LEFT', () => this.change(-1));
    kb.on('keydown-RIGHT', () => this.change(1));
    kb.on('keydown-ENTER', () => this.activate());
    kb.on('keydown-SPACE', () => this.activate());
    kb.on('keydown-ESC', () => this.close());
    kb.on('keydown-BACKSPACE', () => this.close());
    kb.on('keydown-TAB', () => this.switchPage());
    kb.addCapture('TAB,SPACE,UP,DOWN,LEFT,RIGHT');
    this.scale.on('resize', this.build, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.build, this));
    (window as unknown as { __settings: unknown }).__settings = this;
    this.build();
  }

  private settingsRows(): Row[] {
    return [
      { label: 'SOUND' },
      { label: 'Master volume', value: () => bars(audio.prefs.master), change: (d) => audio.setPrefs({ master: stepVolume(audio.prefs.master, d), muted: false }) },
      { label: 'Music', value: () => bars(audio.prefs.music), change: (d) => audio.setPrefs({ music: stepVolume(audio.prefs.music, d), muted: false }) },
      { label: 'Sound effects', value: () => bars(audio.prefs.effects), change: (d) => audio.setPrefs({ effects: stepVolume(audio.prefs.effects, d), muted: false }) },
      { label: 'CONTROLLER' },
      { label: 'Aim assist', value: () => title(prefs.aimAssist), change: (d) => setPrefs({ aimAssist: cycle(AIM_ASSISTS, prefs.aimAssist, d) }) },
      { label: 'Right stick reach', value: () => title(prefs.aimReach), change: (d) => setPrefs({ aimReach: cycle(AIM_REACHES, prefs.aimReach, d) }) },
      {
        label: 'Rumble',
        value: () => onOff(prefs.rumble),
        change: () => {
          setPrefs({ rumble: !prefs.rumble });
          if (prefs.rumble) gamepad.rumble(0.6, 150);
        },
      },
      { label: 'SCREEN' },
      { label: 'Screen shake', value: () => onOff(prefs.screenShake), change: () => setPrefs({ screenShake: !prefs.screenShake }) },
      { label: 'Damage numbers', value: () => onOff(prefs.damageNumbers), change: () => setPrefs({ damageNumbers: !prefs.damageNumbers }) },
      { label: 'Controls help when a match starts', value: () => onOff(prefs.helpAtStart), change: () => setPrefs({ helpAtStart: !prefs.helpAtStart }) },
      { label: 'Map seed and FPS in the corner', value: () => onOff(prefs.showInfo), change: () => setPrefs({ showInfo: !prefs.showInfo }) },
      { label: '' },
      {
        label: 'Reset to defaults',
        activate: () => {
          resetPrefs();
          audio.setPrefs({ master: 0.8, music: 0.5, effects: 0.8, muted: false });
        },
      },
      { label: 'Back', activate: () => this.close() },
    ];
  }

  /** Rows that can be selected (not headings or gaps). */
  private selectable(i: number): boolean {
    const r = this.rows[i];
    return !!r && (!!r.change || !!r.activate);
  }

  private build(): void {
    for (const o of this.objects) o.destroy();
    this.objects = [];
    this.rowTexts = [];
    const { width, height } = this.scale;
    const cx = width / 2;
    const add = <T extends Phaser.GameObjects.GameObject>(o: T) => (this.objects.push(o), o);
    add(this.add.rectangle(0, 0, width, height, 0x0b130d, this.from === 'game' ? 0.86 : 1).setOrigin(0).setInteractive());

    // Tabs.
    const top = Math.max(24, height * 0.06);
    const tab = (label: string, page: Page, x: number) => {
      const on = this.page === page;
      const t = add(
        this.add
          .text(x, top, label, { fontFamily: FONT, fontSize: '26px', fontStyle: 'bold', color: on ? '#f5c542' : '#7f8f7a' })
          .setOrigin(0.5)
          .setInteractive({ useHandCursor: true }),
      );
      t.on('pointerdown', () => this.setPage(page));
      if (on) add(this.add.rectangle(x, top + 20, t.width, 3, 0xf5c542));
    };
    tab('SETTINGS', 'settings', cx - 110);
    tab('CONTROLS', 'controls', cx + 110);
    add(this.add.text(cx, height - 22, 'Tab / LB RB switch page   ·   Esc / B back', { fontFamily: FONT, fontSize: '14px', color: '#7f8f7a' }).setOrigin(0.5));

    if (this.page === 'controls') return this.buildControls(top + 50);

    this.rows = this.settingsRows();
    if (!this.selectable(this.selected)) this.selected = this.rows.findIndex((_, i) => this.selectable(i));
    const rowH = Math.min(34, (height - top - 90) / this.rows.length);
    const y0 = top + 56;
    this.rows.forEach((row, i) => {
      const y = y0 + i * rowH;
      if (!row.change && !row.activate) {
        // Section heading (or a gap).
        const t = add(this.add.text(cx - 330, y, row.label, { fontFamily: FONT, fontSize: '14px', fontStyle: 'bold', color: '#9fb39a' }).setOrigin(0, 0.5));
        this.rowTexts.push({ label: t });
        return;
      }
      if (row.activate) {
        const b = add(
          this.add
            .text(cx, y, `  ${row.label}  `, { fontFamily: FONT, fontSize: '18px', fontStyle: 'bold', color: '#e8eedd', backgroundColor: '#2f4a33', padding: { x: 10, y: 3 } })
            .setOrigin(0.5)
            .setInteractive({ useHandCursor: true }),
        );
        b.on('pointerover', () => this.select(i));
        b.on('pointerdown', () => {
          this.select(i);
          this.activate();
        });
        this.rowTexts.push({ label: b });
        return;
      }
      const label = add(this.add.text(cx - 40, y, row.label, { fontFamily: FONT, fontSize: '19px', color: '#9fb39a' }).setOrigin(1, 0.5).setInteractive());
      const left = add(this.add.text(cx + 10, y, '◀', { fontFamily: FONT, fontSize: '19px', color: '#7f8f7a' }).setOrigin(0.5).setInteractive({ useHandCursor: true }));
      const value = add(this.add.text(cx + 160, y, '', { fontFamily: FONT, fontSize: '19px', fontStyle: 'bold', color: '#ffffff' }).setOrigin(0.5).setInteractive({ useHandCursor: true }));
      const right = add(this.add.text(cx + 310, y, '▶', { fontFamily: FONT, fontSize: '19px', color: '#7f8f7a' }).setOrigin(0.5).setInteractive({ useHandCursor: true }));
      for (const t of [label, value]) t.on('pointerover', () => this.select(i));
      left.on('pointerdown', () => (this.select(i), this.change(-1)));
      right.on('pointerdown', () => (this.select(i), this.change(1)));
      value.on('pointerdown', () => (this.select(i), this.change(1)));
      this.rowTexts.push({ label, value, left, right });
    });
    this.refresh();
  }

  private buildControls(y0: number): void {
    this.rows = [];
    const { width, height } = this.scale;
    const cx = width / 2;
    const rowH = Math.min(26, (height - y0 - 50) / (CONTROLS.length + 1));
    const cols = [cx - 380, cx + 60, cx + 250];
    const head = (x: number, s: string) => this.objects.push(this.add.text(x, y0, s, { fontFamily: FONT, fontSize: '14px', fontStyle: 'bold', color: '#f5c542' }).setOrigin(0, 0.5));
    head(cols[0], 'ACTION');
    head(cols[1], 'KEYBOARD & MOUSE');
    head(cols[2], 'CONTROLLER');
    CONTROLS.forEach((r, i) => {
      const y = y0 + (i + 1) * rowH;
      if (r.length === 1) {
        this.objects.push(this.add.text(cols[0], y, r[0], { fontFamily: FONT, fontSize: '13px', fontStyle: 'bold', color: '#9fb39a' }).setOrigin(0, 0.5));
        return;
      }
      const [what, key, pad] = r;
      this.objects.push(this.add.text(cols[0], y, what, { fontFamily: FONT, fontSize: '15px', color: '#cfd8c8' }).setOrigin(0, 0.5));
      this.objects.push(this.add.text(cols[1], y, key, { fontFamily: FONT, fontSize: '15px', fontStyle: 'bold', color: '#ffffff' }).setOrigin(0, 0.5));
      this.objects.push(this.add.text(cols[2], y, pad, { fontFamily: FONT, fontSize: '15px', fontStyle: 'bold', color: '#ffffff' }).setOrigin(0, 0.5));
    });
  }

  private refresh(): void {
    this.rows.forEach((row, i) => {
      const t = this.rowTexts[i];
      if (!t) return;
      const sel = i === this.selected;
      if (row.activate) {
        (t.label as Phaser.GameObjects.Text).setBackgroundColor(sel ? '#f5c542' : '#2f4a33').setColor(sel ? '#0b130d' : '#e8eedd');
        return;
      }
      if (!row.change) return;
      t.label.setColor(sel ? '#e8eedd' : '#9fb39a');
      t.value?.setText(row.value?.() ?? '').setColor(sel ? '#f5c542' : '#ffffff');
      t.left?.setColor(sel ? '#f5c542' : '#7f8f7a');
      t.right?.setColor(sel ? '#f5c542' : '#7f8f7a');
    });
  }

  private select(i: number): void {
    if (!this.selectable(i)) return;
    this.selected = i;
    this.refresh();
  }

  private move(dir: number): void {
    if (this.rows.length === 0) return;
    let i = this.selected;
    for (let n = 0; n < this.rows.length; n++) {
      i = (i + dir + this.rows.length) % this.rows.length;
      if (this.selectable(i)) break;
    }
    this.selected = i;
    audio.play('uiClick', { volume: 0.6 });
    this.refresh();
  }

  private change(dir: number): void {
    const row = this.rows[this.selected];
    if (!row?.change) return;
    row.change(dir);
    audio.play('uiClick');
    this.refresh();
  }

  private activate(): void {
    const row = this.rows[this.selected];
    if (!row) return;
    if (row.activate) {
      audio.play('confirm');
      row.activate();
      if (this.scene.isActive()) this.build();
    } else this.change(1);
  }

  private setPage(page: Page): void {
    if (page === this.page) return;
    this.page = page;
    this.selected = 0;
    audio.play('uiClick');
    this.build();
  }

  private switchPage(): void {
    this.setPage(this.page === 'settings' ? 'controls' : 'settings');
  }

  private close(): void {
    audio.play('uiClick');
    settingsClosedFrame = this.game.loop.frame;
    this.scene.stop();
    if (this.from === 'lobby') this.scene.resume('lobby');
  }

  update(time: number): void {
    const pad = gamepad.read(this.game.loop.frame);
    if (!pad.connected) return;
    if (pad.pressed(PAD.B) || pad.pressed(PAD.Menu)) return this.close();
    if (pad.pressed(PAD.LB) || pad.pressed(PAD.RB)) return this.switchPage();
    if (pad.pressed(PAD.A)) return this.activate();
    const dir =
      pad.down(PAD.Up) || pad.moveY < -0.6 ? 'up' : pad.down(PAD.Down) || pad.moveY > 0.6 ? 'down' : pad.down(PAD.Left) || pad.moveX < -0.6 ? 'left' : pad.down(PAD.Right) || pad.moveX > 0.6 ? 'right' : '';
    if (!dir) {
      this.padHeld.dir = '';
      return;
    }
    if (dir === this.padHeld.dir && time < this.padHeld.next) return;
    this.padHeld = { dir, next: time + (dir === this.padHeld.dir ? 140 : 380) };
    if (dir === 'up') this.move(-1);
    else if (dir === 'down') this.move(1);
    else this.change(dir === 'left' ? -1 : 1);
  }
}
