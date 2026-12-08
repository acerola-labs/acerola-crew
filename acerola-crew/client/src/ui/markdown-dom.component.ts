// DOM assembly of the small markdown renderer. It only uses createElement/textContent: no text from the transcript goes
// through innerHTML, so the output cannot inject markup. Only http(s) and mailto addresses become links.
import { tokenizeBlocks } from './markdown-block.module';
import { tokenizeInline } from './markdown-inline.module';
import type { MdAlign, MdBlock, MdInline } from './markdown.type';

/** List markers per level, as in Claude Code. */
const BULLETS = ['•', '◦', '▪', '▫'];

/** Addresses that may become a real link (new tab, no access back to this page). */
const SAFE_HREF_RE = /^(https?:\/\/|mailto:)/i;

type InlineOf<K extends MdInline['type']> = Extract<MdInline, { type: K }>;
type BlockOf<K extends MdBlock['type']> = Extract<MdBlock, { type: K }>;

/** Creates an element with its class (an empty class name still sets the attribute, as before). */
function element<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = cls;
  return node;
}

/** An element holding plain text. */
function textEl<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text: string): HTMLElementTagNameMap[K] {
  const node = element(tag, cls);
  node.textContent = text;
  return node;
}

/** Link element: http(s) and mailto open in a new tab; javascript:, data: and relative paths stay as text with the address in the tip. */
function linkElement(node: InlineOf<'link'>): HTMLElement {
  const link = document.createElement(SAFE_HREF_RE.test(node.href) ? 'a' : 'span');
  link.className = 'ui-md__link';
  link.textContent = node.text || node.href;
  link.title = node.href;
  if (link instanceof HTMLAnchorElement) {
    link.href = node.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  return link;
}

/** Wraps the children of an emphasis token in its element. */
function emphasisElement(node: InlineOf<'strong' | 'em'>): HTMLElement {
  const wrapper = document.createElement(node.type);
  appendInline(wrapper, node.children);
  return wrapper;
}

/** One builder per inline token kind. */
const INLINE_BUILDERS: { [K in MdInline['type']]: (node: InlineOf<K>) => Node } = {
  text: (node) => document.createTextNode(node.text),
  code: (node) => textEl('code', 'ui-md__code', node.text),
  strong: emphasisElement,
  em: emphasisElement,
  link: linkElement,
};

/** Appends the inline tokens to `parent`. */
function appendInline(parent: HTMLElement, nodes: readonly MdInline[]): void {
  for (const node of nodes) parent.append((INLINE_BUILDERS[node.type] as (token: MdInline) => Node)(node));
}

/** An element whose content is the inline markdown of `text`. */
function inlineEl<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text: string): HTMLElementTagNameMap[K] {
  const node = element(tag, cls);
  appendInline(node, tokenizeInline(text));
  return node;
}

function codeBlock(block: BlockOf<'code'>): Node {
  const box = element('div', 'ui-md__block');
  if (block.lang) box.append(textEl('span', 'ui-md__lang', block.lang));
  box.append(textEl('pre', 'ui-md__pre', block.text));
  return box;
}

function listItem(item: BlockOf<'list'>['items'][number]): HTMLElement {
  const row = element('li', 'ui-md__li');
  row.style.setProperty('--d', String(item.depth));
  const mark = textEl('span', 'ui-md__mark', item.ordered ? item.marker : BULLETS[item.depth % BULLETS.length]);
  mark.setAttribute('aria-hidden', 'true');
  row.append(mark, inlineEl('span', 'ui-md__item', item.text));
  return row;
}

function listBlock(block: BlockOf<'list'>): Node {
  const list = element(block.ordered ? 'ol' : 'ul', 'ui-md__list');
  for (const item of block.items) list.append(listItem(item));
  return list;
}

/** A table row of `cell` elements, aligned per column. */
function tableRow(cells: readonly string[], cell: 'th' | 'td', align: readonly MdAlign[]): HTMLElement {
  const row = document.createElement('tr');
  cells.forEach((text, col) => {
    const column = document.createElement(cell);
    const alignment = align[col];
    if (alignment) column.style.textAlign = alignment;
    appendInline(column, tokenizeInline(text));
    row.append(column);
  });
  return row;
}

function tableBlock(block: BlockOf<'table'>): Node {
  // The table scrolls inside its box: the answer never gets a horizontal scrollbar.
  const box = element('div', 'ui-md__table');
  const table = element('table', 'ui-md__tbl');
  if (block.head) {
    const head = element('thead', '');
    head.append(tableRow(block.head, 'th', block.align));
    table.append(head);
  }
  const body = element('tbody', '');
  for (const row of block.rows) body.append(tableRow(row, 'td', block.align));
  table.append(body);
  box.append(table);
  return box;
}

/** One builder per block kind. */
const BLOCK_BUILDERS: { [K in MdBlock['type']]: (block: BlockOf<K>) => Node } = {
  paragraph: (block) => inlineEl('p', 'ui-md__p', block.text),
  heading: (block) => inlineEl('p', `ui-md__h ui-md__h${Math.min(block.level, 3)}`, block.text),
  code: codeBlock,
  list: listBlock,
  quote: (block) => inlineEl('blockquote', 'ui-md__quote', block.text),
  table: tableBlock,
  rule: () => element('hr', 'ui-md__rule'),
};

/** Builds the markdown as DOM nodes (textContent only: safe for text coming from the transcript). */
export function renderMarkdown(src: string): DocumentFragment {
  const fragment = document.createDocumentFragment();
  for (const block of tokenizeBlocks(src)) fragment.append((BLOCK_BUILDERS[block.type] as (token: MdBlock) => Node)(block));
  return fragment;
}
