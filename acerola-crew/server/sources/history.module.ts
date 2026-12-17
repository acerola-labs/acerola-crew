// Terminal history of Claude Code (the 'claude' HistoryProvider, see sources/source.ts): the recent sessions of each
// account (open or already closed), listed from the transcripts <config>/projects/<project>/<sessionId>.jsonl (in
// Docker, the projects/ folder of each account mounted read-only). From each file it reads only the start (project,
// first activity and the first prompt) and the end (title and last activity), never the whole file, and keeps the
// result while the mtime and size do not change. Subagents (<session>/subagents/) are left out.
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { open, readdir, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { truncate } from '../../shared/activity/activity.module';
import type { AgentInfo, RecentSession } from '../../shared/types.type';
import { errMsg, log } from '../log.module';
import type { HistoryProvider, HistoryResolveResult } from './source.module';
import { sessionDirOf } from './subagents.module';
import { createTerminalParser } from './terminal.module';
import { createTranscriptState, parseLine, titleOf } from './transcript.util';
import { readCustomTitleFile } from './watcher.module';
import { tr } from '../../shared/i18n.module';

/** Listing window: sessions whose transcript was modified in the last 7 days. */
export const HISTORY_DAYS = 7;
/** The same window in milliseconds (HISTORY_DAYS as ms). */
export const HISTORY_MAX_AGE_MS = HISTORY_DAYS * 24 * 3600_000;
/** Maximum number of sessions listed (the most recent ones). */
export const HISTORY_LIMIT = 150;
/** Start of the file that is read: project (cwd), first activity and the first prompt. */
export const HEAD_BYTES = 64 * 1024;
/** End of the file that is read: Claude Code rewrites the title and last prompt on every turn, so they sit near the end. */
export const TAIL_BYTES = 64 * 1024;
/** No title in the last 64 KB (e.g. a huge result at the end of the file): looks in a larger stretch, once. */
export const TAIL_RETRY_BYTES = 512 * 1024;
/** Files read at the same time (the listing is asynchronous: it does not block the office polling). */
const READ_CONCURRENCY = 8;
const TITLE_MAX = 90;

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Lines that give the session its title (the same compact format that transcript.ts looks for in the prefix). */
const TITLE_MARKERS = ['"type":"custom-title"', '"type":"agent-name"', '"type":"ai-title"', '"type":"last-prompt"'];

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

/** What the start and the end of the transcript say about the session. */
export interface SessionMeta {
  project?: string;
  title?: string;
  firstAt?: number;
  lastAt?: number;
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
      let names: string[];
      try {
        names = await readdir(join(projects, projectDir));
      } catch {
        continue;
      }
      for (const name of names) {
        if (!name.endsWith('.jsonl')) continue;
        const sessionId = name.slice(0, -'.jsonl'.length);
        if (!isSessionId(sessionId)) continue;
        const path = join(projects, projectDir, name);
        try {
          const stats = await stat(path);
          if (!stats.isFile() || now - stats.mtimeMs > this.maxAgeMs) continue;
          out.push({ account: acc.id, sessionId, projectDir, path, mtimeMs: stats.mtimeMs, size: stats.size });
        } catch {
          // deleted in the middle of the listing
        }
      }
    }
    return out;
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

/** Reads the start and the end of the transcript (of `size` bytes) and extracts the project, title and times. */
export async function readSessionMeta(path: string, size: number): Promise<SessionMeta> {
  const handle = await open(path, 'r');
  try {
    const read = async (start: number, length: number): Promise<string> => {
      const buf = Buffer.alloc(Math.max(0, length));
      const { bytesRead } = await handle.read(buf, 0, buf.length, start);
      return buf.toString('utf8', 0, bytesRead);
    };
    let head: string[];
    let tail: string[];
    if (size <= HEAD_BYTES + TAIL_BYTES) {
      head = tail = splitLines(await read(0, size), false, false);
    } else {
      // The last line of the start and the first line of the end come out cut: they are dropped.
      head = splitLines(await read(0, HEAD_BYTES), false, true);
      tail = splitLines(await read(size - TAIL_BYTES, TAIL_BYTES), true, false);
    }
    const state = createTranscriptState();
    const ctx = { idPrefix: '', now: 0, activities: false };
    for (const line of head) parseLine(state, line, ctx);
    if (tail !== head) for (const line of tail) parseLine(state, line, ctx);
    const meta: SessionMeta = {};
    if (state.firstAt !== undefined) meta.firstAt = state.firstAt;
    if (state.lastAt !== undefined) meta.lastAt = state.lastAt;
    const project = projectOf(head);
    if (project) meta.project = project;

    // As in the watcher: the transcript's /rename counts for more; the session's custom-title.json covers what the end did not bring.
    state.customTitle ??= readCustomTitleFile(sessionDirOf(path));
    // The end did not bring any title line (e.g. a huge result last): looks a little earlier.
    if (size > HEAD_BYTES + TAIL_BYTES && !tail.some(isTitleLine) && !(state.customTitle ?? state.agentName ?? state.aiTitle)) {
      const len = Math.min(TAIL_RETRY_BYTES, size - HEAD_BYTES);
      for (const line of splitLines(await read(size - len, len), true, false)) if (isTitleLine(line)) parseLine(state, line, ctx);
    }
    const title = titleOf(state) ?? firstPrompt(head);
    if (title) meta.title = title;
    return meta;
  } finally {
    await handle.close();
  }
}

function isTitleLine(line: string): boolean {
  return TITLE_MARKERS.some((marker) => line.includes(marker));
}

function splitLines(text: string, dropFirst: boolean, dropLast: boolean): string[] {
  const lines = text.split('\n');
  if (dropFirst) lines.shift();
  if (dropLast) lines.pop();
  return lines.map((entry) => entry.replace(/\r$/, '')).filter((entry) => entry.trim());
}

/** The `cwd` of the first line that has it (the conversation lines carry the project directory). */
function projectOf(lines: readonly string[]): string | undefined {
  for (const line of lines) {
    if (!line.includes('"cwd"')) continue;
    try {
      const cwd = (JSON.parse(line) as { cwd?: unknown }).cwd;
      if (typeof cwd === 'string' && cwd.trim()) return cwd.trim();
    } catch {
      // invalid line: tries the next one
    }
  }
  return undefined;
}

/** No title in the transcript: the first prompt (already cleaned and with secrets masked by the terminal parser). */
function firstPrompt(lines: readonly string[]): string | undefined {
  const parser = createTerminalParser();
  for (const line of lines) {
    let entries;
    try {
      entries = parser.push(line);
    } catch {
      continue;
    }
    const user = entries.find((entry) => entry.kind === 'user');
    if (user?.kind === 'user' && user.text.trim()) return truncate(user.text, TITLE_MAX);
  }
  return undefined;
}

/** Asynchronous map() with at most `limit` tasks at the same time (keeps the order). */
async function mapLimit<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await task(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
