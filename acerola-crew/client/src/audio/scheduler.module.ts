// Sound scheduler (pure): decides whether a sound plays now and how loud, according to the preference
// (master switch, master volume, categories), the visible tab and the rate limits.
import type { SoundCueKind } from '../world/api.module';

/** Categories the user turns on/off in the settings. */
export type SoundCategory = 'alerts' | 'keys' | 'elevator' | 'social';
/** Sounds: the "needs you" bell, the "task done" pop and the ambient ones. */
export type SoundKind = 'chime' | 'pop' | SoundCueKind;

/** Every sound category, in the order the settings list them. */
export const SOUND_CATEGORIES: readonly SoundCategory[] = ['alerts', 'keys', 'elevator', 'social'];

/** The category that switches each sound on or off. */
export const CATEGORY_OF: Readonly<Record<SoundKind, SoundCategory>> = {
  chime: 'alerts',
  pop: 'alerts',
  keys: 'keys',
  elevator: 'elevator',
  pingpong: 'social',
  table: 'social',
  arcade: 'social',
};

/** Minimum interval (ms) between two sounds of the same channel. */
export const MIN_GAP_MS: Readonly<Record<SoundKind, number>> = {
  chime: 1_200,
  pop: 1_200,
  keys: 600,
  elevator: 1_500,
  pingpong: 200,
  table: 200,
  arcade: 450,
};

/** The bell and the pop share one channel (one does not trample the other). */
const CHANNEL: Readonly<Record<SoundKind, string>> = {
  chime: 'alerts',
  pop: 'alerts',
  keys: 'keys',
  elevator: 'elevator',
  pingpong: 'pingpong',
  table: 'pingpong',
  arcade: 'arcade',
};

/** Global ceiling: at most this many sounds per second (the alert bell always passes). */
export const MAX_PER_SECOND = 7;

/** Window (ms) over which MAX_PER_SECOND is counted. */
const RATE_WINDOW_MS = 1_000;

/** Gains at or below this are inaudible and skipped. */
const MIN_AUDIBLE_GAIN = 0.0005;

/** The user's sound preferences: master volume and one switch per category. */
export interface SoundSettings {
  /** Master volume (0-1). */
  volume: number;
  alerts: boolean;
  keys: boolean;
  elevator: boolean;
  social: boolean;
}

/** Sound preferences of a fresh install: everything on at 60%. */
export const DEFAULT_SOUND_SETTINGS: SoundSettings = { volume: 0.6, alerts: true, keys: true, elevator: true, social: true };

/** `value` when it is a boolean, otherwise `fallback`. */
function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** Validates field by field (a corrupted preference falls back to the default). */
export function sanitizeSoundSettings(raw: unknown): SoundSettings {
  const stored = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const defaults = DEFAULT_SOUND_SETTINGS;
  const volume =
    typeof stored.volume === 'number' && Number.isFinite(stored.volume) ? Math.min(1, Math.max(0, stored.volume)) : defaults.volume;
  return {
    volume,
    alerts: booleanOr(stored.alerts, defaults.alerts),
    keys: booleanOr(stored.keys, defaults.keys),
    elevator: booleanOr(stored.elevator, defaults.elevator),
    social: booleanOr(stored.social, defaults.social),
  };
}

/** Master volume curve: the slider feels perceptually linear. */
export function masterGain(volume: number): number {
  const clamped = Math.min(1, Math.max(0, volume));
  return clamped * clamped;
}

/** Extras for one scheduling decision. */
export interface DecideOptions {
  /** The tab is hidden: only the "needs you" bell may play. */
  hidden?: boolean;
  /** Proximity suggested by the world (0-1). */
  gain?: number;
}

/** Decides whether a sound plays right now and how loud, from the preferences, tab visibility and rate limits. */
export class SoundScheduler {
  private enabled = false;
  private settings: SoundSettings = { ...DEFAULT_SOUND_SETTINGS };
  private lastPlayedAt = new Map<string, number>();
  private recentPlays: number[] = [];

  /** Applies the master switch and the user's preferences. */
  configure(enabled: boolean, settings: SoundSettings): void {
    this.enabled = enabled;
    this.settings = settings;
  }

  /** Is the sound allowed by the preferences (master switch, category and volume)? */
  allowed(kind: SoundKind): boolean {
    return this.enabled && this.settings.volume > 0 && this.settings[CATEGORY_OF[kind]];
  }

  /** Too soon after the last sound of the channel, or over the global per-second ceiling (the bell ignores the ceiling)? */
  private isThrottled(kind: SoundKind, now: number): boolean {
    const previous = this.lastPlayedAt.get(CHANNEL[kind]);
    if (previous !== undefined && now - previous < MIN_GAP_MS[kind]) return true;
    while (this.recentPlays.length && now - this.recentPlays[0] >= RATE_WINDOW_MS) this.recentPlays.shift();
    return kind !== 'chime' && this.recentPlays.length >= MAX_PER_SECOND;
  }

  /**
   * Final gain (0-1) to play `kind` now, or null if it must not play. With the tab hidden only the
   * "needs you" bell plays. `gain` is the proximity suggested by the world.
   */
  decide(kind: SoundKind, now: number, options: DecideOptions = {}): number | null {
    if (!this.allowed(kind)) return null;
    if (options.hidden && kind !== 'chime') return null;
    if (this.isThrottled(kind, now)) return null;
    const gain = masterGain(this.settings.volume) * Math.min(1, Math.max(0, options.gain ?? 1));
    if (gain <= MIN_AUDIBLE_GAIN) return null;
    const channel = CHANNEL[kind];
    this.lastPlayedAt.set(channel, now);
    this.recentPlays.push(now);
    return gain;
  }
}
