// Small helpers of the Claude Code watcher around transcripts: where they live, how a session starts out, what a line that fails
// does, and the title file.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tr } from '../../../shared/i18n.module';
import type { AgentStatus } from '../../../shared/types.type';
import { errMsg, log } from '../../log.module';
import { windowsPathToWsl } from '../../wsl.module';
import { isForeignWindowsEntry, type RegistryEntry } from '../registry.module';
import { ShellTracker } from '../shells.module';
import { FileTail } from '../tail.module';
import { createTranscriptState, parseLine, type LineResult, type ParseContext, type TranscriptState } from '../transcript.util';
import type { SessionTracker } from './tracker.type';

/** Upper bound of each set of finished tools, agents and runs (the oldest leave first). */
export const MAX_SET = 2_000;

/**
 * Session folder as this machine sees it: that of a Windows Claude Code session (`C:\...`) becomes the path
 * mounted in WSL. The transcript stays in the projects/ folder of the original cwd (encodeCwd).
 */
export function officeCwd(entry: RegistryEntry, platform: NodeJS.Platform): string {
  return isForeignWindowsEntry(entry, platform) ? windowsPathToWsl(entry.cwd) : entry.cwd;
}

/** cwd -> folder name in projects/ (every non-alphanumeric character becomes "-"). */
export function encodeCwd(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-');
}

/** No status in the registry (old versions): infers it from the transcript. */
export function statusFromTranscript(state: TranscriptState, now: number): AgentStatus {
  if (state.ended) return 'idle';
  return state.lastAt !== undefined && now - state.lastAt < 90_000 ? 'working' : 'idle';
}

/** Adds to a set that forgets its oldest value past MAX_SET. */
export function addBounded(set: Set<string>, value: string): void {
  set.add(value);
  if (set.size > MAX_SET) set.delete(set.values().next().value as string);
}

/** A line that fails does not discard the others already consumed by the tail. */
export function parseWatchedLine(state: TranscriptState, line: string, ctx: ParseContext): LineResult {
  try {
    return parseLine(state, line, ctx);
  } catch (err) {
    log.warnOnce(`line:${ctx.idPrefix}:${errMsg(err)}`, tr('Linha do transcript de {0} ignorada: {1}', [ctx.idPrefix, errMsg(err)]));
    return { activities: [], signals: [], changed: false, at: ctx.now };
  }
}

/** A fresh tracker for a session that just appeared in the registry. */
export function newSessionTracker(key: string, accountId: string, dir: string, entry: RegistryEntry): SessionTracker {
  return {
    key,
    accountId,
    dir,
    entry,
    sessionId: entry.sessionId,
    nextResolveAt: 0,
    state: createTranscriptState(),
    subs: new Map(),
    known: new Map(),
    spawns: new Map(),
    launched: new Map(),
    taskToTool: new Map(),
    runToTool: new Map(),
    finishedTools: new Set(),
    finishedAgents: new Set(),
    finishedRuns: new Set(),
    resumed: new Set(),
    journals: new Map(),
    shells: new ShellTracker(),
    workflowAgents: 0,
    lastSubScanAt: 0,
    scanned: false,
    watchers: [],
    watchingSubs: false,
  };
}

/** The transcript of the session: the expected path, or (long paths may be abbreviated by Claude Code) a search by sessionId. */
export function findTranscript(tracker: SessionTracker): string | undefined {
  const name = `${tracker.sessionId}.jsonl`;
  const projects = join(tracker.dir, 'projects');
  const expected = join(projects, encodeCwd(tracker.entry.cwd), name);
  if (existsSync(expected)) return expected;
  try {
    for (const projectDir of readdirSync(projects)) {
      const candidate = join(projects, projectDir, name);
      if (existsSync(candidate)) return candidate;
    }
  } catch {
    // projects/ does not exist yet
  }
  return undefined;
}

/** End of the transcript read to find out whether there is a tool without a result (without building activities). */
const PENDING_PROBE_BYTES = 256 * 1024;

/** Did the last transcript message call a tool that has not had a result yet? */
export function pendingToolAtEnd(path: string): boolean {
  try {
    const tail = new FileTail(path);
    tail.seekTail(PENDING_PROBE_BYTES);
    const state = createTranscriptState();
    for (let i = 0; i < 8; i++) {
      const chunk = tail.read();
      for (const line of chunk.lines) parseLine(state, line, { idPrefix: '', now: 0, activities: false });
      if (!chunk.more) break;
    }
    return state.pendingTools.size > 0 && !state.ended;
  } catch {
    return false;
  }
}

/** <session>/custom-title.json {"customTitle": "..."} (title given with /rename). */
export function readCustomTitleFile(sessionDir: string): string | undefined {
  try {
    const j = JSON.parse(readFileSync(join(sessionDir, 'custom-title.json'), 'utf8')) as { customTitle?: unknown };
    return typeof j.customTitle === 'string' && j.customTitle.trim() ? j.customTitle.trim() : undefined;
  } catch {
    return undefined;
  }
}
