// Claude Code agent source (AgentSource 'claude', see sources/source.ts).
// Watches the OPEN Claude Code sessions in all accounts and feeds the Office:
// session registry (status), session transcript (activities, tasks, numbers) and
// subagents (files in <session>/subagents/, including those of workflows).
//
// Performance: the ~1 s polling only touches the session registries, the transcripts of the open
// sessions and the subagents/ folders of those sessions (never the archive of old transcripts).
// fs.watch is only an accelerator (in Docker with a macOS bind mount the events may not arrive).
// The parts (subagents, signals, fs.watch, helpers) live in `watcher/`.
import { join } from 'node:path';
import { tr } from '../../shared/i18n.module';
import type { SourceInfo } from '../../shared/types.type';
import type { AccountEntry, AccountsService } from '../accounts/service.module';
import { errMsg, log } from '../log.module';
import type { Office } from '../model/office.module';
import { registryStatus, RegistryReader, type RegistryEntry } from './registry.module';
import type { AgentSource } from './source.module';
import { SubagentFollower } from './watcher/follower.module';
import { FsWatchers } from './watcher/fs-watch.module';
import { MainTranscript } from './watcher/main.module';
import { PrefixQueue } from './watcher/prefix.module';
import { SessionStatus } from './watcher/status.module';
import type { SessionTracker } from './watcher/tracker.type';
import { newSessionTracker, officeCwd } from './watcher/transcript.util';

export { encodeCwd, pendingToolAtEnd, readCustomTitleFile } from './watcher/transcript.util';

/** Options for the Claude Code watcher: accounts, office, polling interval and test hooks. */
export interface WatcherOptions {
  accounts: AccountsService;
  office: Office;
  inDocker: boolean;
  now?: () => number;
  pollMs?: number;
  /** How much of the end of each transcript is read when the session is opened (default 1 MB). */
  tailBytes?: number;
  isAlive?: (pid: number) => boolean;
  /** PID alive on Windows (Windows Claude Code sessions seen from WSL; tests). */
  isWindowsAlive?: (pid: number) => boolean;
  /** Platform of this machine. The WSL tests pass 'linux' even when the runner is Windows. */
  platform?: NodeJS.Platform;
  /** Turns off fs.watch (tests). */
  watch?: boolean;
}

/** A session as the registry names it: its key, its account and folder, and the registry entry. */
interface SessionRef {
  key: string;
  accountId: string;
  dir: string;
  entry: RegistryEntry;
}

/** Time a session must stay out of the registry to be considered closed. */
const CLOSE_AFTER_MISSING_MS = 1_500;
/** Agent source that follows open Claude Code sessions and their subagents and feeds the Office. */
export class ClaudeWatcher implements AgentSource {
  readonly provider = 'claude' as const;
  private readers = new Map<string, RegistryReader>();
  private sessions = new Map<string, SessionTracker>();
  private sourceInfo = new Map<string, SourceInfo>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private kick: ReturnType<typeof setTimeout> | null = null;
  private lastPollAt = 0;
  private readonly prefixes = new PrefixQueue();
  private readonly now: () => number;
  private readonly tailBytes: number;
  private readonly fsWatchers: FsWatchers;
  private readonly follower: SubagentFollower;
  private readonly main: MainTranscript;
  private readonly status: SessionStatus;
  private stopped = false;

  constructor(private readonly opts: WatcherOptions) {
    this.now = opts.now ?? Date.now;
    this.tailBytes = opts.tailBytes ?? 1024 * 1024;
    this.fsWatchers = new FsWatchers(opts.watch ?? true, () => this.schedule());
    this.status = new SessionStatus(opts.office, () => this.now());
    this.main = new MainTranscript({
      office: opts.office,
      tailBytes: this.tailBytes,
      fsWatchers: this.fsWatchers,
      prefixes: this.prefixes,
      now: () => this.now(),
      isCurrent: (tracker) => this.sessions.get(tracker.key) === tracker,
    });
    this.follower = new SubagentFollower({
      office: opts.office,
      tailBytes: this.tailBytes,
      now: () => this.now(),
      applyMainSummary: (tracker) => this.main.applySummary(tracker),
      queuePrefix: (request) => this.prefixes.queue(request),
      mergeOlderShells: (tracker, owner, events) => this.main.mergeOlderShells(tracker, owner, events),
      watchSubagents: (tracker) => this.fsWatchers.watchSubagents(tracker),
    });
  }

  /** Boot + periodic polling. */
  start(): void {
    this.boot();
    this.timer = setInterval(() => this.safePoll(), this.opts.pollMs ?? 1_000);
    this.timer.unref?.();
  }

  /** Rebuilds the open sessions without raising notices (the feed comes out in chronological order). Synchronous. */
  boot(): void {
    this.opts.office.beginBoot();
    try {
      this.poll(true);
    } finally {
      this.opts.office.endBoot();
    }
  }

  stop(): void {
    this.stopped = true;
    this.prefixes.stop();
    if (this.timer) clearInterval(this.timer);
    if (this.kick) clearTimeout(this.kick);
    this.timer = null;
    this.kick = null;
    this.fsWatchers.closeDirs();
    for (const tracker of this.sessions.values()) this.fsWatchers.closeSession(tracker);
  }

  sources(): SourceInfo[] {
    return this.opts.accounts
      .entries()
      .map((account) => this.sourceInfo.get(account.dir) ?? { label: account.id, path: account.detected.configDir, sessions: 0, ok: true });
  }

  /**
   * Path of the transcript of a present agent (terminal): main = "<account>:<pid>"
   * (after /clear or /resume, the new transcript); subagent = "<sessionId>:<agentId>". Undefined if the
   * agent is not tracked (or the main transcript has not been found yet).
   */
  transcriptPathOf(agentId: string): string | undefined {
    const main = this.sessions.get(agentId);
    if (main) return main.transcriptPath;
    for (const tracker of this.sessions.values()) {
      if (!agentId.startsWith(`${tracker.sessionId}:`)) continue;
      for (const sub of tracker.subs.values()) if (sub.id === agentId) return sub.file.path;
    }
    return undefined;
  }

  /** Waits for the pending prefix reads (tests). */
  idle(): Promise<void> {
    return this.prefixes.idle();
  }

  // ---------------------------------------------------------------- polling

  private safePoll(): void {
    try {
      this.poll(false);
    } catch (err) {
      log.warnOnce(`poll:${errMsg(err)}`, tr('Falha no ciclo de leitura: {0}', [errMsg(err)]));
    }
  }

  /** Accelerator: an fs.watch event brings the next cycle forward. */
  private schedule(): void {
    if (this.kick || this.stopped) return;
    const wait = Math.max(60, 150 - (this.now() - this.lastPollAt));
    this.kick = setTimeout(() => {
      this.kick = null;
      this.safePoll();
    }, wait);
    this.kick.unref?.();
  }

  poll(boot = false): void {
    this.lastPollAt = this.now();
    const seen = new Set<string>();
    for (const acc of this.opts.accounts.entries()) this.pollAccount(acc, seen, boot);
    this.closeMissingSessions(seen, boot);
  }

  /** The registry reader of the account (created, with its folder watched, the first time). */
  private readerOf(acc: AccountEntry): RegistryReader {
    let reader = this.readers.get(acc.dir);
    if (!reader) {
      reader = new RegistryReader(acc.dir, {
        checkPid: !this.opts.inDocker,
        isAlive: this.opts.isAlive,
        isWindowsAlive: this.opts.isWindowsAlive,
        platform: this.opts.platform,
      });
      this.readers.set(acc.dir, reader);
      this.fsWatchers.watchDir(join(acc.dir, 'sessions'));
    }
    return reader;
  }

  /** Reads the registry of one account and syncs each of its sessions. */
  private pollAccount(acc: AccountEntry, seen: Set<string>, boot: boolean): void {
    const res = this.readerOf(acc).poll();
    const info: SourceInfo = { label: acc.id, path: acc.detected.configDir, sessions: res.entries.length, ok: res.ok };
    if (res.error) info.error = res.error;
    this.sourceInfo.set(acc.dir, info);
    for (const entry of res.entries) {
      const key = `${acc.id}:${entry.pid}`;
      seen.add(key);
      try {
        this.syncSession({ key, accountId: acc.id, dir: acc.dir, entry }, boot);
      } catch (err) {
        log.warnOnce(`session:${key}:${errMsg(err)}`, tr('Sessão {0}: {1}', [key, errMsg(err)]));
      }
    }
  }

  /** Closes the sessions that stopped appearing in the registry. */
  private closeMissingSessions(seen: Set<string>, boot: boolean): void {
    const now = this.now();
    for (const [key, tracker] of [...this.sessions]) {
      if (seen.has(key)) {
        delete tracker.missingSince;
        continue;
      }
      // Disappears from the registry for an instant (file being rewritten)? Only close if it stays gone.
      tracker.missingSince ??= now;
      if (!boot && now - tracker.missingSince < CLOSE_AFTER_MISSING_MS) continue;
      this.fsWatchers.closeSession(tracker);
      this.sessions.delete(key);
      this.opts.office.closeMain(key);
    }
  }

  /** The tracker of a session that just appeared in the registry; its agent enters the office. */
  private openSession({ key, accountId, dir, entry }: SessionRef): SessionTracker {
    const tracker = newSessionTracker(key, accountId, dir, entry);
    this.sessions.set(key, tracker);
    const entryStatus = registryStatus(entry);
    this.opts.office.addMain({
      id: key,
      account: accountId,
      sessionId: entry.sessionId,
      cwd: officeCwd(entry, this.opts.platform ?? process.platform),
      role: entry.agent ? tr('Agente {0}', [entry.agent]) : tr('Agente principal'),
      startedAt: entry.startedAt ?? this.now(),
      status: entryStatus.status ?? 'idle',
      waitingFor: entryStatus.waitingFor,
    });
    return tracker;
  }

  /** /clear or /resume in the same process: same character, new transcript. */
  private switchSession(tracker: SessionTracker, ref: SessionRef): SessionTracker {
    for (const sub of tracker.subs.values()) this.opts.office.completeSub(sub.id, { notify: false });
    this.fsWatchers.closeSession(tracker);
    const fresh = newSessionTracker(ref.key, ref.accountId, ref.dir, ref.entry);
    this.sessions.set(ref.key, fresh);
    this.opts.office.switchSession(ref.key, ref.entry.sessionId);
    return fresh;
  }

  private syncSession(ref: SessionRef, boot: boolean): void {
    const { key, entry } = ref;
    const office = this.opts.office;
    const existing = this.sessions.get(key);
    const tracker = !existing
      ? this.openSession(ref)
      : existing.sessionId !== entry.sessionId
        ? this.switchSession(existing, ref)
        : existing;
    if (tracker.entry.cwd !== entry.cwd) office.moveMain(key, entry.cwd);
    tracker.entry = entry;
    this.main.pump(tracker);
    this.follower.scan(tracker, boot);
    this.follower.pump(tracker);
    const entryStatus = registryStatus(entry);
    office.setStatus(key, this.status.statusOf(tracker, entry), entryStatus.waitingFor);
    office.fillWorkingActivity(key);
    office.fillShellActivity(key);
  }
}
