// Tool results of user lines: errors, subagent lifecycle, task ids, stopped tasks, shell results and GitHub events.
import { SPECIAL } from '../../../shared/activity/activity.module';
import { detectGitHubResult } from '../github.util';
import { REJECTED } from './patterns.data';
import type { LineParser } from './line-parser.module';
import type { TranscriptSignal } from './state.type';
import { backgroundIdOf } from './text.util';
import { firstLine, remember, str, textOf } from './values.util';

type Block = Record<string, unknown>;

/** One tool_result being handled with the parts every step needs. */
interface ToolResult {
  parser: LineParser;
  block: Block;
  id: string;
  name: string | undefined;
  isError: boolean;
  /** `toolUseResult` of the line. */
  tur: Record<string, unknown>;
}

function recordError({ parser, block, id, name }: ToolResult): void {
  const content = textOf(block.content);
  if (REJECTED.test(content)) {
    parser.push(SPECIAL.rejected(name), { suffix: `:r:${id}` });
    return;
  }
  // Only becomes the current activity if it is the error of the tool in progress.
  const current = !parser.state.current || parser.state.current.toolUseId === id;
  parser.push(SPECIAL.error(name, firstLine(content)), { suffix: `:e:${id}`, tool: name, current });
}

function isSpawnResult({ name, tur }: ToolResult): boolean {
  return name === 'Agent' || name === 'Task' || name === 'Workflow' || typeof tur.agentId === 'string' || typeof tur.runId === 'string';
}

function isLaunch(tur: Record<string, unknown>): boolean {
  return tur.status === 'async_launched' || tur.status === 'teammate_spawned' || tur.isAsync === true;
}

function launchSignal(id: string, tur: Record<string, unknown>): TranscriptSignal {
  const sig: TranscriptSignal = { type: 'launched', toolUseId: id };
  const agentId = str(tur.agentId);
  const runId = str(tur.runId);
  if (agentId) sig.agentId = agentId;
  if (runId) sig.runId = runId;
  // A team member is stopped by name (TaskStop {task_id: "redator"}): the name stands in for the task id.
  const taskId = str(tur.taskId) ?? (tur.status === 'teammate_spawned' ? str(tur.name) : undefined);
  if (taskId) sig.taskId = taskId;
  return sig;
}

function finishSignal(id: string, tur: Record<string, unknown>, isError: boolean): TranscriptSignal {
  const sig: TranscriptSignal = { type: 'finished', toolUseId: id, error: isError };
  const agentId = str(tur.agentId);
  const runId = str(tur.runId);
  if (agentId) sig.agentId = agentId;
  if (runId) sig.runId = runId;
  return sig;
}

function recordSpawnResult(result: ToolResult): void {
  if (!isSpawnResult(result)) return;
  const { parser, id, tur, isError } = result;
  // Team member (`teammate_spawned`) lives beyond the turn: it is a launch, not a finish.
  parser.out.signals.push(isLaunch(tur) ? launchSignal(id, tur) : finishSignal(id, tur, isError));
}

function realTaskId(tur: Record<string, unknown>, block: Block): string | undefined {
  const task = tur.task && typeof tur.task === 'object' ? (tur.task as Record<string, unknown>) : undefined;
  const rawId = task?.id ?? tur.taskId ?? tur.id;
  return (typeof rawId === 'string' || typeof rawId === 'number' ? String(rawId) : undefined) ?? /#(\w+)/.exec(textOf(block.content))?.[1];
}

function renameProvisionalTask({ parser, block, id, tur }: ToolResult): void {
  const provisional = parser.state.pendingTaskCreates.get(id);
  if (provisional === undefined) return;
  parser.state.pendingTaskCreates.delete(id);
  const real = realTaskId(tur, block);
  if (real && real !== provisional) parser.taskOp({ op: 'rename', from: provisional, to: real });
}

function recordStopped({ parser, id, tur, isError }: ToolResult): void {
  const stopped = parser.state.stopRequests.get(id);
  if (stopped === undefined) return;
  parser.state.stopRequests.delete(id);
  // A team member may also come as teammate_id ("redator@session-x"): the name counts (what comes before the "@").
  const taskId = tur.task_type === 'in_process_teammate' ? stopped.replace(/@.*$/, '') : stopped;
  if (!isError) parser.out.signals.push({ type: 'stopped', taskId });
}

// Bash/Monitor: in the background the result carries the task id; in the foreground, it is the end of the command.
function recordShellResult({ parser, id, name, isError }: ToolResult, bgId: string | undefined): void {
  if (!(name === 'Bash' || name === 'Monitor' || (name === undefined && bgId))) return;
  const sig: TranscriptSignal = { type: 'shellResult', toolUseId: id, error: isError };
  if (bgId && !isError) sig.taskId = bgId;
  parser.out.signals.push(sig);
}

// GitHub events: in the background, the outcome arrives in the completion notification.
function recordGitHubResult({ parser, block, id, tur, isError }: ToolResult, bgId: string | undefined): void {
  const state = parser.state;
  const githubCall = state.github.get(id);
  if (!githubCall) return;
  state.github.delete(id);
  if (bgId && !isError) {
    remember(state.github, id, { ...githubCall, background: true }, 64);
    return;
  }
  const event = detectGitHubResult(githubCall, { content: block.content, tur, isError, branch: state.gitBranch });
  if (event) parser.out.signals.push({ type: 'github', event, toolUseId: id });
}

/** Handles one tool_result block: error activity, subagent signals, task bookkeeping, shell and GitHub outcomes. */
export function handleToolResult(parser: LineParser, block: Block, interrupted: boolean): void {
  const state = parser.state;
  const id = str(block.tool_use_id);
  if (!id) return;
  const name = state.toolNames.get(id);
  state.pendingTools.delete(id);
  const tur = (parser.j.toolUseResult && typeof parser.j.toolUseResult === 'object' ? parser.j.toolUseResult : {}) as Record<
    string,
    unknown
  >;
  const result: ToolResult = { parser, block, id, name, isError: block.is_error === true, tur };

  if (result.isError && !interrupted) recordError(result);
  recordSpawnResult(result);
  renameProvisionalTask(result);
  recordStopped(result);
  const bgId = backgroundIdOf(tur, block.content, name);
  recordShellResult(result, bgId);
  recordGitHubResult(result, bgId);
}
