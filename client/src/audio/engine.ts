import { type Buf, Rand, SAMPLE_RATE } from './dsp.ts';
import { AMBIENCE, SOUNDS, type SoundDef, type SoundName, buildSound } from './sounds.ts';

/** Volume settings (0..1 each), saved in the browser. */
export interface AudioPrefs {
  master: number;
  music: number;
  effects: number;
  muted: boolean;
}

const PREFS_KEY = 'mech-arena-audio';
const DEFAULT_PREFS: AudioPrefs = { master: 0.8, music: 0.5, effects: 0.8, muted: false };
/** Most sounds playing at once, all kinds together. */
const MAX_VOICES = 48;

export function loadAudioPrefs(): AudioPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<AudioPrefs>;
    const level = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d);
    return {
      master: level(raw.master, DEFAULT_PREFS.master),
      music: level(raw.music, DEFAULT_PREFS.music),
      effects: level(raw.effects, DEFAULT_PREFS.effects),
      muted: raw.muted === true,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export interface PlayOptions {
  /** Where it happens on the map; leave out for sounds that aren't anywhere (UI, alerts, your own). */
  x?: number;
  y?: number;
  /** Extra loudness factor. */
  volume?: number;
  /** Playback speed / pitch factor. */
  rate?: number;
  /** Start this many seconds from now. */
  delay?: number;
}

interface Loop {
  src: AudioBufferSourceNode;
  gain: GainNode;
  pan: StereoPannerNode;
  touched: boolean;
}

/**
 * Plays the game's sounds through one Web Audio context. Browsers only allow sound after the
 * player has clicked or pressed a key, so the context starts at the first one. Sounds on the map
 * get quieter with distance from the middle of the screen and pan left/right.
 */
export class AudioEngine {
  ctx: AudioContext | null = null;
  prefs: AudioPrefs = loadAudioPrefs();
  private masterGain!: GainNode;
  private effectsGain!: GainNode;
  /** Music goes here (see Music). */
  musicGain!: GainNode;
  private ambienceGain!: GainNode;
  private readonly buffers = new Map<SoundName, AudioBuffer[]>();
  private readonly voices = new Map<SoundName, number>();
  private totalVoices = 0;
  private readonly lastStart = new Map<SoundName, { at: number; x: number; y: number }>();
  private readonly loops = new Map<string, Loop>();
  private ambience: { name: string; src: AudioBufferSourceNode } | null = null;
  private wantedAmbience: keyof typeof AMBIENCE | null = null;
  private readonly rng = new Rand(12345);
  private readonly onReady: (() => void)[] = [];
  /** The middle of the screen on the map, and how far it reaches (half the visible width). */
  private listener = { x: 0, y: 0, reach: 800 };

  constructor() {
    if (typeof window === 'undefined') return;
    const unlock = () => this.start();
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  /** Creates (or wakes) the audio context. Called on the first click or key press. */
  private start(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.masterGain = ctx.createGain();
    this.masterGain.connect(ctx.destination);
    // Effects through a compressor, so a big fight is loud but doesn't clip.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    comp.connect(this.masterGain);
    this.effectsGain = ctx.createGain();
    this.effectsGain.connect(comp);
    this.ambienceGain = ctx.createGain();
    this.ambienceGain.gain.value = 0.22;
    this.ambienceGain.connect(this.effectsGain);
    this.musicGain = ctx.createGain();
    this.musicGain.connect(this.masterGain);
    this.applyPrefs();
    if (this.wantedAmbience) this.setAmbience(this.wantedAmbience);
    for (const f of this.onReady.splice(0)) f();
    // Build every sound in the background, one at a time (the most common first), so playing one
    // for the first time doesn't stall a frame. Usually done while still in the lobby.
    const common: SoundName[] = ['uiClick', 'confirm', 'rifle', 'mgLight', 'mgHeavy', 'stepLight', 'stepMedium', 'stepHeavy', 'pilotStep', 'explosionSmall', 'metalHit', 'dirtHit', 'woodHit'];
    const queue = [...common, ...(Object.keys(SOUNDS) as SoundName[]).filter((n) => !common.includes(n))];
    const next = () => {
      const name = queue.shift();
      if (!name) return;
      this.buffersFor(name);
      setTimeout(next, 15);
    };
    setTimeout(next, 0);
  }

  get ready(): boolean {
    return this.ctx !== null;
  }

  /** Runs `f` once sound is available (straight away if it already is). */
  whenReady(f: () => void): void {
    if (this.ctx) f();
    else this.onReady.push(f);
  }

  setPrefs(p: Partial<AudioPrefs>): void {
    this.prefs = { ...this.prefs, ...p };
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
    } catch {
      // Storage blocked: the change still applies until the page closes.
    }
    this.applyPrefs();
  }

  toggleMute(): boolean {
    this.setPrefs({ muted: !this.prefs.muted });
    return this.prefs.muted;
  }

  private applyPrefs(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const p = this.prefs;
    // Squared: sliders feel even (loudness is logarithmic).
    this.masterGain.gain.setTargetAtTime(p.muted ? 0 : p.master ** 2, t, 0.03);
    this.effectsGain.gain.setTargetAtTime(p.effects ** 2, t, 0.03);
    this.musicGain.gain.setTargetAtTime(p.music ** 2, t, 0.03);
  }

  /** Where the camera is: call every frame with the middle of the view and half its width. */
  setListener(x: number, y: number, halfWidth: number): void {
    this.listener = { x, y, reach: Math.max(300, halfWidth) };
  }

  /** Loudness (0..1) and pan (-1..1) of something at (x, y). */
  placement(x: number, y: number): { gain: number; pan: number } {
    const { reach } = this.listener;
    const dx = x - this.listener.x;
    const dy = (y - this.listener.y) * 1.3; // the view is wider than tall
    const d = Math.hypot(dx, dy);
    const near = reach * 0.45;
    const far = reach * 2.4;
    let gain = d <= near ? 1 : d >= far ? 0 : ((far - d) / (far - near)) ** 1.6;
    gain = Math.max(0, Math.min(1, gain));
    return { gain, pan: Math.max(-1, Math.min(1, dx / reach)) * 0.75 };
  }

  private buffersFor(name: SoundName): AudioBuffer[] {
    let bufs = this.buffers.get(name);
    if (!bufs && this.ctx) {
      bufs = buildSound(name).map((b) => this.toAudioBuffer(b));
      this.buffers.set(name, bufs);
    }
    return bufs ?? [];
  }

  private toAudioBuffer(b: Buf): AudioBuffer {
    const ab = this.ctx!.createBuffer(1, b.length, SAMPLE_RATE);
    ab.copyToChannel(b as Float32Array<ArrayBuffer>, 0);
    return ab;
  }

  /** Plays a sound once. Returns false if it was skipped (too far, too many, or no sound yet). */
  play(name: SoundName, o: PlayOptions = {}): boolean {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.prefs.muted) return false;
    const def: SoundDef = SOUNDS[name];
    let gain = def.volume * (o.volume ?? 1);
    let pan = 0;
    if (o.x !== undefined && o.y !== undefined) {
      const at = this.placement(o.x, o.y);
      gain *= at.gain;
      pan = at.pan;
    }
    if (gain < 0.01) return false;
    if ((this.voices.get(name) ?? 0) >= (def.voices ?? 6) || this.totalVoices >= MAX_VOICES) return false;
    // The same sound at the same spot in the same instant (shotgun pellets, salvos): play it once.
    const now = ctx.currentTime + (o.delay ?? 0);
    const last = this.lastStart.get(name);
    if (last && Math.abs(now - last.at) < 0.025 && Math.hypot((o.x ?? 0) - last.x, (o.y ?? 0) - last.y) < 60) return false;
    this.lastStart.set(name, { at: now, x: o.x ?? 0, y: o.y ?? 0 });

    const bufs = this.buffersFor(name);
    if (bufs.length === 0) return false;
    const src = ctx.createBufferSource();
    src.buffer = bufs[Math.floor(this.rng.next() * bufs.length)];
    const spread = def.pitch ?? 0;
    src.playbackRate.value = (o.rate ?? 1) * (1 + this.rng.bi() * spread);
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(g).connect(p).connect(this.effectsGain);
    this.voices.set(name, (this.voices.get(name) ?? 0) + 1);
    this.totalVoices++;
    src.onended = () => {
      this.voices.set(name, (this.voices.get(name) ?? 1) - 1);
      this.totalVoices--;
      p.disconnect();
    };
    src.start(now);
    return true;
  }

  /**
   * Keeps a looping sound going (a jetpack, thrusters) for this frame. Call every frame while it
   * should play; loops not kept going fade out at `endFrame`.
   */
  keepLoop(key: string, name: SoundName, o: { x?: number; y?: number; volume?: number; rate?: number } = {}): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    let gain = SOUNDS[name].volume * (o.volume ?? 1);
    let pan = 0;
    if (o.x !== undefined && o.y !== undefined) {
      const at = this.placement(o.x, o.y);
      gain *= at.gain;
      pan = at.pan;
    }
    let loop = this.loops.get(key);
    if (!loop) {
      if (gain < 0.01) return;
      const bufs = this.buffersFor(name);
      if (bufs.length === 0) return;
      const src = ctx.createBufferSource();
      src.buffer = bufs[0];
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = 0;
      const p = ctx.createStereoPanner();
      src.connect(g).connect(p).connect(this.effectsGain);
      // Start at a random point so several loops don't phase together.
      src.start(ctx.currentTime, this.rng.next() * src.buffer.duration);
      loop = { src, gain: g, pan: p, touched: true };
      this.loops.set(key, loop);
    }
    loop.touched = true;
    const t = ctx.currentTime;
    loop.gain.gain.setTargetAtTime(gain, t, 0.05);
    loop.pan.pan.setTargetAtTime(pan, t, 0.05);
    if (o.rate) loop.src.playbackRate.setTargetAtTime(o.rate, t, 0.1);
  }

  /** Fades out loops that weren't kept going this frame. */
  endFrame(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const [key, loop] of this.loops) {
      if (loop.touched) {
        loop.touched = false;
        continue;
      }
      loop.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
      loop.src.stop(ctx.currentTime + 0.4);
      this.loops.delete(key);
    }
  }

  /** Stops every loop at once (leaving a match). */
  stopLoops(): void {
    for (const loop of this.loops.values()) loop.touched = false;
    this.endFrame();
  }

  /** The background sound of an environment (null: none). */
  setAmbience(env: keyof typeof AMBIENCE | null): void {
    this.wantedAmbience = env;
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.ambience?.name === env) return;
    if (this.ambience) {
      const old = this.ambience.src;
      const fade = ctx.createGain();
      old.disconnect();
      old.connect(fade).connect(this.ambienceGain);
      fade.gain.setValueAtTime(1, ctx.currentTime);
      fade.gain.linearRampToValueAtTime(0, ctx.currentTime + 1);
      old.stop(ctx.currentTime + 1.1);
      this.ambience = null;
    }
    if (!env) return;
    const src = ctx.createBufferSource();
    src.buffer = this.toAudioBuffer(AMBIENCE[env](new Rand(env.length * 31 + 7)));
    src.loop = true;
    const fade = ctx.createGain();
    fade.gain.setValueAtTime(0, ctx.currentTime);
    fade.gain.linearRampToValueAtTime(1, ctx.currentTime + 2);
    src.connect(fade).connect(this.ambienceGain);
    src.start();
    this.ambience = { name: env, src };
  }
}

/** The one audio engine for the whole game. */
export const audio = new AudioEngine();
