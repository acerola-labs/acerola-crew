// What the Claude Code watcher does with what a transcript line says: the activities go to the office, and the signals update the
// shells, the spawned subagents and the bookkeeping of what finished.
import { SPECIAL } from '../../../shared/activity/activity.module';
import type { Office } from '../../model/office.module';
import { reportShellDone, type ShellFinish, type ShellTracker } from '../shells.module';
import type { LineResult, TranscriptSignal } from '../transcript.util';
import type { SessionTracker } from './tracker.type';
import { addBounded, MAX_SET } from './transcript.util';

/** Text of the "Received a background result" activity (delivery of a <task-notification>). */
const BACKGROUND_RESULT_TEXT = SPECIAL.backgroundResult().text;

/** Where a signal comes from and when: the agent that owns the line, the time of the line and whether it arrived live. */
export interface SignalOrigin {
  owner: string;
  timestamp: number;
  live: boolean;
}

/** The signal of a given type. */
type SignalOf<Type extends TranscriptSignal['type']> = Extract<TranscriptSignal, { type: Type }>;

/** What a shell signal does to the tracker; returns the end of a job, when there is one. */
type ShellHandler<Type extends TranscriptSignal['type']> = (
  shells: ShellTracker,
  sig: SignalOf<Type>,
  origin: Pick<SignalOrigin, 'owner' | 'timestamp'>,
) => ShellFinish | undefined;

/** The shell handlers, by signal type (the signals that do not touch the shells have none). */
const SHELL_HANDLERS: { [Type in TranscriptSignal['type']]?: ShellHandler<Type> } = {
  shellStart: (shells, sig, { owner }) => void shells.start(owner, sig.shell),
  shellResult: (shells, sig, { timestamp }) => void shells.result(sig.toolUseId, { taskId: sig.taskId, error: sig.error, at: timestamp }),
  turnEnd: (shells, _sig, { owner, timestamp }) => void shells.endForeground(owner, timestamp),
  notification: (shells, sig, { timestamp }) =>
    shells.notify({ toolUseId: sig.toolUseId, taskId: sig.taskId, status: sig.status, summary: sig.summary, at: timestamp }),
  stopped: (shells, sig, { timestamp }) => shells.stop(sig.taskId, timestamp),
};

/** Applies a signal to the shell tracker; returns the end of a job, when there is one. */
export function applyShellSignal(shells: ShellTracker, owner: string, sig: TranscriptSignal, timestamp: number): ShellFinish | undefined {
  const handler = SHELL_HANDLERS[sig.type] as ShellHandler<TranscriptSignal['type']> | undefined;
  return handler?.(shells, sig, { owner, timestamp });
}

/** Records that a tool finished, and the agent and run it launched. */
function finishTool(tracker: SessionTracker, toolUseId: string): void {
  addBounded(tracker.finishedTools, toolUseId);
  const launch = tracker.launched.get(toolUseId);
  if (launch?.agentId) addBounded(tracker.finishedAgents, launch.agentId);
  if (launch?.runId) addBounded(tracker.finishedRuns, launch.runId);
}

/** What a signal does to the session beyond the shells, and to the office. */
interface SignalContext {
  office: Office;
  tracker: SessionTracker;
  origin: SignalOrigin;
}

/** The handlers of the signals that change the bookkeeping or the office, by signal type. */
const SIGNAL_HANDLERS: { [Type in TranscriptSignal['type']]?: (context: SignalContext, sig: SignalOf<Type>) => void } = {
  spawn: ({ tracker, origin }, sig) => {
    tracker.spawns.set(sig.spawn.toolUseId, { ...sig.spawn, owner: origin.owner });
    if (tracker.spawns.size > MAX_SET) tracker.spawns.delete(tracker.spawns.keys().next().value as string);
  },
  launched: ({ tracker }, sig) => {
    tracker.launched.set(sig.toolUseId, { agentId: sig.agentId, runId: sig.runId });
    if (sig.taskId) tracker.taskToTool.set(sig.taskId, sig.toolUseId);
    if (sig.runId) tracker.runToTool.set(sig.runId, sig.toolUseId);
  },
  finished: ({ tracker }, sig) => {
    finishTool(tracker, sig.toolUseId);
    if (sig.agentId) addBounded(tracker.finishedAgents, sig.agentId);
    if (sig.runId) addBounded(tracker.finishedRuns, sig.runId);
  },
  notification: ({ tracker }, sig) => {
    const tool = sig.toolUseId ?? (sig.taskId ? tracker.taskToTool.get(sig.taskId) : undefined);
    if (tool) finishTool(tracker, tool);
  },
  stopped: ({ tracker }, sig) => {
    const tool = tracker.taskToTool.get(sig.taskId);
    if (tool) finishTool(tracker, tool);
  },
  // Only what arrives live animates the room; the initial load (boot, resumed session) goes to the history.
  github: ({ office, origin }, sig) =>
    office.githubEvent(origin.owner, sig.event, { key: sig.toolUseId, at: origin.timestamp, live: origin.live }),
};

/** Applies one signal: first to the shells, then to the bookkeeping and the office. */
export function applySignal(office: Office, tracker: SessionTracker, sig: TranscriptSignal, origin: SignalOrigin): void {
  const fin = applyShellSignal(tracker.shells, origin.owner, sig, origin.timestamp);
  if (fin) reportShellDone(office, tracker.key, fin, origin.live);
  const handler = SIGNAL_HANDLERS[sig.type] as ((context: SignalContext, sig: TranscriptSignal) => void) | undefined;
  handler?.({ office, tracker, origin }, sig);
}

/** Who a parsed line belongs to: the office and session it goes to, the agent that wrote it and whether it arrived live. */
export interface ResultTarget {
  office: Office;
  tracker: SessionTracker;
  agentId: string;
  live: boolean;
}

/** Applies the activities and signals of a line (from the main agent or a subagent). */
export function applyResult({ office, tracker, agentId, live }: ResultTarget, result: LineResult): void {
  // The queue has already reported the end of this shell ('ShellDone'): delivering the same notification to the agent goes only
  // to the history, without taking the 'ShellDone' out of the balloon (the world celebrates through the current activity).
  const note = result.signals.find((sig) => sig.type === 'notification');
  const reported = note?.type === 'notification' && tracker.shells.reportedRecently(note, result.at);
  for (const item of result.activities) {
    const current = item.current && !(reported && item.activity.text === BACKGROUND_RESULT_TEXT);
    office.addActivity(agentId, item.activity, current, { feed: live });
  }
  for (const sig of result.signals) applySignal(office, tracker, sig, { owner: agentId, timestamp: result.at, live });
}
