// Tool calls of assistant lines: records the call and the state each tool changes (subagents, tasks, shells...).
import {
  APP_PLAN_TOOL,
  APP_WRAP_UP_TOOL,
  describeShellJob,
  describeTool,
  maskedCut,
  wrapUpReply,
} from '../../../shared/activity/activity.module';
import type { TaskStatus } from '../../../shared/types.type';
import { githubCallOf } from '../github.util';
import type { ShellStart } from '../shells.module';
import type { LineParser } from './line-parser.module';
import type { SpawnInfo } from './state.type';
import { position, positions, TASK_STATUSES, todosToTasks, type TaskOp } from './tasks.util';
import { approvesShutdown } from './text.util';
import { remember, str, truthy } from './values.util';

/** A tool call being handled: the line parser, the tool and its input. */
interface ToolCall {
  parser: LineParser;
  name: string;
  id: string;
  input: Record<string, unknown>;
}

/** Where a tool_use block sits in its message. */
export interface ToolUseBlock {
  block: Record<string, unknown>;
  suffix: string;
  msgId: string;
}

function spawnSignal({ parser, name, id, input }: ToolCall): void {
  if (name !== 'Workflow') parser.state.stats.subagents++;
  const spawn: SpawnInfo = { toolUseId: id, tool: name, background: truthy(input.run_in_background), at: parser.lineTime };
  const description = str(input.description);
  const subagentType = str(input.subagent_type);
  const agentName = str(input.name);
  if (description) spawn.description = description;
  if (subagentType) spawn.subagentType = subagentType;
  if (agentName) spawn.name = agentName;
  parser.out.signals.push({ type: 'spawn', spawn });
}

/**
 * Claude Code app's task list (APP_PLAN_TOOL): `items` is the whole list, `advance` completes the step in
 * progress and starts the next, and `done`/`start` touch steps by position. A call with none of these changes nothing.
 */
function planUpdate({ parser, input }: ToolCall): void {
  if (Array.isArray(input.items)) return parser.taskOp({ op: 'replace', tasks: todosToTasks(input.items) });
  if (truthy(input.advance)) return parser.taskOp({ op: 'advance' });
  const done = positions(input.done);
  const start = position(input.start);
  if (!done.length && start === undefined) return;
  parser.taskOp({ op: 'mark', ...(done.length ? { done } : {}), ...(start !== undefined ? { start } : {}) });
}

function wrapUp({ parser, id, input }: ToolCall): void {
  // The app's end-of-turn box: stores the question (with the buttons) to answer through the office.
  const reply = wrapUpReply(id, input, parser.lineTime);
  if (reply || parser.state.reply) {
    if (reply) parser.state.reply = reply;
    else delete parser.state.reply;
    parser.changed();
  }
  // The app closes the task list together with this box (so the agent does not send an update_plan at the end):
  // the step in progress ended with the turn. With `blocked` it stopped to wait for you, and the step continues.
  if (input.blocked !== true) parser.taskOp({ op: 'finish' });
}

function taskCreate({ parser, id, input }: ToolCall): void {
  const title = str(input.subject) ?? str(input.description);
  if (!title) return;
  const tid = `pending:${id}`;
  remember(parser.state.pendingTaskCreates, id, tid, 64);
  const activeForm = str(input.activeForm);
  parser.taskOp(
    activeForm
      ? { op: 'create', id: tid, title: maskedCut(title, 120), activeForm: maskedCut(activeForm, 120) }
      : { op: 'create', id: tid, title: maskedCut(title, 120) },
  );
}

function updateStatus(value: unknown): TaskStatus | 'deleted' | undefined {
  return typeof value === 'string' && (TASK_STATUSES.has(value) || value === 'deleted') ? (value as TaskStatus | 'deleted') : undefined;
}

function taskUpdate({ parser, input }: ToolCall): void {
  const tid = str(input.taskId) ?? (typeof input.taskId === 'number' ? String(input.taskId) : undefined);
  if (!tid) return;
  const status = updateStatus(input.status);
  const operation: TaskOp = { op: 'update', id: tid };
  if (status) operation.status = status;
  const title = str(input.subject);
  if (title) operation.title = maskedCut(title, 120);
  const activeForm = str(input.activeForm);
  if (activeForm) operation.activeForm = maskedCut(activeForm, 120);
  parser.taskOp(operation);
}

function stopRequest({ parser, id, input }: ToolCall): void {
  const tid = str(input.task_id) ?? str(input.taskId) ?? str(input.shell_id) ?? str(input.bash_id) ?? str(input.id);
  if (tid) remember(parser.state.stopRequests, id, tid, 64);
}

function shellStart({ parser, name, id, input }: ToolCall): void {
  const job = describeShellJob(name, input);
  const shell: ShellStart = {
    toolUseId: id,
    label: job.label,
    background: name === 'Monitor' || truthy(input.run_in_background),
    kind: job.kind,
    at: parser.lineTime,
  };
  if (job.command) shell.command = job.command;
  if (name === 'Monitor' && typeof input.timeout_ms === 'number' && Number.isFinite(input.timeout_ms)) shell.timeoutMs = input.timeout_ms;
  parser.out.signals.push({ type: 'shellStart', shell });
}

const TOOL_HANDLERS = new Map<string, (call: ToolCall) => void>([
  ['Agent', spawnSignal],
  ['Task', spawnSignal],
  ['Workflow', spawnSignal],
  [
    'SendMessage',
    ({ parser, input }) => {
      if (approvesShutdown(input.message)) parser.state.shutdown = true;
    },
  ],
  ['TodoWrite', ({ parser, input }) => parser.taskOp({ op: 'replace', tasks: todosToTasks(input.todos) })],
  [APP_PLAN_TOOL, planUpdate],
  [APP_WRAP_UP_TOOL, wrapUp],
  ['TaskCreate', taskCreate],
  ['TaskUpdate', taskUpdate],
  ['TaskStop', stopRequest],
  ['KillShell', stopRequest],
  ['KillBash', stopRequest],
  ['Bash', shellStart],
  ['Monitor', shellStart],
]);

/** Handles a tool_use block: counts the call, describes it and applies what that tool changes in the state. */
export function handleToolUse(parser: LineParser, { block, suffix, msgId }: ToolUseBlock): void {
  const state = parser.state;
  const name = str(block.name) ?? 'ferramenta';
  const id = str(block.id) ?? `${msgId}${suffix}`;
  const input = (block.input && typeof block.input === 'object' ? block.input : {}) as Record<string, unknown>;
  state.stats.toolCalls++;
  state.ended = false;
  remember(state.toolNames, id, name);
  remember(state.pendingTools, id, name, 128);
  parser.changed();
  parser.push(describeTool(name, input), { suffix, tool: name, toolUseId: id, msgId });
  const githubCall = githubCallOf(name, input);
  if (githubCall) remember(state.github, id, githubCall, 64);
  TOOL_HANDLERS.get(name)?.({ parser, name, id, input });
}
