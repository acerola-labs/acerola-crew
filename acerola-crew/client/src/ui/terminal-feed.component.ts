// The flow of entries into the terminal: it applies each `init` and `append` to the rows, the scroll position and the search.
import type { TerminalEntry, TerminalInit } from '../../../shared/types.type';
import type { TerminalConversation } from './terminal-conversation.component';
import type { TerminalScroll } from './terminal-scroll.component';
import type { TerminalSearch } from './terminal-search.component';
import type { TerminalStream } from './terminal-stream.module';
import type { TerminalFilter } from './termtools.component';

/** The pieces the feed drives, and how to reach what lives outside them. */
export interface FeedParts {
  conversation: TerminalConversation;
  scroll: TerminalScroll;
  search: TerminalSearch;
  stream: TerminalStream;
  /** The filter selected now. */
  filter(): TerminalFilter;
  /** Server clock. */
  now(): number;
  /** Something the window shows changed (connection, counts, notices). */
  onChange(): void;
}

/** Applies the entries that arrive to the conversation, keeping the reading position and the search highlights. */
export class TerminalFeed {
  /** An `init` of this connection (or of a previous one, for the same agent) already arrived. */
  loaded = false;
  /** The server cut the beginning of the conversation. */
  truncated = false;
  /** Time of the newest entry (the footer of a resumed session follows it). */
  lastEntryAt = 0;

  constructor(private parts: FeedParts) {}

  /** Empties the rows and the highlights (the search term stays). */
  clear(): void {
    this.parts.conversation.reset();
    this.parts.search.clear();
  }

  /** Forgets everything about the previous conversation: a new one is about to open. */
  startFresh(): void {
    this.loaded = false;
    this.truncated = false;
    this.parts.scroll.reset();
    this.lastEntryAt = 0;
  }

  /** The whole conversation arrived (first connection or reconnection). */
  onInit(data: TerminalInit): void {
    const { conversation, scroll, search, stream } = this.parts;
    // Reconnecting while the user reads above: try to keep the same entry in the same place.
    const anchor = scroll.follow ? null : scroll.captureAnchor(conversation.rows);
    this.clear();
    stream.markOpen();
    this.loaded = true;
    this.truncated = data.truncated;
    scroll.unread = 0;
    this.ingest(data.entries, true);
    // The conversation was rebuilt: the search redoes the highlights (keeping the current result, if it still exists).
    if (search.isActive) search.run(false);
    const target = anchor ? conversation.rows.get(anchor.key) : undefined;
    if (anchor && target) scroll.restoreAnchor(anchor, target);
    else {
      scroll.follow = true;
      scroll.scrollToEnd();
    }
    this.parts.onChange();
  }

  /** Applies a batch: builds the new rows in a fragment, joins results and drops the oldest rows. */
  ingest(entries: readonly TerminalEntry[], initial: boolean): void {
    const { conversation, scroll, search } = this.parts;
    for (const entry of entries) if (entry.at > this.lastEntryAt) this.lastEntryAt = entry.at;
    const { batch, evicted } = conversation.push(entries);
    if (evicted.length) {
      scroll.keepPositionDuring(() => {
        conversation.removeRows(evicted);
        search.forget(evicted);
      });
    }
    const touched = conversation.attachResults(batch);
    const added = conversation.appendRows(batch, evicted, this.parts.now());
    touched.push(...added);
    conversation.applyFilter(this.parts.filter());
    // The search keeps working: it highlights what arrived (without changing the current result).
    if (!initial && search.isActive) search.refresh(touched);
    if (initial) return;
    if (scroll.follow) scroll.scrollToEnd();
    else scroll.unread += added.length + batch.attached.length;
    this.parts.onChange();
  }
}
