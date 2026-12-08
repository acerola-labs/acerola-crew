// Presence of the Codex threads (source.ts): who is present each cycle (a probed lock, a recent write to the rollout or a hook
// event) and whether the thread should be in the office now. The locks are only probed (locks.ts), never acquired; the grace
// and crash deadlines live here with the rule that uses them.
import { sep } from 'node:path';
import { readLocks, LOCKS_DIR, type LockInfo } from './files.module';
import type { LockProber } from './locks.util';
import type { CodexThreadTree } from './source-tree.module';
import type { CodexAccount, ThreadTracker } from './source-types.util';
import type { CodexWatchers } from './source-watch.module';

/** Minimum age of the lock to count as an open session (maintenance locks last less). */
export const LOCK_SETTLE_MS = 3_000;
/**
 * Only in the mode without probing ('unknown'): lock created more than this long ago, rollout idle for more than this long
 * (by its last line) and no hook event = stale lock from a crash.
 */
export const STALE_LOCK_MS = 12 * 3600_000;
/** Without `thread-writer-locks/`: presence = a write to the rollout in the last 30 min (the mtime only chooses what to open). */
export const FALLBACK_RECENT_MS = 30 * 60_000;
/** A hook event keeps the agent present for this long (with no visible lock). */
export const HOOK_PRESENCE_MS = 60_000;
/** SessionEnd with the lock still present: closes anyway after this. */
export const SESSION_END_GRACE_MS = 5_000;

/** Decides which Codex threads are present and which of them should be shown in the office. */
export class CodexPresence {
  constructor(
    private readonly threads: Map<string, ThreadTracker>,
    private readonly prober: LockProber,
    private readonly watchers: CodexWatchers,
    private readonly tree: CodexThreadTree,
  ) {}

  /**
   * Present threads of an account and why: 'lock' (lock old enough that probing did not mark it as orphaned), 'recent' (no locks
   * folder: candidate by mtime or with a recent write; `wanted` decides) or 'hook' (recent hook event).
   */
  presentThreads(acc: CodexAccount, now: number): Map<string, 'lock' | 'recent' | 'hook'> {
    const out = new Map<string, 'lock' | 'recent' | 'hook'>();
    acc.locks = readLocks(acc.dir, this.prober);
    if (acc.locks) {
      this.watchers.watchDir(`${acc.dir}${sep}${LOCKS_DIR}`);
      for (const lock of [...acc.locks.values()]) {
        const known = this.threads.get(`${acc.id}:${lock.threadId}`);
        // Orphan (the file stayed and no one holds the lock: the Codex died): counts as a missing lock. With a recent sign of
        // life (the rollout grew or a hook arrived), it counts as 'unknown': the lock may be from another machine or another
        // kernel, which local probing does not see.
        if (lock.state === 'free') {
          if (!known || !this.recentSign(known, now)) continue;
          acc.locks.set(lock.threadId, { ...lock, state: 'unknown' });
        }
        // Lock too new (maintenance?): waits (the ~1 s polling checks again). What is already in the office does not need to wait again.
        if (now - lock.createdAt < LOCK_SETTLE_MS && !known?.inOffice) continue;
        out.set(lock.threadId, 'lock');
      }
    } else {
      // The mtime only chooses what to open (on Windows it may stay still); after it is read, the last write counts.
      if (now - acc.recentAt >= 10_000) {
        acc.recentAt = now;
        acc.recent = new Set(acc.index.recentlyModified(FALLBACK_RECENT_MS).map((recent) => recent.threadId));
      }
      for (const threadId of acc.recent) out.set(threadId, 'recent');
      for (const tracker of this.threads.values()) {
        if (tracker.acc === acc && tracker.lastWriteAt !== undefined && now - tracker.lastWriteAt <= FALLBACK_RECENT_MS)
          out.set(tracker.threadId, 'recent');
      }
    }
    for (const tracker of this.threads.values()) {
      if (tracker.acc !== acc || out.has(tracker.threadId)) continue;
      if (tracker.lastHookAt !== undefined && now - tracker.lastHookAt < HOOK_PRESENCE_MS) out.set(tracker.threadId, 'hook');
    }
    return out;
  }

  /** Should this thread be shown in the office right now? `via` says how it was found as present. */
  wanted(tracker: ThreadTracker, now: number, via?: 'lock' | 'recent' | 'hook'): boolean {
    if (tracker.kind === 'internal') return false;
    const hookRecent = tracker.lastHookAt !== undefined && now - tracker.lastHookAt < HOOK_PRESENCE_MS;
    // SessionEnd: closes, unless something new happened afterwards.
    if (tracker.endedAt !== undefined) {
      const lock = this.lockOf(tracker);
      const newer =
        (tracker.lastHookAt ?? 0) > tracker.endedAt ||
        (tracker.lastWriteAt ?? 0) > tracker.endedAt + 1_000 ||
        (lock?.createdAt ?? 0) > tracker.endedAt;
      if (newer) delete tracker.endedAt;
      else if (!lock || now - tracker.endedAt >= SESSION_END_GRACE_MS) return false;
    }
    if (!hookRecent && via === 'lock') {
      const lock = this.lockOf(tracker);
      // Only without probing ('unknown'): stale lock from a crash = the lock is old and the rollout has been idle for a long time
      // by its last line (or does not exist at all), even with the turn open. A resumed old thread now has a new lock (Codex
      // creates the file on load and deletes it on unload). With the lock safely held ('held'), the session is alive.
      const rolloutIdle = !tracker.rolloutPath || (tracker.lastWriteAt !== undefined && now - tracker.lastWriteAt > STALE_LOCK_MS);
      if (lock?.state === 'unknown' && now - lock.createdAt > STALE_LOCK_MS && rolloutIdle) return false;
    }
    // Without the locks folder: the mtime only brought the candidate; whoever wrote in the last 30 min stays.
    if (!hookRecent && via === 'recent' && (tracker.lastWriteAt === undefined || now - tracker.lastWriteAt > FALLBACK_RECENT_MS))
      return false;
    // Without the project (open session still without a prompt, only with the lock) there is no room for the main agent: waits for
    // the rollout or a hook to say the cwd. This also holds a subagent's lock until its rollout says whose it is.
    if (tracker.kind === 'main' && !this.tree.cwdOf(tracker)) return false;
    if (tracker.kind === 'sub') {
      const parent = this.tree.parentKey(tracker);
      if (!parent || !this.tree.activeInOffice(parent)) return false;
      // Subagent only appears working (or just created by the hook); after it delivers, it leaves.
      if (!tracker.inOffice && tracker.status !== 'working' && tracker.status !== 'waiting' && !tracker.hookSpawned) return false;
    }
    return true;
  }

  /** The rollout grew (the tail saw it, or the last line read on open) or a hook arrived in the last HOOK_PRESENCE_MS. */
  private recentSign(tracker: ThreadTracker, now: number): boolean {
    return [tracker.lastHookAt, tracker.lastWriteAt].some((when) => when !== undefined && now - when < HOOK_PRESENCE_MS);
  }

  /** Lock of the thread that still counts: the orphan ('free', no one holds the lock) counts as missing. */
  lockOf(tracker: ThreadTracker): LockInfo | undefined {
    const lock = tracker.acc.locks?.get(tracker.threadId);
    return lock && lock.state !== 'free' ? lock : undefined;
  }

  /** The thread's lock is held by a live Codex process (the probe saw it). */
  lockHeld(tracker: ThreadTracker): boolean {
    return tracker.acc.locks?.get(tracker.threadId)?.state === 'held';
  }
}
