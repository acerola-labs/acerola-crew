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
//
// This file keeps the connection (reconnection, boot, events); the presence rules and the events live in `source/`.
import type { SourceInfo } from '../../../shared/types.type';
import { tr } from '../../../shared/i18n.module';
import type { OpenCodeConfig } from '../../config.util';
import type { AccountsService } from '../../accounts/service.module';
import { errMsg, log } from '../../log.module';
import type { Office } from '../../model/office.module';
import type { AgentSource } from '../source.module';
import { OpenCodeClient, readSse, type OpenCodeSessionInfo } from './client.module';
import { asEnvelope } from './source/envelope.util';
import { applyTrackEvent } from './source/events.module';
import { OpenCodePresence } from './source/presence.module';
import {
  OFFLINE_GRACE_MS,
  RECENT_LIMIT,
  RECENT_MS,
  RETRY_MAX_MS,
  RETRY_MIN_MS,
  STALL_MS,
  SWEEP_MS,
  type OpenCodeTiming,
} from './source/timing.config';
import type { Envelope } from './source/track.type';
import { describeError, rec, str } from './source/values.util';

export { OFFLINE_GRACE_MS, RECENT_MS, RETRY_MAX_MS, RETRY_MIN_MS, STALL_MS, SWEEP_MS, type OpenCodeTiming } from './source/timing.config';
export { threadOf } from './source/values.util';

/** Options to build the OpenCode source: accounts, office, config, and optional clock, fetch and timing overrides. */
export interface OpenCodeSourceOptions {
  accounts: AccountsService;
  office: Office;
  config: OpenCodeConfig;
  now?: () => number;
  fetch?: typeof fetch;
  timing?: Partial<OpenCodeTiming>;
}

type State = 'starting' | 'online' | 'offline';

/** AgentSource that mirrors the OpenCode server's sessions into the office, reconnecting when the server drops. */
export class OpenCodeSource implements AgentSource {
  readonly provider = 'opencode' as const;
  private readonly accountId: string;
  private readonly client: OpenCodeClient;
  private readonly now: () => number;
  private readonly timing: OpenCodeTiming;
  private readonly presence: OpenCodePresence;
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
    this.presence = new OpenCodePresence({ office: opts.office, accountId: this.accountId, now: this.now, recentMs: this.timing.recentMs });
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
    const info: SourceInfo = {
      label: this.accountId,
      provider: 'opencode',
      path: this.opts.config.url,
      sessions: this.presence.mainCount(),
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
      this.presence.applySnapshot(new Set(activeIds), [...byId.values()]);
    } finally {
      office.endBoot();
    }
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
        this.presence.dropAll();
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

  // ---------------------------------------------------------------- live events

  private onEvent(raw: unknown): void {
    const envelope = asEnvelope(raw);
    if (!envelope) return;
    const sid = str(envelope.data.sessionID);
    if (!sid) return;
    if (envelope.type === 'session.created') return this.onCreated(sid, envelope);
    if (envelope.type === 'session.deleted') return this.presence.forget(sid);
    const track = this.presence.tracks.get(sid);
    if (!track) {
      if (envelope.type === 'session.execution.started') void this.fetchUnknown(sid);
      return;
    }
    const timestamp = typeof envelope.created === 'number' ? envelope.created : this.now();
    track.lastAt = Math.max(track.lastAt, timestamp);
    applyTrackEvent({ track, envelope, timestamp, office: this.opts.office, push: (target) => this.presence.push(target) });
    this.presence.reconcile(track);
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
    this.presence.reconcile(this.presence.upsert(session, false, timestamp));
  }

  /** Session that started running and was not in the boot list (an old session, woken up): fetches its data. */
  private async fetchUnknown(sid: string): Promise<void> {
    if (this.pendingFetch.has(sid)) return;
    this.pendingFetch.add(sid);
    try {
      const session = await this.client.session(sid);
      if (session && !session.time?.archived && this.state === 'online') {
        const timestamp = session.time?.updated ?? this.now();
        this.presence.reconcile(this.presence.upsert(session, true, timestamp));
      }
    } catch {
      // Without the session, its next event tries again; the server-down warning was already given by whoever dropped it.
    } finally {
      this.pendingFetch.delete(sid);
    }
  }

  private safeSweep(): void {
    if (this.state !== 'online') return;
    try {
      this.presence.reconcileAll();
      this.presence.fillWorking();
    } catch (err) {
      log.warnOnce(`opencode-sweep:${errMsg(err)}`, tr('OpenCode: falha na varredura: {0}', [errMsg(err)]));
    }
  }
}
