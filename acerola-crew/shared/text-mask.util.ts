// Free agent text on its way to the screen: whitespace collapse, secret masking and visible truncation.
import { SECRET_PATTERNS } from './secrets.data';

/** Collapses spaces and line breaks and cuts with an ellipsis. */
export function truncate(text: string, max: number): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > max ? `${oneLine.slice(0, Math.max(1, max - 1)).trimEnd()}…` : oneLine;
}

/**
 * Ceiling (in characters) of the text that goes through the mask before any visible cut. It is high and fixed on purpose:
 * what shows on screen comes from far beyond the visible size (the mask shrinks a 300-character token to 6 and blanks
 * collapse), so a cut "proportional" to the visible size would leave a piece of a token unmasked.
 */
const MASK_CEILING = 16 * 1024;
const BLANK = /\s/;

/** Masks common secrets (tokens, passwords, keys) in a free text. */
export function maskSecrets(text: string): string {
  let out = text;
  for (const [pattern, replacement] of SECRET_PATTERNS) out = out.replace(pattern, replacement);
  return out;
}

/** The text up to the last blank before the ceiling (no half token at the end); with no blank, cut at the ceiling itself. */
function headBeforeCeiling(text: string): string {
  if (text.length <= MASK_CEILING) return text;
  let end = MASK_CEILING;
  while (end > 0 && !BLANK.test(text[end])) end--;
  return text.slice(0, end > 0 ? end : MASK_CEILING);
}

/**
 * Free agent text on its way to the screen: masks the secrets BEFORE any cut (a token cut in half does not match the mask
 * and its beginning would leak) and only then truncates to the visible size `max`; without `max`, returns the whole masked
 * text. The earlier cut only avoids running the expressions over huge blocks: above the ceiling it goes at the last blank
 * before it.
 */
export function maskedCut(text: string, max?: number): string {
  const masked = maskSecrets(headBeforeCeiling(text));
  return max === undefined ? masked : truncate(masked, max);
}

/** A tool-call value ready for the screen: masked and cut at `max` characters; empty when it is not a non-blank string. */
export function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' && value.trim() ? maskedCut(value, max) : '';
}

/** A string value, or an empty string when it is anything else. */
export function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** The value as a plain object, or an empty object when it is not one. */
export function recordOf(value: unknown): Record<string, unknown> {
  return (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
}
