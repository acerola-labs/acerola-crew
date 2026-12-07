// Parses CSS color strings (hex, rgb(), hsl(), transparent) into RGBA bytes, with a cache because the art code asks for the
// same few hundred colors millions of times.
import { clamp01, hslToRgb, type RGBA } from './color-space.util';

const MAX_BYTE = 255;
/** What an unreadable color becomes: an obvious magenta instead of NaN or a silent black. */
const MAGENTA: RGBA = [255, 0, 255, 255];
const HEX_DIGITS = /^[0-9a-f]+$/;
/** `rgb(...)`, `rgba(...)`, `hsl(...)` or `hsla(...)`: the function name and its arguments. */
const FUNCTIONAL_NOTATION = /^(rgba?|hsla?)\(([^)]*)\)$/;
const ARGUMENT_SEPARATORS = /[\s,/]+/;

const parseCache = new Map<string, RGBA>();

/** '#rgb' and '#rgba': each digit is doubled. */
function parseShortHex(hex: string): RGBA {
  const channels = [...hex].map((digit) => parseInt(digit + digit, 16));
  return [channels[0], channels[1], channels[2], hex.length === 4 ? channels[3] : MAX_BYTE];
}

/** '#rrggbb' and '#rrggbbaa'. */
function parseLongHex(hex: string): RGBA {
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16);
  return [channel(0), channel(2), channel(4), hex.length === 8 ? channel(6) : MAX_BYTE];
}

/** Parser for each valid hex length (digits after the '#'). */
const HEX_PARSERS: Readonly<Partial<Record<number, (hex: string) => RGBA>>> = {
  3: parseShortHex,
  4: parseShortHex,
  6: parseLongHex,
  8: parseLongHex,
};

function parseHex(hex: string): RGBA {
  if (!HEX_DIGITS.test(hex)) return MAGENTA;
  return HEX_PARSERS[hex.length]?.(hex) ?? MAGENTA;
}

/** A number that may be a percentage (of `scale`); a missing argument counts as 1. */
function scaledNumber(text: string | undefined, scale: number): number {
  if (text === undefined) return 1;
  return text.endsWith('%') ? (parseFloat(text) / 100) * scale : parseFloat(text);
}

/** An alpha argument (0-1 or a percentage) as a byte; a missing argument is opaque. */
function alphaByte(text: string | undefined): number {
  if (text === undefined) return MAX_BYTE;
  const alpha = text.endsWith('%') ? parseFloat(text) / 100 : parseFloat(text);
  return Math.round(clamp01(alpha) * MAX_BYTE);
}

function finiteOrMagenta(color: RGBA): RGBA {
  return color.every(Number.isFinite) ? color : MAGENTA;
}

function parseRgbArguments(parts: readonly string[]): RGBA {
  return finiteOrMagenta([
    Math.round(scaledNumber(parts[0], MAX_BYTE)),
    Math.round(scaledNumber(parts[1], MAX_BYTE)),
    Math.round(scaledNumber(parts[2], MAX_BYTE)),
    alphaByte(parts[3]),
  ]);
}

function parseHslArguments(parts: readonly string[]): RGBA {
  const hue = parseFloat(parts[0] ?? '0');
  const [red, green, blue] = hslToRgb(hue, scaledNumber(parts[1], 1), scaledNumber(parts[2], 1));
  return finiteOrMagenta([red, green, blue, alphaByte(parts[3])]);
}

/** Argument parser for each color function family. */
const FUNCTION_PARSERS: Readonly<Record<'rgb' | 'hsl', (parts: readonly string[]) => RGBA>> = {
  rgb: parseRgbArguments,
  hsl: parseHslArguments,
};

function parseFunctional(text: string): RGBA {
  const match = FUNCTIONAL_NOTATION.exec(text);
  if (!match) return MAGENTA;
  const family = match[1].slice(0, 3) as 'rgb' | 'hsl';
  return FUNCTION_PARSERS[family](match[2].split(ARGUMENT_SEPARATORS).filter(Boolean));
}

function parseUncached(color: string): RGBA {
  const text = color.trim().toLowerCase();
  if (text === 'transparent') return [0, 0, 0, 0];
  if (text.startsWith('#')) return parseHex(text.slice(1));
  return parseFunctional(text);
}

/** Converts '#rgb', '#rrggbb', '#rrggbbaa', 'rgb()/rgba()' and 'hsl()/hsla()' into RGBA (0-255); anything unreadable becomes magenta. */
export function parseColor(color: string): RGBA {
  let parsed = parseCache.get(color);
  if (!parsed) {
    parsed = parseUncached(color);
    parseCache.set(color, parsed);
  }
  return parsed;
}
