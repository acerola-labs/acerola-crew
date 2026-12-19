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
// The reading of the rollouts, the thread names and the helpers live in history/.
import { realpathSync, type Stats } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tr } from '../../../shared/i18n.module';
import type { RecentSession } from '../../../shared/types.type';
import { errMsg, log } from '../../log.module';
import { HISTORY_LIMIT, HISTORY_MAX_AGE_MS } from '../history.module';
import { mapLimit } from '../map-limit.util';
import type { HistoryProvider, HistoryResolveResult } from '../source.module';
import { parseRolloutName, rolloutDirs, readRolloutHead as readHeadSync } from './files.module';
import { findRollout } from './history/find.module';
import { NO_NAMES, readThreadNames, SESSION_INDEX } from './history/names.module';
import { readRolloutHead, readRolloutRest } from './history/rollout.module';
import { dayEndOf, isSide, toSession, uuidV7Time } from './history/session.util';
import type {
  Candidate,
  CodexHistoryAccount,
  CodexHistoryOptions,
  FileCache,
  RolloutHead,
  RolloutSummary,
  Row,
} from './history/types.type';
import { isThreadId } from './rollout/rollout.util';
import { createCodexTerminalParser } from './terminal.util';

export { ThreadNameIndex } from './history/names.module';
export { readRolloutSummary } from './history/rollout.module';
export type { CodexHistoryAccount, CodexHistoryOptions, RolloutSummary } from './history/types.type';

const READ_CONCURRENCY = 8;
/** Window slack for the name: the day folder uses the time zone of whoever wrote it (and Docker's server runs in UTC). */
const ZONE_SLACK_MS = 24 * 3600_000;

/** Where a rollout is looked at in a listing: the account, the folder, the file name and the cut of the window. */
interface RolloutScope {
  acc: CodexHistoryAccount;
  dir: string;
  name: string;
  dayEnd: number | undefined;
  cutoff: number;
  seen: Set<string>;
}

/** Names in a folder; undefined when it cannot be listed. */
async function namesIn(dir: string): Promise<string[] | undefined> {
  try {
    return await readdir(dir);
  } catch {
    return undefined;
  }
}

/** The stats of a file, only when it is a regular file; undefined = deleted in the middle of the listing, or not a file. */
async function fileStats(path: string): Promise<Stats | undefined> {
  try {
    const stats = await stat(path);
    return stats.isFile() ? stats : undefined;
  } catch {
    return undefined;
  }
}

/** The name or the folder of the rollout say that the thread is inside the window. */
function bornInWindow(bornAt: number | undefined, dayEnd: number | undefined, cutoff: number): boolean {
  return Math.max(bornAt ?? -Infinity, dayEnd ?? -Infinity) + ZONE_SLACK_MS >= cutoff;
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
    const { best, compressed } = findRollout(acc.dir, root, sessionId.toLowerCase());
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
      const names = await namesIn(dir);
      if (!names) continue;
      const dayEnd = dayEndOf(dir);
      for (const name of names) {
        const candidate = await this.candidateOf({ acc, dir, name, dayEnd, cutoff, seen });
        if (candidate) out.push(candidate);
      }
    }
    return out;
  }

  /** The rollout as a candidate, when it is worth opening in this listing. */
  private async candidateOf({ acc, dir, name, dayEnd, cutoff, seen }: RolloutScope): Promise<Candidate | undefined> {
    const parsed = parseRolloutName(name);
    if (!parsed || parsed.compressed) return undefined;
    const path = join(dir, name);
    const stats = await fileStats(path);
    if (!stats) return undefined;
    seen.add(path);
    const changed = this.remember(path, stats.size);
    const candidate = this.newCandidate(acc, parsed.threadId, path, stats.size);
    const known = this.files.get(path)?.summary !== undefined;
    // The mtime is only a hint to open: the lines' time (rowOf) decides who gets in.
    const inWindow = bornInWindow(candidate.bornAt, dayEnd, cutoff) || stats.mtimeMs >= cutoff;
    const worthOpening = !!candidate.agentId || changed || known || inWindow;
    return worthOpening ? candidate : undefined;
  }

  /** The candidate of a rollout, with the agent that has the thread open and its creation time, when known. */
  private newCandidate(acc: CodexHistoryAccount, threadId: string, path: string, size: number): Candidate {
    const candidate: Candidate = { account: acc.id, threadId, path, dir: acc.dir, size };
    // Outside the try: a failure of the office propagates (and goes to the HistorySet log); it does not swallow the conversation.
    const agentId = this.opts.openAgentOf(acc.id, threadId);
    if (agentId) candidate.agentId = agentId;
    const bornAt = uuidV7Time(threadId);
    if (bornAt !== undefined) candidate.bornAt = bornAt;
    return candidate;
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
    const stats = await fileStats(path);
    if (!stats) return NO_NAMES; // no index (TUI without /rename, exec): the first instruction counts
    const size = stats.size;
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
