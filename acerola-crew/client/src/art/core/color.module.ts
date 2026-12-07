// Pure color utilities: mixing, shading and ramps with hue shifting. Shadows lean towards blue (cold) and highlights towards
// yellow (warm), as in traditional pixel art. Parsing and the color-space conversions live in color-parse.util.ts and
// color-space.util.ts and are re-exported here, so the rest of the art code has a single color entry point.
import { parseColor } from './color-parse.util';
import { clamp01, hslToRgb, rgbToHsl, toHex } from './color-space.util';

export { parseColor } from './color-parse.util';
export { clamp01, hslToRgb, rgbToHsl, toHex, type RGBA } from './color-space.util';

const MAX_BYTE = 255;
const DEGREES_PER_TURN = 360;
const HALF_TURN = 180;

/** How a shade pulls the color: towards which hue, by how many degrees per unit of lightness, and how saturation reacts. */
interface HueShift {
  targetHue: number;
  maxDegrees: number;
  saturationPerUnit: number;
}

/** Darkening goes towards blue-violet and gains saturation. */
const SHADOW_SHIFT: HueShift = { targetHue: 235, maxDegrees: 55, saturationPerUnit: 0.12 };
/** Lightening goes towards yellow and loses a little saturation. */
const LIGHT_SHIFT: HueShift = { targetHue: 48, maxDegrees: 35, saturationPerUnit: -0.05 };

const shadeCache = new Map<string, string>();

/** Moves the hue `h` towards `target` by at most `degrees` (shortest way around the wheel). */
function towardHue(h: number, target: number, degrees: number): number {
  let delta = ((target - h + 540) % DEGREES_PER_TURN) - HALF_TURN;
  if (Math.abs(delta) < degrees) return target;
  delta = Math.sign(delta) * degrees;
  return (h + delta + DEGREES_PER_TURN) % DEGREES_PER_TURN;
}

/**
 * Lightens (k > 0) or darkens (k < 0) a color by `k` of HSL lightness, shifting the hue: shadows go to blue-violet and lights to
 * yellow. Keeps the alpha.
 */
export function shade(color: string, k: number): string {
  if (k === 0) return color;
  const key = `${color}|${k}`;
  const cached = shadeCache.get(key);
  if (cached) return cached;
  const [red, green, blue, alpha] = parseColor(color);
  const [hue, saturation, lightness] = rgbToHsl(red, green, blue);
  const amount = Math.abs(k);
  const shift = k < 0 ? SHADOW_SHIFT : LIGHT_SHIFT;
  const shiftedHue = towardHue(hue, shift.targetHue, amount * shift.maxDegrees * Math.min(1, saturation * 2 + 0.2));
  const shiftedSaturation = clamp01(saturation + amount * shift.saturationPerUnit);
  const [newRed, newGreen, newBlue] = hslToRgb(shiftedHue, shiftedSaturation, clamp01(lightness + k));
  const shaded = toHex(newRed, newGreen, newBlue, alpha);
  shadeCache.set(key, shaded);
  return shaded;
}

function lerp(from: number, target: number, amount: number): number {
  return from + (target - from) * amount;
}

/** Linear mix of two colors, alpha included (amount = 0 gives `start`, amount = 1 gives `end`; clamped to 0-1). */
export function mix(start: string, end: string, amount: number): string {
  const from = parseColor(start);
  const target = parseColor(end);
  const ratio = clamp01(amount);
  return toHex(
    lerp(from[0], target[0], ratio),
    lerp(from[1], target[1], ratio),
    lerp(from[2], target[2], ratio),
    lerp(from[3], target[3], ratio),
  );
}

/** The same color with another alpha (0-1). */
export function withAlpha(color: string, alpha: number): string {
  const [red, green, blue] = parseColor(color);
  return toHex(red, green, blue, Math.round(clamp01(alpha) * MAX_BYTE));
}

/** Approximate relative luminance (0-1). */
export function luminance(color: string): number {
  const [red, green, blue] = parseColor(color);
  return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / MAX_BYTE;
}

/** Adjusts saturation, lightness and hue directly (additive deltas, no hue shifting towards cold or warm). */
export function tone(color: string, delta: { s?: number; l?: number; h?: number }): string {
  const [red, green, blue, alpha] = parseColor(color);
  const [hue, saturation, lightness] = rgbToHsl(red, green, blue);
  const [newRed, newGreen, newBlue] = hslToRgb(
    hue + (delta.h ?? 0),
    clamp01(saturation + (delta.s ?? 0)),
    clamp01(lightness + (delta.l ?? 0)),
  );
  return toHex(newRed, newGreen, newBlue, alpha);
}

/** A material's five-tone ramp: highlight, light, base, shadow and deep shadow. */
export interface Ramp {
  /** Highlight (two steps lighter than the base). */
  hi: string;
  /** Light (one step lighter). */
  lt: string;
  /** The base color itself. */
  base: string;
  /** Shadow (one step darker). */
  dk: string;
  /** Deep shadow (two steps darker). */
  dd: string;
}

const rampCache = new Map<string, Ramp>();

/** Builds (and caches) the five-tone ramp of a base color; `step` is the lightness distance between tones. */
export function ramp(base: string, step = 0.08): Ramp {
  const key = `${base}|${step}`;
  let tones = rampCache.get(key);
  if (!tones) {
    tones = {
      hi: shade(base, step * 2),
      lt: shade(base, step),
      base,
      dk: shade(base, -step),
      dd: shade(base, -step * 2),
    };
    rampCache.set(key, tones);
  }
  return tones;
}

/** The outline gray-blue every contour is pulled towards (never pure black). */
export const OUTLINE = '#272b3b';
const OUTLINE_DARKENING = -0.45;
const OUTLINE_PULL = 0.7;
const outlineCache = new Map<number, string>();

/** Outline color for a neighboring pixel: a very dark version of its color, pulled towards the standard gray-blue. */
export function outlineFor(red: number, green: number, blue: number): string {
  const key = (red << 16) | (green << 8) | blue;
  let outline = outlineCache.get(key);
  if (!outline) {
    outline = mix(shade(toHex(red, green, blue), OUTLINE_DARKENING), OUTLINE, OUTLINE_PULL);
    outlineCache.set(key, outline);
  }
  return outline;
}
