import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LockInfo } from '../files.module';
import type { LockProber, LockState } from '../locks.util';
import {
  CodexPresence,
  FALLBACK_RECENT_MS,
  HOOK_PRESENCE_MS,
  LOCK_SETTLE_MS,
  SESSION_END_GRACE_MS,
  STALE_LOCK_MS,
} from './presence.module';
import type { CodexThreadTree } from './tree.module';
import { newTracker, type CodexAccount, type ThreadTracker } from './types.util';
import type { CodexWatchers } from './watch.module';

const NOW = 10_000_000_000_000;
const THREAD_A = '11111111-1111-1111-1111-111111111111';
const THREAD_B = '22222222-2222-2222-2222-222222222222';

interface FakeTree {
  cwd: string | undefined;
  parent: string | undefined;
  parentActive: boolean;
}

function makeAccount(dir: string, recentIds: string[] = []): CodexAccount {
  return {
    id: 'acc',
    dir,
    configDir: dir,
    index: { recentlyModified: () => recentIds.map((threadId) => ({ threadId, path: '', mtimeMs: 0 })) },
    locks: null,
    recent: new Set(),
    recentAt: 0,
    usageScanAt: 0,
  } as unknown as CodexAccount;
}

function makePresence(threads: Map<string, ThreadTracker>, lockStates: Record<string, LockState>, tree: Partial<FakeTree> = {}) {
  const prober: LockProber = {
    mode: 'exists',
    probe: (path) => lockStates[Object.keys(lockStates).find((id) => path.includes(id)) ?? ''] ?? 'held',
  };
  const watched: string[] = [];
  const watchers = { watchDir: (dir: string) => watched.push(dir) } as unknown as CodexWatchers;
  const fakeTree = {
    cwdOf: () => ('cwd' in tree ? tree.cwd : '/project'),
    parentKey: () => ('parent' in tree ? tree.parent : 'acc:parent'),
    activeInOffice: () => tree.parentActive ?? true,
  } as unknown as CodexThreadTree;
  return { presence: new CodexPresence(threads, prober, watchers, fakeTree), watched };
}

function tracker(acc: CodexAccount, threadId: string, patch: Partial<ThreadTracker> = {}): ThreadTracker {
  return Object.assign(newTracker(acc, threadId), patch);
}

describe('CodexPresence.presentThreads', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'crew-presence-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function addLock(threadId: string): void {
    mkdirSync(join(dir, 'thread-writer-locks'), { recursive: true });
    writeFileSync(join(dir, 'thread-writer-locks', `${threadId}.lock`), '');
  }

  it('with locks: a held and settled lock is present via "lock" and the folder is watched', () => {
    addLock(THREAD_A);
    const acc = makeAccount(dir);
    const { presence, watched } = makePresence(new Map(), {});
    const present = presence.presentThreads(acc, NOW);
    expect([...present]).toEqual([[THREAD_A, 'lock']]);
    expect(watched).toHaveLength(1);
    expect(acc.locks?.get(THREAD_A)?.state).toBe('held');
  });

  it('with locks: a lock younger than the settle time waits, unless the thread is already in the office', () => {
    addLock(THREAD_A);
    const acc = makeAccount(dir);
    const created = makePresence(new Map(), {}).presence;
    created.presentThreads(acc, NOW);
    const born = acc.locks?.get(THREAD_A)?.createdAt ?? 0;
    const early = born + LOCK_SETTLE_MS - 1;
    expect(created.presentThreads(acc, early).size).toBe(0);
    const inOffice = tracker(acc, THREAD_A, { inOffice: true });
    const known = makePresence(new Map([[inOffice.key, inOffice]]), {}).presence;
    expect([...known.presentThreads(acc, early).keys()]).toEqual([THREAD_A]);
  });

  it('with locks: an orphan lock ("free") without a sign of life is missing', () => {
    addLock(THREAD_A);
    const acc = makeAccount(dir);
    const { presence } = makePresence(new Map(), { [THREAD_A]: 'free' });
    expect(presence.presentThreads(acc, NOW).size).toBe(0);
  });

  it('with locks: an orphan lock with a recent write becomes "unknown" and counts', () => {
    addLock(THREAD_A);
    const acc = makeAccount(dir);
    const known = tracker(acc, THREAD_A, { lastWriteAt: NOW - HOOK_PRESENCE_MS + 1 });
    const { presence } = makePresence(new Map([[known.key, known]]), { [THREAD_A]: 'free' });
    expect([...presence.presentThreads(acc, NOW)]).toEqual([[THREAD_A, 'lock']]);
    expect(acc.locks?.get(THREAD_A)?.state).toBe('unknown');
  });

  it('with locks: an orphan lock whose last sign of life is old stays missing', () => {
    addLock(THREAD_A);
    const acc = makeAccount(dir);
    const known = tracker(acc, THREAD_A, { lastHookAt: NOW - HOOK_PRESENCE_MS });
    const { presence } = makePresence(new Map([[known.key, known]]), { [THREAD_A]: 'free' });
    expect(presence.presentThreads(acc, NOW).size).toBe(0);
  });

  it('without locks: the recent candidates and the trackers with a recent write are present via "recent"', () => {
    const acc = makeAccount(dir, [THREAD_A]);
    const written = tracker(acc, THREAD_B, { lastWriteAt: NOW - FALLBACK_RECENT_MS });
    const old = tracker(acc, 'old', { lastWriteAt: NOW - FALLBACK_RECENT_MS - 1 });
    const { presence } = makePresence(
      new Map([
        [written.key, written],
        [old.key, old],
      ]),
      {},
    );
    const present = presence.presentThreads(acc, NOW);
    expect(present.get(THREAD_A)).toBe('recent');
    expect(present.get(THREAD_B)).toBe('recent');
    expect(present.has('old')).toBe(false);
    expect(acc.recentAt).toBe(NOW);
  });

  it('without locks: the recent set is only reread every 10 s', () => {
    const acc = makeAccount(dir, [THREAD_B]);
    acc.recentAt = NOW - 9_999;
    acc.recent = new Set([THREAD_A]);
    const { presence } = makePresence(new Map(), {});
    expect([...presence.presentThreads(acc, NOW).keys()]).toEqual([THREAD_A]);
    expect(acc.recentAt).toBe(NOW - 9_999);
  });

  it('a recent hook adds the thread via "hook" when nothing else found it, and other accounts are ignored', () => {
    const acc = makeAccount(dir);
    const other = makeAccount(dir);
    other.id = 'other';
    const hooked = tracker(acc, THREAD_A, { lastHookAt: NOW - HOOK_PRESENCE_MS + 1 });
    const stale = tracker(acc, THREAD_B, { lastHookAt: NOW - HOOK_PRESENCE_MS });
    const foreign = tracker(other, 'foreign', { lastHookAt: NOW });
    const { presence } = makePresence(
      new Map([
        [hooked.key, hooked],
        [stale.key, stale],
        [foreign.key, foreign],
      ]),
      {},
    );
    expect([...presence.presentThreads(acc, NOW)]).toEqual([[THREAD_A, 'hook']]);
  });

  it('a thread found by a lock keeps "lock" even with a recent hook', () => {
    addLock(THREAD_A);
    const acc = makeAccount(dir);
    const hooked = tracker(acc, THREAD_A, { lastHookAt: NOW });
    const { presence } = makePresence(new Map([[hooked.key, hooked]]), {});
    expect(presence.presentThreads(acc, NOW).get(THREAD_A)).toBe('lock');
  });
});

describe('CodexPresence.wanted', () => {
  const acc = makeAccount('/nowhere');
  const lock = (patch: Partial<LockInfo> = {}): LockInfo => ({ threadId: THREAD_A, createdAt: NOW - 1000, state: 'held', ...patch });
  const build = (patch: Partial<ThreadTracker>, lockInfo?: LockInfo, tree: Partial<FakeTree> = {}) => {
    const subject = tracker({ ...acc, locks: lockInfo ? new Map([[THREAD_A, lockInfo]]) : null } as CodexAccount, THREAD_A, patch);
    return { subject, presence: makePresence(new Map(), {}, tree).presence };
  };

  it('an internal thread never shows', () => {
    const { subject, presence } = build({ kind: 'internal' });
    expect(presence.wanted(subject, NOW)).toBe(false);
  });

  it('a main thread shows when it has a project and nothing says otherwise', () => {
    const { subject, presence } = build({});
    expect(presence.wanted(subject, NOW)).toBe(true);
  });

  it('a main thread without a project waits', () => {
    const { subject, presence } = build({}, undefined, { cwd: undefined });
    expect(presence.wanted(subject, NOW)).toBe(false);
  });

  it('a subagent needs an active parent', () => {
    const noParent = build({ kind: 'sub', status: 'working' }, undefined, { parent: undefined });
    expect(noParent.presence.wanted(noParent.subject, NOW)).toBe(false);
    const inactive = build({ kind: 'sub', status: 'working' }, undefined, { parentActive: false });
    expect(inactive.presence.wanted(inactive.subject, NOW)).toBe(false);
  });

  it('a subagent only appears working, waiting or just created by the hook; one in the office stays', () => {
    const idle = build({ kind: 'sub', status: 'idle' });
    expect(idle.presence.wanted(idle.subject, NOW)).toBe(false);
    for (const patch of [{ status: 'working' as const }, { status: 'waiting' as const }, { hookSpawned: true }, { inOffice: true }]) {
      const shown = build({ kind: 'sub', status: 'idle', ...patch });
      expect(shown.presence.wanted(shown.subject, NOW)).toBe(true);
    }
  });

  it('SessionEnd closes the thread once the grace is over or when the lock is gone', () => {
    const grace = build({ endedAt: NOW - SESSION_END_GRACE_MS }, lock({ createdAt: NOW - 100_000 }));
    expect(grace.presence.wanted(grace.subject, NOW)).toBe(false);
    const withinGrace = build({ endedAt: NOW - SESSION_END_GRACE_MS + 1 }, lock({ createdAt: NOW - 100_000 }));
    expect(withinGrace.presence.wanted(withinGrace.subject, NOW)).toBe(true);
    const noLock = build({ endedAt: NOW - 1 });
    expect(noLock.presence.wanted(noLock.subject, NOW)).toBe(false);
    const freeLock = build({ endedAt: NOW - 1 }, lock({ state: 'free' }));
    expect(freeLock.presence.wanted(freeLock.subject, NOW)).toBe(false);
  });

  it('something newer than SessionEnd (hook, write after 1 s, newer lock) reopens the thread and clears endedAt', () => {
    const ended = NOW - 100_000;
    const cases: Array<[Partial<ThreadTracker>, LockInfo]> = [
      [{ endedAt: ended, lastHookAt: ended + 1 }, lock({ createdAt: ended - 1 })],
      [{ endedAt: ended, lastWriteAt: ended + 1_001 }, lock({ createdAt: ended - 1 })],
      [{ endedAt: ended }, lock({ createdAt: ended + 1 })],
    ];
    for (const [patch, lockInfo] of cases) {
      const reopened = build(patch, lockInfo);
      expect(reopened.presence.wanted(reopened.subject, NOW)).toBe(true);
      expect(reopened.subject.endedAt).toBeUndefined();
    }
    const notNewer = build({ endedAt: ended, lastWriteAt: ended + 1_000 }, lock({ createdAt: ended - 1 }));
    expect(notNewer.presence.wanted(notNewer.subject, NOW)).toBe(false);
    expect(notNewer.subject.endedAt).toBe(ended);
  });

  it('a stale lock from a crash (unknown state, old lock, idle rollout) is not wanted, except with a recent hook or held lock', () => {
    const old = lock({ state: 'unknown', createdAt: NOW - STALE_LOCK_MS - 1 });
    const stale = build({ lastWriteAt: NOW - STALE_LOCK_MS - 1, rolloutPath: '/r' }, old);
    expect(stale.presence.wanted(stale.subject, NOW, 'lock')).toBe(false);
    const noRollout = build({}, old);
    expect(noRollout.presence.wanted(noRollout.subject, NOW, 'lock')).toBe(false);
    const hooked = build({ lastWriteAt: NOW - STALE_LOCK_MS - 1, rolloutPath: '/r', lastHookAt: NOW - 1 }, old);
    expect(hooked.presence.wanted(hooked.subject, NOW, 'lock')).toBe(true);
    const held = build({ lastWriteAt: NOW - STALE_LOCK_MS - 1, rolloutPath: '/r' }, lock({ createdAt: old.createdAt }));
    expect(held.presence.wanted(held.subject, NOW, 'lock')).toBe(true);
    const youngLock = build(
      { lastWriteAt: NOW - STALE_LOCK_MS - 1, rolloutPath: '/r' },
      lock({ state: 'unknown', createdAt: NOW - STALE_LOCK_MS }),
    );
    expect(youngLock.presence.wanted(youngLock.subject, NOW, 'lock')).toBe(true);
    const activeRollout = build({ lastWriteAt: NOW - STALE_LOCK_MS, rolloutPath: '/r' }, old);
    expect(activeRollout.presence.wanted(activeRollout.subject, NOW, 'lock')).toBe(true);
    const unwrittenWithPath = build({ rolloutPath: '/r' }, old);
    expect(unwrittenWithPath.presence.wanted(unwrittenWithPath.subject, NOW, 'lock')).toBe(true);
  });

  it('a recent candidate without a write in the last 30 min is not wanted, except with a recent hook', () => {
    const none = build({});
    expect(none.presence.wanted(none.subject, NOW, 'recent')).toBe(false);
    const old = build({ lastWriteAt: NOW - FALLBACK_RECENT_MS - 1 });
    expect(old.presence.wanted(old.subject, NOW, 'recent')).toBe(false);
    const fresh = build({ lastWriteAt: NOW - FALLBACK_RECENT_MS });
    expect(fresh.presence.wanted(fresh.subject, NOW, 'recent')).toBe(true);
    const hooked = build({ lastHookAt: NOW - HOOK_PRESENCE_MS + 1 });
    expect(hooked.presence.wanted(hooked.subject, NOW, 'recent')).toBe(true);
    const viaHook = build({});
    expect(viaHook.presence.wanted(viaHook.subject, NOW, 'hook')).toBe(true);
  });

  it('lockOf ignores an orphan lock and lockHeld only accepts "held"', () => {
    const held = build({}, lock());
    expect(held.presence.lockOf(held.subject)?.state).toBe('held');
    expect(held.presence.lockHeld(held.subject)).toBe(true);
    const free = build({}, lock({ state: 'free' }));
    expect(free.presence.lockOf(free.subject)).toBeUndefined();
    expect(free.presence.lockHeld(free.subject)).toBe(false);
    const unknown = build({}, lock({ state: 'unknown' }));
    expect(unknown.presence.lockOf(unknown.subject)?.state).toBe('unknown');
    expect(unknown.presence.lockHeld(unknown.subject)).toBe(false);
  });
});
