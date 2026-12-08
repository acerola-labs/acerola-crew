// Pure text rules of the terminal rows: collapsed previews, tool titles and diff lines.
import { calendarDayDiff, formatClock, formatDateTime } from './format.module';
import type { DiffLineKind, PreviewSplit, TextPreview, ToolEntry } from './terminal-entry.type';
import { tr } from '../../../shared/i18n.module';

/** Characters per line that a preview may show before it is cut in the middle of a long line. */
const CHARS_PER_PREVIEW_LINE = 200;
/** A preview only collapses when at least this many lines would be hidden (hiding 1 or 2 behind a click does not pay). */
const MIN_HIDDEN_LINES = 3;

/** Prefix of a diff line and the kind it makes, in the order they are tested. */
const DIFF_PREFIXES: readonly (readonly [string, DiffLineKind])[] = [
  ['+', 'add'],
  ['-', 'del'],
  ['@@', 'hunk'],
];

/**
 * Collapsed preview of a long text: the first `maxLines` lines (and at most `maxChars` characters). It only collapses
 * when at least 3 lines would be left over (hiding 1 or 2 lines behind a click does not pay); with `maxLines` 0,
 * up to 2 short lines stay visible.
 */
export function splitPreview(raw: string, maxLines: number, maxChars = Math.max(maxLines, 2) * CHARS_PER_PREVIEW_LINE): PreviewSplit {
  const text = raw.replace(/\s+$/, '');
  const lines = text === '' ? [] : text.split('\n');
  const total = lines.length;
  if (total <= maxLines + MIN_HIDDEN_LINES - 1 && text.length <= maxChars) {
    return { text, headEnd: text.length, ellipsis: false, collapsed: false, hiddenLines: 0, total };
  }
  let shown = Math.min(total, maxLines);
  let headEnd = lines.slice(0, shown).join('\n').length;
  let ellipsis = false;
  if (headEnd > maxChars) {
    headEnd = text.slice(0, maxChars).replace(/\s+$/, '').length;
    ellipsis = true;
    shown = text.slice(0, headEnd).split('\n').length;
  }
  return { text, headEnd, ellipsis, collapsed: true, hiddenLines: Math.max(0, total - shown), total };
}

/** The same preview as text (what shows collapsed is in `head`). */
export function previewText(raw: string, maxLines: number, maxChars = maxLines * CHARS_PER_PREVIEW_LINE): TextPreview {
  const split = splitPreview(raw, maxLines, maxChars);
  const head = split.collapsed ? `${split.text.slice(0, split.headEnd)}${split.ellipsis ? '…' : ''}` : split.text;
  return { text: split.text, head, collapsed: split.collapsed, hiddenLines: split.hiddenLines, total: split.total };
}

/** Label of the expand button: "… +12 linhas" (or "… mostrar tudo" when the cut fell in a long line). */
export function moreLabel(hiddenLines: number): string {
  if (hiddenLines <= 0) return tr('… mostrar tudo');
  return `… +${hiddenLines} ${hiddenLines === 1 ? tr('linha') : tr('linhas')}`;
}

/** "Bash(npm test)" -> highlighted name + arguments, as Claude Code shows it. */
export function splitToolTitle(title: string): { name: string; args: string } {
  const open = title.indexOf('(');
  if (open > 0 && title.endsWith(')') && !/\s/.test(title.slice(0, open))) return { name: title.slice(0, open), args: title.slice(open) };
  return { name: title, args: '' };
}

/** Whether the tool `input` is shown: a command that already fits whole in the title is not repeated below. */
export function showToolInput(tool: Pick<ToolEntry, 'title' | 'input' | 'inputKind'>): boolean {
  const input = tool.input?.trim();
  if (!input) return false;
  const isOneLineCommand = (tool.inputKind ?? 'text') === 'command' && !input.includes('\n');
  return !(isOneLineCommand && tool.title.includes(input));
}

/** The kind of a diff line. */
export function diffLineKind(line: string): DiffLineKind {
  return DIFF_PREFIXES.find(([prefix]) => line.startsWith(prefix))?.[1] ?? 'ctx';
}

/** Time of an entry for the tooltip: "14:30:05" today, "06 de out., 14:30" on another day. */
export function entryTimeTitle(timestamp: number, now: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  return calendarDayDiff(timestamp, now) === 0 ? formatClock(timestamp) : formatDateTime(timestamp);
}
