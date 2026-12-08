// The rows of the conversation on screen: the log of items, the DOM row of each one and which rows the filter shows.
import type { TerminalEntry } from '../../../shared/types.type';
import { h } from './dom.component';
import type { TerminalBatch } from './terminal-entry.type';
import { TerminalLog } from './terminal-log.module';
import { attachResult, buildItemRow, type Copier, type ToolRefs } from './terminal-rows.component';
import { TERMINAL_DOM_LIMIT } from './terminal.config';
import { finalAnswerKeys, itemVisible, type TerminalFilter } from './termtools.component';

const NO_FINALS: ReadonlySet<string> = new Set();

/** What pushing entries did: the batch and the keys of the rows that left to respect the DOM limit. */
export interface PushResult {
  batch: TerminalBatch;
  evicted: string[];
}

/** The conversation as rows: it keeps the log and the DOM row of each item in step. */
export class TerminalConversation {
  /** The element that holds the rows. */
  readonly list: HTMLElement = h('div', { class: 'ui-term__list' });
  /** Rows by item key, in screen order. */
  readonly rows = new Map<string, HTMLElement>();
  /** Rows shown with the current filter. */
  visibleRows = 0;
  private log = new TerminalLog();
  private tools = new Map<string, ToolRefs>();

  constructor(private copy: Copier) {}

  /** Number of rows on screen. */
  get size(): number {
    return this.rows.size;
  }

  /** Empties the conversation. */
  reset(): void {
    this.log.reset();
    this.rows.clear();
    this.tools.clear();
    this.visibleRows = 0;
    this.list.replaceChildren();
  }

  /** Adds entries to the log and drops the oldest items beyond the DOM limit. */
  push(entries: readonly TerminalEntry[]): PushResult {
    const batch = this.log.push(entries);
    return { batch, evicted: this.log.trim(TERMINAL_DOM_LIMIT) };
  }

  /** Takes the rows of dropped items off the screen. */
  removeRows(keys: readonly string[]): void {
    for (const key of keys) {
      this.rows.get(key)?.remove();
      this.rows.delete(key);
      this.tools.delete(key);
    }
  }

  /** Puts the results that arrived into the rows of their tools; returns the keys of the rows touched. */
  attachResults(batch: TerminalBatch): string[] {
    const touched: string[] = [];
    for (const { toolKey: key, result } of batch.attached) {
      const refs = this.tools.get(key);
      if (!refs) continue;
      attachResult(refs, result, this.copy);
      touched.push(key);
    }
    return touched;
  }

  /** Builds the rows of the new items (those not already dropped) in one fragment; returns their keys. */
  appendRows(batch: TerminalBatch, evicted: readonly string[], now: number): string[] {
    const gone = new Set(evicted);
    const fragment = document.createDocumentFragment();
    const added: string[] = [];
    for (const item of batch.added) {
      if (gone.has(item.key)) continue;
      const built = buildItemRow(item, { now, copy: this.copy });
      built.element.dataset.key = item.key;
      this.rows.set(item.key, built.element);
      if (built.tool) this.tools.set(item.key, built.tool);
      fragment.append(built.element);
      added.push(item.key);
    }
    this.list.append(fragment);
    return added;
  }

  /** Shows or hides each row by the filter (the prompts-only filter depends on what comes after each answer). */
  applyFilter(filter: TerminalFilter): void {
    const finals = filter === 'prompts' ? finalAnswerKeys(this.log.values()) : NO_FINALS;
    let visible = 0;
    for (const item of this.log.values()) {
      const row = this.rows.get(item.key);
      if (!row) continue;
      const show = itemVisible(item, filter, finals);
      row.classList.toggle('is-filtered', !show);
      if (show) visible++;
    }
    this.visibleRows = visible;
  }
}
