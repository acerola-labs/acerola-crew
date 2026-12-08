// Tables of the small markdown renderer: how a table starts, how a row splits into cells and how the rows become a
// table block. Pure functions, tested through the tokenizer in ui/markdown.component.test.ts.
import type { MdAlign, MdBlock } from './markdown.type';

/** Table separator line: | --- | :---: | (with or without the bars at the ends). */
export const TABLE_SEP_RE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$|^\s*\|\s*:?-+:?\s*\|\s*$/;

/** A table block as the tokenizer produces it. */
export type MdTable = Extract<MdBlock, { type: 'table' }>;

/** A line begins a table: it has a bar and is followed by a separator, or by another line that starts with a bar. */
export function isTableStart(lines: readonly string[], index: number): boolean {
  const line = lines[index];
  if (!line.includes('|')) return false;
  if (index + 1 < lines.length && TABLE_SEP_RE.test(lines[index + 1])) return true;
  // Without a separator it only counts as a table with at least two lines in a row starting with "|".
  return line.trimStart().startsWith('|') && index + 1 < lines.length && lines[index + 1].trimStart().startsWith('|');
}

/** Removes the bars at the ends of a row (a trailing escaped bar stays). */
function stripOuterBars(line: string): string {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);
  return row;
}

/** Length of the run of backticks that starts at `at`. */
function tickRun(row: string, pos: number): number {
  let length = 1;
  while (row[pos + length] === '`') length++;
  return length;
}

/** Cell splitter state: the cell being built, the cells done, and the size of the open code span (0 = none). */
interface RowState {
  cells: string[];
  current: string;
  openTicks: number;
}

/** Consumes the backticks at `at`; returns how many characters were consumed. */
function consumeTicks(row: string, pos: number, state: RowState): number {
  const run = tickRun(row, pos);
  // A code span only opens if it closes on the same line (otherwise the backtick is literal).
  if (!state.openTicks && row.indexOf('`'.repeat(run), pos + run) !== -1) state.openTicks = run;
  else if (state.openTicks === run) state.openTicks = 0;
  state.current += row.slice(pos, pos + run);
  return run;
}

/**
 * Cells of a table row: strips the bars at the ends and splits on the others, except the escaped ones (\|) and the
 * ones inside `code`. The text of each cell comes trimmed, with \| turning into |.
 */
export function splitTableRow(line: string): string[] {
  const row = stripOuterBars(line);
  const state: RowState = { cells: [], current: '', openTicks: 0 };
  let pos = 0;
  while (pos < row.length) {
    const char = row[pos];
    if (char === '\\' && row[pos + 1] === '|') {
      state.current += '|';
      pos += 2;
    } else if (char === '`') pos += consumeTicks(row, pos, state);
    else if (char === '|' && !state.openTicks) {
      state.cells.push(state.current.trim());
      state.current = '';
      pos++;
    } else {
      state.current += char;
      pos++;
    }
  }
  state.cells.push(state.current.trim());
  return state.cells;
}

/** Alignment given by the colons of a separator cell. */
function alignOf(cell: string): MdAlign {
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  return left ? 'left' : null;
}

/** Table lines into header (when there is a separator), alignments and body, all with the header column count. */
export function parseTable(lines: readonly string[]): MdTable {
  const hasHead = lines.length > 1 && TABLE_SEP_RE.test(lines[1]);
  const head = hasHead ? splitTableRow(lines[0]) : null;
  const body = (hasHead ? lines.slice(2) : lines).map(splitTableRow);
  const cols = head ? head.length : Math.max(...body.map((row) => row.length));
  const align = hasHead ? splitTableRow(lines[1]).map(alignOf) : [];
  // As in GFM: an extra cell disappears, a missing one becomes empty.
  const fit = (row: string[]) => Array.from({ length: cols }, (_, col) => row[col] ?? '');
  return { type: 'table', align: Array.from({ length: cols }, (_, col) => align[col] ?? null), head, rows: body.map(fit) };
}
