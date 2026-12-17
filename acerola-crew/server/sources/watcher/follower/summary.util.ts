// Small readers of a subagent: its summary for the office, the state of its file and whether it belongs to an older process.
import { statSync } from 'node:fs';
import type { TranscriptSummary } from '../../../model/office.module';
import type { SessionTracker, SubTracker } from '../tracker.type';

/** The summary that goes to the office for a subagent. */
export function subSummaryOf(sub: SubTracker): TranscriptSummary {
  const state = sub.state;
  const summary: TranscriptSummary = { tasks: state.tasks, stats: { ...state.stats } };
  if (state.firstAt !== undefined) summary.firstAt = state.firstAt;
  if (state.model) summary.model = state.model;
  if (state.gitBranch) summary.gitBranch = state.gitBranch;
  if (state.permissionMode) summary.permissionMode = state.permissionMode;
  if (state.lastAt !== undefined) summary.lastAt = state.lastAt;
  return summary;
}

/** The size and modification time of a file, or undefined when it is gone. */
export function statOf(path: string): { size: number; mtimeMs: number } | undefined {
  try {
    const fileStat = statSync(path);
    return { size: fileStat.size, mtimeMs: fileStat.mtimeMs };
  } catch {
    return undefined;
  }
}

/**
 * Team member last written before the current process started (resumed session): it is already dead.
 * Without the process start in the registry there is no way to know; so, when reopening the session, what is already quiet
 * (`replayQuiet`) is treated as from a previous process, the behavior from before idle members.
 */
export function teammateFromOlderProcess(tracker: SessionTracker, lastWriteAt: number, replayQuiet: boolean): boolean {
  const processStartedAt = tracker.entry.startedAt;
  return processStartedAt !== undefined ? lastWriteAt < processStartedAt : replayQuiet;
}
