/**
 * A tiny synthesizer toolkit: every sound in the game is built from these at startup, so there are
 * no audio files to download or license. All of it works on plain Float32Arrays (mono samples at
 * SAMPLE_RATE), so it runs (and is tested) without a browser.
 */

export const SAMPLE_RATE = 22050;

/** Seeded random numbers, so each variant of a sound is the same every time. */
export class Rand {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 1;
  }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** -1..1 */
  bi(): number {
    return this.next() * 2 - 1;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
}

export type Buf = Float32Array;

export function buffer(seconds: number): Buf {
  return new Float32Array(Math.max(1, Math.round(seconds * SAMPLE_RATE)));
}

/** A value that changes over time: a constant, or a function of seconds since the start. */
export type Curve = number | ((t: number) => number);
const at = (c: Curve, t: number): number => (typeof c === 'number' ? c : c(t));

/** White noise. */
export function noise(seconds: number, rng: Rand): Buf {
  const out = buffer(seconds);
  for (let i = 0; i < out.length; i++) out[i] = rng.bi();
  return out;
}

/** Brown-ish (rumbly) noise. */
export function rumble(seconds: number, rng: Rand): Buf {
  const out = buffer(seconds);
  let v = 0;
  for (let i = 0; i < out.length; i++) {
    v = (v + rng.bi() * 0.12) * 0.985;
    out[i] = v * 3;
  }
  return out;
}

export type Wave = 'sine' | 'saw' | 'square' | 'triangle';

/** An oscillator whose frequency (Hz) can glide. */
export function osc(seconds: number, wave: Wave, freq: Curve, phase = 0): Buf {
  const out = buffer(seconds);
  let p = phase;
  for (let i = 0; i < out.length; i++) {
    const t = i / SAMPLE_RATE;
    p += at(freq, t) / SAMPLE_RATE;
    p -= Math.floor(p);
    out[i] = wave === 'sine' ? Math.sin(p * 2 * Math.PI) : wave === 'saw' ? 2 * p - 1 : wave === 'square' ? (p < 0.5 ? 1 : -1) : 1 - 4 * Math.abs(p - 0.5);
  }
  return out;
}

/** Multiplies by an envelope (a function of seconds). */
export function shape(buf: Buf, env: (t: number) => number): Buf {
  for (let i = 0; i < buf.length; i++) buf[i] *= env(i / SAMPLE_RATE);
  return buf;
}

/** Quick attack, exponential decay (time constant `decay` seconds). */
export function hit(attack: number, decay: number): (t: number) => number {
  return (t) => (t < attack ? t / attack : Math.exp(-(t - attack) / decay));
}

/** Fades in over `a`, holds, then fades out over `r` before `total`. */
export function swell(a: number, r: number, total: number): (t: number) => number {
  return (t) => Math.max(0, Math.min(1, t / a, (total - t) / r));
}

type FilterKind = 'lowpass' | 'highpass' | 'bandpass';

/** A resonant filter (RBJ biquad) whose cutoff can sweep. Q around 0.7 is smooth; higher rings. */
export function filter(buf: Buf, kind: FilterKind, cutoff: Curve, q = 0.707): Buf {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let a1 = 0;
  let a2 = 0;
  const constant = typeof cutoff === 'number';
  for (let i = 0; i < buf.length; i++) {
    if (i === 0 || (!constant && i % 16 === 0)) {
      const f = Math.min(SAMPLE_RATE * 0.45, Math.max(20, at(cutoff, i / SAMPLE_RATE)));
      const w = (2 * Math.PI * f) / SAMPLE_RATE;
      const cos = Math.cos(w);
      const alpha = Math.sin(w) / (2 * q);
      const a0 = 1 + alpha;
      if (kind === 'lowpass') {
        b0 = (1 - cos) / 2 / a0;
        b1 = (1 - cos) / a0;
        b2 = b0;
      } else if (kind === 'highpass') {
        b0 = (1 + cos) / 2 / a0;
        b1 = -(1 + cos) / a0;
        b2 = b0;
      } else {
        b0 = alpha / a0;
        b1 = 0;
        b2 = -alpha / a0;
      }
      a1 = (-2 * cos) / a0;
      a2 = (1 - alpha) / a0;
    }
    const x = buf[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    buf[i] = y;
  }
  return buf;
}

/** Soft clipping: grit and loudness for booms. */
export function drive(buf: Buf, amount: number): Buf {
  const norm = Math.tanh(amount);
  for (let i = 0; i < buf.length; i++) buf[i] = Math.tanh(buf[i] * amount) / norm;
  return buf;
}

/** Adds `src` (times `gain`) into `dst`, starting `offset` seconds in. Grows nothing: extra is cut. */
export function mixInto(dst: Buf, src: Buf, gain = 1, offset = 0): Buf {
  const start = Math.round(offset * SAMPLE_RATE);
  const n = Math.min(src.length, dst.length - start);
  for (let i = 0; i < n; i++) dst[start + i] += src[i] * gain;
  return dst;
}

/** Several layers summed into a buffer of the given length. */
export function mix(seconds: number, ...layers: [Buf, number, number?][]): Buf {
  const out = buffer(seconds);
  for (const [b, g, off] of layers) mixInto(out, b, g, off ?? 0);
  return out;
}

/** Scales so the loudest sample is `peak`. */
export function normalize(buf: Buf, peak = 0.9): Buf {
  let max = 0;
  for (let i = 0; i < buf.length; i++) max = Math.max(max, Math.abs(buf[i]));
  if (max > 0) for (let i = 0; i < buf.length; i++) buf[i] *= peak / max;
  return buf;
}

/** Short fades at both ends, so nothing clicks. */
export function declick(buf: Buf, ms = 3): Buf {
  const n = Math.min(Math.round((ms / 1000) * SAMPLE_RATE), buf.length >> 1);
  for (let i = 0; i < n; i++) {
    buf[i] *= i / n;
    buf[buf.length - 1 - i] *= i / n;
  }
  return buf;
}

/** Makes a buffer loop seamlessly by crossfading its end into its start (it gets shorter by `fade`). */
export function loopable(buf: Buf, fade: number): Buf {
  const n = Math.round(fade * SAMPLE_RATE);
  const out = new Float32Array(buf.length - n);
  out.set(buf.subarray(0, out.length));
  for (let i = 0; i < n; i++) {
    const k = i / n;
    out[i] = buf[out.length + i] * (1 - k) + buf[i] * k;
  }
  return out;
}

/** A struck metal sound: a few inharmonic partials ringing down. */
export function metal(seconds: number, base: number, decay: number, rng: Rand): Buf {
  const ratios = [1, 1.59, 2.14, 2.83, 3.71];
  const out = buffer(seconds);
  for (const r of ratios) mixInto(out, shape(osc(seconds, 'sine', base * r * rng.range(0.98, 1.02), rng.next()), hit(0.001, decay / r ** 0.5)), 1 / r);
  return out;
}

/** Note number (A4 = 69) to Hz. */
export function hz(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}

/** A soft bell/chime note. */
export function chime(seconds: number, note: number, decay = 0.4): Buf {
  const f = hz(note);
  return mix(seconds, [shape(osc(seconds, 'sine', f), hit(0.004, decay)), 1], [shape(osc(seconds, 'sine', f * 2), hit(0.002, decay * 0.4)), 0.35], [shape(osc(seconds, 'triangle', f * 3.01), hit(0.002, decay * 0.2)), 0.12]);
}

/** A short beep/tone, square-ish, for alarms and UI. */
export function tone(seconds: number, note: number, wave: Wave = 'square', cutoff = 3000): Buf {
  return filter(shape(osc(seconds, wave, hz(note)), swell(0.005, 0.03, seconds)), 'lowpass', cutoff);
}
