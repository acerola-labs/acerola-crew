// Block tokenizer of the small markdown renderer: splits the text into paragraphs, headings, code fences, lists,
// quotes, tables and rules. Pure and tested in ui/markdown.component.test.ts. Each block kind has its own parser; the
// parsers are tried in order, and the paragraph parser takes whatever is left.
import { isTableStart, parseTable } from './markdown-table.util';
import type { MdBlock, MdListItem } from './markdown.type';

const MAX_DEPTH = 5;

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)/;
const HEADING_RE = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*$/;
const RULE_RE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE_RE = /^ {0,3}>\s?(.*)$/;
const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})\s*$/;
const CONTINUATION_RE = /^\s{2,}\S/;
const ORDERED_MARKER_RE = /^\d/;
const FIRST_ORDERED_RE = /^1[.)]$/;

/** A parsed block and the index of the line after it. */
interface Parsed {
  block: MdBlock;
  next: number;
}

/** Reads the block that starts at line `start`, or returns undefined when the line is not of its kind. */
type BlockParser = (lines: readonly string[], start: number) => Parsed | undefined;

const isBlank = (line: string): boolean => line.trim() === '';

function isFenceClose(line: string, fence: string): boolean {
  const match = FENCE_CLOSE_RE.exec(line);
  return !!match && match[1][0] === fence[0] && match[1].length >= fence.length;
}

/** A line that interrupts a paragraph (it starts another block). */
function startsBlock(lines: readonly string[], index: number): boolean {
  const line = lines[index];
  if (FENCE_RE.test(line) || HEADING_RE.test(line) || QUOTE_RE.test(line) || RULE_RE.test(line)) return true;
  const item = LIST_RE.exec(line);
  // As in CommonMark, a numbered list only interrupts a paragraph if it starts at 1.
  if (item && (!ORDERED_MARKER_RE.test(item[2]) || FIRST_ORDERED_RE.test(item[2]))) return true;
  return isTableStart(lines, index);
}

const parseFence: BlockParser = (lines, start) => {
  const fence = FENCE_RE.exec(lines[start]);
  if (!fence) return undefined;
  const indent = lines[start].length - lines[start].trimStart().length;
  const indentRe = new RegExp(`^ {0,${indent}}`);
  const body: string[] = [];
  let pos = start + 1;
  // A fence without a closing (answer still being written, or cut off) runs to the end.
  while (pos < lines.length && !isFenceClose(lines[pos], fence[1])) body.push(lines[pos++].replace(indentRe, ''));
  return { block: { type: 'code', lang: fence[2] ?? '', text: body.join('\n') }, next: pos + 1 };
};

const parseHeading: BlockParser = (lines, start) => {
  const heading = HEADING_RE.exec(lines[start]);
  if (!heading) return undefined;
  return { block: { type: 'heading', level: heading[1].length, text: (heading[2] ?? '').replace(/\s+#+$/, '') }, next: start + 1 };
};

const parseRule: BlockParser = (lines, start) => (RULE_RE.test(lines[start]) ? { block: { type: 'rule' }, next: start + 1 } : undefined);

const parseTableBlock: BlockParser = (lines, start) => {
  if (!isTableStart(lines, start)) return undefined;
  const rows: string[] = [];
  let pos = start;
  while (pos < lines.length && !isBlank(lines[pos]) && lines[pos].includes('|')) rows.push(lines[pos++]);
  return { block: parseTable(rows), next: pos };
};

const parseQuote: BlockParser = (lines, start) => {
  if (!QUOTE_RE.test(lines[start])) return undefined;
  const body: string[] = [];
  let pos = start;
  let match = QUOTE_RE.exec(lines[pos]);
  while (match) {
    body.push(match[1]);
    pos++;
    match = pos < lines.length ? QUOTE_RE.exec(lines[pos]) : null;
  }
  return { block: { type: 'quote', text: body.join('\n') }, next: pos };
};

/** The items read so far and the indentation of each open nesting level. */
interface ListState {
  items: MdListItem[];
  indents: number[];
}

const indentOf = (marker: RegExpExecArray): number => marker[1].replace(/\t/g, '    ').length;

/** Switching from bullet to number (or back) at the first level starts another list. */
function sameList(marker: RegExpExecArray, state: ListState): boolean {
  return !state.items.length || indentOf(marker) > state.indents[0] || ORDERED_MARKER_RE.test(marker[2]) === state.items[0].ordered;
}

function addItem(marker: RegExpExecArray, state: ListState): void {
  const indent = indentOf(marker);
  const { indents } = state;
  while (indents.length && indent < indents[indents.length - 1]) indents.pop();
  if (!indents.length || indent > indents[indents.length - 1]) indents.push(indent);
  state.items.push({
    depth: Math.min(MAX_DEPTH, indents.length - 1),
    marker: marker[2],
    ordered: ORDERED_MARKER_RE.test(marker[2]),
    text: marker[3],
  });
}

/** Loose list (items separated by a blank line): it goes on if the next item comes right after. */
function skipBlankInsideList(lines: readonly string[], index: number, state: ListState): number | undefined {
  let pos = index;
  while (pos < lines.length && isBlank(lines[pos])) pos++;
  const next = pos < lines.length ? LIST_RE.exec(lines[pos]) : null;
  return next && sameList(next, state) ? pos : undefined;
}

/** Consumes the list line at `index`; returns the next index, or undefined when the list ends there. */
function nextListLine(lines: readonly string[], index: number, state: ListState): number | undefined {
  const line = lines[index];
  const marker = LIST_RE.exec(line);
  if (marker && sameList(marker, state)) {
    addItem(marker, state);
    return index + 1;
  }
  if (isBlank(line)) return skipBlankInsideList(lines, index, state);
  // Continuation of the previous item (an indented line that is not another block).
  if (CONTINUATION_RE.test(line) && !FENCE_RE.test(line)) {
    state.items[state.items.length - 1].text += `\n${line.trim()}`;
    return index + 1;
  }
  return undefined;
}

const parseList: BlockParser = (lines, start) => {
  if (!LIST_RE.test(lines[start])) return undefined;
  const state: ListState = { items: [], indents: [] };
  let pos: number | undefined = start;
  let last = start;
  while (pos !== undefined && pos < lines.length) {
    last = pos;
    pos = nextListLine(lines, pos, state);
  }
  return { block: { type: 'list', ordered: state.items[0].ordered, items: state.items }, next: pos ?? last };
};

const parseParagraph: BlockParser = (lines, start) => {
  const paragraph: string[] = [lines[start]];
  let pos = start + 1;
  while (pos < lines.length && !isBlank(lines[pos]) && !startsBlock(lines, pos)) paragraph.push(lines[pos++]);
  return { block: { type: 'paragraph', text: paragraph.join('\n') }, next: pos };
};

/** Parsers in priority order; the paragraph is the fallback. */
const BLOCK_PARSERS: readonly BlockParser[] = [parseFence, parseHeading, parseRule, parseTableBlock, parseQuote, parseList, parseParagraph];

/** Splits the text into blocks. Pure. */
export function tokenizeBlocks(src: string): MdBlock[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: MdBlock[] = [];
  let pos = 0;
  while (pos < lines.length) {
    if (isBlank(lines[pos])) {
      pos++;
      continue;
    }
    for (const parse of BLOCK_PARSERS) {
      const parsed = parse(lines, pos);
      if (!parsed) continue;
      out.push(parsed.block);
      pos = parsed.next;
      break;
    }
  }
  return out;
}
