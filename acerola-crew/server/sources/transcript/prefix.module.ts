// The part of a transcript file before the window read at boot: scanned in the background and merged into the state.
import { createReadStream } from 'node:fs';
import type { Activity } from '../../../shared/types.type';
import { LineBuffer, warnOversizedLine } from '../tail.module';
import { parseLine } from './parse.module';
import type { ParseContext, ShellEvent, TranscriptSignal, TranscriptState } from './state.type';
import { createTranscriptState } from './state.util';
import { applyTaskOp } from './tasks.util';

// Lines that matter for titles/tasks/stats prior to the window read at boot.
const PREFIX_MARKERS = [
  '"type":"assistant"',
  '"type":"custom-title"',
  '"type":"agent-name"',
  '"type":"ai-title"',
  '"type":"last-prompt"',
  '"type":"cost-state"',
  '"type":"permission-mode"',
  // Start of a fork: the copy of the parent's Agent call right after it is not its own.
  '"type":"fork-context-ref"',
  // Background launches (to match the completion notification with the subagent/workflow).
  '"async_launched"',
  // Background shells: launch and completion (to know which are still running).
  '"backgroundTaskId"',
  '<task-notification>',
  // Compaction boundary: counts in the drawer number, even when reading without activities.
  '"subtype":"compact_boundary"',
];

/** Signals of interest to the shell tracker (including those at the start of the file, read in the background). */
const SHELL_SIGNALS = new Set<TranscriptSignal['type']>(['shellStart', 'shellResult', 'notification', 'stopped', 'turnEnd']);

function prefixRelevant(state: TranscriptState, line: string): boolean {
  if (PREFIX_MARKERS.some((marker) => line.includes(marker))) return true;
  if ((state.pendingTaskCreates.size || state.stopRequests.size) && line.includes('"tool_result"')) {
    for (const id of state.pendingTaskCreates.keys()) if (line.includes(id)) return true;
    for (const id of state.stopRequests.keys()) if (line.includes(id)) return true;
  }
  return false;
}

/** Result of reading a file prefix. */
interface PrefixScan {
  state: TranscriptState;
  signals: TranscriptSignal[];
  activities: Activity[];
  shellEvents: ShellEvent[];
}

/** Parses the lines of the prefix and keeps what the caller asked for. */
class PrefixCollector {
  readonly state = createTranscriptState();
  readonly signals: TranscriptSignal[] = [];
  readonly shellEvents: ShellEvent[] = [];
  activities: Activity[] = [];
  private readonly keep: number;
  private readonly ctx: ParseContext;

  constructor(skipUsage: ReadonlySet<string>, opts: { idPrefix?: string; keepActivities?: number }) {
    this.state.skipUsage = skipUsage;
    this.keep = Math.max(0, opts.keepActivities ?? 0);
    this.ctx = { idPrefix: opts.idPrefix ?? '', now: Date.now(), activities: this.keep > 0 };
  }

  take(line: string): void {
    if (!this.keep && !prefixRelevant(this.state, line)) return;
    const parsed = parseLine(this.state, line, this.ctx);
    for (const sig of parsed.signals) {
      if (sig.type === 'launched') this.signals.push(sig);
      if (SHELL_SIGNALS.has(sig.type)) this.shellEvents.push({ signal: sig, at: parsed.at });
    }
    if (this.keep && parsed.activities.length) {
      for (const entry of parsed.activities) this.activities.push(entry.activity);
      if (this.activities.length > this.keep * 2) this.activities = this.activities.slice(-this.keep);
    }
  }

  result(): PrefixScan {
    this.state.skipUsage = undefined;
    return { state: this.state, signals: this.signals, activities: this.activities.slice(-this.keep), shellEvents: this.shellEvents };
  }
}

/** Feeds every complete line of bytes [0, end) of a file to `onLine`; returns how many oversized lines were dropped. */
async function readLines(path: string, end: number, onLine: (line: string) => void): Promise<number> {
  const pending = new LineBuffer();
  let discarded = 0;
  const stream = createReadStream(path, { start: 0, end: end - 1, highWaterMark: 1024 * 1024 });
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    const fed = pending.push(chunk);
    discarded += fed.discarded;
    for (const buf of fed.lines) {
      const line = buf.toString('utf8');
      if (line) onLine(line);
    }
  }
  const rest = pending.flush();
  if (rest?.length) {
    const line = rest.toString('utf8');
    if (line) onLine(line);
  }
  return discarded;
}

/**
 * Streams (without blocking the event loop) bytes [0, end) of a transcript, only to
 * recover titles, tasks and stats prior to the window read at boot — and the
 * background launches ('launched'), which match future notifications with subagents,
 * and shell signals (`shellEvents`), to find background shells still open.
 * With `keepActivities`, it also returns the last N activities of that stretch (ids with `idPrefix`),
 * so the long timeline does not start only at the end of the file.
 */
export async function scanPrefix(
  path: string,
  end: number,
  skipUsage: ReadonlySet<string>,
  opts: { idPrefix?: string; keepActivities?: number } = {},
): Promise<PrefixScan> {
  const collector = new PrefixCollector(skipUsage, opts);
  if (end <= 0)
    return { state: collector.state, signals: collector.signals, activities: collector.activities, shellEvents: collector.shellEvents };
  const discarded = await readLines(path, end, (line) => collector.take(line));
  if (discarded) warnOversizedLine(path);
  return collector.result();
}

function mergeTitles(state: TranscriptState, prefix: TranscriptState): void {
  state.customTitle ??= prefix.customTitle;
  state.agentName ??= prefix.agentName;
  state.aiTitle ??= prefix.aiTitle;
  state.lastPrompt ??= prefix.lastPrompt;
}

function mergeMeta(state: TranscriptState, prefix: TranscriptState): void {
  mergeTitles(state, prefix);
  state.model ??= prefix.model;
  state.gitBranch ??= prefix.gitBranch;
  state.permissionMode ??= prefix.permissionMode;
  if (prefix.firstAt !== undefined && (state.firstAt === undefined || prefix.firstAt < state.firstAt)) state.firstAt = prefix.firstAt;
}

function mergeStats(state: TranscriptState, prefix: TranscriptState): void {
  state.stats.toolCalls += prefix.stats.toolCalls;
  state.stats.tokensIn += prefix.stats.tokensIn;
  state.stats.tokensOut += prefix.stats.tokensOut;
  state.stats.subagents += prefix.stats.subagents;
  if (prefix.stats.compactions) state.stats.compactions = (state.stats.compactions ?? 0) + prefix.stats.compactions;
}

function mergeCost(state: TranscriptState, prefix: TranscriptState): void {
  if (state.costSeen || !prefix.costSeen) return;
  state.costSeen = true;
  if (prefix.stats.costUSD !== undefined) state.stats.costUSD = prefix.stats.costUSD;
  if (prefix.stats.linesAdded !== undefined) state.stats.linesAdded = prefix.stats.linesAdded;
  if (prefix.stats.linesRemoved !== undefined) state.stats.linesRemoved = prefix.stats.linesRemoved;
}

/** Merges what came from the file prefix into the state built from the final window. */
export function mergePrefix(state: TranscriptState, prefix: TranscriptState): void {
  mergeMeta(state, prefix);
  if (!state.sawTaskReplace && state.taskOpsLog) state.tasks = state.taskOpsLog.reduce(applyTaskOp, prefix.tasks);
  state.taskOpsLog = null;
  mergeStats(state, prefix);
  mergeCost(state, prefix);
  state.firstMsgIds = null;
}
