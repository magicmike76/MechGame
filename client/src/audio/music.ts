import { Rand, SAMPLE_RATE, declick, filter, hit, mix, noise, normalize, osc, shape } from './dsp.ts';
import { type AudioEngine, audio } from './engine.ts';

/**
 * Music, composed as it plays: a calm theme for the menus and a driving one for matches. Chords,
 * bass, drums, an arpeggio and a lead line are scheduled a moment ahead on the audio clock; the
 * arrangement changes every 8 bars so it doesn't sound like a short loop.
 */
export type Mood = 'menu' | 'battle';

interface Theme {
  bpm: number;
  /** Chords as note numbers (root first), one per bar. */
  chords: number[][];
  /** Sections, each a set of parts, chosen in turn (with some chance) every 8 bars. */
  sections: Part[][];
  volume: number;
}

type Part = 'kick' | 'snare' | 'hats' | 'ghostHats' | 'bass' | 'pad' | 'arp' | 'lead' | 'sub';

const D = 50; // D3
const THEMES: Record<Mood, Theme> = {
  battle: {
    bpm: 108,
    // Dm – B♭ – F – C, then Dm – B♭ – C – A
    chords: [
      [D, D + 3, D + 7],
      [D - 4, D, D + 3],
      [D + 3, D + 7, D + 10],
      [D - 2, D + 2, D + 5],
      [D, D + 3, D + 7],
      [D - 4, D, D + 3],
      [D - 2, D + 2, D + 5],
      [D - 5, D - 1, D + 2],
    ],
    sections: [
      ['kick', 'hats', 'bass'],
      ['kick', 'snare', 'hats', 'ghostHats', 'bass', 'pad'],
      ['kick', 'snare', 'hats', 'ghostHats', 'bass', 'pad', 'arp'],
      ['pad', 'arp', 'hats', 'sub'],
      ['kick', 'snare', 'hats', 'ghostHats', 'bass', 'pad', 'lead'],
      ['kick', 'snare', 'hats', 'ghostHats', 'bass', 'arp', 'lead'],
    ],
    volume: 0.5,
  },
  menu: {
    bpm: 74,
    // Dm – B♭ – Gm – A
    chords: [
      [D, D + 3, D + 7, D + 12],
      [D - 4, D, D + 3, D + 7],
      [D - 7, D - 4, D, D + 5],
      [D - 5, D - 1, D + 2, D + 7],
    ],
    sections: [
      ['pad', 'sub'],
      ['pad', 'sub', 'arp'],
      ['pad', 'arp', 'lead'],
    ],
    volume: 0.45,
  },
};

/** The lead tune: (step within 2 bars, semitones above the chord root, length in steps). */
const LEAD: [number, number, number][] = [
  [0, 12, 3],
  [3, 15, 3],
  [6, 19, 2],
  [8, 17, 4],
  [12, 15, 4],
  [16, 12, 3],
  [19, 10, 3],
  [22, 12, 6],
  [28, 7, 4],
];

const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);

export class Music {
  private mood: Mood | null = null;
  private theme: Theme | null = null;
  private out: GainNode | null = null;
  private delaySend: GainNode | null = null;
  private timer = 0;
  private step = 0;
  private nextAt = 0;
  private section: Part[] = [];
  private readonly rng = new Rand(777);
  private drums: Record<'kick' | 'snare' | 'hat', AudioBuffer> | null = null;

  constructor(private readonly engine: AudioEngine) {}

  /** Switches theme (crossfading), or fades out with null. */
  set(mood: Mood | null): void {
    if (mood === this.mood) return;
    this.mood = mood;
    this.engine.whenReady(() => this.apply());
  }

  private apply(): void {
    const ctx = this.engine.ctx!;
    const now = ctx.currentTime;
    // Fade out what's playing.
    if (this.out) {
      const old = this.out;
      old.gain.cancelScheduledValues(now);
      old.gain.setTargetAtTime(0, now, 0.6);
      setTimeout(() => old.disconnect(), 4000);
      this.out = null;
    }
    clearInterval(this.timer);
    if (!this.mood) return;
    this.drums ??= this.buildDrums(ctx);
    this.theme = THEMES[this.mood];
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, now);
    out.gain.linearRampToValueAtTime(this.theme.volume, now + 2);
    out.connect(this.engine.musicGain);
    // A soft echo for the pad, arpeggio and lead.
    const delay = ctx.createDelay(1);
    delay.delayTime.value = (60 / this.theme.bpm) * 0.75;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.32;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2200;
    const send = ctx.createGain();
    send.gain.value = 0.35;
    send.connect(delay).connect(tone).connect(feedback).connect(delay);
    tone.connect(out);
    this.out = out;
    this.delaySend = send;
    this.step = 0;
    this.nextAt = now + 0.1;
    this.pickSection(0);
    this.timer = window.setInterval(() => this.schedule(), 50);
  }

  private pickSection(bar: number): void {
    const s = this.theme!.sections;
    // Start gently, then wander, favouring the fuller sections.
    if (bar === 0) this.section = s[0];
    else this.section = s[Math.min(s.length - 1, Math.floor(this.rng.next() ** 0.7 * s.length))];
  }

  private schedule(): void {
    const ctx = this.engine.ctx;
    if (!ctx || !this.theme || !this.out) return;
    const stepLen = 60 / this.theme.bpm / 4;
    // Fell behind (the tab was asleep): skip ahead rather than play a burst.
    if (this.nextAt < ctx.currentTime - 0.2) this.nextAt = ctx.currentTime + 0.05;
    while (this.nextAt < ctx.currentTime + 0.25) {
      this.playStep(this.step, this.nextAt, stepLen);
      this.step++;
      this.nextAt += stepLen;
    }
  }

  private playStep(step: number, t: number, stepLen: number): void {
    const theme = this.theme!;
    const s = step % 16;
    const bar = Math.floor(step / 16);
    if (s === 0 && bar % 8 === 0) this.pickSection(bar);
    const has = (p: Part) => this.section.includes(p);
    const chord = theme.chords[bar % theme.chords.length];
    const root = chord[0];

    if (has('kick') && [0, 6, 8, 11].includes(s)) this.drum('kick', t, 0.9);
    if (has('snare') && (s === 4 || s === 12)) this.drum('snare', t, 0.55);
    if (has('snare') && s === 15 && bar % 4 === 3) this.drum('snare', t, 0.3);
    if (has('hats') && s % 2 === 0) this.drum('hat', t, s % 4 === 2 ? 0.28 : 0.16);
    if (has('ghostHats') && s % 2 === 1) this.drum('hat', t, 0.07);

    if (has('bass') && [0, 2, 3, 6, 8, 10, 11, 14].includes(s)) {
      const note = root - 12 + (s === 3 || s === 11 ? 12 : 0);
      this.synth(t, stepLen * 1.6, note, { wave: 'sawtooth', cutoff: 420, q: 4, gain: 0.32, attack: 0.005 });
    }
    if (has('sub') && s === 0) this.synth(t, stepLen * 15, root - 12, { wave: 'sine', gain: 0.35, attack: 0.3, release: 0.5 });
    if (has('pad') && s === 0) {
      for (const n of chord) for (const detune of [-8, 8]) this.synth(t, stepLen * 16, n + 12, { wave: 'sawtooth', cutoff: 1100, gain: 0.05, attack: 0.5, release: 0.6, detune, echo: 0.5 });
    }
    if (has('arp') && (theme.bpm < 90 ? s % 2 === 0 : true)) {
      const tones = [...chord, chord[0] + 12, chord[1] + 12];
      const i = theme.bpm < 90 ? (s / 2) % tones.length : [0, 1, 2, 3, 4, 3, 2, 1][s % 8] % tones.length;
      this.synth(t, stepLen * 0.9, tones[i] + 12, { wave: 'triangle', cutoff: 3000, gain: 0.07, attack: 0.003, echo: 1 });
    }
    if (has('lead')) {
      const within = step % 32;
      const note = LEAD.find(([at]) => at === within);
      if (note) this.synth(t, stepLen * note[2], theme.chords[Math.floor(step / 16) % theme.chords.length][0] + note[1], { wave: 'square', cutoff: 1800, gain: 0.07, attack: 0.02, release: 0.15, vibrato: true, echo: 1 });
    }
  }

  private drum(kind: 'kick' | 'snare' | 'hat', t: number, gain: number): void {
    const ctx = this.engine.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.drums![kind];
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.out!);
    src.start(t);
  }

  private synth(
    t: number,
    len: number,
    note: number,
    o: { wave: OscillatorType; gain: number; attack: number; cutoff?: number; q?: number; release?: number; detune?: number; vibrato?: boolean; echo?: number },
  ): void {
    const ctx = this.engine.ctx!;
    const release = o.release ?? 0.05;
    const v = ctx.createOscillator();
    v.type = o.wave;
    v.frequency.value = hz(note);
    if (o.detune) v.detune.value = o.detune;
    let lfo: OscillatorNode | null = null;
    if (o.vibrato) {
      lfo = ctx.createOscillator();
      lfo.frequency.value = 5.5;
      const depth = ctx.createGain();
      depth.gain.value = hz(note) * 0.01;
      lfo.connect(depth).connect(v.frequency);
      lfo.start(t);
      lfo.stop(t + len + release + 0.05);
    }
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(o.gain, t + o.attack);
    env.gain.setValueAtTime(o.gain, t + Math.max(o.attack, len));
    env.gain.linearRampToValueAtTime(0, t + Math.max(o.attack, len) + release);
    let node: AudioNode = v;
    if (o.cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.cutoff;
      f.Q.value = o.q ?? 0.7;
      node = node.connect(f);
    }
    node.connect(env).connect(this.out!);
    if (o.echo && this.delaySend) {
      const send = ctx.createGain();
      send.gain.value = o.echo;
      env.connect(send).connect(this.delaySend);
    }
    v.start(t);
    v.stop(t + len + release + 0.05);
    v.onended = () => env.disconnect();
  }

  private buildDrums(ctx: AudioContext): Record<'kick' | 'snare' | 'hat', AudioBuffer> {
    const r = new Rand(99);
    const toBuffer = (b: Float32Array) => {
      const ab = ctx.createBuffer(1, b.length, SAMPLE_RATE);
      ab.copyToChannel(b as Float32Array<ArrayBuffer>, 0);
      return ab;
    };
    const kick = normalize(declick(mix(0.4, [shape(osc(0.4, 'sine', (t) => 48 + 110 * Math.exp(-t / 0.03)), hit(0.001, 0.12)), 1], [shape(filter(noise(0.4, r), 'lowpass', 1200), hit(0.0005, 0.004)), 0.4])));
    const snare = normalize(declick(mix(0.3, [shape(filter(noise(0.3, r), 'bandpass', 2200, 0.8), hit(0.001, 0.06)), 1], [shape(osc(0.3, 'triangle', (t) => 190 - t * 120), hit(0.001, 0.05)), 0.6])));
    const hat = normalize(declick(shape(filter(noise(0.08, r), 'highpass', 7000), hit(0.0005, 0.018))));
    return { kick: toBuffer(kick), snare: toBuffer(snare), hat: toBuffer(hat) };
  }
}

export const music = new Music(audio);
