// Search box of the terminal (Ctrl/⌘+F or the magnifier): highlights every match, steps through them and counts them.
import { h, iconButton, setAttr, setHidden, setText, setTitle } from './dom.component';
import { ICONS } from './icons.module';
import { revealWithin } from './terminal-collapsible.component';
import type { SearchRef } from './terminal-entry.type';
import type { TerminalScroll } from './terminal-scroll.component';
import { SEARCH_DEBOUNCE_MS } from './terminal.config';
import { clearHits, foldQuery, globalIndex, highlightHits, refAt, searchCounter, stepMatch, type HitCounts } from './termtools.component';
import { tr } from '../../../shared/i18n.module';

/** Distance (px) from the edge of the view that a result must keep to count as visible. */
const HIT_MARGIN_PX = 8;

/** What the search needs from the terminal that hosts it. */
export interface SearchHost {
  /** Rows on screen, by key, in screen order. */
  readonly rows: ReadonlyMap<string, HTMLElement>;
  readonly scroll: TerminalScroll;
  /** There is a conversation to search in. */
  hasConversation(): boolean;
  /** Puts the focus back on the conversation. */
  focusLog(): void;
}

function isMac(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
}

/** The search of the conversation: its widgets and the highlights it keeps on the rows. */
export class TerminalSearch {
  /** The search box (hidden until the search opens). */
  readonly el: HTMLElement;
  /** The magnifier button of the window bar. */
  readonly findButton: HTMLButtonElement;
  private input: HTMLInputElement;
  private countEl: HTMLElement;
  private opened = false;
  /** The term, already folded (lowercase, no accents); '' = no search. */
  private folded = '';
  /** Highlights of each row (including the rows hidden by the filter, which do not count). */
  private hits = new Map<string, HTMLElement[]>();
  private current: SearchRef | null = null;
  private currentEl: HTMLElement | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private host: SearchHost) {
    const findKey = isMac() ? '⌘F' : 'Ctrl+F';
    this.findButton = iconButton(
      ICONS.search,
      tr('Buscar na conversa ({0})', [findKey]),
      () => this.toggle(),
      'ui-icon-btn--sm ui-term__find',
    );
    setAttr(this.findButton, 'aria-expanded', 'false');
    this.input = this.createInput();
    this.countEl = h('span', { class: 'ui-term__count', attrs: { 'aria-live': 'polite' } });
    this.el = this.createBox();
  }

  get isOpen(): boolean {
    return this.opened;
  }

  /** There is a search term (the highlights are alive). */
  get isActive(): boolean {
    return this.folded !== '';
  }

  toggle(): void {
    if (this.opened) this.close(true);
    else this.open();
  }

  open(): void {
    if (!this.host.hasConversation()) return;
    const wasOpen = this.opened;
    this.opened = true;
    setHidden(this.el, false);
    setAttr(this.findButton, 'aria-expanded', 'true');
    this.findButton.classList.add('is-on');
    this.input.focus();
    this.input.select();
    // Reopened with the previous term: highlight again.
    if (!wasOpen && this.input.value.trim()) this.run(true);
    else this.render();
  }

  close(focusLog: boolean): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.opened) return;
    this.opened = false;
    setHidden(this.el, true);
    setAttr(this.findButton, 'aria-expanded', 'false');
    this.findButton.classList.remove('is-on');
    this.run(false);
    if (focusLog) this.host.focusLog();
  }

  /**
   * Redoes every highlight. `reset` = new term: the current result becomes the first one from what is on screen;
   * otherwise it keeps the current one (if it still exists).
   */
  run(reset: boolean): void {
    this.timer = null;
    const folded = this.opened ? foldQuery(this.input.value) : '';
    for (const spans of this.hits.values()) clearHits(spans);
    this.hits.clear();
    this.currentEl = null;
    const previous = this.current;
    this.current = null;
    this.folded = folded;
    if (folded) {
      for (const [key, row] of this.host.rows) {
        const spans = highlightHits(row, folded);
        if (spans.length) this.hits.set(key, spans);
      }
      this.current = reset ? this.firstHitInView() : previous;
      this.markCurrent(reset);
    }
    this.render();
  }

  /** Highlights of new or changed rows (a result that arrived), without touching the current result. */
  refresh(keys: readonly string[]): void {
    for (const key of keys) {
      const old = this.hits.get(key);
      if (old) clearHits(old);
      this.hits.delete(key);
      const row = this.host.rows.get(key);
      const spans = row ? highlightHits(row, this.folded) : [];
      if (spans.length) this.hits.set(key, spans);
    }
    this.markCurrent(false);
    this.render();
  }

  /** Rows left the screen: their highlights go with them. */
  forget(keys: readonly string[]): void {
    for (const key of keys) {
      this.hits.delete(key);
      if (this.current?.key === key) this.current = null;
    }
  }

  /** The conversation was cleared: nothing is highlighted any more (the term stays). */
  clear(): void {
    this.hits.clear();
    this.current = null;
    this.currentEl = null;
  }

  /** The filter changed: the current result may be gone. */
  filterChanged(): void {
    if (!this.folded) return;
    this.markCurrent(false);
    this.render();
  }

  /** Next (1) or previous (-1) result: opens the collapsed blocks that hide it and scrolls to it. */
  go(direction: 1 | -1): void {
    if (!this.opened) return this.open();
    this.flush();
    const counts = this.visibleCounts();
    const total = counts.reduce((sum, [, count]) => sum + count, 0);
    if (!total) return;
    this.current = refAt(counts, stepMatch(globalIndex(counts, this.current), total, direction));
    this.markCurrent(true);
    this.render(counts);
  }

  private createInput(): HTMLInputElement {
    const input = h('input', {
      class: 'ui-term__search-input',
      type: 'text',
      attrs: {
        placeholder: tr('Buscar na conversa'),
        'aria-label': tr('Buscar na conversa'),
        autocomplete: 'off',
        spellcheck: 'false',
        enterkeyhint: 'search',
      },
    });
    input.addEventListener('input', () => this.schedule());
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.go(event.shiftKey ? -1 : 1);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.close(true);
      }
    });
    return input;
  }

  private createBox(): HTMLElement {
    const icon = h('span', { class: 'ui-term__search-icon', attrs: { 'aria-hidden': 'true' } });
    icon.innerHTML = ICONS.search;
    return h(
      'div',
      { class: 'ui-term__search', role: 'search', hidden: true },
      icon,
      this.input,
      this.countEl,
      iconButton(ICONS.chevronUp, tr('Resultado anterior (Shift+Enter)'), () => this.go(-1), 'ui-icon-btn--sm ui-term__step'),
      iconButton(ICONS.chevronDown, tr('Próximo resultado (Enter)'), () => this.go(1), 'ui-icon-btn--sm ui-term__step'),
      iconButton(ICONS.close, tr('Fechar a busca (Esc)'), () => this.close(true), 'ui-icon-btn--sm ui-term__step'),
    );
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.run(true), SEARCH_DEBOUNCE_MS);
  }

  /** A pending search (the user pressed Enter right after typing): runs now. */
  private flush(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.run(true);
  }

  /** [row, number of highlights] of the visible rows, in screen order. */
  private visibleCounts(): [string, number][] {
    const counts: [string, number][] = [];
    for (const [key, row] of this.host.rows) {
      const spans = this.hits.get(key);
      if (spans && !row.classList.contains('is-filtered')) counts.push([key, spans.length]);
    }
    return counts;
  }

  /** The first visible result from the top of the view (or the first of all, if there is none below). */
  private firstHitInView(): SearchRef | null {
    const top = this.host.scroll.el.getBoundingClientRect().top;
    let first: SearchRef | null = null;
    for (const [key] of this.visibleCounts()) {
      first ??= { key, index: 0 };
      if (this.host.rows.get(key)!.getBoundingClientRect().bottom < top) continue;
      const index = this.hits.get(key)!.findIndex((span) => span.getBoundingClientRect().bottom >= top);
      if (index >= 0) return { key, index };
    }
    return first;
  }

  /** Marks the current result (it vanishes if its row left or was hidden by the filter); with `scroll`, goes to it. */
  private markCurrent(scroll: boolean): void {
    this.currentEl?.classList.remove('is-current');
    this.currentEl = null;
    const ref = this.current;
    if (!ref) return;
    const row = this.host.rows.get(ref.key);
    const spans = this.hits.get(ref.key);
    if (!row || !spans?.length || row.classList.contains('is-filtered')) {
      this.current = null;
      return;
    }
    const index = Math.min(ref.index, spans.length - 1);
    const span = spans[index];
    this.current = { key: ref.key, index };
    revealWithin(span, row);
    span.classList.add('is-current');
    this.currentEl = span;
    if (scroll) this.scrollToHit(span);
  }

  private scrollToHit(span: HTMLElement): void {
    const spanBox = span.getBoundingClientRect();
    const viewBox = this.host.scroll.el.getBoundingClientRect();
    if (spanBox.top < viewBox.top + HIT_MARGIN_PX || spanBox.bottom > viewBox.bottom - HIT_MARGIN_PX) {
      this.host.scroll.el.scrollTop += spanBox.top - viewBox.top - (viewBox.height - spanBox.height) / 2;
    }
    // Left the end to read the result: new messages do not pull the view back.
    this.host.scroll.syncFollow();
  }

  private render(counts: HitCounts = this.visibleCounts()): void {
    const total = counts.reduce((sum, [, count]) => sum + count, 0);
    const active = this.opened && !!this.folded;
    setText(this.countEl, active ? searchCounter(globalIndex(counts, this.current), total) : '');
    setTitle(this.countEl, active ? this.countTitle(total) : '');
    this.el.classList.toggle('is-miss', active && total === 0);
  }

  private countTitle(total: number): string {
    if (!total) return tr('Nenhum resultado');
    return `${total} ${total === 1 ? tr('resultado') : tr('resultados')}`;
  }
}
