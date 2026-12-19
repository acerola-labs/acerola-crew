// Terminal history of Claude Code (the 'claude' HistoryProvider, see sources/source.ts): the recent sessions of each
// account (open or already closed), listed from the transcripts <config>/projects/<project>/<sessionId>.jsonl (in
// Docker, the projects/ folder of each account mounted read-only). From each file it reads only the start (project,
// first activity and the first prompt) and the end (title and last activity), never the whole file, and keeps the
// result while the mtime and size do not change. Subagents (<session>/subagents/) are left out.
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { tr } from '../../shared/i18n.module';
import type { AgentInfo, RecentSession } from '../../shared/types.type';
import { errMsg, log } from '../log.module';
import { readSessionMeta, type SessionMeta } from './history/meta.module';
import { mapLimit } from './map-limit.util';
import type { HistoryProvider, HistoryResolveResult } from './source.module';
import { createTerminalParser } from './terminal.module';

export { HEAD_BYTES, readSessionMeta, TAIL_BYTES, TAIL_RETRY_BYTES, type SessionMeta } from './history/meta.module';

/** Listing window: sessions whose transcript was modified in the last 7 days. */
export const HISTORY_DAYS = 7;
/** The same window in milliseconds (HISTORY_DAYS as ms). */
export const HISTORY_MAX_AGE_MS = HISTORY_DAYS * 24 * 3600_000;
/** Maximum number of sessions listed (the most recent ones). */
export const HISTORY_LIMIT = 150;
/** Files read at the same time (the listing is asynchronous: it does not block the office polling). */
const READ_CONCURRENCY = 8;

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The id of a Claude Code session has a UUID format (it is also the transcript's name). */
export function isSessionId(value: string): boolean {
  return SESSION_ID.test(value);
}

/** An account whose transcripts the history reads. */
export interface HistoryAccount {
  id: string;
  /** Config dir read by this process (in Docker, the mounted path). */
  dir: string;
}

/** Settings for SessionHistory: the accounts, how to find the open agent of a session, and the listing limits. */
export interface HistoryOptions {
  accounts: () => readonly HistoryAccount[];
  /** Main agent of the session, if it is still open in the office. */
  openAgentOf: (account: string, sessionId: string) => string | undefined;
  now?: () => number;
  maxAgeMs?: number;
  limit?: number;
}

interface Candidate {
  account: string;
  sessionId: string;
  projectDir: string;
  path: string;
  mtimeMs: number;
  size: number;
}

/** Result of resolve(): the transcript path (with Claude Code's terminal parser) or the HTTP error. */
export type ResolveResult = HistoryResolveResult;

/** Main agent (still in the office and not ended) of the account's session `sessionId`. */
export function openMainAgent(agents: readonly AgentInfo[], account: string, sessionId: string): string | undefined {
  return agents.find(
    (agent) => agent.kind === 'main' && agent.account === account && agent.sessionId === sessionId && agent.status !== 'offline',
  )?.id;
}

/** The names in a folder; [] when it cannot be listed. */
async function namesIn(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
}

/** History provider for Claude Code: lists the recent sessions of each account and resolves their transcripts. */
export class SessionHistory implements HistoryProvider {
  readonly provider = 'claude' as const;
  /** Metadata per path, valid while the mtime and size stay the same. */
  private cache = new Map<string, { mtimeMs: number; size: number; meta: SessionMeta }>();
  private readonly now: () => number;
  private readonly maxAgeMs: number;
  private readonly limit: number;
  /** Files really read (without cache) since the start: only for the tests. */
  reads = 0;

  constructor(private readonly opts: HistoryOptions) {
    this.now = opts.now ?? Date.now;
    this.maxAgeMs = opts.maxAgeMs ?? HISTORY_MAX_AGE_MS;
    this.limit = opts.limit ?? HISTORY_LIMIT;
  }

  hasAccount(account: string): boolean {
    return this.opts.accounts().some((entry) => entry.id === account);
  }

  /** Recent sessions of all accounts, from the most recent activity to the oldest. */
  async list(): Promise<RecentSession[]> {
    const now = this.now();
    const all: Candidate[] = [];
    for (const acc of this.opts.accounts()) all.push(...(await this.candidates(acc, now)));
    all.sort((first, second) => second.mtimeMs - first.mtimeMs);
    const picked = all.slice(0, this.limit);
    const metas = await mapLimit(picked, READ_CONCURRENCY, (candidate) => this.metaOf(candidate));
    // Forgets the files that left the window (the cache does not grow without limit).
    const keep = new Set(picked.map((candidate) => candidate.path));
    for (const path of this.cache.keys()) if (!keep.has(path)) this.cache.delete(path);

    const out: RecentSession[] = [];
    picked.forEach((candidate, i) => {
      const meta = metas[i];
      const agentId = this.opts.openAgentOf(candidate.account, candidate.sessionId);
      // Without any line with a time (a session opened and closed with no conversation): nothing to show.
      if (!agentId && meta.firstAt === undefined && meta.lastAt === undefined) return;
      const session: RecentSession = {
        account: candidate.account,
        sessionId: candidate.sessionId,
        projectDir: candidate.projectDir,
        lastAt: meta.lastAt ?? candidate.mtimeMs,
        size: candidate.size,
        open: !!agentId,
      };
      if (meta.project) session.project = meta.project;
      if (meta.title) session.title = meta.title;
      if (meta.firstAt !== undefined) session.firstAt = meta.firstAt;
      if (agentId) session.agentId = agentId;
      out.push(session);
    });
    return out.sort((first, second) => second.lastAt - first.lastAt);
  }

  /**
   * Transcript of the account's session `sessionId`, validated: the account must be one of the known ones, the id must
   * have a UUID format and the file (with links resolved) must stay inside the account's projects/ folder.
   */
  resolve(account: string, sessionId: string): ResolveResult {
    if (!isSessionId(sessionId)) return { status: 400, error: tr('id de sessão inválido') };
    const acc = this.opts.accounts().find((entry) => entry.id === account);
    if (!acc) return { status: 404, error: tr('conta desconhecida') };
    const projects = join(acc.dir, 'projects');
    const notFound: ResolveResult = { status: 404, error: tr('sessão não encontrada') };
    let root: string;
    let dirs: string[];
    try {
      root = realpathSync(projects);
      dirs = readdirSync(projects);
    } catch {
      return notFound;
    }
    const name = `${sessionId}.jsonl`;
    for (const dirName of dirs) {
      const candidate = join(projects, dirName, name);
      if (!existsSync(candidate)) continue;
      try {
        const real = realpathSync(candidate);
        // A link inside projects/ that points outside does not count.
        if (!real.startsWith(root + sep) || !statSync(real).isFile()) continue;
        return { path: real, createParser: createTerminalParser };
      } catch {
        // vanished between the listing and the read
      }
    }
    return notFound;
  }

  /** Top-level transcripts (one per session) modified inside the window. */
  private async candidates(acc: HistoryAccount, now: number): Promise<Candidate[]> {
    const projects = join(acc.dir, 'projects');
    const out: Candidate[] = [];
    let dirs: string[];
    try {
      dirs = (await readdir(projects, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    } catch {
      return out; // account without projects/ (yet)
    }
    for (const projectDir of dirs) {
      for (const name of await namesIn(join(projects, projectDir))) {
        const candidate = await this.candidateOf(acc, projectDir, name, now);
        if (candidate) out.push(candidate);
      }
    }
    return out;
  }

  /** The transcript as a candidate when it is a session file modified inside the window. */
  private async candidateOf(acc: HistoryAccount, projectDir: string, name: string, now: number): Promise<Candidate | undefined> {
    if (!name.endsWith('.jsonl')) return undefined;
    const sessionId = name.slice(0, -'.jsonl'.length);
    if (!isSessionId(sessionId)) return undefined;
    const path = join(acc.dir, 'projects', projectDir, name);
    try {
      const stats = await stat(path);
      if (!stats.isFile() || now - stats.mtimeMs > this.maxAgeMs) return undefined;
      return { account: acc.id, sessionId, projectDir, path, mtimeMs: stats.mtimeMs, size: stats.size };
    } catch {
      return undefined; // deleted in the middle of the listing
    }
  }

  private async metaOf(candidate: Candidate): Promise<SessionMeta> {
    const hit = this.cache.get(candidate.path);
    if (hit && hit.mtimeMs === candidate.mtimeMs && hit.size === candidate.size) return hit.meta;
    let meta: SessionMeta;
    try {
      this.reads++;
      meta = await readSessionMeta(candidate.path, candidate.size);
    } catch (err) {
      log.warnOnce(`history:${errMsg(err)}`, tr('Histórico de sessões: transcript ilegível ({0}).', [errMsg(err)]));
      meta = {};
    }
    this.cache.set(candidate.path, { mtimeMs: candidate.mtimeMs, size: candidate.size, meta });
    return meta;
  }
}
