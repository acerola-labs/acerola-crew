// Codex terminal history (the 'codex' HistoryProvider, see sources/source.ts): the recent conversations of each Codex account
// (open or already closed), from the rollouts in sessions/AAAA/MM/DD/ and archived_sessions/.
// The funnel for each account, in this order (the cut at `limit` comes last, and only over the main conversations):
// 1. which files to open: the day folder or the UUIDv7 in the name within the window, a size different from the previous
//    listing (an old conversation that was resumed), a thread open in the office, already read before or, only as a hint,
//    the mtime (on Windows it sometimes stays still). The mtime never decides who gets in: it only makes a file get opened;
// 2. the 1st line (session_meta) classifies, with a permanent cache: subagents and internal threads (guardian, review...) stay
//    out, like the subagents of Claude Code;
// 3. of the rest, the first instruction and the last activity (`timestamp` of the lines at the end), with a cache keyed by SIZE;
// 4. whoever had activity inside the window gets in; of each thread, the most recently active rollout stays.
// Title: the thread name in session_index.jsonl (the last line of each id wins), otherwise the first instruction.
import { closeSync, openSync, readdirSync, readSync, realpathSync, statSync, type Stats } from 'node:fs';
import { open, readdir, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { maskSecrets, truncate } from '../../../shared/activity/activity.module';
import type { RecentSession } from '../../../shared/types.type';
import { errMsg, log } from '../../log.module';
import { HISTORY_LIMIT, HISTORY_MAX_AGE_MS } from '../history.module';
import type { HistoryProvider, HistoryResolveResult } from '../source.module';
import { encodeCwd } from '../watcher.module';
import { compareRollouts, parseRolloutName, readRolloutHead as readHeadSync, rolloutDirs } from './files.module';
import { createCodexState, isThreadId, metaFromLine, parseRolloutLine, type CodexState, type RolloutMeta } from './rollout/rollout.util';
import { createCodexTerminalParser } from './terminal.util';
import { tr } from '../../../shared/i18n.module';

/** Start read from each rollout (the session_meta usually fits; otherwise it reads more, up to META_MAX). */
const HEAD_BYTES = 64 * 1024;
const META_MAX = 1024 * 1024;
/** The stretch after the session_meta where the first instruction is searched for. */
const PROMPT_BYTES = 128 * 1024;
const TAIL_BYTES = 64 * 1024;
const READ_CONCURRENCY = 8;
/** Thread names: Codex only appends lines (the last one for each id wins). Read from the end, up to INDEX_MAX. */
const SESSION_INDEX = 'session_index.jsonl';
const INDEX_MAX = 4 * 1024 * 1024;
const TITLE_MAX = 90;
/** Window slack for the name: the day folder uses the time zone of whoever wrote it (and Docker's server runs in UTC). */
const ZONE_SLACK_MS = 24 * 3600_000;
/** sessions/AAAA/MM/DD at the end of a rollouts folder path. */
const DAY_DIR = /(\d{4})[\\/](\d{2})[\\/](\d{2})$/;
const NO_NAMES: ReadonlyMap<string, string> = new Map();

/** A Codex account as the history sees it: its id and the folder the Codex reads from. */
export interface CodexHistoryAccount {
  id: string;
  /** Codex folder read by this process (in Docker, the mounted one). */
  dir: string;
}

/** Options of CodexHistory: how to list the accounts, find the open agents and read the history. */
export interface CodexHistoryOptions {
  accounts: () => readonly CodexHistoryAccount[];
  /** Main agent of the session, if it is still open in the office. */
  openAgentOf: (account: string, sessionId: string) => string | undefined;
  now?: () => number;
  maxAgeMs?: number;
  limit?: number;
}

/** What the start and the end of the rollout say about the conversation. */
export interface RolloutSummary {
  meta?: RolloutMeta;
  title?: string;
  firstAt?: number;
  lastAt?: number;
}

/** First line of the rollout, already complete. `end` = the byte right after its \n; missing = a line longer than META_MAX. */
interface RolloutHead {
  meta?: RolloutMeta;
  end?: number;
}

interface FileCache {
  /** Size in the previous listing: changed = resumed conversation (even with the old folder and a still mtime). */
  size: number;
  /** Classification from the 1st line: forever (the rollout only grows), kept only after the line ends. */
  head?: RolloutHead;
  /** Summary of the rest, valid while the size is `size` (the mtime invalidates nothing). */
  summary?: { size: number; value: RolloutSummary };
}

interface Candidate {
  account: string;
  threadId: string;
  path: string;
  dir: string;
  size: number;
  /** Main agent open in the office with this thread. */
  agentId?: string;
  /** Creation of the thread from the UUIDv7 in the name (reserves the time when the lines have no `timestamp`). */
  bornAt?: number;
}

interface Row {
  c: Candidate;
  summary: RolloutSummary;
  lastAt: number;
}

/** Recent conversations of each Codex account, read from the rollout files of its folders. */
export class CodexHistory implements HistoryProvider {
  readonly provider = 'codex' as const;
  private files = new Map<string, FileCache>();
  private indexes = new Map<string, { size: number; names: ReadonlyMap<string, string> }>();
  private readonly now: () => number;
  private readonly maxAgeMs: number;
  private readonly limit: number;

  constructor(private readonly opts: CodexHistoryOptions) {
    this.now = opts.now ?? Date.now;
    this.maxAgeMs = opts.maxAgeMs ?? HISTORY_MAX_AGE_MS;
    this.limit = opts.limit ?? HISTORY_LIMIT;
  }

  hasAccount(account: string): boolean {
    return this.opts.accounts().some((acc) => acc.id === account);
  }

  async list(): Promise<RecentSession[]> {
    const cutoff = this.now() - this.maxAgeMs;
    const accounts = this.opts.accounts();
    const seen = new Set<string>();
    const rows: Row[] = [];
    for (const acc of accounts) rows.push(...(await this.rowsOf(acc, cutoff, seen)));
    // Only a file that vanished leaves the cache: the subagent classification stays (otherwise it would be read again on every listing).
    for (const path of this.files.keys()) if (!seen.has(path)) this.files.delete(path);
    for (const dir of this.indexes.keys()) if (!accounts.some((acc) => acc.dir === dir)) this.indexes.delete(dir);
    const picked = rows.sort((left, right) => right.lastAt - left.lastAt).slice(0, this.limit);
    const names = new Map<string, ReadonlyMap<string, string>>();
    for (const row of picked) if (!names.has(row.c.dir)) names.set(row.c.dir, await this.titles(row.c.dir));
    return picked.map((row) => toSession(row, names.get(row.c.dir) ?? NO_NAMES));
  }

  /**
   * Rollout of the thread `sessionId` of the account, validated: a known account, an id in UUID format and the file (with its links
   * resolved) inside the account's folder. A rollout that is only compressed (.jsonl.zst) cannot be read yet: 404.
   */
  resolve(account: string, sessionId: string): HistoryResolveResult {
    if (!isThreadId(sessionId)) return { status: 400, error: tr('id de sessão inválido') };
    const acc = this.opts.accounts().find((candidate) => candidate.id === account);
    if (!acc) return { status: 404, error: tr('conta desconhecida') };
    let root: string;
    try {
      root = realpathSync(acc.dir);
    } catch {
      return { status: 404, error: tr('sessão não encontrada') };
    }
    const id = sessionId.toLowerCase();
    let best: { path: string; mtimeMs: number } | undefined;
    let compressed = false;
    for (const dir of rolloutDirs(acc.dir)) {
      let names: string[];
      try {
        names = readdirSync(dir);
      } catch {
        continue;
      }
      for (const name of names) {
        const parsed = parseRolloutName(name);
        if (!parsed || parsed.threadId !== id) continue;
        if (parsed.compressed) {
          compressed = true;
          continue;
        }
        try {
          const real = realpathSync(join(dir, name));
          // A link pointing outside the account's folder is not valid.
          if (!real.startsWith(root + sep)) continue;
          const stats = statSync(real);
          if (!stats.isFile()) continue;
          // Reverted thread (more than one rollout): the one with the most recent last line counts; the mtime only breaks ties.
          const found = { path: real, mtimeMs: stats.mtimeMs };
          if (!best || compareRollouts(found, best) > 0) best = found;
        } catch {
          // vanished between the listing and the read
        }
      }
    }
    if (best) {
      // The header's session_meta goes to the parser: the end window read may not have it (fork: the parent's comes later, and the
      // inherited history only separates by subagent_history_start_ordinal).
      const meta = readHeadSync(best.path).meta;
      return { path: best.path, createParser: () => createCodexTerminalParser({ meta }) };
    }
    return {
      status: 404,
      error: compressed ? tr('sessão compactada pelo Codex (.zst): ainda não dá para ler') : tr('sessão não encontrada'),
    };
  }

  /** Main conversations of the account with activity in the window (one per thread: the most recently active one). */
  private async rowsOf(acc: CodexHistoryAccount, cutoff: number, seen: Set<string>): Promise<Row[]> {
    const candidates = await this.candidates(acc, cutoff, seen);
    const rows = await mapLimit(candidates, READ_CONCURRENCY, (candidate) => this.rowOf(candidate, cutoff));
    const best = new Map<string, Row>();
    for (const row of rows) {
      if (!row) continue;
      const prev = best.get(row.c.threadId);
      if (!prev || row.lastAt > prev.lastAt) best.set(row.c.threadId, row);
    }
    return [...best.values()];
  }

  /** Rollouts worth opening in this listing (step 1 of the funnel); keeps the size seen for all of them. */
  private async candidates(acc: CodexHistoryAccount, cutoff: number, seen: Set<string>): Promise<Candidate[]> {
    const out: Candidate[] = [];
    for (const dir of rolloutDirs(acc.dir)) {
      let names: string[];
      try {
        names = await readdir(dir);
      } catch {
        continue;
      }
      const dayEnd = dayEndOf(dir);
      for (const name of names) {
        const parsed = parseRolloutName(name);
        if (!parsed || parsed.compressed) continue;
        const path = join(dir, name);
        let stats: Stats;
        try {
          stats = await stat(path);
        } catch {
          continue; // deleted in the middle of the listing
        }
        if (!stats.isFile()) continue;
        seen.add(path);
        const changed = this.remember(path, stats.size);
        const candidate: Candidate = { account: acc.id, threadId: parsed.threadId, path, dir: acc.dir, size: stats.size };
        // Outside the try: a failure of the office propagates (and goes to the HistorySet log); it does not swallow the conversation.
        const agentId = this.opts.openAgentOf(acc.id, parsed.threadId);
        if (agentId) candidate.agentId = agentId;
        const bornAt = uuidV7Time(parsed.threadId);
        if (bornAt !== undefined) candidate.bornAt = bornAt;
        const byName = Math.max(bornAt ?? -Infinity, dayEnd ?? -Infinity) + ZONE_SLACK_MS >= cutoff;
        const known = this.files.get(path)?.summary !== undefined;
        // The mtime is only a hint to open: the lines' time (rowOf) decides who gets in.
        if (agentId || changed || known || byName || stats.mtimeMs >= cutoff) out.push(candidate);
      }
    }
    return out;
  }

  /** Keeps the size seen; true = changed since the previous listing (shrank = file replaced: forgets what it knew). */
  private remember(path: string, size: number): boolean {
    const cached = this.files.get(path);
    if (!cached) {
      this.files.set(path, { size });
      return false;
    }
    if (cached.size === size) return false;
    if (size < cached.size) this.files.set(path, { size });
    else cached.size = size;
    return true;
  }

  /** The conversation, if it is a main one and has activity in the window; undefined = left out. */
  private async rowOf(candidate: Candidate, cutoff: number): Promise<Row | undefined> {
    const head = await this.headOf(candidate);
    // Subagents and internal threads are not conversations of their own (and they leave before the cut at `limit`).
    if (!head || isSide(head.meta)) return undefined;
    const summary = await this.summaryOf(candidate, head);
    // Without `timestamp` in the lines: the creation (session_meta, then the UUIDv7). Never the mtime.
    const lastAt = summary.lastAt ?? summary.firstAt ?? candidate.bornAt;
    if (lastAt === undefined || lastAt < cutoff) return undefined;
    return { c: candidate, summary, lastAt };
  }

  /** 1st line, read once per file; undefined = still being written or unreadable (the next listing tries again). */
  private async headOf(candidate: Candidate): Promise<RolloutHead | undefined> {
    const cached = this.files.get(candidate.path);
    if (cached?.head) return cached.head;
    try {
      const head = await readRolloutHead(candidate.path, candidate.size);
      if (head && cached) cached.head = head;
      return head;
    } catch (err) {
      log.warnOnce(`codex-history:${errMsg(err)}`, tr('Histórico do Codex: rollout ilegível ({0}).', [errMsg(err)]));
      return undefined;
    }
  }

  private async summaryOf(candidate: Candidate, head: RolloutHead): Promise<RolloutSummary> {
    const cached = this.files.get(candidate.path);
    if (cached?.summary?.size === candidate.size) return cached.summary.value;
    let value: RolloutSummary;
    try {
      value = await readRolloutRest(candidate.path, candidate.size, head, cached?.summary?.value);
    } catch (err) {
      log.warnOnce(`codex-history:${errMsg(err)}`, tr('Histórico do Codex: rollout ilegível ({0}).', [errMsg(err)]));
      // The fallback only applies for now: in the cache, a transient error would drop the conversation from the list until the file grows.
      return head.meta ? { meta: head.meta } : {};
    }
    if (cached) cached.summary = { size: candidate.size, value };
    return value;
  }

  /** Thread names of the account (session_index.jsonl), already masked and cut; read again when the size changes. */
  private async titles(home: string): Promise<ReadonlyMap<string, string>> {
    const path = join(home, SESSION_INDEX);
    let size: number;
    try {
      const stats = await stat(path);
      if (!stats.isFile()) return NO_NAMES;
      size = stats.size;
    } catch {
      return NO_NAMES; // no index (TUI without /rename, exec): the first instruction counts
    }
    const hit = this.indexes.get(home);
    if (hit?.size === size) return hit.names;
    let names: ReadonlyMap<string, string> = NO_NAMES;
    try {
      names = await readThreadNames(path, size);
    } catch (err) {
      log.warnOnce(`codex-index:${errMsg(err)}`, tr('Histórico do Codex: session_index.jsonl ilegível ({0}).', [errMsg(err)]));
    }
    this.indexes.set(home, { size, names });
    return names;
  }
}

function toSession(row: Row, names: ReadonlyMap<string, string>): RecentSession {
  const { c: candidate, summary: rollout } = row;
  const cwd = rollout.meta?.cwd;
  const out: RecentSession = {
    account: candidate.account,
    provider: 'codex',
    sessionId: candidate.threadId,
    projectDir: cwd ? encodeCwd(cwd) : relative(candidate.dir, join(candidate.path, '..')) || 'sessions',
    lastAt: row.lastAt,
    size: candidate.size,
    open: !!candidate.agentId,
  };
  if (cwd) out.project = cwd;
  const title = names.get(candidate.threadId) ?? rollout.title;
  if (title) out.title = title;
  if (rollout.firstAt !== undefined) out.firstAt = rollout.firstAt;
  if (candidate.agentId) out.agentId = candidate.agentId;
  return out;
}

/** Subagent (spawn_agent) or internal Codex thread (guardian, review, compaction...). */
function isSide(meta: RolloutMeta | undefined): boolean {
  return !!meta && (meta.internal || meta.parentThreadId !== undefined);
}

/** Creation of the thread from the UUIDv7 (the top 48 bits are the epoch in ms); undefined if the id is not v7. */
function uuidV7Time(id: string): number | undefined {
  return id[14] === '7' ? parseInt(id.slice(0, 8) + id.slice(9, 13), 16) : undefined;
}

/** End of the day of a sessions/AAAA/MM/DD folder (in UTC; the slack covers the time zone of whoever wrote it); undefined outside one. */
function dayEndOf(dir: string): number | undefined {
  const match = DAY_DIR.exec(dir);
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1) : undefined;
}

type ReadAt = (start: number, length: number) => Promise<Buffer>;

/** Opens the file (of size `size`) for reading only, and gives `callback` one read per chunk. */
async function withFile<T>(path: string, size: number, callback: (read: ReadAt) => Promise<T>): Promise<T> {
  const fileHandle = await open(path, 'r');
  try {
    return await callback(async (start, length) => {
      const buf = Buffer.alloc(Math.max(0, Math.min(length, size - start)));
      const { bytesRead } = await fileHandle.read(buf, 0, buf.length, start);
      return buf.subarray(0, bytesRead);
    });
  } finally {
    await fileHandle.close();
  }
}

/** 1st line of the rollout (up to META_MAX); undefined = the \n is still missing (still being written). */
async function readRolloutHead(path: string, size: number): Promise<RolloutHead | undefined> {
  return withFile(path, size, async (read) => {
    let head = await read(0, HEAD_BYTES);
    let newline = head.indexOf(0x0a);
    // Large session_meta (base instructions, tools): reads more, up to META_MAX.
    while (newline === -1 && head.length < Math.min(size, META_MAX)) {
      const more = await read(head.length, HEAD_BYTES * 4);
      if (!more.length) break;
      head = Buffer.concat([head, more]);
      newline = head.indexOf(0x0a);
    }
    if (newline !== -1) {
      const meta = metaFromLine(head.toString('utf8', 0, newline));
      return meta ? { meta, end: newline + 1 } : { end: newline + 1 };
    }
    // No \n up to META_MAX: a line too large (it has no meta, like an unreadable one); before that, it is still being written.
    return head.length >= META_MAX ? {} : undefined;
  });
}

/** The rest of the rollout: first instruction (searched for only while not found; it does not change) and times. */
async function readRolloutRest(path: string, size: number, head: RolloutHead, prev?: RolloutSummary): Promise<RolloutSummary> {
  return withFile(path, size, async (read) => {
    const summary: RolloutSummary = {};
    if (head.meta) summary.meta = head.meta;
    let state: CodexState | undefined;
    if (prev?.title !== undefined) summary.title = prev.title;
    else if (head.end !== undefined) {
      state = createCodexState(head.meta);
      const ctx = { idPrefix: '', now: 0, activities: false };
      const after = await read(head.end, PROMPT_BYTES);
      const lines = after.toString('utf8').split('\n');
      if (head.end + after.length < size) lines.pop(); // cut
      for (const line of lines) {
        if (!line.trim()) continue;
        parseRolloutLine(state, line, ctx);
        if (state.title !== undefined) break;
      }
      if (state.title) summary.title = state.title;
    }
    const tailStart = Math.max(0, size - TAIL_BYTES);
    const tail = (await read(tailStart, TAIL_BYTES)).toString('utf8').split('\n');
    if (tailStart > 0) tail.shift(); // cut
    for (const line of tail) {
      const stamp = /"timestamp":"([^"]+)"/.exec(line.slice(0, 200))?.[1];
      const time = stamp ? Date.parse(stamp) : NaN;
      if (!Number.isNaN(time) && (summary.lastAt === undefined || time > summary.lastAt)) summary.lastAt = time;
    }
    const first = head.meta?.startedAt ?? prev?.firstAt ?? state?.firstAt;
    if (first !== undefined) summary.firstAt = first;
    if (summary.lastAt === undefined && state?.lastAt !== undefined) summary.lastAt = state.lastAt;
    return summary;
  });
}

/** Reads the start and the end of the rollout (of size `size`): session_meta, first instruction and times. */
export async function readRolloutSummary(path: string, size: number): Promise<RolloutSummary> {
  return readRolloutRest(path, size, (await readRolloutHead(path, size)) ?? {});
}

/** {id -> name} from session_index.jsonl: the last line of each id wins; an empty name = no name. */
async function readThreadNames(path: string, size: number): Promise<ReadonlyMap<string, string>> {
  const start = Math.max(0, size - INDEX_MAX);
  return namesFrom(await withFile(path, size, async (read) => (await read(start, size - start)).toString('utf8')), start > 0);
}

/** Same as readThreadNames, but synchronous (the poll of the live source is synchronous). */
function readThreadNamesSync(path: string, size: number): ReadonlyMap<string, string> {
  const start = Math.max(0, size - INDEX_MAX);
  const descriptor = openSync(path, 'r');
  try {
    const buf = Buffer.alloc(size - start);
    const bytesRead = buf.length > 0 ? readSync(descriptor, buf, 0, buf.length, start) : 0;
    return namesFrom(buf.subarray(0, bytesRead).toString('utf8'), start > 0);
  } finally {
    closeSync(descriptor);
  }
}

/**
 * Thread names for the live agents: the same session_index.jsonl (and the same rules) as the history's title, re-read only when
 * the size changes. A read error does not stay in the cache: the next call tries again.
 */
export class ThreadNameIndex {
  private readonly cache = new Map<string, { size: number; names: ReadonlyMap<string, string> }>();

  /** Name of the thread in the account whose folder is `home` (already masked and cut); undefined = no name (the 1st instruction counts). */
  nameOf(home: string, threadId: string): string | undefined {
    return this.names(home).get(threadId.toLowerCase());
  }

  private names(home: string): ReadonlyMap<string, string> {
    const path = join(home, SESSION_INDEX);
    let size: number;
    try {
      const stats = statSync(path);
      if (!stats.isFile()) return NO_NAMES;
      size = stats.size;
    } catch {
      return NO_NAMES; // no index (TUI without /rename, exec)
    }
    const hit = this.cache.get(home);
    if (hit?.size === size) return hit.names;
    try {
      const names = readThreadNamesSync(path, size);
      this.cache.set(home, { size, names });
      return names;
    } catch (err) {
      log.warnOnce(
        `codex-index-live:${errMsg(err)}`,
        tr('Codex: session_index.jsonl ilegível ({0}); o título fica na primeira instrução.', [errMsg(err)]),
      );
      return NO_NAMES;
    }
  }
}

/** {id -> name} from the text of session_index.jsonl; `cut` = it starts in the middle of a line (read from the end). */
function namesFrom(text: string, cut: boolean): ReadonlyMap<string, string> {
  const lines = text.split('\n');
  if (cut) lines.shift();
  const names = new Map<string, string>();
  for (const line of lines) {
    const entry = indexEntry(line);
    if (!entry) continue;
    // Masked before cutting (a secret cut in the middle would escape the pattern).
    const name = truncate(maskSecrets(entry.name), TITLE_MAX);
    if (name) names.set(entry.id, name);
    else names.delete(entry.id);
  }
  return names;
}

/** {id, thread_name} of a session_index.jsonl line (id in lowercase); undefined = invalid line. */
function indexEntry(line: string): { id: string; name: string } | undefined {
  if (!line.trim()) return undefined;
  try {
    const j = JSON.parse(line) as { id?: unknown; thread_name?: unknown } | null;
    return j && isThreadId(j.id) && typeof j.thread_name === 'string' ? { id: j.id.toLowerCase(), name: j.thread_name } : undefined;
  } catch {
    return undefined; // cut line or invalid JSON
  }
}

/** Asynchronous map() with at most `limit` tasks at the same time (keeps the order). */
async function mapLimit<T, R>(items: readonly T[], limit: number, callback: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await callback(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
