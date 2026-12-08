// The conversation in memory: deduplicates entries, joins each result to its tool and caps the total.
import type { TerminalEntry } from '../../../shared/types.type';
import type { ResultEntry, TerminalBatch, TerminalItem, ToolEntry } from './terminal-entry.type';

/** Stable key of an entry (the kind is part of it: the id of a result may repeat the id of its tool). */
export function entryKey(entry: Pick<TerminalEntry, 'kind' | 'id'>): string {
  return `${entry.kind}:${entry.id}`;
}

/** Key of the row of a tool call, from the `toolUseId` its result carries. */
export function toolKey(toolUseId: string): string {
  return `tool:${toolUseId}`;
}

/**
 * The conversation in memory: deduplicates by id, joins each result to its tool by `toolUseId` and caps the total
 * number of items (the oldest leave). It does not know the DOM: it returns what changed for the screen to apply.
 */
export class TerminalLog {
  /** Items in arrival order (a Map keeps insertion order: the first one is the oldest). */
  private items = new Map<string, TerminalItem>();
  /** Keys of entries already seen (including the results joined to tools). */
  private seen = new Set<string>();

  get size(): number {
    return this.items.size;
  }

  /** Items in screen order (oldest to newest). */
  values(): IterableIterator<TerminalItem> {
    return this.items.values();
  }

  get(key: string): TerminalItem | undefined {
    return this.items.get(key);
  }

  reset(): void {
    this.items.clear();
    this.seen.clear();
  }

  /** Adds the entries that are new and reports which items appeared and which tools got their result. */
  push(entries: readonly TerminalEntry[]): TerminalBatch {
    const batch: TerminalBatch = { added: [], attached: [] };
    const freshTools = new Set<string>();
    for (const entry of entries) {
      const key = entryKey(entry);
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      if (entry.kind === 'tool') this.pushTool(entry, key, batch, freshTools);
      else if (entry.kind === 'result') this.pushResult(entry, key, batch, freshTools);
      else this.add({ type: 'entry', key, entry }, batch);
    }
    return batch;
  }

  /** Drops the oldest items until `limit` remain; returns the removed keys. */
  trim(limit: number): string[] {
    const removed: string[] = [];
    for (const [key, item] of this.items) {
      if (this.items.size <= limit) break;
      this.items.delete(key);
      this.seen.delete(key);
      if (item.type === 'tool' && item.result) this.seen.delete(entryKey(item.result));
      removed.push(key);
    }
    return removed;
  }

  private add(item: TerminalItem, batch: TerminalBatch): void {
    this.items.set(item.key, item);
    batch.added.push(item);
  }

  private pushTool(tool: ToolEntry, key: string, batch: TerminalBatch, freshTools: Set<string>): void {
    this.add({ type: 'tool', key, tool }, batch);
    freshTools.add(key);
  }

  private pushResult(result: ResultEntry, key: string, batch: TerminalBatch, freshTools: ReadonlySet<string>): void {
    const toolRowKey = toolKey(result.toolUseId);
    const tool = this.items.get(toolRowKey);
    if (tool?.type !== 'tool' || tool.result) {
      // Tool outside the window (or a repeated result): it shows up on its own.
      this.add({ type: 'orphan', key, result }, batch);
      return;
    }
    tool.result = result;
    // A tool of this same batch: the result goes out with it; otherwise it becomes an update of the existing row.
    if (!freshTools.has(toolRowKey)) batch.attached.push({ toolKey: toolRowKey, result });
  }
}
