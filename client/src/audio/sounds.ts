import {
  type Buf,
  Rand,
  buffer,
  chime,
  declick,
  drive,
  filter,
  hit,
  hz,
  loopable,
  metal,
  mix,
  mixInto,
  noise,
  normalize,
  osc,
  rumble,
  shape,
  swell,
  tone,
} from './dsp.ts';

/**
 * Every sound effect, as a recipe. Each one is built the first time it's needed; frequent ones
 * (gunfire, footsteps, impacts) come in a few variants so repeats don't sound mechanical.
 */
export interface SoundDef {
  make: (rng: Rand) => Buf;
  /** How many different takes to build (picked at random when played). */
  variants?: number;
  /** Loudness before distance and settings, 0..1. */
  volume: number;
  /** At most this many playing at once (more are skipped). */
  voices?: number;
  /** Random pitch spread (0.05 = ±5%). */
  pitch?: number;
}

// --- Building blocks shared by several sounds ---------------------------------------------------

/** A gunshot: a noise crack, a low body thump and a short tail. */
function gunshot(rng: Rand, o: { len: number; crack: number; body: number; bodyHz: number; tail: number; bright: number }): Buf {
  const crack = shape(filter(noise(o.len, rng), 'highpass', o.bright), hit(0.0005, o.crack));
  const body = shape(osc(o.len, 'sine', (t) => o.bodyHz * (1 + 2 * Math.exp(-t / 0.006))), hit(0.001, o.body));
  const tail = shape(filter(noise(o.len, rng), 'lowpass', (t) => 2400 * Math.exp(-t / 0.05) + 300), hit(0.002, o.tail));
  return declick(normalize(drive(mix(o.len, [crack, 1], [body, 1.1], [tail, 0.7]), 2.2)));
}

/** An explosion: a rumbling noise blast with a dropping sub-boom and crackle. */
function blast(rng: Rand, len: number, size: number): Buf {
  const roar = shape(filter(noise(len, rng), 'lowpass', (t) => 3200 * Math.exp(-t / (0.12 * size)) + 120), hit(0.003, 0.22 * size));
  const sub = shape(osc(len, 'sine', (t) => 38 + 70 * Math.exp(-t / (0.08 * size))), hit(0.004, 0.3 * size));
  const deep = shape(filter(rumble(len, rng), 'lowpass', 400), hit(0.01, 0.45 * size));
  const crackle = buffer(len);
  for (let i = 0; i < 14 * size; i++) {
    const t = rng.range(0.02, len * 0.6);
    mixInto(crackle, shape(filter(noise(0.03, rng), 'bandpass', rng.range(1500, 5000), 2), hit(0.0005, 0.006)), rng.range(0.2, 0.5) * Math.exp(-t / (0.3 * size)), t);
  }
  return declick(normalize(drive(mix(len, [roar, 1], [sub, 1.3], [deep, 0.8], [crackle, 0.5]), 2.5)), 10);
}

/** A heavy mech foot landing: a thud with a little servo whine and metal clink. */
function footstep(rng: Rand, weight: number): Buf {
  const len = 0.32 + weight * 0.12;
  const thud = shape(osc(len, 'sine', (t) => (75 - weight * 28) * (1 + 0.8 * Math.exp(-t / 0.02))), hit(0.002, 0.06 + weight * 0.05));
  const dirt = shape(filter(noise(len, rng), 'lowpass', 500 - weight * 150), hit(0.002, 0.05 + weight * 0.03));
  const servo = shape(filter(osc(len, 'saw', (t) => rng.range(300, 420) + t * 600), 'bandpass', 900, 3), (t) => (t < 0.03 ? 0 : Math.exp(-(t - 0.03) / 0.05)));
  const clink = metal(len, rng.range(500, 700), 0.04, rng);
  return declick(normalize(mix(len, [thud, 1], [dirt, 0.6], [servo, 0.12], [clink, 0.07]), 0.9));
}

/** A whoosh: band-passed noise sweeping from `from` to `to` Hz. */
function whoosh(rng: Rand, len: number, from: number, to: number, q = 1.5): Buf {
  return declick(normalize(shape(filter(noise(len, rng), 'bandpass', (t) => from + (to - from) * (t / len), q), swell(len * 0.15, len * 0.6, len))));
}

/** A few notes, one after another. */
function melody(notes: [number, number][], step: number, decay = 0.35, len?: number): Buf {
  const total = len ?? step * notes.length + decay * 3;
  const out = buffer(total);
  notes.forEach(([note, gain], i) => mixInto(out, chime(decay * 4, note, decay), gain, i * step));
  return normalize(out, 0.8);
}

/** A brass-like horn note (for alerts and fanfares). */
function horn(len: number, note: number): Buf {
  const f = hz(note);
  const body = mix(len, [osc(len, 'saw', f), 1], [osc(len, 'saw', f * 1.006), 0.8], [osc(len, 'square', f / 2), 0.3]);
  return shape(filter(body, 'lowpass', (t) => 600 + 2200 * Math.min(1, t / 0.08) * Math.exp(-t / 0.6), 1.2), swell(0.03, 0.12, len));
}

function hornSeq(notes: [number, number, number][], len: number): Buf {
  const out = buffer(len);
  for (const [note, start, dur] of notes) mixInto(out, horn(dur, note), 1, start);
  return declick(normalize(out, 0.8));
}

/** Electric crackle (tesla, EMP). */
function electric(rng: Rand, len: number, buzzHz: number): Buf {
  const n = noise(len, rng);
  // Random on/off arcs.
  let on = 1;
  for (let i = 0; i < n.length; i++) {
    if (rng.next() < 0.004) on = rng.next() < 0.7 ? 1 : 0.15;
    n[i] *= on;
  }
  const crackle = filter(n, 'highpass', 2000);
  const buzz = filter(osc(len, 'saw', (t) => buzzHz * (1 + 0.1 * Math.sin(t * 90))), 'bandpass', buzzHz * 4, 2);
  return declick(normalize(shape(mix(len, [crackle, 0.8], [buzz, 0.6]), swell(0.005, len * 0.5, len))));
}

/** An animal growl: a rough low saw through a moving "mouth" filter. */
function growl(rng: Rand, len: number, pitch: number, open: number, rough: number): Buf {
  const voice = osc(len, 'saw', (t) => pitch * (1 + 0.15 * Math.sin(t * 9) + (rng.next() - 0.5) * rough));
  const breath = noise(len, rng);
  const body = mix(len, [voice, 1], [breath, 0.35]);
  return declick(normalize(drive(shape(filter(body, 'bandpass', (t) => open * (0.6 + 0.8 * Math.sin((t / len) * Math.PI)), 2.5), swell(0.06, len * 0.4, len)), 2)));
}

// --- The sounds -------------------------------------------------------------------------------------

export const SOUNDS = {
  // Weapons
  rifle: { volume: 0.5, variants: 3, voices: 8, pitch: 0.06, make: (r) => gunshot(r, { len: 0.18, crack: 0.012, body: 0.02, bodyHz: 180, tail: 0.04, bright: 2200 }) },
  mgLight: { volume: 0.45, variants: 3, voices: 10, pitch: 0.05, make: (r) => gunshot(r, { len: 0.2, crack: 0.012, body: 0.03, bodyHz: 130, tail: 0.05, bright: 1600 }) },
  mgHeavy: { volume: 0.5, variants: 3, voices: 10, pitch: 0.05, make: (r) => gunshot(r, { len: 0.26, crack: 0.014, body: 0.045, bodyHz: 95, tail: 0.07, bright: 1200 }) },
  turretMg: { volume: 0.45, variants: 3, voices: 8, pitch: 0.04, make: (r) => normalize(mix(0.26, [gunshot(r, { len: 0.26, crack: 0.012, body: 0.04, bodyHz: 110, tail: 0.06, bright: 1800 }), 1], [metal(0.26, 900, 0.03, r), 0.15])) },
  shotgun: { volume: 0.6, variants: 2, voices: 4, pitch: 0.04, make: (r) => gunshot(r, { len: 0.45, crack: 0.02, body: 0.07, bodyHz: 85, tail: 0.14, bright: 900 }) },
  cannon: {
    volume: 0.8,
    variants: 2,
    voices: 4,
    pitch: 0.04,
    make: (r) => normalize(mix(0.9, [gunshot(r, { len: 0.9, crack: 0.02, body: 0.12, bodyHz: 55, tail: 0.25, bright: 700 }), 1], [blast(r, 0.9, 0.6), 0.5])),
  },
  rocketLaunch: {
    volume: 0.55,
    variants: 3,
    voices: 6,
    pitch: 0.06,
    make: (r) => normalize(mix(0.6, [shape(filter(noise(0.08, r), 'lowpass', 1500), hit(0.001, 0.02)), 0.8], [whoosh(r, 0.6, 500, 2600, 1.2), 0.9], [shape(filter(rumble(0.6, r), 'lowpass', 300), swell(0.01, 0.4, 0.6)), 0.6])),
  },
  grenadeLaunch: {
    volume: 0.55,
    variants: 2,
    voices: 4,
    pitch: 0.05,
    make: (r) => declick(normalize(mix(0.3, [shape(osc(0.3, 'sine', (t) => 160 * Math.exp(-t / 0.08) + 50), hit(0.001, 0.07)), 1], [shape(filter(noise(0.3, r), 'lowpass', 900), hit(0.001, 0.03)), 0.6]))),
  },
  rail: {
    volume: 0.7,
    variants: 2,
    voices: 3,
    make: (r) =>
      declick(
        normalize(
          mix(
            0.7,
            [shape(filter(osc(0.7, 'saw', (t) => 3200 * Math.exp(-t / 0.08) + 120), 'lowpass', 5000), hit(0.001, 0.15)), 0.8],
            [shape(filter(noise(0.7, r), 'highpass', 3000), hit(0.0005, 0.03)), 1],
            [shape(osc(0.7, 'sine', 1250), hit(0.001, 0.25)), 0.25],
          ),
        ),
      ),
  },
  plasma: {
    volume: 0.6,
    variants: 2,
    voices: 4,
    make: (r) =>
      declick(normalize(mix(0.5, [shape(osc(0.5, 'sine', (t) => 180 + 520 * (t / 0.5) + 60 * Math.sin(t * 70)), swell(0.01, 0.25, 0.5)), 1], [shape(filter(noise(0.5, r), 'bandpass', 900, 3), swell(0.01, 0.3, 0.5)), 0.5]))),
  },
  empShot: { volume: 0.55, variants: 2, voices: 3, make: (r) => electric(r, 0.4, 70) },
  mineDrop: { volume: 0.5, variants: 2, voices: 3, pitch: 0.05, make: (r) => declick(normalize(mix(0.4, [metal(0.4, 720, 0.07, r), 1], [shape(filter(noise(0.4, r), 'lowpass', 600), hit(0.001, 0.02)), 0.6]))) },
  throw: { volume: 0.4, variants: 2, voices: 3, pitch: 0.08, make: (r) => whoosh(r, 0.25, 1800, 700, 1.2) },
  venom: {
    volume: 0.5,
    variants: 2,
    voices: 4,
    pitch: 0.1,
    make: (r) => declick(normalize(shape(filter(noise(0.25, r), 'bandpass', (t) => 2600 - t * 6000, 3), (t) => hit(0.002, 0.06)(t) * (0.6 + 0.4 * Math.sin(t * 260))))),
  },
  flame: { volume: 0.4, variants: 2, voices: 3, make: (r) => declick(normalize(shape(filter(noise(0.35, r), 'lowpass', 1400), swell(0.03, 0.2, 0.35)))) },
  flak: { volume: 0.5, variants: 3, voices: 6, pitch: 0.06, make: (r) => normalize(mix(0.35, [gunshot(r, { len: 0.35, crack: 0.015, body: 0.06, bodyHz: 70, tail: 0.1, bright: 1000 }), 1], [blast(r, 0.35, 0.2), 0.4])) },

  // Explosions and hits
  explosionSmall: { volume: 0.65, variants: 3, voices: 6, pitch: 0.08, make: (r) => blast(r, 0.7, 0.6) },
  explosionMedium: { volume: 0.8, variants: 3, voices: 5, pitch: 0.06, make: (r) => blast(r, 1.2, 1) },
  explosionBig: { volume: 1, variants: 2, voices: 3, pitch: 0.05, make: (r) => blast(r, 2.2, 1.8) },
  metalHit: { volume: 0.35, variants: 4, voices: 6, pitch: 0.08, make: (r) => declick(normalize(mix(0.3, [metal(0.3, r.range(800, 1300), 0.05, r), 1], [shape(filter(noise(0.3, r), 'highpass', 2500), hit(0.0005, 0.008)), 0.6]))) },
  ricochet: {
    volume: 0.25,
    variants: 4,
    voices: 4,
    pitch: 0.1,
    make: (r) => {
      const f0 = r.range(2200, 3400);
      return declick(normalize(mix(0.3, [shape(filter(noise(0.3, r), 'highpass', 3000), hit(0.0005, 0.005)), 0.8], [shape(osc(0.3, 'sine', (t) => f0 - t * 3500), hit(0.003, 0.07)), 0.4])));
    },
  },
  woodHit: { volume: 0.35, variants: 3, voices: 4, pitch: 0.08, make: (r) => declick(normalize(mix(0.18, [shape(filter(noise(0.18, r), 'lowpass', 900), hit(0.001, 0.025)), 1], [shape(osc(0.18, 'sine', 190), hit(0.001, 0.04)), 0.6]))) },
  dirtHit: { volume: 0.18, variants: 3, voices: 4, pitch: 0.1, make: (r) => declick(normalize(shape(filter(noise(0.15, r), 'lowpass', 700), hit(0.001, 0.03)))) },
  splash: {
    volume: 0.35,
    variants: 3,
    voices: 4,
    pitch: 0.1,
    make: (r) => declick(normalize(shape(filter(noise(0.4, r), 'bandpass', (t) => 1800 + 900 * Math.sin(t * 50), 1.5), (t) => hit(0.005, 0.09)(t) * (0.7 + 0.3 * Math.sin(t * 140))))),
  },
  hitMarker: { volume: 0.25, voices: 3, pitch: 0.03, make: () => declick(normalize(shape(osc(0.05, 'triangle', 2100), hit(0.001, 0.012)))) },
  hurt: {
    volume: 0.5,
    variants: 2,
    voices: 2,
    make: (r) => declick(normalize(mix(0.25, [shape(osc(0.25, 'sine', (t) => 110 - t * 150), hit(0.002, 0.06)), 1], [shape(filter(noise(0.25, r), 'lowpass', 800), hit(0.001, 0.04)), 0.6]))),
  },
  killConfirm: { volume: 0.35, voices: 2, make: () => melody([[84, 1], [91, 0.8]], 0.07, 0.12) },
  rustle: { volume: 0.3, variants: 3, voices: 4, pitch: 0.1, make: (r) => declick(normalize(shape(filter(noise(0.3, r), 'bandpass', 2500, 0.8), (t) => hit(0.01, 0.06)(t) * (0.6 + 0.4 * Math.sin(t * 180))))) },
  collapse: {
    volume: 1,
    variants: 2,
    voices: 2,
    pitch: 0.06,
    // A building coming down: a deep rumble under cracking concrete and falling rubble.
    make: (r) => {
      const len = 2.3;
      const out = buffer(len);
      mixInto(out, shape(filter(rumble(len, r), 'lowpass', 160), swell(0.05, 0.6, len)), 1);
      mixInto(out, shape(filter(noise(len, r), 'bandpass', 700, 0.7), swell(0.1, 0.8, len)), 0.5);
      for (let i = 0; i < 22; i++) {
        const at = r.range(0, len - 0.3);
        mixInto(out, shape(filter(noise(0.12, r), 'bandpass', r.range(900, 3200), 2), hit(0.001, r.range(0.02, 0.06))), r.range(0.2, 0.6), at);
      }
      mixInto(out, blast(r, 0.8, 0.6), 0.5);
      return declick(normalize(out));
    },
  },
  treeFall: {
    volume: 0.6,
    variants: 2,
    voices: 3,
    make: (r) => {
      const out = buffer(1.4);
      for (let i = 0; i < 6; i++) mixInto(out, shape(filter(noise(0.05, r), 'bandpass', r.range(1200, 2400), 2), hit(0.0005, 0.01)), r.range(0.4, 1), r.range(0, 0.25));
      mixInto(out, shape(filter(osc(1, 'saw', (t) => 70 + 40 * Math.sin(t * 6)), 'bandpass', 500, 4), swell(0.1, 0.3, 1)), 0.25, 0.15);
      mixInto(out, shape(filter(noise(0.4, r), 'lowpass', 400), hit(0.002, 0.1)), 0.9, 0.95);
      mixInto(out, shape(osc(0.4, 'sine', 60), hit(0.002, 0.12)), 0.8, 0.95);
      return declick(normalize(out));
    },
  },

  // Movement
  stepLight: { volume: 0.3, variants: 4, voices: 6, pitch: 0.06, make: (r) => footstep(r, 0) },
  stepMedium: { volume: 0.38, variants: 4, voices: 6, pitch: 0.06, make: (r) => footstep(r, 0.5) },
  stepHeavy: { volume: 0.48, variants: 4, voices: 6, pitch: 0.05, make: (r) => footstep(r, 1) },
  pilotStep: { volume: 0.12, variants: 4, voices: 4, pitch: 0.1, make: (r) => declick(normalize(shape(filter(noise(0.06, r), 'bandpass', r.range(700, 1100), 1.2), hit(0.001, 0.012)))) },
  jetLoop: {
    volume: 0.35,
    voices: 6,
    make: (r) => normalize(loopable(mix(1.3, [filter(noise(1.3, r), 'lowpass', (t) => 1100 + 200 * Math.sin(t * 2 * Math.PI)), 1], [filter(rumble(1.3, r), 'lowpass', 250), 0.8]), 0.3), 0.8),
  },
  thrustLoop: {
    volume: 0.4,
    voices: 6,
    make: (r) => normalize(loopable(mix(1.3, [filter(noise(1.3, r), 'bandpass', 700, 0.8), 0.7], [filter(rumble(1.3, r), 'lowpass', 180), 1]), 0.3), 0.8),
  },
  board: {
    volume: 0.45,
    voices: 2,
    make: (r) =>
      declick(normalize(mix(0.8, [shape(filter(noise(0.8, r), 'highpass', 3000), swell(0.02, 0.3, 0.45)), 0.5], [metal(0.8, 260, 0.12, r), 0.5, 0.45], [shape(osc(0.3, 'sine', 70), hit(0.002, 0.06)), 0.9, 0.45]))),
  },
  powerUp: {
    volume: 0.4,
    voices: 2,
    make: (r) => declick(normalize(mix(0.9, [shape(filter(osc(0.9, 'saw', (t) => 90 + 330 * (t / 0.9)), 'lowpass', (t) => 400 + 2000 * t), swell(0.05, 0.25, 0.9)), 1], [shape(filter(noise(0.9, r), 'highpass', 4000), swell(0.4, 0.2, 0.9)), 0.15]))),
  },
  recall: {
    volume: 0.45,
    voices: 2,
    make: (r) => declick(normalize(mix(0.8, [shape(osc(0.8, 'sine', (t) => 300 * 2 ** (t * 4)), swell(0.02, 0.3, 0.8)), 0.7], [shape(filter(noise(0.8, r), 'bandpass', (t) => 1000 + t * 6000, 3), swell(0.02, 0.3, 0.8)), 0.5]))),
  },

  // Pickups and progress
  pickup: { volume: 0.4, voices: 3, make: () => melody([[76, 1], [81, 0.9], [88, 0.8]], 0.06, 0.15) },
  heal: { volume: 0.35, voices: 2, make: () => melody([[72, 0.8], [79, 0.9], [84, 1]], 0.09, 0.3) },
  forceField: {
    volume: 0.45,
    voices: 2,
    make: (r) => declick(normalize(mix(0.6, [shape(osc(0.6, 'sine', (t) => 220 * 2 ** (t * 2.5)), swell(0.02, 0.15, 0.6)), 0.7], [shape(filter(noise(0.6, r), 'bandpass', (t) => 2500 + t * 3000, 6), swell(0.02, 0.2, 0.6)), 0.35]))),
  },
  shieldHit: { volume: 0.3, variants: 2, voices: 4, pitch: 0.1, make: (r) => electric(r, 0.14, 160) },
  smokePop: { volume: 0.5, variants: 2, voices: 2, make: (r) => whoosh(r, 0.9, 900, 300, 0.8) },
  empHit: { volume: 0.6, variants: 2, voices: 3, make: (r) => electric(r, 0.8, 55) },
  empty: { volume: 0.35, voices: 2, make: (r) => declick(normalize(mix(0.12, [metal(0.12, 2200, 0.01, r), 1], [shape(noise(0.12, r), hit(0.0005, 0.004)), 0.5]))) },
  levelUp: { volume: 0.5, voices: 1, make: () => melody([[72, 0.8], [76, 0.85], [79, 0.9], [84, 1]], 0.09, 0.4) },
  confirm: { volume: 0.35, voices: 2, make: () => melody([[79, 0.9], [86, 1]], 0.06, 0.12) },

  // Capture the flag
  flagTaken: { volume: 0.55, voices: 1, make: () => hornSeq([[62, 0, 0.18], [69, 0.2, 0.35]], 0.7) },
  flagDropped: { volume: 0.45, voices: 1, make: () => hornSeq([[57, 0, 0.4]], 0.6) },
  flagReturned: { volume: 0.5, voices: 1, make: () => hornSeq([[69, 0, 0.18], [62, 0.2, 0.35]], 0.7) },
  flagCaptured: { volume: 0.6, voices: 1, make: () => hornSeq([[60, 0, 0.15], [64, 0.16, 0.15], [67, 0.32, 0.15], [72, 0.48, 0.6]], 1.2) },

  // Wildlife
  tiger: { volume: 0.6, variants: 3, voices: 2, pitch: 0.08, make: (r) => growl(r, 0.9, r.range(85, 110), 900, 0.3) },
  scorpion: {
    volume: 0.45,
    variants: 3,
    voices: 3,
    pitch: 0.1,
    make: (r) => {
      const out = buffer(0.45);
      for (let i = 0; i < 9; i++) mixInto(out, shape(filter(noise(0.03, r), 'bandpass', r.range(2500, 4500), 4), hit(0.0005, 0.006)), r.range(0.5, 1), i * 0.035 + r.range(0, 0.01));
      mixInto(out, shape(filter(noise(0.45, r), 'highpass', 4000), swell(0.05, 0.2, 0.45)), 0.25);
      return declick(normalize(out));
    },
  },
  alligator: {
    volume: 0.6,
    variants: 3,
    voices: 2,
    pitch: 0.08,
    make: (r) => {
      const out = buffer(0.8);
      mixInto(out, shape(filter(noise(0.5, r), 'bandpass', 2500, 0.8), swell(0.05, 0.2, 0.5)), 0.4);
      mixInto(out, shape(osc(0.25, 'sine', (t) => 140 * Math.exp(-t / 0.05) + 60), hit(0.001, 0.05)), 1, 0.5);
      mixInto(out, shape(filter(noise(0.25, r), 'lowpass', 1500), hit(0.0005, 0.015)), 0.8, 0.5);
      return declick(normalize(out));
    },
  },
  wolf: {
    volume: 0.55,
    variants: 3,
    voices: 3,
    pitch: 0.1,
    // A snarl and a snap of the jaws.
    make: (r) => {
      const out = buffer(0.55);
      mixInto(out, growl(r, 0.45, r.range(150, 190), 1400, 0.45), 0.9);
      mixInto(out, shape(filter(noise(0.05, r), 'bandpass', 2600, 2), hit(0.0005, 0.02)), 0.7, 0.42);
      return declick(normalize(out));
    },
  },
  rat: {
    volume: 0.4,
    variants: 3,
    voices: 4,
    pitch: 0.12,
    // Two or three sharp squeaks.
    make: (r) => {
      const out = buffer(0.32);
      const n = Math.floor(r.range(2, 4));
      for (let i = 0; i < n; i++) {
        const f = r.range(2600, 3600);
        mixInto(out, shape(osc(0.06, 'sine', (t) => f + 900 * Math.sin(t * 70)), swell(0.005, 0.03, 0.06)), r.range(0.6, 1), i * 0.09);
      }
      mixInto(out, shape(filter(noise(0.05, r), 'highpass', 5000), hit(0.0005, 0.01)), 0.3, 0.02);
      return declick(normalize(out));
    },
  },
  creatureDeath: { volume: 0.5, variants: 3, voices: 2, pitch: 0.1, make: (r) => growl(r, 0.7, r.range(70, 90), 600, 0.5) },

  // Base Defense
  build: {
    volume: 0.5,
    voices: 2,
    make: (r) => {
      const out = buffer(0.9);
      for (let i = 0; i < 3; i++) mixInto(out, metal(0.3, r.range(500, 800), 0.05, r), 0.6, i * 0.12);
      mixInto(out, shape(filter(osc(0.5, 'saw', (t) => 110 + t * 200), 'lowpass', 900), swell(0.05, 0.2, 0.5)), 0.4, 0.38);
      return declick(normalize(out));
    },
  },
  sell: { volume: 0.4, voices: 2, make: () => melody([[88, 0.8], [93, 1]], 0.05, 0.15) },
  tesla: { volume: 0.55, variants: 3, voices: 3, make: (r) => electric(r, 0.45, 110) },
  alarm: { volume: 0.28, voices: 1, make: () => declick(normalize(mix(0.8, [tone(0.35, 76, 'square', 2200), 1], [tone(0.35, 71, 'square', 2200), 1, 0.4]), 0.7)) },
  raid: { volume: 0.55, voices: 1, make: () => hornSeq([[45, 0, 0.9], [44, 0.9, 0.9]], 2) },
  buildFail: { volume: 0.2, voices: 1, make: () => declick(normalize(tone(0.2, 43, 'square', 600), 0.7)) },

  // Match flow
  countdown: { volume: 0.35, voices: 1, make: () => declick(normalize(tone(0.14, 81, 'triangle', 6000), 0.7)) },
  go: { volume: 0.6, voices: 1, make: () => declick(normalize(mix(0.6, [tone(0.5, 88, 'triangle', 6000), 1], [tone(0.5, 76, 'triangle', 6000), 0.5]), 0.7)) },
  victory: {
    volume: 0.7,
    voices: 1,
    make: () => hornSeq([[60, 0, 0.2], [64, 0.2, 0.2], [67, 0.4, 0.2], [72, 0.6, 0.9], [67, 0.6, 0.9], [64, 0.6, 0.9]], 1.9),
  },
  defeat: { volume: 0.65, voices: 1, make: () => hornSeq([[67, 0, 0.35], [63, 0.35, 0.35], [60, 0.7, 1.1], [55, 0.7, 1.1]], 2) },

  // Menus
  uiClick: { volume: 0.3, voices: 3, make: (r) => declick(normalize(mix(0.04, [shape(osc(0.04, 'triangle', 1500), hit(0.0005, 0.008)), 1], [shape(noise(0.04, r), hit(0.0005, 0.002)), 0.3]), 0.7)) },
} satisfies Record<string, SoundDef>;

export type SoundName = keyof typeof SOUNDS;

/** Background loops per environment (made seamless). */
export const AMBIENCE = {
  jungle: (r: Rand) => {
    const len = 9;
    const out = buffer(len);
    // Insects: a high hiss pulsing (periods fit the loop exactly).
    mixInto(out, shape(filter(noise(len, r), 'bandpass', 5200, 6), (t) => 0.5 + 0.5 * Math.sin((t * 2 * Math.PI * 36) / len) ** 2), 0.35);
    // Birds: short chirps here and there.
    for (let i = 0; i < 10; i++) {
      const start = r.range(0, len - 0.6);
      const f = r.range(2400, 4200);
      const chirps = Math.floor(r.range(2, 5));
      for (let c = 0; c < chirps; c++) mixInto(out, shape(osc(0.09, 'sine', (t) => f + 1200 * Math.sin(t * 60)), swell(0.01, 0.05, 0.09)), r.range(0.12, 0.25), start + c * 0.12);
    }
    mixInto(out, filter(rumble(len, r), 'lowpass', 200), 0.2);
    return normalize(loopable(out, 1), 0.6);
  },
  desert: (r: Rand) => {
    const len = 10;
    const wind = filter(noise(len, r), 'bandpass', (t) => 500 + 350 * Math.sin((t * 2 * Math.PI * 2) / len) + 150 * Math.sin((t * 2 * Math.PI * 5) / len), 0.9);
    shape(wind, (t) => 0.55 + 0.45 * Math.sin((t * 2 * Math.PI * 3) / len));
    const out = mix(len, [wind, 1], [filter(rumble(len, r), 'lowpass', 150), 0.4]);
    return normalize(loopable(out, 1.5), 0.6);
  },
  snow: (r: Rand) => {
    const len = 10;
    // Cold wind: a soft low gust and a thin high whistle, rising and falling.
    const gust = filter(noise(len, r), 'bandpass', (t) => 380 + 260 * Math.sin((t * 2 * Math.PI * 2) / len) + 90 * Math.sin((t * 2 * Math.PI * 7) / len), 0.8);
    shape(gust, (t) => 0.5 + 0.5 * Math.sin((t * 2 * Math.PI * 3) / len) ** 2);
    const whistle = filter(noise(len, r), 'bandpass', (t) => 1900 + 400 * Math.sin((t * 2 * Math.PI * 4) / len), 9);
    shape(whistle, (t) => 0.3 + 0.7 * Math.sin((t * 2 * Math.PI * 2) / len + 1) ** 4);
    const out = mix(len, [gust, 1], [whistle, 0.25], [filter(rumble(len, r), 'lowpass', 120), 0.3]);
    return normalize(loopable(out, 1.5), 0.55);
  },
  city: (r: Rand) => {
    const len = 12;
    // Distant traffic: a low hum that swells and fades as cars pass.
    const traffic = filter(noise(len, r), 'bandpass', (t) => 220 + 80 * Math.sin((t * 2 * Math.PI * 3) / len), 0.7);
    shape(traffic, (t) => 0.55 + 0.45 * Math.sin((t * 2 * Math.PI * 4) / len + 0.5) ** 2);
    const out = mix(len, [traffic, 0.9], [filter(rumble(len, r), 'lowpass', 110), 0.5]);
    // A far-off siren wailing up and down, and a couple of horns.
    const siren = shape(osc(4.5, 'sine', (t) => 760 + 190 * Math.sin(t * 2 * Math.PI * 0.45)), swell(1.2, 2, 4.5));
    mixInto(out, filter(siren, 'lowpass', 1400), 0.07, 3.5);
    for (let i = 0; i < 2; i++) mixInto(out, filter(horn(0.35, r.range(380, 460)), 'lowpass', 1200), 0.06, r.range(0.5, len - 1));
    return normalize(loopable(out, 1.5), 0.55);
  },
  swamp: (r: Rand) => {
    const len = 9;
    const out = buffer(len);
    mixInto(out, filter(noise(len, r), 'bandpass', 3800, 4), 0.12);
    // Frogs: low croaks.
    for (let i = 0; i < 9; i++) {
      const start = r.range(0, len - 0.6);
      const f = r.range(90, 160);
      const croak = shape(filter(osc(0.35, 'saw', f), 'bandpass', f * 4, 3), (t) => swell(0.02, 0.1, 0.35)(t) * (0.5 + 0.5 * Math.sin(t * 2 * Math.PI * 28)));
      mixInto(out, croak, r.range(0.3, 0.6), start);
    }
    mixInto(out, filter(rumble(len, r), 'lowpass', 220), 0.25);
    return normalize(loopable(out, 1), 0.6);
  },
} as const;

/** Builds every variant of a sound. */
export function buildSound(name: SoundName): Buf[] {
  const def: SoundDef = SOUNDS[name];
  const seed = [...name].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);
  return Array.from({ length: def.variants ?? 1 }, (_, i) => def.make(new Rand(seed + i * 7919)));
}
