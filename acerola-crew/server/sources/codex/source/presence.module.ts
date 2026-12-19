// Presence of the Codex threads (source.ts): who is present each cycle (a probed lock, a recent write to the rollout or a hook
// event) and whether the thread should be in the office now. The locks are only probed (locks.ts), never acquired; the grace
// and crash deadlines live here with the rule that uses them.
import { sep } from 'node:path';
import { readLocks, LOCKS_DIR, type LockInfo } from '../files.module';
import type { LockProber } from '../locks.util';
import type { CodexThreadTree } from './tree.module';
import type { CodexAccount, ThreadTracker } from './types.util';
import type { CodexWatchers } from './watch.module';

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

/** How a thread was found present: a probed lock, a recent write to the rollout or a hook event. */
type Via = 'lock' | 'recent' | 'hook';

/** A hook event arrived in the last HOOK_PRESENCE_MS. */
function hookedRecently(tracker: ThreadTracker, now: number): boolean {
  return tracker.lastHookAt !== undefined && now - tracker.lastHookAt < HOOK_PRESENCE_MS;
}

/** The rollout was written in the last FALLBACK_RECENT_MS. */
function wroteRecently(tracker: ThreadTracker, now: number): boolean {
  return tracker.lastWriteAt !== undefined && now - tracker.lastWriteAt <= FALLBACK_RECENT_MS;
}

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
  presentThreads(account: CodexAccount, now: number): Map<string, Via> {
    const present = new Map<string, Via>();
    account.locks = readLocks(account.dir, this.prober);
    if (account.locks) this.addLockPresence(account, account.locks, now, present);
    else this.addRecentPresence(account, now, present);
    this.addHookPresence(account, now, present);
    return present;
  }

  /** With a locks folder: every lock that is not an orphan and has settled counts as present. */
  private addLockPresence(account: CodexAccount, locks: Map<string, LockInfo>, now: number, present: Map<string, Via>): void {
    this.watchers.watchDir(`${account.dir}${sep}${LOCKS_DIR}`);
    for (const lock of [...locks.values()]) {
      const known = this.threads.get(`${account.id}:${lock.threadId}`);
      // Orphan (the file stayed and no one holds the lock: the Codex died): counts as a missing lock. With a recent sign of
      // life (the rollout grew or a hook arrived), it counts as 'unknown': the lock may be from another machine or another
      // kernel, which local probing does not see.
      if (lock.state === 'free') {
        if (!known || !this.recentSign(known, now)) continue;
        locks.set(lock.threadId, { ...lock, state: 'unknown' });
      }
      // Lock too new (maintenance?): waits (the ~1 s polling checks again). What is already in the office does not need to wait again.
      if (now - lock.createdAt < LOCK_SETTLE_MS && !known?.inOffice) continue;
      present.set(lock.threadId, 'lock');
    }
  }

  /** Without a locks folder: the candidates by mtime and the threads with a recent write are present. */
  private addRecentPresence(account: CodexAccount, now: number, present: Map<string, Via>): void {
    // The mtime only chooses what to open (on Windows it may stay still); after it is read, the last write counts.
    if (now - account.recentAt >= 10_000) {
      account.recentAt = now;
      account.recent = new Set(account.index.recentlyModified(FALLBACK_RECENT_MS).map((recent) => recent.threadId));
    }
    for (const threadId of account.recent) present.set(threadId, 'recent');
    for (const tracker of this.threads.values()) {
      if (tracker.acc === account && wroteRecently(tracker, now)) present.set(tracker.threadId, 'recent');
    }
  }

  /** A recent hook event keeps a thread present when nothing else found it. */
  private addHookPresence(account: CodexAccount, now: number, present: Map<string, Via>): void {
    for (const tracker of this.threads.values()) {
      if (tracker.acc !== account || present.has(tracker.threadId)) continue;
      if (hookedRecently(tracker, now)) present.set(tracker.threadId, 'hook');
    }
  }

  /** Should this thread be shown in the office right now? `via` says how it was found as present. */
  wanted(tracker: ThreadTracker, now: number, via?: Via): boolean {
    if (tracker.kind === 'internal') return false;
    const hookRecent = hookedRecently(tracker, now);
    // SessionEnd: closes, unless something new happened afterwards.
    if (tracker.endedAt !== undefined && this.closedBySessionEnd(tracker, tracker.endedAt, now)) return false;
    if (!hookRecent && via === 'lock' && this.staleCrashLock(tracker, now)) return false;
    // Without the locks folder: the mtime only brought the candidate; whoever wrote in the last 30 min stays.
    if (!hookRecent && via === 'recent' && !wroteRecently(tracker, now)) return false;
    return !this.waitsForTree(tracker);
  }

  /** SessionEnd closes the thread after the grace (or at once without a lock), unless something newer happened (which clears it). */
  private closedBySessionEnd(tracker: ThreadTracker, endedAt: number, now: number): boolean {
    const lock = this.lockOf(tracker);
    const newer = (tracker.lastHookAt ?? 0) > endedAt || (tracker.lastWriteAt ?? 0) > endedAt + 1_000 || (lock?.createdAt ?? 0) > endedAt;
    if (newer) {
      delete tracker.endedAt;
      return false;
    }
    return !lock || now - endedAt >= SESSION_END_GRACE_MS;
  }

  /**
   * Only without probing ('unknown'): stale lock from a crash = the lock is old and the rollout has been idle for a long time
   * by its last line (or does not exist at all), even with the turn open. A resumed old thread now has a new lock (Codex
   * creates the file on load and deletes it on unload). With the lock safely held ('held'), the session is alive.
   */
  private staleCrashLock(tracker: ThreadTracker, now: number): boolean {
    const lock = this.lockOf(tracker);
    const rolloutIdle = !tracker.rolloutPath || (tracker.lastWriteAt !== undefined && now - tracker.lastWriteAt > STALE_LOCK_MS);
    return lock?.state === 'unknown' && now - lock.createdAt > STALE_LOCK_MS && rolloutIdle;
  }

  /**
   * Without the project (open session still without a prompt, only with the lock) there is no room for the main agent: waits for
   * the rollout or a hook to say the cwd. This also holds a subagent's lock until its rollout says whose it is.
   */
  private waitsForTree(tracker: ThreadTracker): boolean {
    if (tracker.kind === 'main') return !this.tree.cwdOf(tracker);
    if (tracker.kind !== 'sub') return false;
    const parent = this.tree.parentKey(tracker);
    if (!parent || !this.tree.activeInOffice(parent)) return true;
    // Subagent only appears working (or just created by the hook); after it delivers, it leaves.
    return !tracker.inOffice && tracker.status !== 'working' && tracker.status !== 'waiting' && !tracker.hookSpawned;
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
