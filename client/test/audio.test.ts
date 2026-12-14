import { describe, expect, it } from 'vitest';
import { Rand, SAMPLE_RATE, loopable, noise } from '../src/audio/dsp.ts';
import { loadAudioPrefs } from '../src/audio/engine.ts';
import { AMBIENCE, SOUNDS, type SoundDef, type SoundName, buildSound } from '../src/audio/sounds.ts';

const stats = (b: Float32Array) => {
  let peak = 0;
  let sum = 0;
  let finite = true;
  for (const v of b) {
    if (!Number.isFinite(v)) finite = false;
    peak = Math.max(peak, Math.abs(v));
    sum += v * v;
  }
  return { peak, rms: Math.sqrt(sum / b.length), finite };
};

describe('sound effects', () => {
  it('every sound builds: no NaNs, not silent, no clipping, short', () => {
    for (const name of Object.keys(SOUNDS) as SoundName[]) {
      const bufs = buildSound(name);
      expect(bufs.length, name).toBe((SOUNDS[name] as SoundDef).variants ?? 1);
      for (const b of bufs) {
        const s = stats(b);
        expect(s.finite, name).toBe(true);
        expect(s.peak, name).toBeLessThanOrEqual(1);
        expect(s.rms, name).toBeGreaterThan(0.02);
        expect(b.length / SAMPLE_RATE, name).toBeLessThan(2.5);
        if (name.endsWith('Loop')) {
          // Loops: the end joins the start without a jump.
          expect(Math.abs(b[0] - b[b.length - 1]), name).toBeLessThan(0.1);
        } else {
          // One-shots start and end quietly (no click).
          expect(Math.abs(b[0]), name).toBeLessThan(0.05);
          expect(Math.abs(b[b.length - 1]), name).toBeLessThan(0.05);
        }
      }
    }
  });

  it('builds the same sound every time, with different variants', () => {
    const a = buildSound('rifle');
    const b = buildSound('rifle');
    expect(a[0]).toEqual(b[0]);
    expect(a[0]).not.toEqual(a[1]);
  });

  it('ambience loops join seamlessly', () => {
    for (const make of Object.values(AMBIENCE)) {
      const b = make(new Rand(3));
      expect(stats(b).finite).toBe(true);
      expect(b.length / SAMPLE_RATE).toBeGreaterThan(5);
      // The jump from the last sample back to the first is no bigger than an ordinary step.
      let typical = 0;
      for (let i = 1; i < b.length; i++) typical = Math.max(typical, Math.abs(b[i] - b[i - 1]));
      expect(Math.abs(b[0] - b[b.length - 1])).toBeLessThanOrEqual(typical);
    }
    const n = loopable(noise(1, new Rand(1)), 0.2);
    expect(n.length).toBe(Math.round(0.8 * SAMPLE_RATE));
  });

  it('volume settings fall back to defaults', () => {
    const p = loadAudioPrefs();
    expect(p.muted).toBe(false);
    expect(p.master).toBeGreaterThan(0);
  });
});
