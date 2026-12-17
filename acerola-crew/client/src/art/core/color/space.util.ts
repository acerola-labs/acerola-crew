// Pure conversions between the color representations the art code uses: RGBA bytes, hex strings and HSL.

/** A color as red, green, blue and alpha bytes (0-255). */
export type RGBA = readonly [number, number, number, number];

const MAX_BYTE = 255;
const DEGREES_PER_TURN = 360;
const SIXTH = 1 / 6;
const HALF = 1 / 2;
const TWO_THIRDS = 2 / 3;
const THIRD = 1 / 3;
const HALF_LIGHTNESS = 0.5;

/** Limits a number to the 0-1 range. */
export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function hexByte(value: number): string {
  return Math.round(Math.max(0, Math.min(MAX_BYTE, value)))
    .toString(16)
    .padStart(2, '0');
}

/** Formats red, green, blue (and an optional alpha below 255) as '#rrggbb' or '#rrggbbaa', clamping and rounding each channel. */
export function toHex(red: number, green: number, blue: number, alpha = MAX_BYTE): string {
  const rgb = `#${hexByte(red)}${hexByte(green)}${hexByte(blue)}`;
  return alpha >= MAX_BYTE ? rgb : `${rgb}${hexByte(alpha)}`;
}

/** Hue in degrees of an RGB color whose channels were scaled to 0-1, given its brightest channel and the spread. */
function hueOf(channels: { red: number; green: number; blue: number; max: number; spread: number }): number {
  const { red, green, blue, max, spread } = channels;
  if (max === red) return (green - blue) / spread + (green < blue ? 6 : 0);
  if (max === green) return (blue - red) / spread + 2;
  return (red - green) / spread + 4;
}

/** Converts RGB bytes to [hue in degrees, saturation 0-1, lightness 0-1]. */
export function rgbToHsl(red: number, green: number, blue: number): [number, number, number] {
  const redUnit = red / MAX_BYTE;
  const greenUnit = green / MAX_BYTE;
  const blueUnit = blue / MAX_BYTE;
  const max = Math.max(redUnit, greenUnit, blueUnit);
  const min = Math.min(redUnit, greenUnit, blueUnit);
  const lightness = (max + min) / 2;
  if (max === min) return [0, 0, lightness];
  const spread = max - min;
  const saturation = lightness > HALF_LIGHTNESS ? spread / (2 - max - min) : spread / (max + min);
  const hue = hueOf({ red: redUnit, green: greenUnit, blue: blueUnit, max, spread });
  return [hue * 60, saturation, lightness];
}

/** One RGB channel (0-1) of an HSL color, for the channel whose hue offset is `turn` (a fraction of a full turn). */
function hueToChannel(low: number, high: number, turn: number): number {
  let wrapped = turn;
  if (wrapped < 0) wrapped += 1;
  if (wrapped > 1) wrapped -= 1;
  if (wrapped < SIXTH) return low + (high - low) * 6 * wrapped;
  if (wrapped < HALF) return high;
  if (wrapped < TWO_THIRDS) return low + (high - low) * (TWO_THIRDS - wrapped) * 6;
  return low;
}

/** Converts hue (degrees, any value), saturation and lightness (0-1) to RGB bytes. */
export function hslToRgb(h: number, saturation: number, lightness: number): [number, number, number] {
  const hue = (((h % DEGREES_PER_TURN) + DEGREES_PER_TURN) % DEGREES_PER_TURN) / DEGREES_PER_TURN;
  if (saturation === 0) {
    const gray = Math.round(lightness * MAX_BYTE);
    return [gray, gray, gray];
  }
  const high = lightness < HALF_LIGHTNESS ? lightness * (1 + saturation) : lightness + saturation - lightness * saturation;
  const low = 2 * lightness - high;
  return [
    Math.round(hueToChannel(low, high, hue + THIRD) * MAX_BYTE),
    Math.round(hueToChannel(low, high, hue) * MAX_BYTE),
    Math.round(hueToChannel(low, high, hue - THIRD) * MAX_BYTE),
  ];
}
