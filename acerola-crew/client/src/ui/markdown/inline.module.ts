// Inline tokenizer of the small markdown renderer: code spans, bold, italic, links and escapes inside a paragraph or a
// line. Pure and tested in ui/markdown.component.test.ts. Each inline kind has its own rule; the rules are tried in order
// at every position, and a character no rule takes becomes plain text.
import type { MdInline } from './markdown.type';

const PUNCT = /[!-/:-@[-`{-~]/;
const WORD = /[\p{L}\p{N}]/u;
const SPACE = /\s/;

/** Loose http(s) address in the text (GFM autolink): up to the first space or `<`. */
const AUTOLINK_RE = /^https?:\/\/[^\s<]+/i;
const URL_TAIL = /[.,;:!?'"*_~]+$/;
const ANGLE_LINK_RE = /^<(https?:\/\/[^\s<>]+|mailto:[^\s<>]+)>/i;
const LINK_TITLE_SPLIT = /\s+"/;

/** What a rule did: the token (or plain text) it produced and the index right after what it consumed. */
interface Matched {
  node?: MdInline;
  text?: string;
  next: number;
}

/** Reads an inline element at `at`, or returns undefined when none of its kind starts there. */
type InlineRule = (src: string, pos: number) => Matched | undefined;

/** Strips the sentence punctuation and the unpaired `)` from the end of an address (as GFM does). */
function trimUrl(url: string): string {
  let trimmed = url.replace(URL_TAIL, '');
  const count = (char: string) => trimmed.split(char).length - 1;
  while (trimmed.endsWith(')') && count('(') < count(')')) trimmed = trimmed.slice(0, -1).replace(URL_TAIL, '');
  return trimmed;
}

/** Appends plain text, merging it into the previous text token. */
function pushText(out: MdInline[], text: string): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last?.type === 'text') last.text += text;
  else out.push({ type: 'text', text });
}

/** A single delimiter closes when no space comes before it (and, for `_`, no word character comes right after). */
function closesSingle(src: string, pos: number, delimiter: string): boolean {
  return !SPACE.test(src[pos - 1] ?? ' ') && (delimiter !== '_' || !WORD.test(src[pos + 1] ?? ''));
}

/** End of a single delimiter (* or _) from `from` on, skipping the double ones (**, __). -1 when there is none. */
function findSingleClose(src: string, from: number, delimiter: string): number {
  let pos = from;
  while (pos < src.length) {
    if (src[pos] === '\\') {
      pos += 2;
    } else if (src[pos] === '`') {
      // It does not close inside inline code.
      const end = src.indexOf('`', pos + 1);
      if (end === -1) return -1;
      pos = end + 1;
    } else if (src[pos] === delimiter && src[pos + 1] === delimiter) pos += 2;
    else if (src[pos] === delimiter && closesSingle(src, pos, delimiter)) return pos;
    else pos++;
  }
  return -1;
}

const escapeRule: InlineRule = (src, pos) =>
  src[pos] === '\\' && pos + 1 < src.length && PUNCT.test(src[pos + 1]) ? { text: src[pos + 1], next: pos + 2 } : undefined;

/** Closing backtick run of the same size as the opening one, or -1. */
function findCodeClose(src: string, pos: number, run: number): number {
  const fence = '`'.repeat(run);
  let close = src.indexOf(fence, pos + run);
  // The closing sequence must have exactly the same size.
  while (close !== -1 && src[close + run] === '`') {
    let end = close;
    while (src[end] === '`') end++;
    close = src.indexOf(fence, end);
  }
  return close;
}

const codeRule: InlineRule = (src, pos) => {
  if (src[pos] !== '`') return undefined;
  let run = 1;
  while (src[pos + run] === '`') run++;
  const close = findCodeClose(src, pos, run);
  if (close === -1) return { text: '`'.repeat(run), next: pos + run };
  let code = src.slice(pos + run, close).replace(/\n/g, ' ');
  if (code.length > 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim()) code = code.slice(1, -1);
  return { node: { type: 'code', text: code }, next: close + run };
};

const bracketLinkRule: InlineRule = (src, pos) => {
  if (src[pos] !== '[') return undefined;
  const close = src.indexOf(']', pos + 1);
  if (!(close > pos + 1 && src[close + 1] === '(')) return undefined;
  const end = src.indexOf(')', close + 2);
  const href = end === -1 ? '' : src.slice(close + 2, end).trim();
  const target = href.split(LINK_TITLE_SPLIT)[0];
  if (end === -1 || !href || SPACE.test(target)) return undefined;
  return { node: { type: 'link', text: src.slice(pos + 1, close), href: target }, next: end + 1 };
};

const angleLinkRule: InlineRule = (src, pos) => {
  if (src[pos] !== '<') return undefined;
  const match = ANGLE_LINK_RE.exec(src.slice(pos));
  if (!match) return undefined;
  return { node: { type: 'link', text: match[1].replace(/^mailto:/i, ''), href: match[1] }, next: pos + match[0].length };
};

const bareLinkRule: InlineRule = (src, pos) => {
  if ((src[pos] !== 'h' && src[pos] !== 'H') || WORD.test(src[pos - 1] ?? ' ')) return undefined;
  const match = AUTOLINK_RE.exec(src.slice(pos));
  const url = match ? trimUrl(match[0]) : '';
  // It needs something after "https://".
  if (!url || url.length <= url.indexOf('//') + 2) return undefined;
  return { node: { type: 'link', text: url, href: url }, next: pos + url.length };
};

const isEmphasisMark = (char: string): boolean => char === '*' || char === '_';

/** A `**` / `__` opening at `pos` can start bold: something non-space follows, and `__` is not glued to a word. */
function opensStrong(src: string, pos: number, mark: string): boolean {
  return !SPACE.test(src[pos + 2] ?? ' ') && (mark === '*' || !WORD.test(src[pos - 1] ?? ' '));
}

/** The closing `**` / `__` at `close` is valid: no space before it, and `__` is not glued to a word. */
function closesStrong(src: string, close: number, pos: number, mark: string): boolean {
  return close > pos + 2 && !SPACE.test(src[close - 1]) && (mark === '*' || !WORD.test(src[close + 2] ?? ''));
}

const strongRule: InlineRule = (src, pos) => {
  const mark = src[pos];
  if (!isEmphasisMark(mark) || src[pos + 1] !== mark) return undefined;
  const close = opensStrong(src, pos, mark) ? src.indexOf(mark + mark, pos + 2) : -1;
  if (closesStrong(src, close, pos, mark))
    return { node: { type: 'strong', children: tokenizeInline(src.slice(pos + 2, close)) }, next: close + 2 };
  return { text: mark + mark, next: pos + 2 };
};

const emphasisRule: InlineRule = (src, pos) => {
  const mark = src[pos];
  if (!isEmphasisMark(mark)) return undefined;
  const opensOk = !SPACE.test(src[pos + 1] ?? ' ') && (mark === '*' || !WORD.test(src[pos - 1] ?? ' '));
  const close = opensOk ? findSingleClose(src, pos + 1, mark) : -1;
  return close > pos + 1 ? { node: { type: 'em', children: tokenizeInline(src.slice(pos + 1, close)) }, next: close + 1 } : undefined;
};

/** Rules in priority order. */
const INLINE_RULES: readonly InlineRule[] = [escapeRule, codeRule, bracketLinkRule, angleLinkRule, bareLinkRule, strongRule, emphasisRule];

/** Inline elements of a line or paragraph (code, bold, italic, links). Pure. */
export function tokenizeInline(src: string): MdInline[] {
  const out: MdInline[] = [];
  let pos = 0;
  while (pos < src.length) {
    const matched = firstMatch(src, pos);
    if (matched.node) out.push(matched.node);
    else pushText(out, matched.text ?? '');
    pos = matched.next;
  }
  return out;
}

/** The first rule that takes the position, or the plain character when none does. */
function firstMatch(src: string, pos: number): Matched {
  for (const rule of INLINE_RULES) {
    const matched = rule(src, pos);
    if (matched) return matched;
  }
  return { text: src[pos], next: pos + 1 };
}
