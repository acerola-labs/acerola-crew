// Day/night cycle (pure): the phase of the day, the light level and the multiply colors of the outdoors and of the interiors
// by local time, the effective hour (preference, `?hora=` from the URL) and the reading of that parameter.
// The drawing (light map, halos) lives in lighting.component.ts.
import type { DaylightMode } from '../api.module';

export type { DaylightMode };

/** Phase of the day (the values are the Portuguese names the rest of the app already matches on). */
export type DayPhase = 'madrugada' | 'amanhecer' | 'dia' | 'entardecer' | 'noite';

/** An [r, g, b] color, each channel 0..255. */
export type Rgb = readonly [number, number, number];

/** Light level and colors at one moment of the day. */
export interface Ambient {
  hour: number;
  phase: DayPhase;
  /** 0 = full day, 1 = dead of night. */
  night: number;
  /** 0..1: strength of the warm tone of dawn/dusk. */
  warm: number;
  /** Multiply over the outdoor area (lawn, street, gardens). */
  outside: Rgb;
  /** Multiply over lit interiors (occupied rooms, hallway, reception). */
  inside: Rgb;
  /** Multiply over empty common areas at night (watchman light). */
  dim: Rgb;
}

/** Hour used when the cycle is fixed on "always day". */
export const FIXED_DAY_HOUR = 13.5;
/** Hour used when the cycle is fixed on "always night". */
export const FIXED_NIGHT_HOUR = 22.5;

/** Neutral multiply color: leaves the picture unchanged. */
export const WHITE: Rgb = [255, 255, 255];
/** Lamp light (interiors at night). */
const LAMP: Rgb = [244, 220, 184];
/** Low sun coming through the windows (dawn/dusk). */
const SUN: Rgb = [255, 222, 184];
/** Empty common area at night: bluish half-light. */
const VIGIL: Rgb = [138, 144, 180];

/** One sky key of the day: the hour, how dark it is, how warm it is and the outdoor color. */
type SkyKey = readonly [hour: number, night: number, warm: number, outside: Rgb];

/**
 * Sky keys along the day. Linear interpolation, with the wrap past midnight continuous (0 h and 24 h equal). The small hours
 * are a bit darker than the start of the night; dawn goes through violet and pink, dusk through gold and orange down to the
 * twilight purple.
 */
const SKY_KEYS: readonly SkyKey[] = [
  [0, 1, 0, [70, 84, 140]],
  [4.5, 1, 0, [72, 86, 142]],
  [5.25, 0.86, 0.25, [104, 100, 156]],
  [5.9, 0.56, 0.8, [190, 146, 168]],
  [6.5, 0.2, 1, [255, 208, 174]],
  [7.25, 0, 0.35, [255, 238, 220]],
  [8, 0, 0, WHITE],
  [16.25, 0, 0, WHITE],
  [17.25, 0.04, 0.45, [255, 236, 206]],
  [18, 0.24, 1, [255, 202, 162]],
  [18.6, 0.55, 0.75, [194, 148, 164]],
  [19.25, 0.85, 0.3, [110, 108, 162]],
  [20, 1, 0, [80, 96, 150]],
  [24, 1, 0, [70, 84, 140]],
];

/** Hour (exclusive) at which each phase ends, in order; whatever comes after the last one is the night. */
const PHASE_ENDS: readonly (readonly [end: number, phase: DayPhase])[] = [
  [5, 'madrugada'],
  [7, 'amanhecer'],
  [17, 'dia'],
  [19, 'entardecer'],
];

/** How much of the low sun tints the lit interiors at full warmth. */
const SUN_TINT_STRENGTH = 0.55;

const clamp = (value: number, low: number, high: number): number => (value < low ? low : value > high ? high : value);

/** Hour normalized to [0, 24). */
export function wrapHour(hour: number): number {
  if (!Number.isFinite(hour)) return 0;
  return ((hour % 24) + 24) % 24;
}

/** Blends two colors (amount clamped to 0..1) and rounds each channel. */
export function mixRgb(from: Rgb, target: Rgb, amount: number): Rgb {
  const weight = clamp(amount, 0, 1);
  return [
    Math.round(from[0] + (target[0] - from[0]) * weight),
    Math.round(from[1] + (target[1] - from[1]) * weight),
    Math.round(from[2] + (target[2] - from[2]) * weight),
  ];
}

/** Phase of the day for an hour. */
export function phaseOf(hour: number): DayPhase {
  const wrapped = wrapHour(hour);
  return PHASE_ENDS.find(([end]) => wrapped < end)?.[1] ?? 'noite';
}

/** Index of the sky key that starts the segment containing `hour`. */
function segmentStart(hour: number): number {
  let index = 0;
  while (index < SKY_KEYS.length - 2 && SKY_KEYS[index + 1][0] <= hour) index++;
  return index;
}

/** Light level and colors from the fractional local hour (0-24). */
export function ambientAt(hour: number): Ambient {
  const wrapped = wrapHour(hour);
  const index = segmentStart(wrapped);
  const [startHour, startNight, startWarm, startColor] = SKY_KEYS[index];
  const [endHour, endNight, endWarm, endColor] = SKY_KEYS[index + 1];
  const along = (wrapped - startHour) / Math.max(1e-6, endHour - startHour);
  const night = startNight + (endNight - startNight) * along;
  const warm = startWarm + (endWarm - startWarm) * along;
  const outside = mixRgb(startColor, endColor, along);
  // lit interiors: warm lamp at night; by day, a breath of the low sun through the windows
  const inside = mixRgb(mixRgb(WHITE, LAMP, night), SUN, warm * (1 - night) * SUN_TINT_STRENGTH);
  const dim = mixRgb(WHITE, VIGIL, night);
  return { hour: wrapped, phase: phaseOf(wrapped), night, warm, outside, inside, dim };
}

/** Neutral ambient (full day): multiplying by it changes nothing. */
export function isNeutral(ambient: Ambient): boolean {
  return (
    ambient.night < 0.005 && ambient.outside[0] >= 254 && ambient.outside[1] >= 254 && ambient.outside[2] >= 254 && ambient.inside[2] >= 254
  );
}

/** Moves `current` toward `target` (smooth transition when the preference or the fixed hour changes). */
export function approachAmbient(current: Ambient, target: Ambient, amount: number): Ambient {
  const weight = clamp(amount, 0, 1);
  if (weight >= 1) return target;
  const lerp = (from: number, target: number) => from + (target - from) * weight;
  return {
    hour: target.hour,
    phase: target.phase,
    night: lerp(current.night, target.night),
    warm: lerp(current.warm, target.warm),
    outside: mixRgb(current.outside, target.outside, weight),
    inside: mixRgb(current.inside, target.inside, weight),
    dim: mixRgb(current.dim, target.dim, weight),
  };
}

/** Distance between two ambients (to know whether the transition is over). */
export function ambientDistance(first: Ambient, second: Ambient): number {
  let distance = Math.abs(first.night - second.night) * 255 + Math.abs(first.warm - second.warm) * 255;
  for (let i = 0; i < 3; i++) {
    distance +=
      Math.abs(first.outside[i] - second.outside[i]) +
      Math.abs(first.inside[i] - second.inside[i]) +
      Math.abs(first.dim[i] - second.dim[i]);
  }
  return distance;
}

/** Sun stripes through the north-wall windows: their length, horizontal lean and opacity. */
export interface Sunbeam {
  len: number;
  skew: number;
  alpha: number;
}

/**
 * Sun stripes through the north-wall windows: length on the floor (world px), horizontal lean per px descended (negative in the
 * morning: the sun comes from the east and the light falls to the west) and opacity. null outside sun hours. The stripes grow
 * with the low sun and are strongest in the early morning and the late afternoon.
 */
export function sunbeamAt(hour: number): Sunbeam | null {
  const wrapped = wrapHour(hour);
  if (wrapped <= 6.1 || wrapped >= 18.4) return null;
  // sun arc: 0 at sunrise (6 h) and sunset (18 h), 1 at noon
  const arc = clamp((wrapped - 6) / 12, 0, 1);
  const elevation = Math.sin(arc * Math.PI);
  const len = clamp(18 + (1 - elevation) * 70, 18, 88);
  const skew = clamp(-Math.cos(arc * Math.PI) * 0.9, -0.9, 0.9);
  // fades in and out near sunrise/sunset; peaks in the early morning and the late afternoon
  const edge = Math.min(clamp((wrapped - 6.1) / 0.6, 0, 1), clamp((18.4 - wrapped) / 0.6, 0, 1));
  const golden = Math.max(0, 1 - Math.abs(wrapped - 7.2) / 1.6, 1 - Math.abs(wrapped - 17.2) / 1.6);
  return { len: Math.round(len), skew, alpha: edge * (0.12 + 0.2 * golden) };
}

/** Matches `21`, `21:30`, `21h30`, `21h`: the hours and the optional minutes. */
const HOUR_PATTERN = /^\s*(\d{1,2})(?:\s*[:h]\s*(\d{2})?)?\s*$/i;

/** Reads the raw `hora` parameter of a query string (null if absent or unreadable). */
function rawHourParam(search: string): string | null {
  try {
    return new URLSearchParams(search).get('hora');
  } catch {
    return null;
  }
}

/**
 * Reads the hour parameter of the URL (`?hora=21:30`, `21h30`, `21h`, `21`, `6:05`). Returns the fractional hour (0-24) or
 * null if absent/invalid.
 */
export function parseHourParam(search: string | null | undefined): number | null {
  if (!search) return null;
  const raw = rawHourParam(search);
  if (raw === null) return null;
  const match = HOUR_PATTERN.exec(raw);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = match[2] === undefined ? 0 : Number(match[2]);
  if (hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) return null;
  return wrapHour(hours + minutes / 60);
}

/** Effective hour of the cycle: the forced one (URL/debugging) beats the preference; otherwise the local time. */
export function effectiveHour(mode: DaylightMode, override: number | null, date: Date): number {
  if (override !== null && Number.isFinite(override)) return wrapHour(override);
  if (mode === 'day') return FIXED_DAY_HOUR;
  if (mode === 'night') return FIXED_NIGHT_HOUR;
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
}

/** Cycle mode from the world options (`dayNight` is the old switch, still accepted). */
export function daylightModeOf(options: { daylight?: DaylightMode; dayNight: boolean }): DaylightMode {
  const { daylight } = options;
  if (daylight === 'auto' || daylight === 'day' || daylight === 'night') return daylight;
  return options.dayNight ? 'auto' : 'day';
}

/** CSS `rgb(r,g,b)` text for a color. */
export function rgbCss(color: Rgb): string {
  return `rgb(${color[0]},${color[1]},${color[2]})`;
}
