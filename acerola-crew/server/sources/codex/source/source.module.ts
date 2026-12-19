// Codex agent source (AgentSource 'codex', see sources/source.ts): the codex CLI and the desktop app, which write to the
// same CODEX_HOME. It watches the OPEN sessions of each Codex account and feeds the Office; hook events (CodexLive, via
// POST /api/codex/events) arrive through applyHookEvent and get ahead of what the files still show.
//
// Presence (Codex does not write a session registry the way Claude Code does):
// - a loaded thread has the file `thread-writer-locks/<thread>.lock`, locked by the Codex process. The lock is PROBED on
//   every cycle (locks.ts; never acquired): 'held' (Windows: EBUSY; Linux: /proc/locks) = live session, no matter how old
//   the lock and the rollout are; 'free' = orphan from a crash, counts as a missing lock; 'unknown' (macOS, Docker: existence
//   only) = the 12 h rule below applies. The lock must have lived a few seconds (LOCK_SETTLE_MS, by the file age): maintenance
//   operations (archive, rename, migrate, compact) create quick locks that are not sessions;
// - the thread's rollout (found by the id in the file name) gives the project (cwd from session_meta), the title and what the
//   agent is doing. A lock without a rollout = open session that is still empty: Codex only creates the file (and the
//   SessionStart hook only fires) on the first prompt, and the lock does not say the folder. Without the project there is no
//   room: the main agent only enters when the rollout or a hook gives the cwd (a CLI just opened shows up with its first message);
// - no lock (or orphan) = closed, after the grace of MAIN_GONE_GRACE_MS (main agent) or 1.5 s (subagent; one that has not
//   finished waits SUB_FOLLOWUP_GRACE_MS, because it comes back with the same id in a followup_task). Only in 'unknown' mode:
//   lock created more than STALE_LOCK_MS ago, rollout idle for more than STALE_LOCK_MS by its LAST LINE (or no rollout) and no
//   hook event = orphan of a crash, even with the turn open. A new write to the rollout (or a hook) reopens it;
// - version without `thread-writer-locks/` (or Docker without that folder mounted): the mtime only chooses which rollouts to
//   open; what stays is what had writes in the last 30 min (file growth or the timestamp of the last line);
// - a hook event keeps the agent present for HOOK_PRESENCE_MS even without a visible lock; SessionEnd closes it (if the lock
//   is gone too, or after SESSION_END_GRACE_MS).
// The mtime never decides presence, progress or status (on Windows it stays still during writes): the "last write" is the
// file growth seen by the tail, or the `timestamp` of the last line.
// Subagents (spawn_agent) are threads of their own, with a lock and a rollout: the session_meta points to the parent. They
// enter as subagents of the parent while they work and deliver when the turn completes (or when they vanish); internal
// threads (guardian, review, compaction, memory) stay out. The child's title is the parent's spawn_agent task (a 'spawn'
// signal with the child's id, kept until the child enters), otherwise the child's own first text. A grandchild (depth 2)
// whose parent has already delivered or left stays attached to the main agent of the tree (session_meta.session_id): it
// enters that way and does not leave when the parent completes.
//
// Status: applied by edges (turn start/end in the rollout, hook events); the newest information wins. A rollout that is read
// again never overwrites the 'waiting' of a newer PermissionRequest. A request_user_input without output is 'waiting'
// ("answer a question") until the answer or the end of the turn, without replacing an approval wait that is already in
// effect (the answer only lifts the question's wait, and only when no other question is left open). Background commands
// (shells.ts: exec_command with "Process running with session ID N", code-mode cell with "Script running with cell ID N")
// stay with the agent that ran them (or with the main agent, once it delivers); an idle main agent with some still alive is
// 'shell'. The end comes from write_stdin/wait or from a CommandExecution with the process_id ('ShellDone'); the owner's next
// task_started, the thread closing, or SHELL_EXPIRE_MS after the end of the turn close a wait without 'ShellDone'. With the
// lock held, an open turn stays 'working' with no deadline; without a probe, 'working' with no write for WORKING_QUIET_MS
// becomes 'idle' (main agent and subagent alike), and a new line of a turn still open goes back to 'working' (or to 'waiting',
// if a question is open), decided at the end of each read: the final reply read together with task_complete after a Stop does
// not bring the agent back. When opening a rollout: the start (session_meta, title) and, from the end backwards, at least
// `tailBytes` and up to the turn boundary (reader.ts: the open turn may be several MB from the end); the tail continues from
// where the scan stopped, and the start before that point is read afterwards, in the background (numbers and long timeline).
// Synchronous boot, with endBoot in a `finally`.
import type { FSWatcher } from 'node:fs';
import { tr } from '../../../../shared/i18n.module';
import type { SourceInfo } from '../../../../shared/types.type';
import type { AccountEntry } from '../../../accounts/service.module';
import { detectDocker } from '../../../config.util';
import { errMsg, log } from '../../../log.module';
import type { ShellTracker } from '../../shells.module';
import type { AgentSource } from '../../source.module';
import { ThreadNameIndex } from '../history.module';
import type { CodexLive } from '../live.type';
import { createLockProber, type LockProber } from '../locks.util';
import type { TerminalParser } from '../../terminal.module';
import { createCodexTerminalParser } from '../terminal.util';
import { CodexAccounts } from './accounts.module';
import { CodexCycle } from './cycle.module';
import { CodexHooks } from './hooks.module';
import { CodexPresence } from './presence.module';
import { CodexLineApplier } from './signals.module';
import { CodexShells } from './shells.module';
import { CodexOfficeSync } from './sync.module';
import { CodexTailing } from './tailing.module';
import { CodexThreadTree } from './tree.module';
import type { CodexSourceOptions, ThreadTracker } from './types.util';
import { CodexUsage } from './usage.module';
import { CodexWatchers } from './watch.module';

export { MAIN_GONE_GRACE_MS, SUB_FOLLOWUP_GRACE_MS, WORKING_QUIET_MS } from './limits.data';
export { FALLBACK_RECENT_MS, HOOK_PRESENCE_MS, LOCK_SETTLE_MS, SESSION_END_GRACE_MS, STALE_LOCK_MS } from './presence.module';
export { scanPrefix } from './scan.util';
export { SHELL_EXPIRE_MS } from './shells.module';
export type { CodexSourceOptions } from './types.util';
export { USAGE_RESCAN_MS } from './usage.module';

/** Codex agent source: follows the open sessions of each Codex account and feeds the Office. */
export class CodexSource implements AgentSource, CodexLive {
  readonly provider = 'codex' as const;
  private readonly accounts: CodexAccounts;
  private threads = new Map<string, ThreadTracker>();
  /** Title of each child from the parent's spawn_agent ("<account>:<child thread>" -> title), until the child shows up. */
  private spawnTitles = new Map<string, string>();
  /** Background processes of each tree (main agent and subagents), keyed by the main agent. */
  private shellTrees = new Map<string, ShellTracker>();
  private dirWatchers = new Map<string, FSWatcher>();
  /** Thread names (session_index.jsonl): the main agent's title, as in the history. */
  private readonly threadNames = new ThreadNameIndex();
  private timer: ReturnType<typeof setInterval> | null = null;
  private kick: ReturnType<typeof setTimeout> | null = null;
  private lastPollAt = 0;
  private readonly now: () => number;
  private readonly useWatch: boolean;
  private readonly prober: LockProber;
  private readonly tree: CodexThreadTree;
  private readonly watchers: CodexWatchers;
  private readonly presence: CodexPresence;
  private readonly shells: CodexShells;
  private readonly usage: CodexUsage;
  private readonly sync: CodexOfficeSync;
  private readonly tailing: CodexTailing;
  private readonly hooks: CodexHooks;
  private readonly cycle: CodexCycle;
  private stopped = false;

  constructor(private readonly opts: CodexSourceOptions) {
    this.now = opts.now ?? Date.now;
    this.accounts = new CodexAccounts(opts, this.now);
    this.useWatch = opts.watch ?? true;
    const env = opts.env ?? process.env;
    this.prober = opts.lockProber ?? createLockProber({ platform: process.platform, inDocker: detectDocker(env) });
    this.tree = new CodexThreadTree(this.threads, opts);
    this.watchers = new CodexWatchers(this.useWatch, this.dirWatchers, () => this.schedule());
    this.presence = new CodexPresence(this.threads, this.prober, this.watchers, this.tree);
    this.shells = new CodexShells(this.shellTrees, this.threads, opts, this.now, this.tree);
    this.usage = this.createUsage();
    this.sync = this.createSync();
    this.tailing = this.createTailing();
    this.hooks = this.createHooks();
    this.cycle = new CodexCycle({
      opts,
      threads: this.threads,
      shellTrees: this.shellTrees,
      accs: () => this.accounts.accs,
      tree: this.tree,
      presence: this.presence,
      shells: this.shells,
      watchers: this.watchers,
      usage: this.usage,
      sync: this.sync,
      tailing: this.tailing,
    });
    this.accounts.detect(env);
    this.accounts.register();
  }

  private createUsage(): CodexUsage {
    return new CodexUsage({
      opts: this.opts,
      threads: this.threads,
      now: this.now,
      accs: () => this.accounts.accs,
      detected: () => this.accounts.detected,
      register: () => this.accounts.register(),
    });
  }

  private createSync(): CodexOfficeSync {
    return new CodexOfficeSync({
      opts: this.opts,
      threads: this.threads,
      now: this.now,
      tree: this.tree,
      presence: this.presence,
      shells: this.shells,
      spawnTitles: this.spawnTitles,
      threadNames: this.threadNames,
    });
  }

  /** The rollout reader, with the line applier that feeds the office sync. */
  private createTailing(): CodexTailing {
    const applier = new CodexLineApplier({
      sync: this.sync,
      usage: this.usage,
      spawnTitles: this.spawnTitles,
      setMeta: (thread, meta) => this.tailing.setMeta(thread, meta),
    });
    return new CodexTailing({
      opts: this.opts,
      threads: this.threads,
      now: this.now,
      tailBytes: this.opts.tailBytes ?? 1024 * 1024,
      sync: this.sync,
      applier,
      shells: this.shells,
      watchers: this.watchers,
      presence: this.presence,
      isStopped: () => this.stopped,
      load: (thread, path) => this.load(thread, path),
    });
  }

  /** Opens the rollout of a thread (one door for the hooks, the reader and the tests). */
  private load(thread: ThreadTracker, path: string): void {
    this.tailing.load(thread, path);
  }

  /** The hook handlers, wired to the rollout reader and to the office sync. */
  private createHooks(): CodexHooks {
    return new CodexHooks({
      opts: this.opts,
      threads: this.threads,
      now: this.now,
      accs: () => this.accounts.accs,
      schedule: () => this.schedule(),
      pump: (thread, boot) => this.tailing.pump(thread, boot),
      load: (thread, path) => this.load(thread, path),
      turnTo: (thread, open) => this.sync.turnTo(thread, open),
      reconcile: (thread, now, via) => this.sync.reconcile(thread, now, via),
      decide: (change) => this.sync.decide(change),
    });
  }

  /** Codex accounts (final ids, in the AccountsService). */
  accountEntries(): readonly AccountEntry[] {
    return this.accounts.entries;
  }

  start(): void {
    this.boot();
    this.timer = setInterval(() => this.safePoll(), this.opts.pollMs ?? 1_000);
    this.timer.unref?.();
  }

  /** Rebuilds the open sessions without raising warnings. Synchronous and short. */
  boot(): void {
    this.opts.office.beginBoot();
    try {
      for (const acc of this.accounts.accs) acc.index.scanAll();
      this.poll(true);
      for (const acc of this.accounts.accs) {
        acc.usageScanAt = this.now();
        if (!acc.usage) this.usage.seedUsage(acc);
      }
    } finally {
      this.opts.office.endBoot();
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    if (this.kick) clearTimeout(this.kick);
    this.timer = null;
    this.kick = null;
    for (const w of this.dirWatchers.values()) w.close();
    this.dirWatchers.clear();
    for (const thread of this.threads.values()) this.watchers.unwatch(thread);
  }

  sources(): SourceInfo[] {
    return this.accounts.sources(this.threads);
  }

  transcriptPathOf(agentId: string): string | undefined {
    const thread = this.threads.get(agentId);
    return thread?.inOffice ? thread.rolloutPath : undefined;
  }

  /** With the header's session_meta: the end window read by the terminal may not have it (fork: the parent's comes later). */
  terminalParser(agentId: string): TerminalParser | undefined {
    const thread = this.threads.get(agentId);
    return thread ? createCodexTerminalParser({ meta: thread.state.meta }) : undefined;
  }

  /** Waits for the reads of the rollouts' starts (tests). */
  idle(): Promise<void> {
    return this.tailing.idle();
  }

  // ---------------------------------------------------------------- polling

  private safePoll(): void {
    try {
      this.poll(false);
    } catch (err) {
      log.warnOnce(`codex-poll:${errMsg(err)}`, tr('Codex: falha no ciclo de leitura: {0}', [errMsg(err)]));
    }
  }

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
    this.cycle.run((this.lastPollAt = this.now()), boot);
  }

  // ---------------------------------------------------------------- hooks (CodexLive)

  applyHookEvent(account: string | undefined, input: Record<string, unknown>): boolean {
    try {
      return this.hooks.hookEvent(account, input);
    } catch (err) {
      log.warnOnce(`codex-hook:${errMsg(err)}`, tr('Codex: evento de hook ignorado ({0}).', [errMsg(err)]));
      return false;
    }
  }
}
