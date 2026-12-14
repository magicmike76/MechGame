/**
 * Player preferences (not match settings): controller feel and what the screen shows. Saved in
 * the browser. Sound volumes live with the sound engine (audio/engine.ts).
 */
export type AimAssist = 'off' | 'low' | 'normal' | 'strong';
export type AimReach = 'short' | 'normal' | 'far';

export interface Prefs {
  aimAssist: AimAssist;
  aimReach: AimReach;
  rumble: boolean;
  screenShake: boolean;
  damageNumbers: boolean;
  /** The controls panel open when a match starts. */
  helpAtStart: boolean;
  /** Map seed and frames per second in the corner. */
  showInfo: boolean;
}

export const AIM_ASSISTS: readonly AimAssist[] = ['off', 'low', 'normal', 'strong'];
export const AIM_REACHES: readonly AimReach[] = ['short', 'normal', 'far'];

/** How wide the aim assist looks (× the normal angle) and how hard it pulls (0..1). */
export const AIM_ASSIST_STRENGTH: Record<AimAssist, { angle: number; pull: number }> = {
  off: { angle: 0, pull: 0 },
  low: { angle: 0.6, pull: 0.5 },
  normal: { angle: 1, pull: 0.85 },
  strong: { angle: 1.5, pull: 1 },
};
/** A full push of the right stick reaches this share of the way to the edge of the view. */
export const AIM_REACH_SCALE: Record<AimReach, number> = { short: 0.6, normal: 0.85, far: 1 };

const DEFAULTS: Prefs = { aimAssist: 'normal', aimReach: 'normal', rumble: true, screenShake: true, damageNumbers: true, helpAtStart: true, showInfo: true };
const KEY = 'mech-arena-prefs';

function load(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Prefs, unknown>>;
    const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
    return {
      aimAssist: AIM_ASSISTS.includes(raw.aimAssist as AimAssist) ? (raw.aimAssist as AimAssist) : DEFAULTS.aimAssist,
      aimReach: AIM_REACHES.includes(raw.aimReach as AimReach) ? (raw.aimReach as AimReach) : DEFAULTS.aimReach,
      rumble: bool(raw.rumble, DEFAULTS.rumble),
      screenShake: bool(raw.screenShake, DEFAULTS.screenShake),
      damageNumbers: bool(raw.damageNumbers, DEFAULTS.damageNumbers),
      helpAtStart: bool(raw.helpAtStart, DEFAULTS.helpAtStart),
      showInfo: bool(raw.showInfo, DEFAULTS.showInfo),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

/** The current preferences (read them where they're used; they can change mid-match). */
export const prefs: Prefs = load();

export function setPrefs(change: Partial<Prefs>): void {
  Object.assign(prefs, change);
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Storage blocked: applies until the page closes.
  }
}

export function resetPrefs(): void {
  setPrefs({ ...DEFAULTS });
}
