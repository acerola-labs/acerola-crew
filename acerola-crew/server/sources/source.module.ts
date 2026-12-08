// Agent sources (one per tool: Claude Code, Codex...) and what the rest of the server expects from them.
//
// Each source watches the OPEN sessions of its tool and feeds the Office (addMain, addActivity...). The server
// connects them all through a SourceSet: the snapshot (meta.sources), /api/health, the terminal and an agent's
// transcript path go through it, without knowing which tool the agent comes from. Today only the Claude Code one
// exists (sources/watcher.ts, ClaudeWatcher); the Codex one comes in through the same contract.
//
// Terminal history (recent sessions, open or closed): one HistoryProvider per tool, together in one
// HistorySet that serves the /api/sessions/* routes. The Claude Code one is the SessionHistory (sources/history.ts).
//
// Boot: the source that rebuilds the open sessions when it starts calls office.beginBoot() before and
// office.endBoot() after, ALWAYS in pairs (in a `finally`, including in an async boot). The Office counts the boots:
// while any source is booting there are no notices, and the feed is kept to come out in chronological order at the end
// of the last boot (a source that never called endBoot would silence everyone's notices).
import type { Provider, RecentSession, SourceInfo } from '../../shared/types.type';
import { errMsg, log } from '../log.module';
import { HISTORY_LIMIT } from './history.module';
import { createTerminalParser, type TerminalParser } from './terminal.module';
import { tr } from '../../shared/i18n.module';

/** An agent source: watches the open sessions of one tool and feeds the Office. */
export interface AgentSource {
  readonly provider: Provider;
  /**
   * Boot (rebuilds the open sessions, between office.beginBoot/endBoot) and the live tracking. A synchronous source
   * finishes the boot before returning; an async one returns the promise (failures only go to the log).
   */
  start(): void | Promise<void>;
  stop(): void;
  /** One entry per observed account (meta.sources of the snapshot and /api/health). */
  sources(): SourceInfo[];
  /** Transcript file of an agent present in this source; undefined if the agent is not its (or has no file yet). */
  transcriptPathOf(agentId: string): string | undefined;
  /**
   * Terminal parser for the conversation of an agent of this source: a NEW one per call (parsers keep state).
   * Absent, or undefined, = the Claude Code one (createTerminalParser).
   */
  terminalParser?(agentId: string): TerminalParser | undefined;
}

/** All the agent sources connected, seen as one. */
export class SourceSet {
  private readonly list: AgentSource[] = [];

  constructor(sources: readonly AgentSource[] = []) {
    for (const source of sources) this.add(source);
  }

  /** Adds a source (before start()). */
  add(source: AgentSource): void {
    this.list.push(source);
  }

  all(): readonly AgentSource[] {
    return this.list;
  }

  /** The source of a tool, if it is connected. */
  of(provider: Provider): AgentSource | undefined {
    return this.list.find((source) => source.provider === provider);
  }

  /**
   * Connects the sources in the order they were added: the synchronous ones finish the boot right here (before the hub
   * starts broadcasting). The failure of one does not prevent the others: it goes to the log. The promise resolves when
   * the async ones finish connecting.
   */
  start(): Promise<void> {
    const pending: Promise<void>[] = [];
    for (const source of this.list) {
      const failed = (err: unknown) => log.error(tr('Fonte de agentes {0}: falha ao iniciar ({1}).', [source.provider, errMsg(err)]));
      try {
        const result = source.start();
        if (result) pending.push(result.catch(failed));
      } catch (err) {
        failed(err);
      }
    }
    return Promise.all(pending).then(() => undefined);
  }

  stop(): void {
    for (const source of this.list) {
      try {
        source.stop();
      } catch (err) {
        log.warn(tr('Fonte de agentes {0}: falha ao parar ({1}).', [source.provider, errMsg(err)]));
      }
    }
  }

  sources(): SourceInfo[] {
    return this.list.flatMap((source) => source.sources());
  }

  /** Transcript file of a present agent (the first source that knows it). */
  transcriptPathOf(agentId: string): string | undefined {
    for (const source of this.list) {
      const path = source.transcriptPathOf(agentId);
      if (path) return path;
    }
    return undefined;
  }

  /**
   * NEW parser for an agent's terminal: the one of the source that knows its transcript (transcriptPathOf); with no
   * source, or if it has none of its own, the Claude Code one.
   */
  parserFor(agentId: string): TerminalParser {
    const owner = this.list.find((source) => source.transcriptPathOf(agentId) !== undefined);
    return owner?.terminalParser?.(agentId) ?? createTerminalParser();
  }
}

// ---------------------------------------------------------------- terminal history

/** History session found: the conversation file and the terminal parser for it. */
export interface HistorySession {
  path: string;
  /** NEW parser on each call (the terminal creates another when the file is truncated or replaced). */
  createParser: () => TerminalParser;
}

/** Result of resolve(): the session or the HTTP error. */
export type HistoryResolveResult = HistorySession | { status: 400 | 404; error: string };

/** What the /api/sessions/* routes need: a single provider or the HistorySet. */
export interface SessionLookup {
  /** Recent sessions, from most recent activity to oldest. */
  list(): Promise<RecentSession[]>;
  /**
   * Validates and finds the session `sessionId` of the account (no path traversal). Never throws: 400 = invalid id,
   * 404 = unknown account or session.
   */
  resolve(account: string, sessionId: string): HistoryResolveResult;
}

/** History of a tool: its accounts' recent sessions. */
export interface HistoryProvider extends SessionLookup {
  readonly provider: Provider;
  /** The account belongs to this provider (the HistorySet sends its resolve() here). */
  hasAccount(account: string): boolean;
}

/**
 * Joins the history of all tools: the listing of everything (from most recent activity to oldest, up to `limit`)
 * and each session resolved by the account's provider. An account that no provider knows goes to the first one
 * (Claude Code's), which gives the usual error (400 for an invalid id, otherwise 404).
 */
export class HistorySet implements SessionLookup {
  private readonly list_: HistoryProvider[] = [];

  constructor(
    providers: readonly HistoryProvider[] = [],
    private readonly limit = HISTORY_LIMIT,
  ) {
    for (const provider of providers) this.add(provider);
  }

  add(provider: HistoryProvider): void {
    this.list_.push(provider);
  }

  /** A provider that fails does not bring down the others' listing (it only goes to the log); if all fail, the failure goes up. */
  async list(): Promise<RecentSession[]> {
    const results = await Promise.allSettled(this.list_.map((provider) => provider.list()));
    const out: RecentSession[] = [];
    const failures: Array<{ provider: Provider; err: unknown }> = [];
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') out.push(...result.value);
      else failures.push({ provider: this.list_[index].provider, err: result.reason });
    });
    if (failures.length && failures.length === results.length) throw failures[0].err;
    for (const failure of failures) {
      log.warnOnce(
        `history-list:${failure.provider}:${errMsg(failure.err)}`,
        tr('Histórico de sessões ({0}): falha ao listar ({1}).', [failure.provider, errMsg(failure.err)]),
      );
    }
    return out.sort((first, second) => second.lastAt - first.lastAt).slice(0, this.limit);
  }

  resolve(account: string, sessionId: string): HistoryResolveResult {
    const owner = this.list_.find((provider) => provider.hasAccount(account)) ?? this.list_[0];
    return owner ? owner.resolve(account, sessionId) : { status: 404, error: tr('conta desconhecida') };
  }
}
