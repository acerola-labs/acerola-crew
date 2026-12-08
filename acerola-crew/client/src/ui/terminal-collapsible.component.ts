// Blocks of the terminal that fold away: long texts with "… +N linhas", and one-click expanders (thinking, details).
import { h, setAttr, setText, setTitle } from './dom.component';
import type { PreviewSplit } from './terminal-entry.type';
import { moreLabel, diffLineKind, splitPreview } from './terminal-preview.util';
import { tr } from '../../../shared/i18n.module';

/** Writes a text into an element (plain text, or one element per diff line). */
export type Fill = (target: HTMLElement, text: string) => void;

/** What `collapsible` needs to build a block. */
export interface CollapsibleOptions {
  /** Full text of the block. */
  text: string;
  /** Lines that stay visible while collapsed. */
  maxLines: number;
  /** Classes of the outer element. */
  className: string;
  /** How the text is written (default: plain text). */
  fill?: Fill;
  /** Characters that stay visible while collapsed. */
  maxChars?: number;
}

/** Fills plain text. */
export const fillPlain: Fill = (target, text) => {
  target.textContent = text;
};

/** Diff: one element per line, with a green (+) or red (-) background, as in Claude Code. */
export const fillDiff: Fill = (target, text) => {
  const fragment = document.createDocumentFragment();
  for (const line of text.split('\n')) fragment.append(h('span', { class: `ui-term__dl is-${diffLineKind(line)}`, text: line || ' ' }));
  target.append(fragment);
};

/** Blocks the search opens when it reaches a result hidden inside them (collapsed previews, thinking, details). */
const expandables = new WeakMap<Element, () => void>();

/** Opens the collapsed blocks that hide `element` inside `stop` (e.g. a search hit in the "… +N linhas" part). */
export function revealWithin(element: Element, stop: Element): void {
  let hidden = false;
  for (let node: Element | null = element; node && node !== stop; node = node.parentElement) {
    if ((node as HTMLElement).hidden) hidden = true;
    const open = expandables.get(node);
    // Only the one that hides the excerpt opens (a hit already visible in the preview does not expand the block).
    if (open && hidden) {
      open();
      hidden = false;
    }
  }
}

/** The pieces of a collapsed block that change when it opens or shuts. */
interface CollapsedParts {
  box: HTMLElement;
  rest: HTMLElement;
  dots: HTMLElement | null;
  more: HTMLElement;
  split: PreviewSplit;
}

function setCollapsedState(parts: CollapsedParts, open: boolean): void {
  const { box, rest, dots, more, split } = parts;
  // Nothing visible while collapsed: without the frame, only the "… +N linhas".
  box.classList.toggle('is-shut', !open && split.headEnd === 0);
  rest.hidden = !open;
  if (dots) dots.hidden = open;
  setText(more, open ? tr('recolher') : moreLabel(split.hiddenLines));
  setAttr(more, 'aria-expanded', String(open));
  setTitle(more, open ? tr('Recolher') : tr('Mostrar tudo ({0} {1})', [split.total, split.total === 1 ? tr('linha') : tr('linhas')]));
}

/** Writes the visible head and the hidden rest of a collapsed text into `body`; returns the hidden rest and the "…". */
function fillCollapsedBody(body: HTMLElement, split: PreviewSplit, fill: Fill): Pick<CollapsedParts, 'rest' | 'dots'> {
  // Diff: one element per line (blocks); the rest starts on the next line.
  const block = fill === fillDiff;
  const head = h(block ? 'div' : 'span', {});
  fill(head, split.text.slice(0, split.headEnd));
  const rest = h(block ? 'div' : 'span', { hidden: true });
  fill(rest, block ? split.text.slice(split.headEnd).replace(/^\n/, '') : split.text.slice(split.headEnd));
  const dots = split.ellipsis ? h('span', { class: 'ui-term__dots', text: '…', attrs: { 'aria-hidden': 'true' } }) : null;
  body.append(head, ...(dots ? [dots] : []), rest);
  return { rest, dots };
}

/**
 * Text block that collapses when long, with "… +N linhas" to expand (and "recolher" afterwards). The whole text stays
 * in the DOM (the rest hidden), so the search finds and highlights what is collapsed.
 */
export function collapsible(options: CollapsibleOptions): HTMLElement {
  const split = splitPreview(options.text, options.maxLines, options.maxChars);
  const fill = options.fill ?? fillPlain;
  const body = h('div', { class: 'ui-term__pre' });
  const box = h('div', { class: options.className }, body);
  if (!split.collapsed) {
    fill(body, split.text);
    return box;
  }
  const { rest, dots } = fillCollapsedBody(body, split, fill);
  const more = h('button', { class: 'ui-term__more', type: 'button', attrs: { 'aria-expanded': 'false' } });
  const parts: CollapsedParts = { box, rest, dots, more, split };
  let open = false;
  const setOpen = (value: boolean) => {
    open = value;
    setCollapsedState(parts, open);
  };
  setOpen(false);
  more.addEventListener('click', () => setOpen(!open));
  expandables.set(box, () => {
    if (!open) setOpen(true);
  });
  box.append(more);
  return box;
}

/** Text that expands on a click (thinking, details of an event). */
export function expander(label: string, className: string, detail: string, detailClassName: string): HTMLElement {
  const body = h('div', { class: detailClassName, text: detail, hidden: true });
  const button = h('button', { class: className, type: 'button', text: label, attrs: { 'aria-expanded': 'false' } });
  let open = false;
  const setOpen = (value: boolean) => {
    open = value;
    body.hidden = !open;
    setAttr(button, 'aria-expanded', String(open));
  };
  button.addEventListener('click', () => setOpen(!open));
  const wrap = h('div', { class: 'ui-term__exp' }, button, body);
  expandables.set(wrap, () => setOpen(true));
  return wrap;
}
