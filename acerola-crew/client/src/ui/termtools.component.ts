// Terminal tools: search in the conversation (matches ignoring case and accents, navigation with a "3/17" counter),
// the filter (all / prompts only / no tools) and the text copied from each entry.
// The model functions are pure and tested in ui/termtools.component.test.ts. Highlighting a result swaps text nodes
// for spans created with createElement/textContent: no text of the transcript goes through innerHTML.
import type { TerminalEntry } from '../../../shared/types.type';
import type { SearchRef, TerminalItem } from './terminal-entry.type';
import { tr } from '../../../shared/i18n.module';

// ---------------------------------------------------------------- filter

/** Which part of the conversation is shown. */
export type TerminalFilter = 'all' | 'prompts' | 'noTools';

/** The filter options as [value, label, tooltip], in the order they appear. */
export const TERMINAL_FILTERS: readonly [TerminalFilter, string, string][] = [
  ['all', tr('Tudo'), tr('Toda a conversa')],
  ['prompts', tr('Só prompts'), tr('Só os seus prompts e as respostas finais do agente')],
  ['noTools', tr('Sem ferramentas'), tr('Esconde as ferramentas e os resultados')],
];

/**
 * Final answers of each turn: the agent texts with no tool after them up to the next prompt (or the end of the
 * conversation). Intermediate texts ("Vou ler o arquivo.") are left out.
 */
export function finalAnswerKeys(items: Iterable<TerminalItem>): Set<string> {
  const finals = new Set<string>();
  let pending: string[] = [];
  const closeTurn = () => {
    for (const key of pending) finals.add(key);
    pending = [];
  };
  for (const item of items) {
    // A tool (or a loose result) after the text: it was only an intermediate step.
    if (item.type !== 'entry') pending = [];
    else if (item.entry.kind === 'assistant') pending.push(item.key);
    else if (item.entry.kind === 'user') closeTurn();
  }
  closeTurn();
  return finals;
}

/** Whether an item shows under each filter (`finals` = finalAnswerKeys, used only by the prompts-only filter). */
const VISIBILITY: Record<TerminalFilter, (item: TerminalItem, finals: ReadonlySet<string>) => boolean> = {
  all: () => true,
  noTools: (item) => item.type === 'entry',
  prompts: (item, finals) =>
    item.type === 'entry' && (item.entry.kind === 'user' || (item.entry.kind === 'assistant' && finals.has(item.key))),
};

/** Whether the item shows with the filter. */
export function itemVisible(item: TerminalItem, filter: TerminalFilter, finals: ReadonlySet<string>): boolean {
  return VISIBILITY[filter](item, finals);
}

// ---------------------------------------------------------------- search

/** "Folded" text for the search (lowercase, no accents) and, for each character of it, where it came from in the original. */
export interface FoldedText {
  text: string;
  /** Start and end (in the original) of the character that produced each position of `text`; absent = identity (ASCII). */
  starts?: number[];
  ends?: number[];
}

const ASCII = /^[\x00-\x7f]*$/;
const COMBINING = /[̀-ͯ]/g;

/** Lowercase and without accents (an accented "a-tilde" becomes "a"), keeping the original positions for the highlight. */
export function foldText(text: string): FoldedText {
  if (ASCII.test(text)) return { text: text.toLowerCase() };
  let folded = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const char of text) {
    const plain = char.normalize('NFD').replace(COMBINING, '').toLowerCase();
    // A loose accent (e + U+0301) vanishes from the folded text, but the highlight of the previous letter includes it.
    if (!plain && ends.length) ends[ends.length - 1] = offset + char.length;
    for (let k = 0; k < plain.length; k++) {
      starts.push(offset);
      ends.push(offset + char.length);
    }
    folded += plain;
    offset += char.length;
  }
  return { text: folded, starts, ends };
}

/** Only the folded text, without the position map (to quickly discard what lacks the term). */
function foldPlain(text: string): string {
  return ASCII.test(text) ? text.toLowerCase() : text.normalize('NFD').replace(COMBINING, '').toLowerCase();
}

/** Search term already folded; only spaces = no search (''). */
export function foldQuery(query: string): string {
  return query.trim() ? foldText(query).text : '';
}

/** Ranges [start, end) of the original that match the term (already folded by foldQuery), without overlap. */
export function findMatches(text: string, folded: string): [number, number][] {
  if (!folded || !text) return [];
  const fold = foldText(text);
  const out: [number, number][] = [];
  for (let start = fold.text.indexOf(folded); start !== -1; start = fold.text.indexOf(folded, start + folded.length)) {
    const end = start + folded.length;
    out.push(fold.starts ? [fold.starts[start], fold.ends![end - 1]] : [start, end]);
  }
  return out;
}

/** Next (dir = 1) or previous (-1) result, wrapping around; with no current result (-1), starts from the first or the last. */
export function stepMatch(current: number, total: number, dir: 1 | -1): number {
  if (total <= 0) return -1;
  if (current < 0 || current >= total) return dir === 1 ? 0 : total - 1;
  return (current + dir + total) % total;
}

/** [row key, number of results] of each row, in screen order. */
export type HitCounts = readonly (readonly [string, number])[];

/** Position of the current result in a list of [row key, number of results] (screen order); -1 if it is not there. */
export function globalIndex(counts: HitCounts, ref: SearchRef | null): number {
  if (!ref) return -1;
  let base = 0;
  for (const [key, count] of counts) {
    if (key === ref.key) return ref.index < count ? base + ref.index : -1;
    base += count;
  }
  return -1;
}

/** The result number `index` (0 = first) in the same list. */
export function refAt(counts: HitCounts, index: number): SearchRef | null {
  if (index < 0) return null;
  let rest = index;
  for (const [key, count] of counts) {
    if (rest < count) return { key, index: rest };
    rest -= count;
  }
  return null;
}

/** Search counter: "3/17"; with no current result, "0/17". */
export function searchCounter(index: number, total: number): string {
  return `${index >= 0 && index < total ? index + 1 : 0}/${total}`;
}

// ---------------------------------------------------------------- copy

const trimEnd = (text: string): string => text.replace(/\s+$/, '');

/** What the copy button of each kind of entry puts on the clipboard (the command, for a tool). */
const COPY_TEXT: { [K in TerminalEntry['kind']]: (entry: Extract<TerminalEntry, { kind: K }>) => string } = {
  tool: (entry) => (entry.input?.trim() ? trimEnd(entry.input) : entry.title),
  thinking: (entry) => entry.text ?? '',
  system: (entry) => (entry.detail?.trim() ? `${entry.text}\n${trimEnd(entry.detail)}` : entry.text),
  user: (entry) => trimEnd(entry.text),
  assistant: (entry) => trimEnd(entry.text),
  result: (entry) => trimEnd(entry.text),
};

/** What the copy button of an entry puts on the clipboard (the command, for a tool). */
export function copyTextOf(entry: TerminalEntry): string {
  return (COPY_TEXT[entry.kind] as (entry: TerminalEntry) => string)(entry);
}

// ---------------------------------------------------------------- highlight (DOM)

/** Class of a highlighted search result. */
export const HIT_CLASS = 'ui-term__hit';

/** Elements that are not part of the conversation: buttons, decorative marks and labels (e.g. "Pensando…", "$", "⎿"). */
function isChrome(element: Element): boolean {
  return (
    element.tagName === 'BUTTON' ||
    element.getAttribute('aria-hidden') === 'true' ||
    element.hasAttribute('data-chrome') ||
    element.classList.contains('ui-md__lang')
  );
}

/** Undoes the highlights (`hits`) of a row, joining the text nodes again. */
export function clearHits(hits: readonly HTMLElement[]): void {
  const parents = new Set<Node>();
  for (const span of hits) {
    const parent = span.parentNode;
    if (!parent) continue;
    parent.replaceChild(document.createTextNode(span.textContent ?? ''), span);
    parents.add(parent);
  }
  for (const parent of parents) parent.normalize();
}

/** The text nodes of the conversation under `root` (collapsed blocks included), skipping the chrome. */
function conversationTextNodes(root: HTMLElement): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      return isChrome(node as Element) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    },
  });
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  return nodes;
}

/** Replaces the matching ranges of a text node by highlight spans; returns the spans created. */
function wrapRanges(node: Text, ranges: [number, number][]): HTMLElement[] {
  const text = node.data;
  const spans: HTMLElement[] = [];
  const fragment = document.createDocumentFragment();
  let last = 0;
  for (const [start, end] of ranges) {
    if (start > last) fragment.append(text.slice(last, start));
    const span = document.createElement('span');
    span.className = HIT_CLASS;
    span.textContent = text.slice(start, end);
    fragment.append(span);
    spans.push(span);
    last = end;
  }
  if (last < text.length) fragment.append(text.slice(last));
  node.replaceWith(fragment);
  return spans;
}

/**
 * Highlights in `root` the excerpts that match the term (already folded) and returns the spans in document order. It
 * only looks at conversation text nodes (collapsed blocks included, which stay hidden in the DOM); an excerpt that
 * crosses two elements (e.g. **bo**ld) does not match.
 */
export function highlightHits(root: HTMLElement, folded: string): HTMLElement[] {
  if (!folded || !foldPlain(root.textContent ?? '').includes(folded)) return [];
  const out: HTMLElement[] = [];
  for (const node of conversationTextNodes(root)) {
    const ranges = findMatches(node.data, folded);
    if (ranges.length) out.push(...wrapRanges(node, ranges));
  }
  return out;
}
