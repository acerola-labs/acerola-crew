// Terminal (Server-Sent Events) at GET /api/agents/:id/terminal: the session's conversation
// (prompts, replies, tools and results) rebuilt from the JSONL transcript by sources/terminal.ts.
// Named events: init | append (the `data` is the TerminalMessage of shared/types.ts). The route
// (http/app.ts) has already checked that the feature is on and that access is local.
//
// Each connection has its own FileTail and its own parser (the agent tool's one: SourceSet.parserFor; the Claude Code one by default): on connect, it reads
// the end of the transcript (≈4 MB, last 500 entries) and sends `init`; then, polling every ~400 ms, it sends `append` with what is new.
// Transcript truncated/replaced (or swapped by /clear in the same process) = new parser and `init` again. Demo agents have no transcript:
// their fictional conversation is regenerated every ~500 ms.
// History sessions (GET /api/sessions/:account/:sessionId/terminal, http/sessions.ts) use the same reader on the transcript already
// validated by the route, with slower polling (~2 s).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { demoTerminalEntries } from '../../shared/demo/terminal/terminal.util';
import type { Activity, AgentInfo, TerminalEntry, TerminalInit } from '../../shared/types.type';
import { errMsg, log } from '../log.module';
import type { Office } from '../model/office.module';
import { FileTail } from '../sources/tail.module';
import { createTerminalParser, type TerminalParser } from '../sources/terminal.module';
import { sendJson } from './app.module';
import { frame } from './sse.module';
import { tr } from '../../shared/i18n.module';

/** Terminals open at the same time (each one reads the transcript on its own). */
export const MAX_STREAMS = 8;
/** How much of the end of the transcript is read for the `init`. */
export const INIT_TAIL_BYTES = 4 * 1024 * 1024;
/** Entries sent in the `init` (the most recent ones). */
export const INIT_ENTRIES = 500;
/** How often (ms) a real agent's transcript is polled for new entries. */
export const POLL_MS = 400;
/** How often (ms) a demo agent's conversation is regenerated and compared. */
export const DEMO_POLL_MS = 500;
/** History session: almost always ended (polling only catches a resume with /resume). */
export const SESSION_POLL_MS = 2_000;
const PING_MS = 15_000;
/** A client that is too slow (buffer above this size) is disconnected; the EventSource reconnects. */
const MAX_BUFFERED = 8 * 1024 * 1024;
/** Reads (of up to 8 MB each) per polling cycle: the rest waits for the next cycle. */
const READS_PER_POLL = 4;
const MAX_INIT_READS = 64;
/** Prefix of the demo agents' ids (see Office.setDemo). */
const DEMO_PREFIX = 'demo:';

/** Options that wire the terminal streams to the office, transcripts, parsers and the demo. Tests swap them out. */
export interface TerminalOptions {
  office: Office;
  /** Path of a real agent's transcript (SourceSet.transcriptPathOf). */
  transcriptPathOf: (agentId: string) => string | undefined;
  /**
   * Parser of a real agent's conversation (SourceSet.parserFor): a NEW one on each call. If absent, or undefined,
   * it falls back to createParser.
   */
  parserFor?: (agentId: string) => TerminalParser | undefined;
  /** Factory of the default parser (tests); default: createTerminalParser (the Claude Code one). */
  createParser?: () => TerminalParser;
  /** Fictional conversation of the demo agents (tests); default: demoTerminalEntries. */
  demoEntries?: (agent: AgentInfo, history: Activity[]) => TerminalEntry[];
  maxStreams?: number;
  initTailBytes?: number;
  initEntries?: number;
  pollMs?: number;
  demoPollMs?: number;
  sessionPollMs?: number;
  pingMs?: number;
}

/** What changed since the last cycle: `init` replaces everything; `stop` = there is nothing left to follow. */
interface PollResult {
  init?: TerminalInit;
  append?: TerminalEntry[];
  stop?: boolean;
}

/** Where a connection's conversation comes from. */
interface ConversationSource {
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
class TranscriptSource implements ConversationSource {
  private tail: FileTail;
  /** Created in load(), which always runs before the first poll(). */
  private parser!: TerminalParser;

  constructor(
    private readonly agentId: string,
    path: string,
    private readonly options: Required<Pick<TerminalOptions, 'transcriptPathOf' | 'createParser' | 'initTailBytes' | 'initEntries'>>,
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
class DemoSource implements ConversationSource {
  /** Ids of the last generated list (what the client already has). */
  private sent = new Set<string>();

  constructor(
    private readonly agentId: string,
    private readonly options: { office: Office; demoEntries: NonNullable<TerminalOptions['demoEntries']>; initEntries: number },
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

interface Stream {
  res: ServerResponse;
  timer: ReturnType<typeof setInterval> | null;
}

/** Streams the conversations of agents and history sessions to the browser over SSE. */
export class TerminalStreams {
  private streams = new Set<Stream>();
  private pinger: ReturnType<typeof setInterval> | null = null;
  private readonly createParser: () => TerminalParser;
  private readonly demoEntries: NonNullable<TerminalOptions['demoEntries']>;
  private readonly maxStreams: number;
  private readonly initTailBytes: number;
  private readonly initEntries: number;
  private readonly pollMs: number;
  private readonly demoPollMs: number;
  private readonly sessionPollMs: number;
  private readonly pingMs: number;

  constructor(private readonly opts: TerminalOptions) {
    this.createParser = opts.createParser ?? createTerminalParser;
    this.demoEntries = opts.demoEntries ?? demoTerminalEntries;
    this.maxStreams = opts.maxStreams ?? MAX_STREAMS;
    this.initTailBytes = opts.initTailBytes ?? INIT_TAIL_BYTES;
    this.initEntries = opts.initEntries ?? INIT_ENTRIES;
    this.pollMs = opts.pollMs ?? POLL_MS;
    this.demoPollMs = opts.demoPollMs ?? DEMO_POLL_MS;
    this.sessionPollMs = opts.sessionPollMs ?? SESSION_POLL_MS;
    this.pingMs = opts.pingMs ?? PING_MS;
  }

  get size(): number {
    return this.streams.size;
  }

  stop(): void {
    for (const stream of [...this.streams]) {
      this.drop(stream);
      stream.res.end();
    }
  }

  /**
   * Opens an agent's terminal: `init` with the recent conversation, then `append` with the new entries.
   * Before the stream, errors answer JSON `{error}`: 404 (unknown agent or transcript),
   * 429 (too many open terminals) or 500 (unreadable transcript).
   */
  attach(req: IncomingMessage, res: ServerResponse, agentId: string): void {
    const source = this.sourceFor(agentId);
    if (typeof source === 'string') return sendJson(res, 404, { error: source });
    this.serve(req, res, agentId, source);
  }

  /**
   * Opens the conversation of a history session by its transcript `path` (the route has already validated account, id and path).
   * `streamId` goes in the `init` (e.g. "session:<account>:<sessionId>"); `createParser` is the session tool's one
   * (HistorySession.createParser; default: the Claude Code one). Same errors as attach (429/500).
   */
  attachSession(req: IncomingMessage, res: ServerResponse, streamId: string, path: string, createParser?: () => TerminalParser): void {
    const sourceOptions = {
      transcriptPathOf: () => undefined,
      createParser: createParser ?? this.createParser,
      initTailBytes: this.initTailBytes,
      initEntries: this.initEntries,
    };
    this.serve(req, res, streamId, new TranscriptSource(streamId, path, sourceOptions, this.sessionPollMs));
  }

  /** Applies the terminal limit, sends the `init` and opens the SSE stream for a source that has already been chosen. */
  private serve(req: IncomingMessage, res: ServerResponse, id: string, source: ConversationSource): void {
    if (this.streams.size >= this.maxStreams) {
      return sendJson(res, 429, { error: tr('terminais abertos demais (máximo de {0}); feche algum e tente de novo', [this.maxStreams]) });
    }
    let init: TerminalInit;
    try {
      init = source.load();
    } catch (err) {
      log.warnOnce(
        `terminal-load:${id}:${errMsg(err)}`,
        tr('Terminal de {0}: não foi possível ler o transcript ({1}).', [id, errMsg(err)]),
      );
      return sendJson(res, 500, { error: tr('não foi possível ler o transcript') });
    }
    req.socket.setTimeout(0);
    req.socket.setNoDelay(true);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 2000\n\n');
    const stream: Stream = { res, timer: null };
    this.streams.add(stream);
    this.write(stream, frame('init', init));
    stream.timer = setInterval(() => this.pump(stream, source, id), source.intervalMs);
    stream.timer.unref?.();
    const drop = () => this.drop(stream);
    req.on('close', drop);
    res.on('close', drop);
    res.on('error', drop);
    if (!this.pinger) {
      this.pinger = setInterval(() => {
        for (const client of [...this.streams]) this.write(client, ': ping\n\n');
      }, this.pingMs);
      this.pinger.unref?.();
    }
  }

  /** Source of the agent's conversation, or the 404 message. */
  private sourceFor(agentId: string): ConversationSource | string {
    const office = this.opts.office;
    if (office.has(agentId)) {
      const path = this.opts.transcriptPathOf(agentId);
      if (!path) return tr('transcript do agente não encontrado');
      const parserFor = this.opts.parserFor;
      const createParser = parserFor ? () => parserFor(agentId) ?? this.createParser() : this.createParser;
      const sourceOptions = {
        transcriptPathOf: this.opts.transcriptPathOf,
        createParser,
        initTailBytes: this.initTailBytes,
        initEntries: this.initEntries,
      };
      return new TranscriptSource(agentId, path, sourceOptions, this.pollMs);
    }
    // The demo agents are not among the Office's real ones, but office.detail finds them.
    if (agentId.startsWith(DEMO_PREFIX) && office.detail(agentId)) {
      return new DemoSource(agentId, { office, demoEntries: this.demoEntries, initEntries: this.initEntries }, this.demoPollMs);
    }
    return tr('agente não encontrado');
  }

  private pump(stream: Stream, source: ConversationSource, agentId: string): void {
    let result: PollResult;
    try {
      result = source.poll();
    } catch (err) {
      // e.g. transcript without read permission. Tries again in the next cycle.
      log.warnOnce(`terminal:${agentId}:${errMsg(err)}`, tr('Terminal de {0}: {1}', [agentId, errMsg(err)]));
      return;
    }
    if (result.init) this.write(stream, frame('init', result.init));
    if (result.append?.length) this.write(stream, frame('append', result.append));
    // The agent vanished (demo turned off or simulated session ended): the stream stays open with pings only.
    if (result.stop && stream.timer) {
      clearInterval(stream.timer);
      stream.timer = null;
    }
  }

  private write(stream: Stream, chunk: string): void {
    const res = stream.res;
    if (res.destroyed || res.writableEnded) return this.drop(stream);
    if (res.writableLength > MAX_BUFFERED) {
      this.drop(stream);
      res.destroy();
      return;
    }
    res.write(chunk);
  }

  private drop(stream: Stream): void {
    if (!this.streams.delete(stream)) return;
    if (stream.timer) clearInterval(stream.timer);
    stream.timer = null;
    if (!this.streams.size && this.pinger) {
      clearInterval(this.pinger);
      this.pinger = null;
    }
  }
}
