// Text preparation for the terminal: cleanup (ANSI, reminders), secret masking and cutting.
import { maskSecrets, truncate } from '../../../shared/activity/activity.module';
import { COMMAND_LINE_MAX, SYSTEM_TEXT_MAX, TAIL_GUARD } from './limits.data';

/** `<system-reminder>` blocks (an unclosed one runs to the end of the text). */
export const REMINDER = /<system-reminder>[\s\S]*?(?:<\/system-reminder>|$)/g;
// ANSI sequences (colors, cursor, OSC titles) and other control characters, except \t and \n.
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[@-_]/g;
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

/** Keeps what comes after the last \r of a line: that is what a progress bar left on screen. */
function afterCarriageReturn(line: string): string {
  const i = line.replace(/\r+$/, '').lastIndexOf('\r');
  return i >= 0 ? line.slice(i + 1) : line.replace(/\r+$/, '');
}

/** Strips system reminders (optional), ANSI colors and whatever a progress bar's \r overwrote. */
function clean(raw: string, reminders: boolean): string {
  let out = reminders && raw.includes('<system-reminder>') ? raw.replace(REMINDER, '') : raw;
  if (out.includes('\x1b')) out = out.replace(ANSI, '');
  if (out.includes('\r')) out = out.replace(/\r+\n/g, '\n').split('\n').map(afterCarriageReturn).join('\n');
  return out.replace(CONTROL, '');
}

/**
 * Cleans and masks at most `window` characters of `raw`. `cut` = the original text was larger (and the end of the cut, where
 * half a secret could be, was discarded). Every later cut is safe.
 */
export function safeText(raw: string, window: number, reminders = true): { text: string; cut: boolean } {
  if (raw.length <= window) return { text: maskSecrets(clean(raw, reminders)), cut: false };
  const masked = maskSecrets(clean(raw.slice(0, window), reminders));
  return { text: masked.slice(0, Math.max(0, masked.length - TAIL_GUARD)), cut: true };
}

/** Where a text ends when it is limited to `maxLines` lines and `end` characters. */
function endAtLine(source: string, end: number, maxLines: number): number {
  if (maxLines === Infinity) return end;
  let newline = -1;
  for (let count = 0; count < maxLines; count++) {
    newline = source.indexOf('\n', newline + 1);
    if (newline === -1 || newline >= end) break;
  }
  return newline !== -1 && newline < end ? newline : end;
}

/** Moves the end back by one when it would cut a character outside the basic plane (emoji) in half. */
function beforeSurrogateHalf(source: string, end: number): number {
  const code = source.charCodeAt(end - 1);
  return end > 0 && code >= 0xd800 && code <= 0xdbff ? end - 1 : end;
}

/** Cuts an already masked text to `max` characters and `maxLines` lines, keeping the line breaks. */
export function clip(source: string, max: number, maxLines = Infinity): { text: string; truncated: boolean } {
  const end = endAtLine(source, Math.min(source.length, max), maxLines);
  if (end >= source.length) return { text: source, truncated: false };
  return { text: source.slice(0, beforeSurrogateHalf(source, end)).trimEnd(), truncated: true };
}

/** Text ready to display, with a flag that says whether it was cut. */
export interface Prepared {
  text: string;
  truncated: boolean;
}

/**
 * Multi-line text ready to display: cleaned, masked, without empty lines at the ends, and cut. Also used by the Codex
 * terminal (sources/codex/terminal.ts), like `marked` and `oneLine`.
 */
export function prepare(raw: string, max: number, maxLines = Infinity, reminders = true): Prepared {
  const safe = safeText(raw, max * 2 + 1_024, reminders);
  const clipped = clip(safe.text.replace(/^(?:[ \t]*\n)+/, '').trimEnd(), max, maxLines);
  return { text: clipped.text, truncated: clipped.truncated || safe.cut };
}

/** For entries without the `truncated` field: the cut becomes a last "…" line. */
export function marked(prepared: Prepared): string {
  return prepared.truncated && prepared.text ? `${prepared.text}\n…` : prepared.text;
}

/** First non-empty line, masked and cut to `max` (with " …" if there were more lines). */
export function oneLine(raw: string, max: number, reminders = true): string {
  const { text, cut } = safeText(raw, max * 4 + TAIL_GUARD * 2, reminders);
  const lines = text.split('\n');
  const i = lines.findIndex((lineText) => lineText.trim());
  if (i < 0) return '';
  const line = truncate(lines[i], max);
  const more = cut || lines.slice(i + 1).some((lineText) => lineText.trim());
  return more && !line.endsWith('…') ? `${line} …` : line;
}

/** Output of a slash command: a line that is too long (a hook's command, for example) is shortened. */
export function shortLines(raw: string): string {
  return raw
    .split('\n')
    .map((line) => (line.length > COMMAND_LINE_MAX ? `${line.slice(0, COMMAND_LINE_MAX).trimEnd()}…` : line))
    .join('\n');
}

/** One line for the `text` of a 'system' entry and, if it lost information, the whole text in the `detail`. */
export function lineAndDetail(raw: string, max = SYSTEM_TEXT_MAX): { line: string; detail?: string } {
  const line = oneLine(raw, max);
  return line.endsWith('…') ? { line, detail: raw } : { line };
}

const TAGS = new Map<string, RegExp>();

/** `<tag>content</tag>` (the first one). */
export function inner(text: string, tag: string): string | undefined {
  let pattern = TAGS.get(tag);
  if (!pattern) TAGS.set(tag, (pattern = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`)));
  return pattern.exec(text)?.[1];
}
