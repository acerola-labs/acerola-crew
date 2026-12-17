// Source of OpenCode agents (AgentSource 'opencode', see sources/source.ts): watches the `opencode serve` server (API
// v2) through the SSE /api/event and, at boot, through the GETs of active and recent sessions. Each session becomes an agent:
// - main agent, in the room of its folder (location.directory), while it runs or had activity in the last RECENT_MS;
// - subagent of the parent session, when it has parentID: joins while it works and delivers (📦) when it finishes;
// - subagent of a Claude Code session, when metadata.ocgo.thread is the id of a Claude session present in the
//   office: the same as a native subagent (joins, works, delivers). Without that session, it becomes a normal main agent.
// The link (main or subagent, and whose) is decided when the session joins; afterwards it only changes presence.
//
// Server down (it is on demand and shuts itself off after 30 min without a busy session): the source retries with
// backoff, warns once per drop and, after OFFLINE_GRACE_MS, its agents disappear (like a closed session). When it comes back,
// the boot rebuilds the office. The source only reads (GET and /api/event): it never sends a prompt, command or permission.
//
// Known limits: an idle session for more than RECENT_MS leaves the office until it works again; a link with a
// Claude Code session is only seen if the Claude session is already in the office when the OpenCode session joins.
import type { AgentStats, SourceInfo } from '../../../shared/types.type';
import { tr } from '../../../shared/i18n.module';
import type { OpenCodeConfig } from '../../config.util';
import type { AccountsService } from '../../accounts/service.module';
import { errMsg, log } from '../../log.module';
import type { Office } from '../../model/office.module';
import { SPECIAL } from '../../../shared/activity/activity.module';
import type { AgentSource } from '../source.module';
import { describeOpenCodeTool } from './activity.util';
import { OpenCodeClient, OpenCodeHttpError, OpenCodeStallError, readSse, type OpenCodeSessionInfo } from './client.module';

/** Session with no activity and stopped for longer than this leaves the office. */
export const RECENT_MS = 30 * 60_000;
/** Server down for longer than this: the source's agents disappear. */
export const OFFLINE_GRACE_MS = 15_000;
/** Sweep interval (sessions that aged out leave; stopped activity goes back to "thinking"). */
export const SWEEP_MS = 10_000;
/** Wait between reconnection attempts: grows from RETRY_MIN_MS up to RETRY_MAX_MS. */
export const RETRY_MIN_MS = 1_000;
/** Longest wait between reconnection attempts. */
export const RETRY_MAX_MS = 30_000;
/** Event stream without any byte for this long: dead connection, reconnect. */
export const STALL_MS = 120_000;
/** Newest sessions requested at boot. */
const RECENT_LIMIT = 100;
/** Maximum depth when resolving parents (session under session under session...). */
const MAX_DEPTH = 4;

const MAIN_ROLE = tr('Agente principal (OpenCode)');
const SUB_ROLE = tr('Subagente (OpenCode)');

/** Source timings (the defaults are the production ones; the tests shorten them). */
export interface OpenCodeTiming {
  recentMs: number;
  graceMs: number;
  sweepMs: number;
  retryMinMs: number;
  retryMaxMs: number;
  stallMs: number;
}

/** Options to build the OpenCode source: accounts, office, config, and optional clock, fetch and timing overrides. */
export interface OpenCodeSourceOptions {
  accounts: AccountsService;
  office: Office;
  config: OpenCodeConfig;
  now?: () => number;
  fetch?: typeof fetch;
  timing?: Partial<OpenCodeTiming>;
}

/** An OpenCode session known to the source (inside or outside the office). */
interface Track {
  /** OpenCode sessionID. */
  id: string;
  /** Id in the Office. */
  key: string;
  directory: string;
  parentID?: string;
  /** metadata.ocgo.thread: id of a Claude Code session. */
  thread?: string;
  title?: string;
  model?: string;
  createdAt: number;
  /** Last news of the session (epoch ms): boot update or an event. */
  lastAt: number;
  running: boolean;
  inOffice: boolean;
  /** Owner key when it joined as a subagent; absent = main. */
  ownerKey?: string;
  stats: AgentStats;
  /** Tool calls in progress: call id → name. */
  calls: Map<string, string>;
}

type State = 'starting' | 'online' | 'offline';

/** AgentSource that mirrors the OpenCode server's sessions into the office, reconnecting when the server drops. */
export class OpenCodeSource implements AgentSource {
  readonly provider = 'opencode' as const;
  private readonly accountId: string;
  private readonly client: OpenCodeClient;
  private readonly now: () => number;
  private readonly timing: OpenCodeTiming;
  private readonly tracks = new Map<string, Track>();
  private readonly pendingFetch = new Set<string>();
  private state: State = 'starting';
  private error?: string;
  private retryWait: number;
  private stopped = false;
  private abort: AbortController | null = null;
  private wake: { timer: ReturnType<typeof setTimeout>; resolve: () => void } | null = null;
  private graceTimer: ReturnType<typeof setTimeout> | null = null;
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private firstTry: Promise<void> = Promise.resolve();
  private markFirstTry: () => void = () => undefined;

  constructor(private readonly opts: OpenCodeSourceOptions) {
    this.now = opts.now ?? Date.now;
    this.timing = {
      recentMs: RECENT_MS,
      graceMs: OFFLINE_GRACE_MS,
      sweepMs: SWEEP_MS,
      retryMinMs: RETRY_MIN_MS,
      retryMaxMs: RETRY_MAX_MS,
      stallMs: STALL_MS,
      ...opts.timing,
    };
    this.retryWait = this.timing.retryMinMs;
    this.client = new OpenCodeClient({ url: opts.config.url, password: opts.config.password, fetch: opts.fetch });
    // One account per server (no usage or plan: OpenCode has no plan limit that the source reads).
    const [entry] = opts.accounts.setProviderAccounts('opencode', [
      { dir: opts.config.url, detected: { id: 'opencode', configDir: opts.config.url, short: 'O', name: 'OpenCode', color: '#5ab0a0' } },
    ]);
    this.accountId = entry.id;
  }

  /** Starts: the first attempt (boot) ends before the promise resolves; afterwards the source keeps going in the reconnection cycle. */
  start(): Promise<void> {
    this.stopped = false;
    this.firstTry = new Promise<void>((resolve) => (this.markFirstTry = resolve));
    this.sweepTimer = setInterval(() => this.safeSweep(), this.timing.sweepMs);
    this.sweepTimer.unref?.();
    void this.run();
    return this.firstTry;
  }

  stop(): void {
    this.stopped = true;
    this.abort?.abort();
    this.abort = null;
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    if (this.graceTimer) clearTimeout(this.graceTimer);
    this.sweepTimer = null;
    this.graceTimer = null;
    if (this.wake) {
      clearTimeout(this.wake.timer);
      this.wake.resolve();
      this.wake = null;
    }
    this.markFirstTry();
  }

  sources(): SourceInfo[] {
    let sessions = 0;
    for (const track of this.tracks.values()) if (track.inOffice && track.ownerKey === undefined) sessions++;
    const info: SourceInfo = {
      label: this.accountId,
      provider: 'opencode',
      path: this.opts.config.url,
      sessions,
      ok: this.state === 'online',
    };
    if (this.error && this.state !== 'online') info.error = this.error;
    return [info];
  }

  /** No transcript file: this source's terminal is left for later (the default parser does not apply). */
  transcriptPathOf(_agentId: string): undefined {
    return undefined;
  }

  // ---------------------------------------------------------------- connection

  private async run(): Promise<void> {
    while (!this.stopped) {
      const controller = new AbortController();
      this.abort = controller;
      try {
        await this.cycle(controller.signal);
      } catch (err) {
        if (this.stopped) return;
        this.offline(err);
      } finally {
        controller.abort();
        this.abort = null;
      }
      if (this.stopped) return;
      await this.sleep(this.retryWait);
      this.retryWait = Math.min(this.retryWait * 2, this.timing.retryMaxMs);
    }
  }

  /** One connection: checks the server, opens the stream, does the boot and reads the events until the connection drops (always throws). */
  private async cycle(signal: AbortSignal): Promise<void> {
    const info = await this.client.info();
    const stream = await this.client.openEvents(signal);
    await this.bootSnapshot();
    this.online(info.version);
    await readSse(stream, (event) => this.onEvent(event), this.timing.stallMs);
    throw new Error(tr('o servidor fechou a conexão de eventos'));
  }

  /** Boot: the active and the recent sessions, between office.beginBoot and office.endBoot (always in pairs). */
  private async bootSnapshot(): Promise<void> {
    const office = this.opts.office;
    office.beginBoot();
    try {
      const [activeIds, recent] = await Promise.all([this.client.activeIds(), this.client.recentSessions(RECENT_LIMIT)]);
      const byId = new Map(recent.map((session) => [session.id, session]));
      for (const id of activeIds) {
        if (byId.has(id)) continue;
        const session = await this.client.session(id);
        if (session) byId.set(id, session);
      }
      this.applySnapshot(new Set(activeIds), [...byId.values()]);
    } finally {
      office.endBoot();
    }
  }

  private applySnapshot(active: Set<string>, sessions: OpenCodeSessionInfo[]): void {
    const now = this.now();
    const seen = new Set<string>();
    for (const session of sessions) {
      if (session.time?.archived) continue;
      const timestamp = session.time?.updated ?? session.time?.created ?? now;
      const running = active.has(session.id);
      if (!running && now - timestamp >= this.timing.recentMs) continue;
      seen.add(session.id);
      this.upsert(session, running, timestamp);
    }
    // What the server no longer returns (deleted, or aged out) leaves.
    for (const id of [...this.tracks.keys()]) if (!seen.has(id)) this.forget(id);
    this.reconcileAll();
  }

  private online(version: string): void {
    const was = this.state;
    this.state = 'online';
    this.error = undefined;
    this.retryWait = this.timing.retryMinMs;
    if (this.graceTimer) clearTimeout(this.graceTimer);
    this.graceTimer = null;
    if (was !== 'online') log.info(tr('OpenCode ({0}): conectado (versão {1}).', [this.opts.config.url, version]));
    this.markFirstTry();
  }

  private offline(err: unknown): void {
    const was = this.state;
    this.state = 'offline';
    this.error = describeError(err);
    this.markFirstTry();
    // One warning per drop (not per attempt); the agents leave only if the drop goes past the grace period.
    if (was !== 'offline') log.warn(tr('OpenCode ({0}): sem resposta ({1}). Tentando de novo.', [this.opts.config.url, this.error]));
    if (!this.graceTimer) {
      this.graceTimer = setTimeout(() => {
        this.graceTimer = null;
        this.dropAll();
      }, this.timing.graceMs);
      this.graceTimer.unref?.();
    }
  }

  private sleep(delayMs: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.wake = null;
        resolve();
      }, delayMs);
      timer.unref?.();
      this.wake = { timer, resolve };
    });
  }

  /** Server went down for good: the agents leave (subagents deliver, as in the other sources when they disappear). */
  private dropAll(): void {
    const all = [...this.tracks.values()];
    for (const track of all.filter((x) => x.ownerKey !== undefined)) this.leave(track);
    for (const track of all) this.leave(track);
    this.tracks.clear();
  }

  // ---------------------------------------------------------------- live events

  private onEvent(raw: unknown): void {
    const envelope = asEnvelope(raw);
    if (!envelope) return;
    const sid = str(envelope.data.sessionID);
    if (!sid) return;
    if (envelope.type === 'session.created') {
      this.onCreated(sid, envelope);
      return;
    }
    if (envelope.type === 'session.deleted') {
      this.forget(sid);
      return;
    }
    const track = this.tracks.get(sid);
    if (!track) {
      if (envelope.type === 'session.execution.started') void this.fetchUnknown(sid);
      return;
    }
    const timestamp = typeof envelope.created === 'number' ? envelope.created : this.now();
    track.lastAt = Math.max(track.lastAt, timestamp);
    const data = envelope.data;
    switch (envelope.type) {
      case 'session.renamed':
        track.title = str(data.title) ?? track.title;
        break;
      case 'session.execution.started':
        track.running = true;
        break;
      case 'session.step.started':
        track.model = str(rec(data.model)?.id) ?? track.model;
        break;
      case 'session.step.ended': {
        const tokens = rec(data.tokens);
        track.stats.tokensIn += num(tokens?.input);
        track.stats.tokensOut += num(tokens?.output);
        break;
      }
      case 'session.tool.input.started': {
        const callId = str(data.id);
        const name = str(data.name);
        if (callId && name) track.calls.set(callId, name);
        break;
      }
      case 'session.tool.called':
        this.toolCalled(track, data, timestamp);
        break;
      case 'session.tool.success': {
        const callId = str(data.id);
        if (callId) track.calls.delete(callId);
        break;
      }
      case 'session.tool.failed':
        this.toolFailed(track, data, timestamp);
        break;
      case 'session.text.ended':
        this.text(track, data, timestamp, envelope.id);
        break;
      default:
        if (envelope.type.startsWith('session.execution.')) track.running = false;
    }
    this.reconcile(track);
  }

  private onCreated(sid: string, envelope: Envelope): void {
    const data = envelope.data;
    const timestamp = typeof envelope.created === 'number' ? envelope.created : this.now();
    const directory = str(envelope.location?.directory) ?? str(rec(data.location)?.directory) ?? '';
    const session: OpenCodeSessionInfo = { id: sid, location: { directory }, time: { created: timestamp, updated: timestamp } };
    const parentID = str(data.parentID);
    if (parentID) session.parentID = parentID;
    const title = str(data.title);
    if (title) session.title = title;
    const metadata = rec(data.metadata);
    if (metadata) session.metadata = metadata;
    const model = rec(data.model);
    if (model) session.model = { id: str(model.id) };
    this.reconcile(this.upsert(session, false, timestamp));
  }

  /** Session that started running and was not in the boot list (an old session, woken up): fetches its data. */
  private async fetchUnknown(sid: string): Promise<void> {
    if (this.pendingFetch.has(sid)) return;
    this.pendingFetch.add(sid);
    try {
      const session = await this.client.session(sid);
      if (session && !session.time?.archived && this.state === 'online') {
        const timestamp = session.time?.updated ?? this.now();
        this.reconcile(this.upsert(session, true, timestamp));
      }
    } catch {
      // Without the session, its next event tries again; the server-down warning was already given by whoever dropped it.
    } finally {
      this.pendingFetch.delete(sid);
    }
  }

  private toolCalled(track: Track, data: Record<string, unknown>, timestamp: number): void {
    const callId = str(data.id);
    const name = (callId && track.calls.get(callId)) || str(data.name) || 'tool';
    track.stats.toolCalls += 1;
    if (!this.opts.office.has(track.key)) return;
    const { desc, tool } = describeOpenCodeTool(name, rec(data.input) ?? {});
    this.opts.office.addActivity(track.key, { id: `${track.key}#${callId ?? timestamp}`, at: timestamp, ...desc, tool }, true);
    this.push(track);
  }

  private toolFailed(track: Track, data: Record<string, unknown>, timestamp: number): void {
    const callId = str(data.id);
    const name = (callId && track.calls.get(callId)) || str(data.name) || 'tool';
    if (callId) track.calls.delete(callId);
    const error = rec(data.error);
    // A user interruption is not a tool error (the execution event already shows that it stopped).
    if (error?.type === 'aborted' || !this.opts.office.has(track.key)) return;
    const msg = str(error?.message);
    this.opts.office.addActivity(
      track.key,
      { id: `${track.key}#${callId ?? timestamp}:err`, at: timestamp, ...SPECIAL.error(name, msg), tool: name, error: true },
      true,
    );
  }

  private text(track: Track, data: Record<string, unknown>, timestamp: number, eventId: string | undefined): void {
    const text = str(data.text);
    if (!text || !this.opts.office.has(track.key)) return;
    this.opts.office.addActivity(
      track.key,
      { id: `${track.key}#text:${eventId ?? timestamp}`, at: timestamp, ...SPECIAL.respond(text) },
      true,
    );
  }

  // ---------------------------------------------------------------- sessions and office

  /** Creates or updates the session record (without touching the office). */
  private upsert(session: OpenCodeSessionInfo, running: boolean, timestamp: number): Track {
    let track = this.tracks.get(session.id);
    if (!track) {
      track = {
        id: session.id,
        key: `${this.accountId}:${session.id}`,
        directory: '',
        createdAt: session.time?.created ?? timestamp,
        lastAt: timestamp,
        running,
        inOffice: false,
        stats: zeroStats(),
        calls: new Map(),
      };
      this.tracks.set(session.id, track);
    }
    track.directory = session.location?.directory || track.directory;
    track.parentID = session.parentID || undefined;
    track.thread = threadOf(session.metadata);
    track.title = session.title || undefined;
    track.model = session.model?.id || track.model;
    track.createdAt = session.time?.created ?? track.createdAt;
    track.lastAt = Math.max(track.lastAt, timestamp);
    track.running = running;
    return track;
  }

  private reconcileAll(): void {
    for (const track of [...this.tracks.values()]) this.reconcile(track);
  }

  private safeSweep(): void {
    if (this.state !== 'online') return;
    try {
      this.reconcileAll();
      for (const track of this.tracks.values())
        if (track.inOffice && track.ownerKey === undefined && track.running) this.opts.office.fillWorkingActivity(track.key);
    } catch (err) {
      log.warnOnce(`opencode-sweep:${errMsg(err)}`, tr('OpenCode: falha na varredura: {0}', [errMsg(err)]));
    }
  }

  /**
   * Puts the session in the office, or takes it out, according to presence: main while it is open (running or recent);
   * subagent while it runs, under its owner. Idempotent.
   */
  private reconcile(track: Track, depth = 0): void {
    const office = this.opts.office;
    if (track.inOffice && !office.has(track.key)) {
      track.inOffice = false;
      track.ownerKey = undefined;
    }
    const present = track.running || this.now() - track.lastAt < this.timing.recentMs;
    if (track.inOffice) {
      const keep = track.ownerKey === undefined ? present : track.running && office.has(track.ownerKey);
      if (!keep) {
        this.leave(track);
        return;
      }
    } else {
      const owner = this.ownerFor(track, depth);
      // A subagent whose parent is not in the office waits for the parent (the parent enters first, in the sweep or on the next event).
      if (track.parentID && owner === undefined) return;
      if (owner !== undefined ? !track.running : !present) return;
      if (!this.enter(track, owner)) return;
    }
    this.sync(track);
  }

  /** Owner key: the parent session (entering first, if needed) or the Claude Code agent with the metadata id. */
  private ownerFor(track: Track, depth: number): string | undefined {
    if (track.parentID) {
      const parent = this.tracks.get(track.parentID);
      if (!parent || parent === track || depth >= MAX_DEPTH) return undefined;
      if (!parent.inOffice) this.reconcile(parent, depth + 1);
      return parent.inOffice ? parent.key : undefined;
    }
    return this.claudeKeyOf(track.thread);
  }

  /** Main of Claude Code (not OpenCode nor Codex) with this session id, if it is in the office. */
  private claudeKeyOf(thread: string | undefined): string | undefined {
    if (!thread) return undefined;
    return this.opts.office
      .list()
      .find(
        (agent) =>
          agent.kind === 'main' && (agent.provider ?? 'claude') === 'claude' && agent.sessionId === thread && agent.status !== 'offline',
      )?.id;
  }

  private enter(track: Track, owner: string | undefined): boolean {
    const office = this.opts.office;
    // A record of another kind with this id (e.g. a subagent already delivered, still in its owner's grace period) does not become main, nor the
    // reverse: addMain over an existing record only removes the removeAt and leaves the subagent orphaned. The next sweep tries again.
    const existing = office.get(track.key);
    if (existing && existing.kind !== (owner === undefined ? 'main' : 'sub')) return false;
    if (owner === undefined) {
      if (!track.directory) return false;
      office.addMain({
        id: track.key,
        provider: 'opencode',
        account: this.accountId,
        sessionId: track.id,
        cwd: track.directory,
        role: MAIN_ROLE,
        startedAt: track.createdAt,
        status: track.running ? 'working' : 'idle',
      });
    } else {
      const added = office.addSub({
        id: track.key,
        parentId: owner,
        sessionId: track.id,
        role: SUB_ROLE,
        ...(track.title ? { title: track.title } : {}),
        background: false,
        startedAt: track.createdAt,
        provider: 'opencode',
        account: this.accountId,
      });
      if (!added) return false;
    }
    track.inOffice = true;
    track.ownerKey = owner;
    return true;
  }

  /** Session state in the office: status, what it does now (tool ticket, thinking) and the numbers. */
  private sync(track: Track): void {
    const office = this.opts.office;
    if (track.ownerKey !== undefined && track.running) office.reactivateSub(track.key);
    office.setStatus(track.key, track.running ? 'working' : 'idle');
    if (track.running) office.fillWorkingActivity(track.key);
    this.push(track);
  }

  private leave(track: Track): void {
    if (!track.inOffice) return;
    if (track.ownerKey !== undefined) this.opts.office.completeSub(track.key);
    else this.opts.office.closeMain(track.key);
    track.inOffice = false;
    track.ownerKey = undefined;
  }

  private forget(sid: string): void {
    const track = this.tracks.get(sid);
    if (!track) return;
    this.leave(track);
    this.tracks.delete(sid);
  }

  /** Title, model and numbers of the session (the same channel the transcript uses in Claude Code and Codex). */
  private push(track: Track): void {
    this.opts.office.applyTranscript(track.key, { title: track.title, tasks: [], stats: { ...track.stats }, model: track.model });
  }
}

interface Envelope {
  id?: string;
  type: string;
  created?: number;
  location?: { directory?: string };
  data: Record<string, unknown>;
}

function asEnvelope(raw: unknown): Envelope | undefined {
  const record = rec(raw);
  if (!record || typeof record.type !== 'string') return undefined;
  return {
    id: str(record.id),
    type: record.type,
    created: typeof record.created === 'number' ? record.created : undefined,
    location: rec(record.location) as Envelope['location'],
    data: rec(record.data) ?? {},
  };
}

function zeroStats(): AgentStats {
  return { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 };
}

function rec(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** metadata.ocgo.thread (id of a Claude Code session), if any. */
export function threadOf(metadata: Record<string, unknown> | undefined): string | undefined {
  return str(rec(metadata?.ocgo)?.thread);
}

function describeError(err: unknown): string {
  if (err instanceof OpenCodeHttpError)
    return err.status === 401 || err.status === 403 ? tr('senha recusada ({0})', [err.status]) : `HTTP ${err.status}`;
  if (err instanceof OpenCodeStallError) return tr('sem dados por muito tempo');
  const cause = (err as { cause?: { code?: unknown } } | null)?.cause?.code;
  return typeof cause === 'string' ? cause : errMsg(err);
}
