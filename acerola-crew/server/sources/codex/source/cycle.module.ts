// One polling cycle of the Codex source (source.module.ts): reads the threads that are present, closes the ones that went
// missing after their grace, decides the subagents once everything was read, and refreshes the shells of each tree.
import { tr } from '../../../../shared/i18n.module';
import { errMsg, log } from '../../../log.module';
import type { ShellTracker } from '../../shells.module';
import { CLOSE_AFTER_MISSING_MS, MAIN_GONE_GRACE_MS, SUB_FOLLOWUP_GRACE_MS } from './limits.data';
import type { CodexPresence } from './presence.module';
import type { CodexShells } from './shells.module';
import type { CodexOfficeSync, PresenceVia } from './sync.module';
import type { CodexTailing } from './tailing.module';
import type { CodexThreadTree } from './tree.module';
import { newTracker, type CodexAccount, type CodexSourceOptions, type ThreadTracker } from './types.util';
import type { CodexUsage } from './usage.module';
import type { CodexWatchers } from './watch.module';

/** What a polling cycle uses from the source (the accounts are read at the time of the call). */
export interface CycleDeps {
  opts: CodexSourceOptions;
  threads: Map<string, ThreadTracker>;
  shellTrees: Map<string, ShellTracker>;
  accs: () => CodexAccount[];
  tree: CodexThreadTree;
  presence: CodexPresence;
  shells: CodexShells;
  watchers: CodexWatchers;
  usage: CodexUsage;
  sync: CodexOfficeSync;
  tailing: CodexTailing;
}

/** Threads present in a cycle, by key, and why each one is. */
type SeenThreads = Map<string, PresenceVia>;

/** Logs (once) a failure while handling a thread, without stopping the cycle. */
function warnThread(key: string, err: unknown): void {
  log.warnOnce(`codex-thread:${key}:${errMsg(err)}`, tr('Codex: thread {0}: {1}', [key, errMsg(err)]));
}

/** How long a missing thread waits before leaving: the main agent, a subagent that may come back, or a finished one. */
function graceOf(thread: ThreadTracker): number {
  if (thread.kind === 'main') return MAIN_GONE_GRACE_MS;
  if (thread.kind === 'sub' && !thread.subDone && thread.status !== 'idle') return SUB_FOLLOWUP_GRACE_MS;
  return CLOSE_AFTER_MISSING_MS;
}

/** Runs the polling cycle of the Codex source: reading, closing, subagents and shells. */
export class CodexCycle {
  constructor(private readonly deps: CycleDeps) {}

  /** One cycle at time `now`; `boot` = the synchronous start (no grace, no usage rescan). */
  run(now: number, boot: boolean): void {
    const seen = this.syncPresentThreads(now, boot);
    this.closeMissingThreads({ seen, now, boot });
    this.reconcileSubagents(seen, now);
    // Shells of each tree, every cycle: expiry; the one of whoever delivered or closed passes to the main agent; and the status.
    for (const [root, tree] of [...this.deps.shellTrees]) {
      if (!tree.size && !this.deps.threads.has(root)) this.deps.shellTrees.delete(root);
      else this.deps.sync.refreshShells(root);
    }
    if (!boot) this.deps.usage.rescanUsage(now);
  }

  /** Reads every thread present in this cycle (creating its tracker); returns the keys present and why. */
  private syncPresentThreads(now: number, boot: boolean): SeenThreads {
    const seen: SeenThreads = new Map();
    for (const acc of this.deps.accs()) {
      for (const [threadId, via] of this.deps.presence.presentThreads(acc, now)) {
        const key = `${acc.id}:${threadId}`;
        let thread = this.deps.threads.get(key);
        if (!thread) {
          thread = newTracker(acc, threadId);
          this.deps.threads.set(key, thread);
        }
        try {
          this.syncThread(thread, via, now, boot);
        } catch (err) {
          warnThread(key, err);
        }
        seen.set(key, via);
      }
    }
    return seen;
  }

  /**
   * One cycle of a present thread: finds and reads the rollout and decides whether it is (or stays) in the office. The
   * subagent is decided at the end of the cycle (run), after all threads have been read.
   */
  private syncThread(thread: ThreadTracker, via: PresenceVia, now: number, boot: boolean): void {
    const { sync, tailing, opts } = this.deps;
    delete thread.missingSince;
    if (thread.inOffice && !opts.office.has(thread.key)) thread.inOffice = false; // left the office (grace period ended)
    tailing.pump(thread, boot);
    // Thread still without a rollout (Codex only creates it on the first prompt): no open turn.
    if (!thread.tail && thread.turnSent === undefined) sync.turnTo(thread, false);
    if (thread.kind === 'sub') return;
    sync.reconcile(thread, now, via);
    if (thread.inOffice && thread.kind === 'main') {
      sync.quietCheck(thread, now);
      opts.office.fillWorkingActivity(thread.key);
    }
  }

  /** Threads that were not present in this cycle: after their grace they leave the office and are forgotten. */
  private closeMissingThreads(cycle: { seen: SeenThreads; now: number; boot: boolean }): void {
    const { seen, now, boot } = cycle;
    for (const [key, thread] of [...this.deps.threads]) {
      if (seen.has(key)) continue;
      this.markMissing(thread, now);
      if (!boot && now - thread.missingSince! < graceOf(thread)) continue;
      this.close(key, thread, now);
    }
  }

  /** First cycle without the lock: starts the grace and does one last read of the rollout. */
  private markMissing(thread: ThreadTracker, now: number): void {
    if (thread.missingSince !== undefined) return;
    thread.missingSince = now;
    // Without fs.watch (Docker, macOS), task_complete and the lock release can land in the same poll interval; without this
    // read the status would stay 'working' (120 s grace for the subagent) and the last reply would never get in.
    try {
      this.deps.tailing.pump(thread, false);
    } catch (err) {
      warnThread(thread.key, err);
    }
  }

  /** Takes a missing thread out of the office and forgets it, with its processes. */
  private close(key: string, thread: ThreadTracker, now: number): void {
    const { sync, shells, shellTrees, opts } = this.deps;
    sync.leave(thread);
    sync.turnTo(thread, false);
    this.deps.watchers.unwatch(thread);
    this.deps.threads.delete(key);
    // Closed thread: its processes die with it (the Codex session ends its background terminals).
    if (thread.kind !== 'main') shells.dropShells(thread.key, shells.treeKey(thread), now);
    else if (shellTrees.delete(key)) opts.office.setShells(key, []);
  }

  /**
   * Present subagents, after all threads were read and this cycle's entries and exits: the parent before the grandchild. The
   * grandchild's link (direct parent or main agent) does not depend on readdir order, and a grandchild linked to the main agent
   * leaves if the main agent closed just now (closeMain does not reach it through the direct parent).
   */
  private reconcileSubagents(seen: SeenThreads, now: number): void {
    const subs = [...this.deps.threads.values()].filter((thread) => thread.kind === 'sub' && seen.has(thread.key));
    const depth = new Map(subs.map((thread) => [thread, this.deps.tree.depthOf(thread)]));
    for (const thread of subs.sort((left, right) => depth.get(left)! - depth.get(right)!)) {
      try {
        this.deps.sync.reconcile(thread, now, seen.get(thread.key));
        if (thread.inOffice) this.deps.sync.quietCheck(thread, now);
      } catch (err) {
        warnThread(thread.key, err);
      }
    }
  }
}
