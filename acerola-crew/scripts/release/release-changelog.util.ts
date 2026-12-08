// Reading the CHANGELOG.md for a release: the section of a version, and the notes text for GitHub.

/** A line that ends the section of a version: the next `## ` heading or a link reference at the end of the file. */
const SECTION_END = /^## |^\[[^\]]+\]:\s/;
/** A code fence marker. */
const FENCE_MARKER = /^(```|~~~)/;
/** A line that starts a block of its own: heading, list item, quote or table row. */
const BLOCK_START = /^(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\|)/;
/** A line that the next one must never be joined to: a heading or a table row. */
const NEVER_JOINABLE = /^(#{1,6}\s|\|)/;

/** Regex source that matches the version literally. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Text of the `## [version]` section of the CHANGELOG (without the heading and without the links at the end), or
 * undefined if there is no section or if it is empty.
 */
export function changelogSection(changelog: string, version: string): string | undefined {
  const lines = changelog.split(/\r?\n/);
  const heading = new RegExp(`^## \\[?v?${escapeRegExp(version)}\\]?(?:\\s|$)`);
  const start = lines.findIndex((line) => heading.test(line));
  if (start < 0) return undefined;
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (SECTION_END.test(line)) break;
    body.push(line);
  }
  const text = body.join('\n').trim();
  return text || undefined;
}

/** What unwrapMarkdown remembers while it walks the lines. */
interface UnwrapState {
  out: string[];
  /** Inside a code fence. */
  fence: boolean;
  /** The previous line is a paragraph line that the next one may continue. */
  joinable: boolean;
}

/** Handles one line: a fence marker, a line to join to the previous one, or a line of its own. */
function unwrapLine(state: UnwrapState, line: string): void {
  const trimmed = line.trim();
  if (FENCE_MARKER.test(trimmed)) {
    state.fence = !state.fence;
    state.out.push(line);
    state.joinable = false;
    return;
  }
  const startsBlock = !trimmed || state.fence || BLOCK_START.test(trimmed);
  if (state.joinable && !startsBlock) state.out[state.out.length - 1] += ` ${trimmed}`;
  else state.out.push(line);
  state.joinable = !state.fence && !!trimmed && !NEVER_JOINABLE.test(trimmed);
}

/**
 * Joins the lines that were broken only to fit in 120 columns: in release notes GitHub shows every line break, and the
 * sentences would appear cut in the middle. Headings, new items, quotes, tables and code blocks stay as they are.
 */
export function unwrapMarkdown(text: string): string {
  const state: UnwrapState = { out: [], fence: false, joinable: false };
  for (const line of text.split('\n')) unwrapLine(state, line);
  return state.out.join('\n');
}
