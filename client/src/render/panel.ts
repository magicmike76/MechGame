import Phaser from 'phaser';

/**
 * HUD panels laid out on a grid: the scoreboard, results, controls and pause menu.
 * A panel is a list of sections (titles, lines of text, tables); tables get a header row,
 * team bands, striped rows and cell lines so they're easy to read across.
 */

export type Align = 'left' | 'center' | 'right';

export interface Column {
  label: string;
  align?: Align;
  /** Text colour for the whole column (e.g. key names). */
  color?: string;
  bold?: boolean;
}

export interface TableRow {
  cells: string[];
  /** A band that spans the whole table, e.g. "1st  BLUE TEAM  ·  3". */
  band?: boolean;
  /** Colour of a band (its accent and text) or of a highlighted row. */
  color?: string;
  /** Picks the row out (your own line). */
  highlight?: boolean;
  /** Dimmed text. */
  dim?: boolean;
}

export type Section =
  | { type: 'title'; text: string; color?: string; size?: number }
  | { type: 'text'; text: string; color?: string; size?: number; align?: Align }
  | { type: 'table'; columns: Column[]; rows: TableRow[]; header?: boolean }
  | { type: 'gap'; height: number };

export interface PanelStyle {
  font: string;
  /** Body font size in px. */
  size: number;
  rowHeight: number;
  padding: number;
  background: number;
  backgroundAlpha: number;
  border: number;
}

const DEFAULT_STYLE: PanelStyle = {
  font: 'sans-serif',
  size: 15,
  rowHeight: 28,
  padding: 20,
  background: 0x0a120c,
  backgroundAlpha: 0.9,
  border: 0x5d7a5a,
};

const CELL_PAD = 12;
const TEXT = '#e8eedd';
const DIM = '#8fa08a';
const HEADER = '#b9c7b3';

const toNumber = (hex: string) => Phaser.Display.Color.HexStringToColor(hex).color;

export class Panel {
  readonly container: Phaser.GameObjects.Container;
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly scene: Phaser.Scene;
  private readonly style: PanelStyle;
  private readonly texts: Phaser.GameObjects.Text[] = [];
  private used = 0;
  private lastKey = '';
  /** Size of the panel as last laid out, before scaling. */
  width = 0;
  height = 0;
  /** Where the panel's top-left goes: (0,0) = top-left at (x,y), (0.5,0.5) = centred. */
  private originX = 0.5;
  private originY = 0.5;
  private x = 0;
  private y = 0;
  private maxHeight = Infinity;

  constructor(scene: Phaser.Scene, style: Partial<PanelStyle> = {}) {
    this.scene = scene;
    this.style = { ...DEFAULT_STYLE, ...style };
    this.g = scene.make.graphics({}, false);
    this.container = scene.add.container(0, 0, [this.g]).setVisible(false);
  }

  setOrigin(x: number, y: number): this {
    this.originX = x;
    this.originY = y;
    this.place();
    return this;
  }

  /** Put the panel's origin point at (x, y); it shrinks to fit maxHeight if it's too tall. */
  setPosition(x: number, y: number, maxHeight = Infinity): this {
    this.x = x;
    this.y = y;
    this.maxHeight = maxHeight;
    this.place();
    return this;
  }

  setVisible(visible: boolean): this {
    this.container.setVisible(visible);
    return this;
  }

  get visible(): boolean {
    return this.container.visible;
  }

  /** Lay the sections out (skipped when nothing changed since last time) and show the panel. */
  show(sections: Section[]): this {
    const key = JSON.stringify(sections);
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.build(sections);
    }
    return this.setVisible(true);
  }

  private place(): void {
    const scale = this.height > this.maxHeight ? this.maxHeight / this.height : 1;
    this.container.setScale(scale);
    this.container.setPosition(Math.round(this.x - this.width * scale * this.originX), Math.round(this.y - this.height * scale * this.originY));
  }

  private text(content: string, size: number, color: string, bold = false): Phaser.GameObjects.Text {
    let t = this.texts[this.used];
    if (!t) {
      t = this.scene.make.text({ style: { fontFamily: this.style.font } }, false);
      this.texts.push(t);
      this.container.add(t);
    }
    this.used++;
    // setStyle redraws the text, so only call it when something changed.
    const styleKey = `${size}|${color}|${bold}`;
    if (t.getData('style') !== styleKey) {
      t.setData('style', styleKey);
      t.setStyle({ fontFamily: this.style.font, fontSize: `${size}px`, color, fontStyle: bold ? 'bold' : 'normal' });
    }
    t.setText(content).setOrigin(0, 0).setVisible(true);
    return t;
  }

  private build(sections: Section[]): void {
    const { padding, size, rowHeight } = this.style;
    this.used = 0;
    const g = this.g.clear();

    // First pass: make the texts and measure everything.
    type Laid =
      | { kind: 'text'; t: Phaser.GameObjects.Text; align: Align; h: number }
      | { kind: 'gap'; h: number }
      | {
          kind: 'table';
          section: Extract<Section, { type: 'table' }>;
          cells: (Phaser.GameObjects.Text | null)[][];
          header: Phaser.GameObjects.Text[] | null;
          widths: number[];
          h: number;
        };
    const laid: Laid[] = [];
    let contentWidth = 0;
    for (const s of sections) {
      if (s.type === 'gap') {
        laid.push({ kind: 'gap', h: s.height });
      } else if (s.type === 'title' || s.type === 'text') {
        const isTitle = s.type === 'title';
        const t = this.text(s.text, s.size ?? (isTitle ? size + 9 : size), s.color ?? (isTitle ? '#f5c542' : TEXT), isTitle);
        t.setLineSpacing(4);
        const align: Align = isTitle ? 'center' : (s.align ?? 'center');
        t.setAlign(align);
        contentWidth = Math.max(contentWidth, t.width);
        laid.push({ kind: 'text', t, align, h: t.height + 6 });
      } else {
        const cols = s.columns.length;
        const widths = s.columns.map(() => 0);
        const showHeader = s.header !== false;
        const header = showHeader ? s.columns.map((c) => this.text(c.label.toUpperCase(), size - 3, HEADER, true)) : null;
        header?.forEach((t, i) => (widths[i] = Math.max(widths[i], t.width)));
        let bandWidth = 0;
        const cells = s.rows.map((row) => {
          if (row.band) {
            const t = this.text(row.cells.join('   '), size, row.color ?? TEXT, true);
            bandWidth = Math.max(bandWidth, t.width + 20);
            return [t];
          }
          return s.columns.map((col, i) => {
            const v = row.cells[i] ?? '';
            if (v === '') return null;
            const color = row.dim ? DIM : row.highlight && row.color ? row.color : (col.color ?? TEXT);
            const t = this.text(v, size, color, col.bold || row.highlight);
            widths[i] = Math.max(widths[i], t.width);
            return t;
          });
        });
        for (let i = 0; i < cols; i++) widths[i] += CELL_PAD * 2;
        const total = widths.reduce((a, b) => a + b, 0);
        if (bandWidth + CELL_PAD > total) widths[cols - 1] += bandWidth + CELL_PAD - total;
        contentWidth = Math.max(contentWidth, widths.reduce((a, b) => a + b, 0));
        const h = (s.rows.length + (showHeader ? 1 : 0)) * rowHeight;
        laid.push({ kind: 'table', section: s, cells, header, widths, h });
      }
    }
    for (let i = this.used; i < this.texts.length; i++) this.texts[i].setVisible(false);

    // Tables stretch to the full width so they line up with each other.
    for (const l of laid) {
      if (l.kind !== 'table') continue;
      const total = l.widths.reduce((a, b) => a + b, 0);
      if (total < contentWidth) l.widths[l.widths.length - 1] += contentWidth - total;
    }

    this.width = Math.ceil(contentWidth + padding * 2);
    this.height = Math.ceil(laid.reduce((a, l) => a + l.h, 0) + padding * 2 - 6);

    // Background and frame.
    g.fillStyle(0x000000, 0.35).fillRoundedRect(4, 5, this.width, this.height, 10);
    g.fillStyle(this.style.background, this.style.backgroundAlpha).fillRoundedRect(0, 0, this.width, this.height, 10);
    g.lineStyle(2, this.style.border, 0.9).strokeRoundedRect(0, 0, this.width, this.height, 10);

    // Second pass: place everything.
    let y = padding;
    const left = padding;
    for (const l of laid) {
      if (l.kind === 'gap') {
        y += l.h;
      } else if (l.kind === 'text') {
        const x = l.align === 'left' ? left : l.align === 'right' ? left + contentWidth - l.t.width : left + (contentWidth - l.t.width) / 2;
        l.t.setPosition(Math.round(x), Math.round(y));
        y += l.h;
      } else {
        y = this.drawTable(l.section, l.cells, l.header, l.widths, left, y);
      }
    }
    this.place();
  }

  private drawTable(
    s: Extract<Section, { type: 'table' }>,
    cells: (Phaser.GameObjects.Text | null)[][],
    header: Phaser.GameObjects.Text[] | null,
    widths: number[],
    left: number,
    top: number,
  ): number {
    const g = this.g;
    const rh = this.style.rowHeight;
    const width = widths.reduce((a, b) => a + b, 0);
    const xs: number[] = [];
    widths.reduce((x, w) => (xs.push(x), x + w), left);
    const placeCell = (t: Phaser.GameObjects.Text, col: number, y: number) => {
      const align = s.columns[col].align ?? 'left';
      const x = align === 'left' ? xs[col] + CELL_PAD : align === 'right' ? xs[col] + widths[col] - CELL_PAD - t.width : xs[col] + (widths[col] - t.width) / 2;
      t.setPosition(Math.round(x), Math.round(y + (rh - t.height) / 2));
    };

    let y = top;
    // Which rows get vertical cell lines (not bands).
    const segments: [number, number][] = [];
    let segStart = y;
    if (header) {
      g.fillStyle(0xffffff, 0.1).fillRect(left, y, width, rh);
      header.forEach((t, i) => placeCell(t, i, y));
      y += rh;
      g.lineStyle(2, 0xffffff, 0.35).lineBetween(left, y, left + width, y);
    }
    let stripe = 0;
    s.rows.forEach((row, r) => {
      if (row.band) {
        if (y > segStart) segments.push([segStart, y]);
        const color = toNumber(row.color ?? '#9fb39a');
        g.fillStyle(color, 0.22).fillRect(left, y, width, rh);
        g.fillStyle(color, 1).fillRect(left, y, 4, rh);
        const t = cells[r][0]!;
        t.setPosition(Math.round(left + CELL_PAD + 2), Math.round(y + (rh - t.height) / 2));
        stripe = 0;
        y += rh;
        segStart = y;
      } else {
        if (row.highlight) g.fillStyle(toNumber(row.color ?? '#f5c542'), 0.2).fillRect(left, y, width, rh);
        else if (stripe % 2 === 1) g.fillStyle(0xffffff, 0.05).fillRect(left, y, width, rh);
        stripe++;
        cells[r].forEach((t, c) => t && placeCell(t, c, y));
        y += rh;
      }
      if (r < s.rows.length - 1) g.lineStyle(1, 0xffffff, 0.12).lineBetween(left, y, left + width, y);
    });
    if (y > segStart) segments.push([segStart, y]);
    // Column lines and the outer frame.
    g.lineStyle(1, 0xffffff, 0.12);
    for (const [a, b] of segments) for (let i = 1; i < xs.length; i++) g.lineBetween(xs[i], a, xs[i], b);
    g.lineStyle(1, 0xffffff, 0.3).strokeRect(left, top, width, y - top);
    return y + 10;
  }
}
