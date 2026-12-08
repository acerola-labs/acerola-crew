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
import type { AgentStatus, SourceInfo } from '../../../shared/types.type';
import type { DetectedAccount } from '../../accounts/detect.module';
import type { AccountEntry } from '../../accounts/service.module';
import { detectDocker } from '../../config.util';
import { errMsg, log } from '../../log.module';
import type { TranscriptSummary } from '../../model/office.module';
import { reportShellDone, type ShellTracker } from '../shells.module';
import type { AgentSource } from '../source.module';
import { FileTail } from '../tail.module';
import type { TerminalParser } from '../terminal.module';
import { detectCodexAccounts } from './accounts.util';
import { readRolloutHead, RolloutIndex, samePath } from './files.module';
import { ThreadNameIndex } from './history.module';
import type { CodexLive } from './live.type';
import { createLockProber, type LockProber } from './locks.util';
import { scanBackward } from './reader.module';
import { createCodexState, parseRolloutLine, type CodexLineResult, type RolloutMeta } from './rollout.util';
import { createShellScan } from './shells.util';
import { CodexHooks } from './source-hooks.module';
import { CodexPresence } from './source-presence.module';
import { boundaryAfter, lastLineAt, scanPrefix } from './source-scan.util';
import { CodexShells } from './source-shells.module';
import { CodexThreadTree } from './source-tree.module';
import { newTracker, type CodexAccount, type CodexSourceOptions, type ThreadTracker } from './source-types.util';
import { CodexUsage } from './source-usage.module';
import { CodexWatchers } from './source-watch.module';
import { createCodexTerminalParser } from './terminal.util';
import { tr } from '../../../shared/i18n.module';

export { FALLBACK_RECENT_MS, HOOK_PRESENCE_MS, LOCK_SETTLE_MS, SESSION_END_GRACE_MS, STALE_LOCK_MS } from './source-presence.module';
export { scanPrefix } from './source-scan.util';
export { SHELL_EXPIRE_MS } from './source-shells.module';
export type { CodexSourceOptions } from './source-types.util';
export { USAGE_RESCAN_MS } from './source-usage.module';

/** Main agent absent for this long (its lock is gone or orphaned, or its hook presence expired): closed. */
export const MAIN_GONE_GRACE_MS = 5_000;
/** Subagent absent for this long: it delivers and leaves. */
const CLOSE_AFTER_MISSING_MS = 1_500;
/**
 * Subagent that has not finished and whose lock is gone: waits this long before leaving, because it comes back with the
 * same id (the parent sends a followup_task and Codex loads it again). A finished one leaves with CLOSE_AFTER_MISSING_MS.
 */
export const SUB_FOLLOWUP_GRACE_MS = 120_000;
/**
 * 'working' with no write to the rollout and no hook event for this long: the turn died (crash). Only without a held lock:
 * with one, a long command can go for hours without writing.
 */
export const WORKING_QUIET_MS = 30 * 60_000;
/** No turn events (old legacy): wrote recently = working. */
const LEGACY_WORKING_MS = 90_000;
/** Activities recovered from the start of a large rollout, for the long timeline. */
const PREFIX_HISTORY = 120;
/** Results kept while reading a rollout, before the agent enters the office. */
const BACKLOG_MAX = 400;
/** Child titles (spawn signal) kept until the child shows up. */
const SPAWN_TITLES_MAX = 256;
const MAIN_ROLE = tr('Agente principal (Codex)');
const SUB_ROLE = tr('Subagente (Codex)');
/** Wait reason for an open request_user_input (the same text the record uses for a question). */
const QUESTION_WAIT = tr('responder uma pergunta');

function roleOf(raw: string | undefined): string {
  if (!raw) return SUB_ROLE;
  const trimmed = raw.trim();
  return trimmed ? `${trimmed[0].toUpperCase()}${trimmed.slice(1)}` : SUB_ROLE;
}

/** Codex agent source: follows the open sessions of each Codex account and feeds the Office. */
export class CodexSource implements AgentSource, CodexLive {
  readonly provider = 'codex' as const;
  private accs: CodexAccount[] = [];
  private entries: readonly AccountEntry[] = [];
  private detected: DetectedAccount[] = [];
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
  private prefixChain: Promise<void> = Promise.resolve();
  private readonly now: () => number;
  private readonly tailBytes: number;
  private readonly useWatch: boolean;
  private readonly prober: LockProber;
  private readonly tree: CodexThreadTree;
  private readonly watchers: CodexWatchers;
  private readonly presence: CodexPresence;
  private readonly shells: CodexShells;
  private readonly usage: CodexUsage;
  private readonly hooks: CodexHooks;
  private stopped = false;

  constructor(private readonly opts: CodexSourceOptions) {
    this.now = opts.now ?? Date.now;
    this.tailBytes = opts.tailBytes ?? 1024 * 1024;
    this.useWatch = opts.watch ?? true;
    const env = opts.env ?? process.env;
    this.prober = opts.lockProber ?? createLockProber({ platform: process.platform, inDocker: detectDocker(env) });
    this.tree = new CodexThreadTree(this.threads, opts);
    this.watchers = new CodexWatchers(this.useWatch, this.dirWatchers, () => this.schedule());
    this.presence = new CodexPresence(this.threads, this.prober, this.watchers, this.tree);
    this.shells = new CodexShells(this.shellTrees, this.threads, opts, this.now, this.tree);
    this.usage = new CodexUsage({
      opts,
      threads: this.threads,
      now: this.now,
      accs: () => this.accs,
      detected: () => this.detected,
      register: () => this.register(),
    });
    this.hooks = new CodexHooks({
      opts,
      threads: this.threads,
      now: this.now,
      accs: () => this.accs,
      schedule: () => this.schedule(),
      pump: (thread, boot) => this.pump(thread, boot),
      load: (thread, path) => this.load(thread, path),
      turnTo: (thread, open) => this.turnTo(thread, open),
      reconcile: (thread, now, via) => this.reconcile(thread, now, via),
      decide: (thread, status, timestamp, waitingFor, live) => this.decide(thread, status, timestamp, waitingFor, live),
    });
    const claude = opts.accounts.entries();
    this.detected = detectCodexAccounts(opts.dirs, {
      env,
      home: opts.home,
      taken: { shorts: claude.map((entry) => entry.detected.short), colors: claude.map((entry) => entry.detected.color) },
    });
    this.register();
  }

  /** Registers the accounts again in the AccountsService, always in the same order: the ids do not change. */
  private register(): void {
    const entries = this.opts.accounts.setProviderAccounts(
      'codex',
      this.opts.dirs.map((dir, i) => ({ dir, detected: this.detected[i] })),
    );
    this.entries = entries;
    const prev = new Map(this.accs.map((acc) => [acc.dir, acc]));
    this.accs = entries.map((entry) => {
      const old = prev.get(entry.dir);
      if (old) {
        old.id = entry.id;
        old.configDir = entry.detected.configDir;
        return old;
      }
      return {
        id: entry.id,
        dir: entry.dir,
        configDir: entry.detected.configDir,
        index: new RolloutIndex(entry.dir, this.now),
        locks: null,
        recent: new Set(),
        recentAt: -Infinity,
        usageScanAt: -Infinity,
      };
    });
  }

  /** Codex accounts (final ids, in the AccountsService). */
  accountEntries(): readonly AccountEntry[] {
    return this.entries;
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
      for (const acc of this.accs) acc.index.scanAll();
      this.poll(true);
      for (const acc of this.accs) {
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
    return this.accs.map((acc) => {
      let sessions = 0;
      for (const thread of this.threads.values()) if (thread.acc === acc && thread.kind === 'main' && thread.inOffice) sessions++;
      const info: SourceInfo = { label: acc.id, provider: 'codex', path: acc.configDir, sessions, ok: !acc.error };
      if (acc.error) info.error = acc.error;
      return info;
    });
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
    return this.prefixChain;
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
    const now = (this.lastPollAt = this.now());
    /** Threads present in this cycle, and why. */
    const seen = new Map<string, 'lock' | 'recent' | 'hook'>();
    for (const acc of this.accs) {
      const present = this.presence.presentThreads(acc, now);
      for (const [threadId, via] of present) {
        const key = `${acc.id}:${threadId}`;
        let thread = this.threads.get(key);
        if (!thread) {
          thread = newTracker(acc, threadId);
          this.threads.set(key, thread);
        }
        try {
          this.syncThread(thread, via, now, boot);
        } catch (err) {
          log.warnOnce(`codex-thread:${key}:${errMsg(err)}`, tr('Codex: thread {0}: {1}', [key, errMsg(err)]));
        }
        seen.set(key, via);
      }
    }
    for (const [key, thread] of [...this.threads]) {
      if (seen.has(key)) continue;
      if (thread.missingSince === undefined) {
        thread.missingSince = now;
        // First cycle without the lock: one last read before the grace. Without fs.watch (Docker, macOS), task_complete and the
        // lock release can land in the same poll interval; without this read the status would stay 'working' (120 s grace for the
        // subagent) and the last reply would never get in.
        try {
          this.pump(thread, false);
        } catch (err) {
          log.warnOnce(`codex-thread:${key}:${errMsg(err)}`, tr('Codex: thread {0}: {1}', [key, errMsg(err)]));
        }
      }
      const grace =
        thread.kind === 'main'
          ? MAIN_GONE_GRACE_MS
          : thread.kind === 'sub' && !thread.subDone && thread.status !== 'idle'
            ? SUB_FOLLOWUP_GRACE_MS
            : CLOSE_AFTER_MISSING_MS;
      if (!boot && now - thread.missingSince < grace) continue;
      this.leave(thread);
      this.turnTo(thread, false);
      this.watchers.unwatch(thread);
      this.threads.delete(key);
      // Closed thread: its processes die with it (the Codex session ends its background terminals).
      if (thread.kind !== 'main') this.shells.dropShells(thread.key, this.shells.treeKey(thread), now);
      else if (this.shellTrees.delete(key)) this.opts.office.setShells(key, []);
    }
    // Present subagents, after all threads were read and this cycle's entries and exits: the parent before the grandchild. The
    // grandchild's link (direct parent or main agent) does not depend on readdir order, and a grandchild linked to the main agent
    // leaves if the main agent closed just now (closeMain does not reach it through the direct parent).
    const subs = [...this.threads.values()].filter((thread) => thread.kind === 'sub' && seen.has(thread.key));
    const depth = new Map(subs.map((thread) => [thread, this.tree.depthOf(thread)]));
    for (const thread of subs.sort((left, right) => depth.get(left)! - depth.get(right)!)) {
      try {
        this.reconcile(thread, now, seen.get(thread.key));
        if (thread.inOffice) this.quietCheck(thread, now);
      } catch (err) {
        log.warnOnce(`codex-thread:${thread.key}:${errMsg(err)}`, tr('Codex: thread {0}: {1}', [thread.key, errMsg(err)]));
      }
    }
    // Shells of each tree, every cycle: expiry; the one of whoever delivered or closed passes to the main agent; and the status.
    for (const [root, tree] of [...this.shellTrees]) {
      if (!tree.size && !this.threads.has(root)) this.shellTrees.delete(root);
      else this.refreshShells(root);
    }
    if (!boot) this.usage.rescanUsage(now);
  }

  /**
   * One cycle of a present thread: finds and reads the rollout and decides whether it is (or stays) in the office. The
   * subagent is decided at the end of the cycle (poll), after all threads have been read.
   */
  private syncThread(thread: ThreadTracker, via: 'lock' | 'recent' | 'hook', now: number, boot: boolean): void {
    delete thread.missingSince;
    if (thread.inOffice && !this.opts.office.has(thread.key)) thread.inOffice = false; // left the office (grace period ended)
    this.pump(thread, boot);
    // Thread still without a rollout (Codex only creates it on the first prompt): no open turn.
    if (!thread.tail && thread.turnSent === undefined) this.turnTo(thread, false);
    if (thread.kind === 'sub') return;
    this.reconcile(thread, now, via);
    if (thread.inOffice && thread.kind === 'main') {
      this.quietCheck(thread, now);
      this.opts.office.fillWorkingActivity(thread.key);
    }
  }

  /** Should the thread be in the office now? It enters, leaves or changes room as needed. */
  private reconcile(thread: ThreadTracker, now: number, via?: 'lock' | 'recent' | 'hook'): void {
    const want = this.presence.wanted(thread, now, via);
    if (!want) {
      if (thread.inOffice) this.leave(thread);
      return;
    }
    if (!thread.inOffice) this.enter(thread, now);
  }

  private enter(thread: ThreadTracker, now: number): void {
    const office = this.opts.office;
    if (thread.kind === 'main') {
      const cwd = this.tree.cwdOf(thread)!;
      office.addMain({
        id: thread.key,
        provider: 'codex',
        account: thread.acc.id,
        sessionId: thread.threadId,
        cwd,
        role: MAIN_ROLE,
        startedAt: thread.meta?.startedAt ?? thread.state.firstAt ?? now,
        status: thread.status,
        waitingFor: thread.waitingFor,
      });
      thread.inOffice = office.has(thread.key);
      if (!thread.inOffice) return;
      // Reopened within the grace period: the status may have changed while it was away (and a live shell may exist).
      this.statusToOffice(thread);
    } else {
      const parent = this.tree.parentKey(thread)!;
      const added = office.addSub({
        id: thread.key,
        parentId: parent,
        sessionId: thread.threadId,
        role: roleOf(thread.meta?.agentRole ?? thread.hookRole),
        // The task the parent gave in spawn_agent; without it, the child's own first text.
        title: this.spawnTitles.get(thread.key) ?? thread.state.title,
        background: false,
        startedAt: thread.meta?.startedAt ?? thread.state.firstAt ?? now,
      });
      if (!added) return;
      thread.inOffice = true;
      thread.subDone = false;
      delete thread.hookSpawned;
      // addSub starts as 'working': an approval request seen before it entered already counts.
      if (thread.status === 'waiting') office.setStatus(thread.key, 'waiting', thread.waitingFor);
    }
    this.flushBacklog(thread);
    this.applySummary(thread);
  }

  /** Leaves the office: the main agent closes; the subagent delivers (if it has not delivered yet). The turn counts as closed. */
  private leave(thread: ThreadTracker): void {
    if (!thread.inOffice) return;
    const office = this.opts.office;
    if (thread.kind === 'sub') {
      if (!thread.subDone) office.completeSub(thread.key);
      thread.subDone = true;
    } else office.closeMain(thread.key);
    thread.inOffice = false;
    this.turnTo(thread, false);
  }

  /** Notifies onTurn that the thread's turn opened or closed (the same value in a row is not sent again). */
  private turnTo(thread: ThreadTracker, open: boolean): void {
    if (thread.turnSent === open || !this.opts.onTurn) return;
    thread.turnSent = open;
    // The id as Codex writes it (the one in session_meta): the parallel channel compares it with the app-server's without normalizing.
    // Locks, file names and hooks arrive here in lowercase.
    const own = thread.meta?.threadId;
    const threadId = own && own.toLowerCase() === thread.threadId ? own : thread.threadId;
    try {
      this.opts.onTurn(thread.acc.id, threadId, open);
    } catch (err) {
      log.warnOnce(`codex-turn:${errMsg(err)}`, tr('Codex: o aviso de turno ao canal paralelo falhou ({0}).', [errMsg(err)]));
    }
  }

  /**
   * Takes the tracker's status to the office (the subagent delivers when it becomes idle and goes back to working when it
   * resumes). An idle main agent with a live background shell goes straight to 'shell' (never 'idle' and then 'shell', which
   * would show "completed"); the shells go before the status (the notice uses their label) and the wait bubble after.
   */
  private statusToOffice(thread: ThreadTracker): void {
    if (!thread.inOffice) return;
    const office = this.opts.office;
    if (thread.kind === 'main') {
      const shell = this.shells.publishShells(thread.key);
      office.setStatus(thread.key, thread.status === 'idle' && shell ? 'shell' : thread.status, thread.waitingFor);
      office.fillShellActivity(thread.key);
      return;
    }
    if (thread.kind !== 'sub') return;
    if (thread.status === 'idle') {
      if (!thread.subDone) office.completeSub(thread.key);
      thread.subDone = true;
      return;
    }
    if (thread.subDone) {
      office.reactivateSub(thread.key);
      thread.subDone = office.isSubDone(thread.key);
    }
    if (!thread.subDone) office.setStatus(thread.key, thread.status, thread.waitingFor);
  }

  // ---------------------------------------------------------------- shells

  /** Reapplies the shells of a tree (and the main agent's status, which depends on them). */
  private refreshShells(root: string): void {
    const main = this.threads.get(root);
    if (main?.kind === 'main' && main.inOffice) this.statusToOffice(main);
    else this.shells.publishShells(root);
  }

  // ---------------------------------------------------------------- rollout

  /**
   * One rollout line: shells, signals and activities; live, the end of a process becomes 'ShellDone' on its owner (or on the
   * main agent, if the owner has already delivered or left).
   */
  private take(thread: ThreadTracker, line: string, live: boolean): void {
    const lineResult = parseRolloutLine(thread.state, line, { idPrefix: thread.key, now: this.now() });
    const fins = this.shells.trackShells(thread, line, lineResult);
    this.apply(thread, lineResult, live);
    if (!live || !fins) return;
    const root = this.shells.treeKey(thread);
    for (const fin of fins) reportShellDone(this.opts.office, root, fin, true);
    this.refreshShells(root);
  }

  /** Finds the rollout (no rush: at most every 3 s per thread) and reads what is new. */
  private pump(thread: ThreadTracker, boot: boolean): void {
    const now = this.now();
    if (now >= thread.nextResolveAt) {
      thread.nextResolveAt = now + (boot ? 0 : 3_000);
      const path = thread.acc.index.find(thread.threadId);
      if (path && !samePath(path, thread.tail?.path)) {
        this.load(thread, path);
        return;
      }
      if (!path && !thread.tail && thread.acc.index.isCompressedOnly(thread.threadId)) {
        log.warnOnce('codex-zst', tr('Codex: há conversas compactadas (.jsonl.zst) que o Crew ainda não lê; elas ficam sem detalhes.'));
      }
    }
    if (!thread.tail) return;
    for (let i = 0; i < 4; i++) {
      let readResult;
      try {
        readResult = thread.tail.read();
      } catch (err) {
        log.warnOnce(`codex-read:${thread.key}`, tr('Codex: rollout de {0} ilegível ({1}).', [thread.key, errMsg(err)]));
        return;
      }
      if (readResult.missing) {
        // Deleted or moved (archived, compacted): look for it again.
        this.watchers.unwatch(thread);
        delete thread.tail;
        delete thread.rolloutPath;
        thread.nextResolveAt = 0;
        return;
      }
      // New write = the file grew past what was already seen (the mtime does not follow writes on Windows).
      if (thread.tail.size > (thread.sizeSeen ?? 0)) {
        thread.sizeSeen = thread.tail.size;
        thread.lastWriteAt = Math.max(thread.lastWriteAt ?? 0, this.now());
      }
      if (readResult.reset) {
        // Rewritten at the same path (e.g. codex migrate-rollouts): re-read as history.
        this.load(thread, thread.tail.path);
        return;
      }
      for (const line of readResult.lines) this.take(thread, line, true);
      this.reviveIfOpen(thread);
      if (readResult.lines.length) this.applySummary(thread);
      if (!readResult.more) break;
    }
  }

  /**
   * Opens the rollout: the start (session_meta, title) and, from the end backwards, at least `tailBytes` and up to the turn
   * boundary (the open turn may be several MB from the end; a fixed window would show 'idle' in the middle of the work). The
   * tail continues from where the scan stopped: the last line still without `\n` is left for it, which delivers it once it
   * completes. The start before the scan is read in the background (numbers, title and the long timeline).
   */
  private load(thread: ThreadTracker, path: string): void {
    this.watchers.unwatch(thread);
    const head = readRolloutHead(path);
    if (head.meta) this.setMeta(thread, head.meta);
    const tail = new FileTail(path);
    tail.seekEnd(); // pins the file (inode) and its size before the scan
    const scan = scanBackward(path, { size: tail.size, isBoundary: boundaryAfter(this.tailBytes), maxBytes: this.opts.scanMaxBytes });
    tail.offset = scan.end;
    thread.tail = tail;
    thread.rolloutPath = path;
    thread.sizeSeen = tail.size;
    thread.state = createCodexState(head.meta);
    thread.shellScan = createShellScan();
    if (head.title) thread.state.title = head.title;
    thread.backlog = [];
    for (const line of scan.lines) this.take(thread, line, false);
    thread.lastWriteAt = lastLineAt(scan.lines) ?? thread.state.lastAt;
    this.settleStatus(thread);
    // The turn state on open: the parallel channel releases the thread that subscribed at boot and whose turn has already closed.
    this.turnTo(thread, thread.state.turnOpen === true);
    if (thread.inOffice) {
      this.flushBacklog(thread);
      this.statusToOffice(thread);
    }
    this.applySummary(thread);
    this.watchers.watchFile(thread, path);
    if (scan.start > 0) this.queuePrefix(thread, path, scan.start, scan.hitBoundary);
  }

  private setMeta(thread: ThreadTracker, meta: RolloutMeta): void {
    thread.meta = meta;
    if (meta.internal) thread.kind = 'internal';
    else if (meta.parentThreadId) {
      if (thread.kind === 'main' && thread.inOffice) {
        // It showed up as an open session (no rollout yet) and is a subagent: it leaves and comes back as a subagent.
        this.opts.office.closeMain(thread.key);
        thread.inOffice = false;
      }
      thread.kind = 'sub';
      thread.parentThreadId = meta.parentThreadId;
    }
  }

  /**
   * Status after reading the rollout: an open turn (or, in old legacy without turn events, a recent write) is 'working';
   * without a held lock, an open turn with no write for WORKING_QUIET_MS is taken as dead. A newer status coming from a hook wins.
   */
  private settleStatus(thread: ThreadTracker): void {
    const state = thread.state;
    const timestamp = state.lastAt ?? 0;
    if (timestamp < thread.statusAt) return;
    let status: AgentStatus;
    if (state.turnOpen !== undefined) status = state.turnOpen ? 'working' : 'idle';
    else status = state.lastAt !== undefined && this.now() - state.lastAt < LEGACY_WORKING_MS ? 'working' : 'idle';
    if (
      status === 'working' &&
      !this.presence.lockHeld(thread) &&
      this.now() - Math.max(thread.lastWriteAt ?? 0, timestamp) > WORKING_QUIET_MS
    )
      status = 'idle';
    // Open turn with a request_user_input without output: waiting for your answer.
    const asking = status === 'working' && state.asking.size > 0;
    thread.status = asking ? 'waiting' : status;
    thread.statusAt = timestamp;
    if (asking) thread.waitingFor = QUESTION_WAIT;
    else delete thread.waitingFor;
  }

  /** Applies a line result: live, it goes straight to the office; on the initial load it stays in the backlog. */
  private apply(thread: ThreadTracker, lineResult: CodexLineResult, live: boolean): void {
    // Live subagent: the rollout's own "Done" reaches the office before the end of the turn that delivers it. completeSub
    // synthesizes a "Done" when the current activity is not a completion; after it, the rollout's own would be duplicated.
    const doneFirst =
      live && thread.inOffice && thread.kind === 'sub' && lineResult.activities.some((item) => item.activity.kind === 'done');
    if (doneFirst) this.toOffice(thread, lineResult, true);
    for (const sig of lineResult.signals) {
      switch (sig.type) {
        case 'meta':
          this.setMeta(thread, sig.meta);
          break;
        case 'usage':
          this.usage.pushUsage(thread.acc, sig.usage, sig.plan);
          break;
        case 'turnStart':
          this.decide(thread, 'working', lineResult.at, undefined, live);
          if (live) this.turnTo(thread, true);
          break;
        case 'turnEnd':
          this.decide(thread, 'idle', lineResult.at, undefined, live);
          if (live) this.turnTo(thread, false);
          break;
        case 'progress':
          // Something moved: the approval wait ends; with a question still open, it waits for the answer again.
          if (thread.status === 'waiting' && thread.waitingFor !== QUESTION_WAIT) {
            if (thread.state.asking.size) this.decide(thread, 'waiting', lineResult.at, QUESTION_WAIT, live);
            else this.decide(thread, 'working', lineResult.at, undefined, live);
          }
          break;
        case 'asking':
          // Does not replace an approval wait (PermissionRequest hook) that is already in effect.
          if (thread.status !== 'waiting' || thread.waitingFor === QUESTION_WAIT)
            this.decide(thread, 'waiting', lineResult.at, QUESTION_WAIT, live);
          break;
        case 'answered':
          // Only the question's wait ends with the answer (the approval wait continues until the command moves), and only when no other
          // question is left open (the parser emits one 'answered' per answered question).
          if (thread.status === 'waiting' && thread.waitingFor === QUESTION_WAIT && !thread.state.asking.size)
            this.decide(thread, 'working', lineResult.at, undefined, live);
          break;
        case 'spawn':
          // Child title: applies when it enters the office (without its id there is no way to match it).
          if (sig.childThreadId) {
            const key = `${thread.acc.id}:${sig.childThreadId.toLowerCase()}`;
            this.spawnTitles.delete(key);
            this.spawnTitles.set(key, sig.title);
            if (this.spawnTitles.size > SPAWN_TITLES_MAX) this.spawnTitles.delete(this.spawnTitles.keys().next().value as string);
          }
          break;
        default:
          break;
      }
    }
    // An open turn that the inactivity cutoff (or a Stop) marked as idle and that moved again: noted here and decided at the end
    // of the read (reviveIfOpen), once the rest of the turn read together has been applied.
    if (
      live &&
      thread.status === 'idle' &&
      thread.state.turnOpen === true &&
      (lineResult.activities.length || lineResult.signals.some((signal) => signal.type === 'progress'))
    ) {
      thread.reviveAt = lineResult.at;
    }
    if (doneFirst) return;
    if (!live || !thread.inOffice) {
      if (lineResult.activities.length || lineResult.signals.some((signal) => signal.type === 'github')) {
        thread.backlog.push(lineResult);
        if (thread.backlog.length > BACKLOG_MAX) thread.backlog.splice(0, thread.backlog.length - BACKLOG_MAX);
      }
      return;
    }
    this.toOffice(thread, lineResult, true);
  }

  /**
   * End of a read: a turn that moved again while the tracker was idle and is still open leaves 'idle' (working, or waiting
   * for the answer if a question is open). The final reply and the task_complete read together after a Stop close the turn
   * before that: the agent does not come back because of one line (nor delivers twice).
   */
  private reviveIfOpen(thread: ThreadTracker): void {
    const timestamp = thread.reviveAt;
    if (timestamp === undefined) return;
    delete thread.reviveAt;
    if (thread.status !== 'idle' || thread.state.turnOpen !== true) return;
    if (thread.state.asking.size) this.decide(thread, 'waiting', timestamp, QUESTION_WAIT, true);
    else this.decide(thread, 'working', timestamp, undefined, true);
  }

  private toOffice(thread: ThreadTracker, lineResult: CodexLineResult, live: boolean): void {
    const office = this.opts.office;
    for (const item of lineResult.activities)
      office.addActivity(thread.key, item.activity, item.current, { feed: live, replace: item.replace });
    for (const sig of lineResult.signals) {
      // Only what arrives live animates the room; the initial load goes to the history.
      if (sig.type === 'github') office.githubEvent(thread.key, sig.event, { key: sig.key, at: lineResult.at, live });
    }
  }

  private flushBacklog(thread: ThreadTracker): void {
    const backlog = thread.backlog;
    thread.backlog = [];
    for (const lineResult of backlog) this.toOffice(thread, lineResult, false);
  }

  /**
   * Changes the status on an edge (turn start/end, hook): information older than the last decision does not count.
   * `live` = applies to the office now (the initial load only stores; the status enters together with the agent).
   */
  private decide(thread: ThreadTracker, status: AgentStatus, timestamp: number, waitingFor: string | undefined, live: boolean): void {
    if (timestamp < thread.statusAt) return;
    thread.statusAt = timestamp;
    thread.status = status;
    if (waitingFor) thread.waitingFor = waitingFor;
    else delete thread.waitingFor;
    if (live) this.statusToOffice(thread);
  }

  /**
   * 'working' with no news for a long time (turn dead in a crash): becomes 'idle'. Only without a held lock: with it the
   * process is alive and the open turn continues (a long command can go for hours without writing anything).
   */
  private quietCheck(thread: ThreadTracker, now: number): void {
    if (thread.status !== 'working' || this.presence.lockHeld(thread)) return;
    const last = Math.max(thread.lastWriteAt ?? 0, thread.lastHookAt ?? 0, thread.statusAt);
    if (now - last > WORKING_QUIET_MS) this.decide(thread, 'idle', now, undefined, true);
  }

  private applySummary(thread: ThreadTracker): void {
    if (!thread.inOffice) return;
    const state = thread.state;
    const summary: TranscriptSummary = { tasks: state.tasks, stats: { ...state.stats } };
    // As in the history: the name given to the thread (/rename) counts for more than the first instruction. Only the main agent has a title in the Office.
    const title = (thread.kind === 'main' ? this.threadNames.nameOf(thread.acc.dir, thread.threadId) : undefined) ?? state.title;
    if (title) summary.title = title;
    if (state.model) summary.model = state.model;
    const branch = state.gitBranch ?? thread.meta?.gitBranch;
    if (branch) summary.gitBranch = branch;
    if (state.firstAt !== undefined) summary.firstAt = state.firstAt;
    if (state.lastAt !== undefined) summary.lastAt = state.lastAt;
    this.opts.office.applyTranscript(thread.key, summary);
  }

  /**
   * Start of a large rollout (the bytes before the scan, not overlapping it): numbers, title and the long timeline. The status
   * only comes out here when the scan hit the ceiling without finding the turn boundary (`hitBoundary` false): since no boundary
   * came after, the turn ends as the start left it. A boundary read live in the meantime wins.
   */
  private queuePrefix(thread: ThreadTracker, path: string, end: number, hitBoundary: boolean): void {
    const state = thread.state;
    this.prefixChain = this.prefixChain
      .then(async () => {
        if (this.stopped) return;
        const prefix = await scanPrefix(path, end, thread.key, PREFIX_HISTORY, this.now());
        if (this.threads.get(thread.key) !== thread || thread.state !== state) return;
        state.stats.toolCalls += prefix.state.stats.toolCalls;
        state.stats.subagents += prefix.state.stats.subagents;
        state.title ??= prefix.state.title;
        state.model ??= prefix.state.model;
        if (!state.tasks.length && prefix.state.tasks.length) state.tasks = prefix.state.tasks;
        if (prefix.state.firstAt !== undefined && (state.firstAt === undefined || prefix.state.firstAt < state.firstAt))
          state.firstAt = prefix.state.firstAt;
        if (!hitBoundary && state.turnOpen === undefined && prefix.state.turnOpen !== undefined) {
          state.turnOpen = prefix.state.turnOpen;
          this.settleStatus(thread);
          this.turnTo(thread, state.turnOpen);
          this.statusToOffice(thread);
        }
        this.applySummary(thread);
        if (thread.inOffice) this.opts.office.mergeHistory(thread.key, prefix.activities);
      })
      .catch((err) => log.warnOnce(`codex-prefix:${path}`, tr('Codex: não foi possível ler o início de um rollout ({0}).', [errMsg(err)])));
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
