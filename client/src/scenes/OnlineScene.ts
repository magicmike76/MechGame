import { music } from '../audio/music.ts';
import { PAD, gamepad } from '../input/gamepad.ts';
import Phaser from 'phaser';
import {
  BOT_DIFFICULTIES,
  CAPTURE_LIMITS,
  ENVIRONMENTS,
  type GameSettings,
  type LeaderboardRow,
  MATCH_MINUTES,
  MATCH_MODES,
  NICKNAME_MAX,
  ROOM_CODE_LENGTH,
  type RoomInfo,
  type ServerMessage,
  TEAM_SETUPS,
  WILDLIFE_LEVELS,
  cleanNickname,
  fitTeamsToMode,
  teamSetupsFor,
} from '@mech/shared';
import { type NetClient, fetchLeaderboard, forgetRoom, netClient, rememberedRoom, serverAddress } from '../net/connection.ts';
import { Panel } from '../render/panel.ts';
import { DIFFICULTY_NAMES, ENV_NAMES, MODE_NAMES, TEAM_COLORS, TEAM_NAMES, WILDLIFE_NAMES, loadSettings } from '../settings.ts';

const FONT = 'Segoe UI, Roboto, sans-serif';
const PROFILE_KEY = 'mech-arena-profile';

interface Row {
  label: string;
  value: (s: GameSettings) => string;
  change: (s: GameSettings, dir: number) => void;
  disabled?: (s: GameSettings) => boolean;
}

const cycle = <T>(list: readonly T[], current: T, dir: number): T => list[(list.indexOf(current) + dir + list.length) % list.length];
const ENVS = ['random', ...ENVIRONMENTS] as const;

/** The match settings the host can change (everyone else sees them). */
const ROWS: Row[] = [
  {
    label: 'Mode',
    value: (s) => MODE_NAMES[s.mode],
    change: (s, d) => {
      s.mode = cycle(MATCH_MODES, s.mode, d);
      fitTeamsToMode(s);
    },
  },
  { label: 'Environment', value: (s) => (s.environment === 'random' ? 'Random' : ENV_NAMES[s.environment]), change: (s, d) => (s.environment = cycle(ENVS, s.environment, d)) },
  {
    label: 'Time limit',
    value: (s) => (s.mode === 'practice' ? 'none' : s.mode === 'base' ? 'until a hangar falls' : `${s.minutes} minutes`),
    change: (s, d) => (s.minutes = cycle(MATCH_MINUTES, s.minutes as (typeof MATCH_MINUTES)[number], d)),
    disabled: (s) => s.mode === 'practice' || s.mode === 'base',
  },
  {
    label: 'Captures to win',
    value: (s) => (s.mode === 'ctf' ? String(s.captures) : '—'),
    change: (s, d) => (s.captures = cycle(CAPTURE_LIMITS, s.captures as (typeof CAPTURE_LIMITS)[number], d)),
    disabled: (s) => s.mode !== 'ctf',
  },
  { label: 'Teams', value: (s) => setupName(s), change: (s, d) => (s.teams = cycle(teamSetupsFor(s.mode), s.teams, d)) },
  { label: 'Bots', value: (s) => DIFFICULTY_NAMES[s.difficulty], change: (s, d) => (s.difficulty = cycle(BOT_DIFFICULTIES, s.difficulty, d)) },
  { label: 'Wildlife', value: (s) => WILDLIFE_NAMES[s.wildlife], change: (s, d) => (s.wildlife = cycle(WILDLIFE_LEVELS, s.wildlife, d)) },
];

/** "2 v 2" rather than "2 v 2  (you + a bot vs 2 bots)": online, people fill the slots first. */
function setupName(s: GameSettings): string {
  return TEAM_SETUPS[s.teams].name.split('(')[0].trim();
}

function loadProfile(): { name: string; save: boolean } {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? '{}') as { name?: unknown; save?: unknown };
    return { name: cleanNickname(p.name), save: p.save !== false };
  } catch {
    return { name: '', save: true };
  }
}

function saveProfile(p: { name: string; save: boolean }): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
  } catch {
    // fine
  }
}

/**
 * Online play: pick a nickname, then make a room (and share its code) or join one with a code.
 * In the room everyone picks a hangar slot; the host sets up the match and starts it. Bots take
 * the slots nobody is in. The Top 10 is shown here too.
 */
export class OnlineScene extends Phaser.Scene {
  private net!: NetClient;
  private profile = { name: '', save: true };
  private status = '';
  private statusColor = '#9fb39a';
  private leaderboard: LeaderboardRow[] | null | undefined = undefined;
  private unsubscribe: (() => void) | null = null;
  private inputs: HTMLInputElement[] = [];
  private nameInput!: HTMLInputElement;
  private codeInput!: HTMLInputElement;
  /** Everything drawn for the current view (rebuilt when it changes). */
  private objects: Phaser.GameObjects.GameObject[] = [];
  private boardPanel!: Panel;
  private selected = 0;
  private busy = false;

  constructor() {
    super('online');
  }

  create(): void {
    music.set('menu');
    document.getElementById('loading')?.classList.add('hidden');
    // Let the text boxes have every key (the game captures some).
    this.input.keyboard?.clearCaptures();
    this.net = netClient();
    // For automated play-tests.
    (window as unknown as { __online: unknown }).__online = this;
    this.profile = loadProfile();
    this.status = '';
    this.busy = false;
    this.selected = 0;
    this.objects = [];
    this.leaderboard = undefined;
    this.boardPanel = new Panel(this, { font: FONT, size: 14, rowHeight: 24, padding: 14, backgroundAlpha: 0.85 });
    this.makeInputs();
    this.unsubscribe = this.net.on((msg) => this.onMessage(msg));
    this.events.once('shutdown', () => {
      this.unsubscribe?.();
      for (const el of this.inputs) el.remove();
      this.inputs = [];
      this.scale.off('resize', this.layout, this);
    });
    this.scale.on('resize', this.layout, this);

    const kb = this.input.keyboard!;
    kb.on('keydown-ESC', () => (this.net.inRoom ? this.leaveRoom() : this.back()));
    kb.on('keydown-UP', () => this.moveSelection(-1));
    kb.on('keydown-DOWN', () => this.moveSelection(1));
    kb.on('keydown-LEFT', () => this.changeSetting(this.selected, -1));
    kb.on('keydown-RIGHT', () => this.changeSetting(this.selected, 1));
    kb.on('keydown-ENTER', () => {
      if (this.net.inRoom && document.activeElement?.tagName !== 'INPUT') this.startMatch();
    });

    this.connect();
    void this.loadBoard();
    this.layout();
  }

  // ───────────────────────────── server ─────────────────────────────

  private async connect(): Promise<void> {
    if (this.net.connected) return this.afterConnect();
    this.setStatus('Connecting to the game server…');
    try {
      await this.net.open();
      this.setStatus('');
      this.afterConnect();
    } catch {
      this.setStatus(`Can't reach the game server (${serverAddress().http}). Is it running? Start the game with: npm run dev (or start the server with: npm run server)`, '#ff9a7a');
    }
  }

  /** Connected: if this tab was in a room (a reload during a match), try to get back in. */
  private afterConnect(): void {
    const code = new URLSearchParams(location.search).get('room')?.toUpperCase();
    const mem = rememberedRoom();
    if (!this.net.inRoom && code && mem && mem.code === code) {
      this.net.send({ type: 'join', code, name: this.currentName(), save: this.profile.save, rejoin: mem.key });
    }
    this.layout();
  }

  private onMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'joined':
      case 'room':
        this.busy = false;
        this.setStatus('');
        this.setRoomInUrl(this.net.room?.code ?? null);
        this.layout();
        break;
      case 'start': {
        // Hold the first snapshots until the game scene is ready for them.
        this.net.hold();
        const loading = document.getElementById('loading');
        if (loading) {
          loading.textContent = `Generating ${msg.start.environment}…`;
          loading.classList.remove('hidden');
        }
        const start = msg.start;
        setTimeout(() => this.scene.start('game', { online: { net: this.net, start } }), 30);
        break;
      }
      case 'error':
        this.busy = false;
        this.setStatus(msg.message, '#ff9a7a');
        if (this.net.lost) this.layout();
        break;
    }
  }

  private async loadBoard(): Promise<void> {
    this.leaderboard = await fetchLeaderboard();
    if (this.scene.isActive()) this.layout();
  }

  // ───────────────────────────── actions ─────────────────────────────

  private currentName(): string {
    return cleanNickname(this.nameInput?.value ?? this.profile.name);
  }

  private remember(): void {
    this.profile.name = this.currentName();
    saveProfile(this.profile);
  }

  private needName(): boolean {
    if (this.currentName()) return false;
    this.setStatus('Type a nickname first.', '#ff9a7a');
    this.nameInput.focus();
    return true;
  }

  private createRoom(): void {
    if (this.busy || this.needName()) return;
    if (!this.net.connected) return void this.connect();
    this.remember();
    this.busy = true;
    this.setStatus('Making a room…');
    const settings = loadSettings();
    if (settings.mode === 'practice') settings.mode = 'deathmatch';
    fitTeamsToMode(settings);
    this.net.send({ type: 'create', name: this.profile.name, save: this.profile.save, settings });
  }

  private joinRoom(): void {
    if (this.busy || this.needName()) return;
    const code = this.codeInput.value.trim().toUpperCase();
    if (code.length !== ROOM_CODE_LENGTH) {
      this.setStatus(`Room codes are ${ROOM_CODE_LENGTH} letters.`, '#ff9a7a');
      this.codeInput.focus();
      return;
    }
    if (!this.net.connected) return void this.connect();
    this.remember();
    this.busy = true;
    this.setStatus(`Joining ${code}…`);
    this.net.send({ type: 'join', code, name: this.profile.name, save: this.profile.save });
  }

  private leaveRoom(): void {
    this.net.leaveRoom();
    forgetRoom();
    this.setRoomInUrl(null);
    this.layout();
  }

  /** Controller: A creates a room (or, for the host, starts the match), B goes back. Typing still needs a keyboard. */
  update(): void {
    const pad = gamepad.read(this.game.loop.frame);
    if (!pad.connected) return;
    if (pad.pressed(PAD.B)) return this.net.inRoom ? this.leaveRoom() : this.back();
    if (pad.pressed(PAD.A) || pad.pressed(PAD.Menu)) {
      if (!this.net.inRoom) this.createRoom();
      else this.startMatch();
    }
  }

  private back(): void {
    this.net.close();
    forgetRoom();
    this.setRoomInUrl(null);
    this.scene.start('lobby');
  }

  private startMatch(): void {
    if (!this.net.isHost || this.net.room?.phase !== 'lobby') return;
    this.net.send({ type: 'start' });
  }

  private takeSlot(slot: number): void {
    const room = this.net.room;
    if (!room || room.players.some((p) => p.slot === slot)) return;
    this.net.send({ type: 'slot', slot });
  }

  private moveSelection(dir: number): void {
    if (!this.net.inRoom) return;
    this.selected = (this.selected + dir + ROWS.length) % ROWS.length;
    this.layout();
  }

  private changeSetting(i: number, dir: number): void {
    const room = this.net.room;
    if (!room || !this.net.isHost || document.activeElement?.tagName === 'INPUT') return;
    const row = ROWS[i];
    const s = { ...room.settings };
    if (row.disabled?.(s)) return;
    this.selected = i;
    row.change(s, dir);
    this.net.send({ type: 'settings', settings: s });
  }

  private setStatus(text: string, color = '#9fb39a'): void {
    this.status = text;
    this.statusColor = color;
    const t = this.children.getByName('status') as Phaser.GameObjects.Text | null;
    t?.setText(text).setColor(color);
  }

  /** Puts ?room=CODE in the address while in a room, so it can be copied and shared. */
  private setRoomInUrl(code: string | null): void {
    const url = new URL(location.href);
    if (code) url.searchParams.set('room', code);
    else url.searchParams.delete('room');
    url.searchParams.delete('play');
    history.replaceState(null, '', url);
  }

  // ───────────────────────────── drawing ─────────────────────────────

  /** HTML text boxes over the canvas (for typing names and codes). */
  private makeInputs(): void {
    const make = (placeholder: string, max: number, value: string) => {
      const el = document.createElement('input');
      el.type = 'text';
      el.placeholder = placeholder;
      el.maxLength = max;
      el.value = value;
      el.spellcheck = false;
      el.autocomplete = 'off';
      Object.assign(el.style, {
        position: 'absolute',
        font: `bold 18px ${FONT}`,
        padding: '6px 10px',
        borderRadius: '6px',
        border: '2px solid #5d7a5a',
        background: '#0f1a12',
        color: '#ffffff',
        outline: 'none',
        textAlign: 'center',
        zIndex: '10',
      });
      el.addEventListener('focus', () => (el.style.borderColor = '#f5c542'));
      el.addEventListener('blur', () => (el.style.borderColor = '#5d7a5a'));
      document.body.appendChild(el);
      this.inputs.push(el);
      return el;
    };
    this.nameInput = make('Nickname', NICKNAME_MAX, this.profile.name);
    this.codeInput = make('CODE', ROOM_CODE_LENGTH, new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '');
    this.codeInput.style.textTransform = 'uppercase';
    this.codeInput.style.letterSpacing = '4px';
    this.nameInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') (this.codeInput.value.trim() ? this.joinRoom() : this.createRoom());
      if (e.key === 'Escape') this.nameInput.blur();
    });
    this.nameInput.addEventListener('change', () => this.remember());
    this.codeInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') this.joinRoom();
      if (e.key === 'Escape') this.codeInput.blur();
    });
  }

  /** Puts an HTML box over the canvas at scene coordinates (centre x, middle y). */
  private placeInput(el: HTMLInputElement, x: number, y: number, width: number, visible: boolean): void {
    el.style.display = visible ? 'block' : 'none';
    if (!visible) return;
    const rect = this.game.canvas.getBoundingClientRect();
    const sx = rect.width / this.scale.width;
    const sy = rect.height / this.scale.height;
    el.style.width = `${width * sx}px`;
    el.style.left = `${rect.left + window.scrollX + (x - width / 2) * sx}px`;
    el.style.top = `${rect.top + window.scrollY + y * sy - 20}px`;
  }

  private clear(): void {
    for (const o of this.objects) o.destroy();
    this.objects = [];
  }

  private text(x: number, y: number, content: string, size: number, color = '#e8eedd', bold = false): Phaser.GameObjects.Text {
    const t = this.add.text(x, y, content, { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: bold ? 'bold' : 'normal', align: 'center' }).setOrigin(0.5);
    this.objects.push(t);
    return t;
  }

  private button(x: number, y: number, label: string, onClick: () => void, opts: { primary?: boolean; disabled?: boolean; size?: number } = {}): Phaser.GameObjects.Text {
    const bg = opts.disabled ? '#3a4538' : opts.primary ? '#f5c542' : '#2f4a33';
    const hover = opts.primary ? '#ffd866' : '#3f6445';
    const b = this.add
      .text(x, y, label, { fontFamily: FONT, fontSize: `${opts.size ?? 20}px`, color: opts.primary && !opts.disabled ? '#0b130d' : '#e8eedd', backgroundColor: bg, fontStyle: 'bold', padding: { x: 16, y: 7 } })
      .setOrigin(0.5);
    if (!opts.disabled) {
      b.setInteractive({ useHandCursor: true });
      b.on('pointerdown', onClick);
      b.on('pointerover', () => b.setBackgroundColor(hover));
      b.on('pointerout', () => b.setBackgroundColor(bg));
    }
    this.objects.push(b);
    return b;
  }

  private layout(): void {
    if (!this.sys.isActive()) return;
    this.clear();
    if (this.net.inRoom && this.net.room) this.drawRoom(this.net.room);
    else this.drawMenu();
  }

  private drawMenu(): void {
    const { width, height } = this.scale;
    const cx = width / 2;
    const top = Math.max(36, height * 0.06);
    this.text(cx, top + 10, 'PLAY ONLINE', 46, '#e8eedd', true);
    this.text(cx, top + 52, 'Play with friends on other computers: one of you makes a room, the others join with its code.', 15, '#9fb39a');
    const left = width > 1100 ? cx - 230 : cx;
    let y = top + 110;
    this.text(left, y, 'Your nickname', 16, '#9fb39a');
    this.placeInput(this.nameInput, left, y + 34, 260, true);
    y += 82;
    const tick = this.text(left, y, `${this.profile.save ? '☑' : '☐'}  Save my stats for the Top 10`, 16, this.profile.save ? '#e8eedd' : '#9fb39a');
    tick.setInteractive({ useHandCursor: true }).on('pointerdown', () => {
      this.profile.save = !this.profile.save;
      this.remember();
      this.layout();
    });
    y += 54;
    this.button(left, y, '  CREATE A ROOM  ', () => this.createRoom(), { primary: true, size: 22 });
    y += 58;
    this.text(left, y, '— or join a friend\'s room —', 15, '#7f8f7a');
    y += 36;
    this.placeInput(this.codeInput, left - 50, y, 130, true);
    this.button(left + 80, y, 'JOIN', () => this.joinRoom());
    y += 48;
    const status = this.text(left, y, this.status, 15, this.statusColor);
    status.setName('status').setWordWrapWidth(Math.min(520, width - 40));
    y += 40;
    this.button(left, Math.max(y, height - 60), '◀  Single player (Esc)', () => this.back(), { size: 16 });

    // Top 10.
    const board = this.leaderboard;
    const sections: import('../render/panel.ts').Section[] = [{ type: 'title', text: 'TOP 10', size: 20 }];
    if (board === undefined) sections.push({ type: 'text', text: 'Loading…', color: '#9fb39a' });
    else if (board === null) sections.push({ type: 'text', text: 'Not available (no server)', color: '#9fb39a' });
    else if (board.length === 0) sections.push({ type: 'text', text: 'No saved results yet: play a match!', color: '#9fb39a' });
    else
      sections.push({
        type: 'table',
        columns: [{ label: '#', align: 'center' }, { label: 'Pilot', bold: true }, { label: 'Wins', align: 'right' }, { label: 'Kills', align: 'right' }, { label: 'Deaths', align: 'right' }, { label: 'Matches', align: 'right' }],
        rows: board.map((r, i) => ({ cells: [String(i + 1), r.name, String(r.wins), String(r.kills), String(r.deaths), String(r.matches)], highlight: r.name.toLowerCase() === this.currentName().toLowerCase() })),
      });
    this.boardPanel.show(sections);
    if (width > 1100) this.boardPanel.setPosition(cx + 250, top + 100 + this.boardPanel.height / 2).setVisible(true);
    else this.boardPanel.setPosition(cx, Math.min(height - this.boardPanel.height / 2 - 70, y + 20 + this.boardPanel.height / 2)).setVisible(height > 700);
  }

  private drawRoom(room: RoomInfo): void {
    this.placeInput(this.nameInput, 0, 0, 0, false);
    this.placeInput(this.codeInput, 0, 0, 0, false);
    this.boardPanel.setVisible(false);
    const { width, height } = this.scale;
    const cx = width / 2;
    const top = Math.max(30, height * 0.05);
    const host = this.net.isHost;
    const s = room.settings;
    this.text(cx, top + 6, 'ROOM', 18, '#9fb39a', true);
    const code = this.text(cx, top + 44, room.code, 50, '#f5c542', true);
    code.setInteractive({ useHandCursor: true }).on('pointerdown', () => {
      const url = new URL(location.href);
      url.searchParams.set('room', room.code);
      void navigator.clipboard?.writeText(url.toString()).then(() => this.setStatus('Invite link copied', '#7dffa0'));
    });
    this.text(cx, top + 84, 'Friends join with this code (Play online → type the code → Join). Click it to copy an invite link.', 14, '#9fb39a');

    // Settings (the host changes them).
    let y = top + 124;
    ROWS.forEach((row, i) => {
      const off = !host || (row.disabled?.(s) ?? false);
      const sel = host && i === this.selected;
      const label = this.add.text(cx - 130, y, row.label, { fontFamily: FONT, fontSize: '17px', color: sel ? '#e8eedd' : '#9fb39a' }).setOrigin(1, 0.5);
      const value = this.add.text(cx + 80, y, row.value(s), { fontFamily: FONT, fontSize: '17px', color: off ? (host ? '#5d6a58' : '#cfd8c8') : sel ? '#f5c542' : '#ffffff', fontStyle: 'bold' }).setOrigin(0.5);
      this.objects.push(label, value);
      if (host && !(row.disabled?.(s) ?? false)) {
        const l = this.text(cx - 100, y, '◀', 17, sel ? '#f5c542' : '#7f8f7a');
        const r = this.text(cx + 260, y, '▶', 17, sel ? '#f5c542' : '#7f8f7a');
        l.setInteractive({ useHandCursor: true }).on('pointerdown', () => this.changeSetting(i, -1));
        r.setInteractive({ useHandCursor: true }).on('pointerdown', () => this.changeSetting(i, 1));
        value.setInteractive({ useHandCursor: true }).on('pointerdown', () => this.changeSetting(i, 1));
      }
      y += 30;
    });

    // Slots: who plays where. Click a free one to move there.
    y += 14;
    const teams = TEAM_SETUPS[s.teams].teams;
    this.text(cx, y, 'Seats  (teammates share a hangar; click a free seat to move there; bots fill the rest)', 15, '#9fb39a');
    y += 30;
    // Up to four seats in one column; more in two columns side by side.
    const cols = teams.length > 4 ? 2 : 1;
    const perCol = Math.ceil(teams.length / cols);
    const boxW = cols === 2 ? 330 : 520;
    teams.forEach((team, slot) => {
      const p = room.players.find((x) => x.slot === slot);
      const me = p?.id === this.net.you;
      const who = p ? `${p.name}${me ? '  (you)' : ''}${p.host ? '  ★' : ''}${p.online ? '' : '  · offline'}` : 'Bot';
      const col = Math.floor(slot / perCol);
      const rowY = y + (slot % perCol) * 36;
      const bx = cols === 2 ? cx + (col === 0 ? -1 : 1) * (boxW / 2 + 6) : cx;
      const color = Phaser.Display.Color.HexStringToColor(TEAM_COLORS[team % TEAM_COLORS.length]).color;
      const box = this.add.rectangle(bx, rowY, boxW, 30, me ? 0x2b3a1f : 0x152018, 0.9).setStrokeStyle(1, color, 0.8);
      const swatch = this.add.rectangle(bx - boxW / 2 + 15, rowY, 12, 12, color);
      const label = this.add.text(bx - boxW / 2 + 32, rowY, `${TEAM_NAMES[team]} hangar`, { fontFamily: FONT, fontSize: '15px', color: '#cfd8c8' }).setOrigin(0, 0.5);
      const name = this.add.text(bx + boxW / 2 - 12, rowY, who, { fontFamily: FONT, fontSize: '15px', color: p ? '#ffffff' : '#7f8f7a', fontStyle: p ? 'bold' : 'normal' }).setOrigin(1, 0.5);
      this.objects.push(box, swatch, label, name);
      if (!p) {
        box.setInteractive({ useHandCursor: true }).on('pointerdown', () => this.takeSlot(slot));
        box.on('pointerover', () => box.setFillStyle(0x24382a, 0.95));
        box.on('pointerout', () => box.setFillStyle(0x152018, 0.9));
      }
    });
    y += perCol * 36;

    y += 22;
    if (host) this.button(cx - 90, y, '  START MATCH  ', () => this.startMatch(), { primary: true, size: 22 });
    else this.text(cx - 90, y, 'Waiting for the host to start…', 17, '#cfd8c8');
    this.button(cx + 130, y, 'Leave', () => this.leaveRoom(), { size: 18 });
    y += 42;
    this.text(cx, y, host ? '↑ ↓ choose   ·   ← → change   ·   Enter start   ·   Esc leave' : 'Esc leave', 14, '#7f8f7a');
    const status = this.text(cx, y + 30, this.status, 15, this.statusColor);
    status.setName('status');
  }
}
