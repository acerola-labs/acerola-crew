// Files of a Codex folder (CODEX_HOME) that the source reads: the rollouts (sessions/AAAA/MM/DD/ and
// archived_sessions/) and the locks of the loaded threads (thread-writer-locks/<thread>.lock). Read-only: nothing is
// created and the locks are only PROBED (locks.ts: never acquired; holding the lock would break Codex).
// auth.json, config.toml, history.jsonl, shell_snapshots/, logs and the SQLite files are never opened.
import { closeSync, existsSync, openSync, readdirSync, readSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { LockProber, LockState } from './locks.util';
import { lineTimestamp, scanBackward } from './reader.module';
import { createCodexState, metaFromLine, parseRolloutLine, type RolloutMeta } from './rollout/rollout.util';

/** rollout-<AAAA-MM-DDThh-mm-ss>-<thread>[_<rollout>].jsonl[.zst] (the `_<rollout>` is from a reverted thread). */
const ROLLOUT_FILE =
  /^rollout-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:_[0-9a-f-]{36})?\.jsonl(\.zst)?$/i;
const LOCK_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.lock$/i;

/** Subfolder of CODEX_HOME holding the rollout files, by date. */
export const SESSIONS_DIR = 'sessions';
/** Subfolder of CODEX_HOME holding the archived rollout files. */
export const ARCHIVED_DIR = 'archived_sessions';
/** Subfolder of CODEX_HOME holding the writer lock file of each loaded thread. */
export const LOCKS_DIR = 'thread-writer-locks';

/** Thread and compression from the file name; undefined = not a rollout. */
export function parseRolloutName(name: string): { threadId: string; compressed: boolean } | undefined {
  const match = ROLLOUT_FILE.exec(name);
  return match ? { threadId: match[1].toLowerCase(), compressed: !!match[2] } : undefined;
}

function listDir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/**
 * Folders with rollouts: the days under sessions/AAAA/MM/DD (from newest to oldest: the folder is the date the
 * conversation was CREATED) and archived_sessions/ last.
 */
export function rolloutDirs(home: string): string[] {
  const out: string[] = [];
  const desc = (names: string[], pattern: RegExp) =>
    names.filter((name) => pattern.test(name)).sort((first, second) => second.localeCompare(first));
  const sessions = join(home, SESSIONS_DIR);
  for (const y of desc(listDir(sessions), /^\d{4}$/)) {
    for (const month of desc(listDir(join(sessions, y)), /^\d{2}$/)) {
      for (const day of desc(listDir(join(sessions, y, month)), /^\d{2}$/)) out.push(join(sessions, y, month, day));
    }
  }
  out.push(join(home, ARCHIVED_DIR));
  return out;
}

/** A thread's writer lock: its id, when it was created, and what the probe said about it. */
export interface LockInfo {
  threadId: string;
  /** Creation of the lock (Codex never writes to it: the mtime is when it was created). */
  createdAt: number;
  /** What the probe said: held = live session; free = orphan (counts as a vanished lock); unknown = existence only. */
  state: LockState;
}

/**
 * Locks of the threads loaded right now, each with its probe state; null = the folder does not exist (a Codex version
 * without locks, or not mounted in Docker). The `.coordination.lock` and any other file are left out.
 */
export function readLocks(home: string, prober: LockProber): Map<string, LockInfo> | null {
  const dir = join(home, LOCKS_DIR);
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return null;
  }
  const out = new Map<string, LockInfo>();
  const probe = prober.snapshot?.() ?? ((path: string) => prober.probe(path));
  for (const name of names) {
    const match = LOCK_FILE.exec(name);
    if (!match) continue;
    const path = join(dir, name);
    try {
      const stat = statSync(path);
      const born = stat.birthtimeMs > 0 ? Math.min(stat.birthtimeMs, stat.mtimeMs) : stat.mtimeMs;
      out.set(match[1].toLowerCase(), { threadId: match[1].toLowerCase(), createdAt: born, state: probe(path) });
    } catch {
      // vanished between the listing and the stat
    }
  }
  return out;
}

interface Found {
  path: string;
  mtimeMs: number;
}

/** The same file, even if a path goes through a symlink (the index stores the folder's; the hook sends the realpath). */
export function samePath(firstPath: string, secondPath: string | undefined): boolean {
  if (secondPath === undefined) return false;
  if (firstPath === secondPath) return true;
  try {
    return realpathSync(firstPath) === realpathSync(secondPath);
  } catch {
    return false;
  }
}

/** Tail of the end read backward from the last line with `timestamp`. */
const LAST_LINE_MAX_BYTES = 64 * 1024;

/** `timestamp` of the last line of the rollout that has one (only the last 64 KB); undefined = none, or unreadable. */
export function rolloutLastAt(path: string): number | undefined {
  try {
    const result = scanBackward(path, {
      size: statSync(path).size,
      isBoundary: (line) => lineTimestamp(line) !== undefined,
      maxBytes: LAST_LINE_MAX_BYTES,
    });
    return result.lines.length ? lineTimestamp(result.lines[0]) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Two rollouts of the same thread (reverted thread): > 0 = `first` is the current one. The one with the latest last
 * line wins; the mtime (which stays still on Windows during writes) only breaks ties: equal time, or no time in either
 * of the two.
 */
export function compareRollouts(first: Found, second: Found): number {
  const firstAt = rolloutLastAt(first.path);
  const secondAt = rolloutLastAt(second.path);
  if (firstAt !== undefined && secondAt !== undefined && firstAt !== secondAt) return firstAt - secondAt;
  return first.mtimeMs - second.mtimeMs;
}

/**
 * Where each thread's rollout is (by the id in the file name), with cache. A resumed thread stays in the old file (the
 * folder is the creation one), so the lookup sweeps the folders by date; a reverted thread has more than one file and
 * the one with the latest last line wins (compareRollouts; the mtime, re-read on each comparison, only breaks ties).
 * The folders of the most recent days are re-checked every 2 s and the full sweep at most every 30 s.
 */
export class RolloutIndex {
  private paths = new Map<string, Found>();
  /** Threads whose only rollout is compressed (.jsonl.zst): cannot be read yet. */
  private compressedOnly = new Set<string>();
  private lastRecentScan = -Infinity;
  private lastFullScan = -Infinity;

  constructor(
    readonly home: string,
    private readonly now: () => number = Date.now,
  ) {}

  /** Path of the thread's rollout (not compressed); undefined = does not exist yet (or was not found). */
  find(threadId: string): string | undefined {
    const id = threadId.toLowerCase();
    const hit = this.paths.get(id);
    if (hit && !existsSync(hit.path)) this.paths.delete(id);
    const now = this.now();
    if (now - this.lastRecentScan >= 2_000) {
      this.lastRecentScan = now;
      this.scan(rolloutDirs(this.home).slice(0, 2));
    }
    if (now - this.lastFullScan >= 30_000) this.scanAll();
    return this.paths.get(id)?.path;
  }

  /** The thread only has a compressed rollout (.zst). */
  isCompressedOnly(threadId: string): boolean {
    return this.compressedOnly.has(threadId.toLowerCase()) && !this.paths.has(threadId.toLowerCase());
  }

  /** Records where the rollout is (e.g. the `transcript_path` of a hook, already validated). */
  hint(threadId: string, path: string): void {
    try {
      this.paths.set(threadId.toLowerCase(), { path, mtimeMs: statSync(path).mtimeMs });
    } catch {
      // not there yet
    }
  }

  /** Full sweep (the end of the files is only read to choose between the rollouts of a reverted thread). */
  scanAll(): void {
    this.lastFullScan = this.lastRecentScan = this.now();
    this.scan(rolloutDirs(this.home));
  }

  private scan(dirs: string[]): void {
    for (const dir of dirs) {
      for (const name of listDir(dir)) {
        const parsed = parseRolloutName(name);
        if (!parsed) continue;
        if (parsed.compressed) {
          this.compressedOnly.add(parsed.threadId);
          continue;
        }
        const path = join(dir, name);
        const prev = this.paths.get(parsed.threadId);
        if (prev?.path === path) continue;
        let mtimeMs = 0;
        try {
          mtimeMs = statSync(path).mtimeMs;
        } catch {
          continue;
        }
        this.consider(parsed.threadId, { path, mtimeMs });
      }
    }
  }

  /** Stores the thread's rollout, unless the one already stored (another file, which still exists) is the current one. */
  private consider(threadId: string, found: Found): void {
    const prev = this.paths.get(threadId);
    if (prev && prev.path !== found.path) {
      // The stored mtime may be old: the stored rollout has kept growing since the sweep that added it.
      try {
        const kept: Found = { path: prev.path, mtimeMs: statSync(prev.path).mtimeMs };
        if (compareRollouts(found, kept) < 0) {
          this.paths.set(threadId, kept);
          return;
        }
      } catch {
        // the stored one vanished: the new one stays
      }
    }
    this.paths.set(threadId, found);
  }

  /**
   * Rollouts modified in the last `maxAgeMs` (with a stat of each): the presence in no-locks mode. Updates the cache of
   * paths seen along the way.
   */
  recentlyModified(maxAgeMs: number): Array<{ threadId: string; path: string; mtimeMs: number }> {
    const now = this.now();
    const out = new Map<string, { threadId: string; path: string; mtimeMs: number }>();
    for (const dir of rolloutDirs(this.home)) {
      for (const name of listDir(dir)) {
        const parsed = parseRolloutName(name);
        if (!parsed || parsed.compressed) continue;
        const path = join(dir, name);
        let mtimeMs: number;
        try {
          mtimeMs = statSync(path).mtimeMs;
        } catch {
          continue;
        }
        this.consider(parsed.threadId, { path, mtimeMs });
        if (now - mtimeMs > maxAgeMs) continue;
        const cur = out.get(parsed.threadId);
        if (!cur || mtimeMs > cur.mtimeMs) out.set(parsed.threadId, { threadId: parsed.threadId, path, mtimeMs });
      }
    }
    this.lastFullScan = this.lastRecentScan = now;
    return [...out.values()];
  }
}

// ------------------------------------------------------------------ start of the rollout

/** Maximum read back from the end of the first line (session_meta carries the base instructions: tens of KB). */
export const META_MAX_BYTES = 4 * 1024 * 1024;
/** Excerpt after the session_meta read back from the first instruction (the title). */
export const HEAD_SCAN_BYTES = 256 * 1024;

/** Head of a rollout file: its metadata, its first instruction (title) and its first timestamp. */
export interface RolloutHead {
  meta?: RolloutMeta;
  /** First instruction (already masked and cut). */
  title?: string;
  firstAt?: number;
}

/** Reads `length` bytes from `start` (synchronous). */
function readRange(fileDescriptor: number, start: number, length: number): Buffer {
  const buf = Buffer.alloc(Math.max(0, length));
  const bytesRead = length > 0 ? readSync(fileDescriptor, buf, 0, length, start) : 0;
  return buf.subarray(0, bytesRead);
}

/**
 * The start of the rollout: the session_meta (1st line) and the first instruction. The end window read when opening a
 * long session has neither of the two.
 */
export function readRolloutHead(path: string): RolloutHead {
  let fileDescriptor: number;
  try {
    fileDescriptor = openSync(path, 'r');
  } catch {
    return {};
  }
  try {
    const chunks: Buffer[] = [];
    let pos = 0;
    let newlineAt = -1;
    while (pos < META_MAX_BYTES) {
      const chunk = readRange(fileDescriptor, pos, 64 * 1024);
      if (!chunk.length) break;
      const i = chunk.indexOf(0x0a);
      if (i !== -1) {
        chunks.push(chunk.subarray(0, i));
        newlineAt = pos + i;
        break;
      }
      chunks.push(chunk);
      pos += chunk.length;
    }
    const first = Buffer.concat(chunks).toString('utf8');
    const head: RolloutHead = {};
    const meta = metaFromLine(first);
    if (meta) {
      head.meta = meta;
      if (meta.startedAt !== undefined) head.firstAt = meta.startedAt;
    }
    if (newlineAt < 0) return head;
    const rest = readRange(fileDescriptor, newlineAt + 1, HEAD_SCAN_BYTES)
      .toString('utf8')
      .split('\n');
    rest.pop(); // the last line may have been cut off
    const state = createCodexState(meta);
    const ctx = { idPrefix: '', now: 0, activities: false };
    for (const line of rest) {
      if (!line.trim()) continue;
      parseRolloutLine(state, line, ctx);
      if (state.title !== undefined) break;
    }
    if (state.title) head.title = state.title;
    if (head.firstAt === undefined && state.firstAt !== undefined) head.firstAt = state.firstAt;
    return head;
  } catch {
    return {};
  } finally {
    closeSync(fileDescriptor);
  }
}
