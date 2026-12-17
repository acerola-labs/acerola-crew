// Where a terminal connection's conversation comes from: a real agent's (or history session's) JSONL transcript, read with its
// own FileTail, or a demo agent's fictional conversation regenerated on every cycle.
import type { Activity, AgentInfo, TerminalEntry, TerminalInit } from '../../../shared/types.type';
import { tr } from '../../../shared/i18n.module';
import { errMsg, log } from '../../log.module';
import type { Office } from '../../model/office.module';
import { FileTail } from '../../sources/tail.module';
import type { TerminalParser } from '../../sources/terminal.module';

/** Reads (of up to 8 MB each) per polling cycle: the rest waits for the next cycle. */
const READS_PER_POLL = 4;
const MAX_INIT_READS = 64;

/** Reading limits and the parser factory a transcript connection needs. */
export interface TranscriptOptions {
  transcriptPathOf: (agentId: string) => string | undefined;
  createParser: () => TerminalParser;
  initTailBytes: number;
  initEntries: number;
}

/** What a demo connection needs: the office, the conversation generator and how many entries `init` carries. */
export interface DemoOptions {
  office: Office;
  demoEntries: (agent: AgentInfo, history: Activity[]) => TerminalEntry[];
  initEntries: number;
}

/** What changed since the last cycle: `init` replaces everything; `stop` = there is nothing left to follow. */
export interface PollResult {
  init?: TerminalInit;
  append?: TerminalEntry[];
  stop?: boolean;
}

/** Where a connection's conversation comes from. */
export interface ConversationSource {
  readonly intervalMs: number;
  /** Recent conversation, for the `init`. */
  load(): TerminalInit;
  poll(): PollResult;
}

/** Passes the lines through the parser; a line that makes it fail is skipped without losing the rest of the batch. */
function parseInto(parser: TerminalParser, lines: readonly string[], out: TerminalEntry[]): void {
  for (const line of lines) {
    let entries: TerminalEntry[];
    try {
      entries = parser.push(line);
    } catch (err) {
      log.warnOnce(`terminal-parse:${errMsg(err)}`, tr('Terminal: linha do transcript ignorada ({0}).', [errMsg(err)]));
      continue;
    }
    for (const entry of entries) out.push(entry);
  }
}

/**
 * Real agent (or history session): reads the JSONL transcript with its own FileTail. `transcriptPathOf`
 * reports the swap of the main agent's transcript (/clear); in a history session it never changes.
 */
export class TranscriptSource implements ConversationSource {
  private tail: FileTail;
  /** Created in load(), which always runs before the first poll(). */
  private parser!: TerminalParser;

  constructor(
    private readonly agentId: string,
    path: string,
    private readonly options: TranscriptOptions,
    readonly intervalMs: number,
  ) {
    this.tail = new FileTail(path);
  }

  load(): TerminalInit {
    this.parser = this.options.createParser();
    const offset = this.tail.seekTail(this.options.initTailBytes);
    const keep = this.options.initEntries;
    let entries: TerminalEntry[] = [];
    let dropped = false;
    for (let i = 0; i < MAX_INIT_READS; i++) {
      const result = this.tail.read();
      parseInto(this.parser, result.lines, entries);
      // Discards the excess along the way (transcript with many small entries).
      if (entries.length > keep * 2) {
        entries = entries.slice(-keep);
        dropped = true;
      }
      if (!result.more) break;
    }
    if (entries.length > keep) {
      entries = entries.slice(-keep);
      dropped = true;
    }
    return { agentId: this.agentId, entries, truncated: offset > 0 || dropped };
  }

  poll(): PollResult {
    // /clear or /resume in the same process: the main agent stays the same, but the transcript is another one.
    const path = this.options.transcriptPathOf(this.agentId);
    if (path && path !== this.tail.path) {
      this.tail = new FileTail(path);
      return { init: this.load() };
    }
    const fresh: TerminalEntry[] = [];
    for (let i = 0; i < READS_PER_POLL; i++) {
      // File gone: `missing`, no lines; keeps trying in the next cycles.
      const result = this.tail.read();
      if (result.reset) return { init: this.load() };
      parseInto(this.parser, result.lines, fresh);
      if (!result.more) break;
    }
    return { append: fresh };
  }
}

/** Demo agent: fictional conversation built from the title and the simulated activities. */
export class DemoSource implements ConversationSource {
  /** Ids of the last generated list (what the client already has). */
  private sent = new Set<string>();

  constructor(
    private readonly agentId: string,
    private readonly options: DemoOptions,
    readonly intervalMs: number,
  ) {}

  private list(): TerminalEntry[] | undefined {
    const detail = this.options.office.detail(this.agentId);
    return detail ? this.options.demoEntries(detail.agent, detail.history) : undefined;
  }

  load(): TerminalInit {
    const all = this.list() ?? [];
    this.sent = new Set(all.map((entry) => entry.id));
    const entries = all.slice(-this.options.initEntries);
    return { agentId: this.agentId, entries, truncated: entries.length < all.length };
  }

  poll(): PollResult {
    const all = this.list();
    if (!all) return { stop: true };
    const fresh = all.filter((entry) => !this.sent.has(entry.id));
    this.sent = new Set(all.map((entry) => entry.id));
    return { append: fresh };
  }
}
