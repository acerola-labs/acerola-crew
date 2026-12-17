// `response_item` lines: the context sent to the model (injected messages: left out) and the tool calls and their outputs.
// In the paginated format only the calls still without a result count, as an activity in progress; in legacy the output of
// a shell call is also the result.
import { describeTool, SPECIAL } from '../../../../../shared/activity/activity.module';
import { maskedCut, maskedText } from '../mask.module';
import { firstLine, messageTask, outputOf, firstText, spawnTitle, titleText } from '../state.module';
import { commandText, deliveredMessage, describeCodexTool, parseArguments, planFromScript, planTasks } from '../tools.util';
import { rec, str, type Rec } from '../util.util';
import { rememberSpawn } from './agents.module';
import { handlerOf, setCapped, type PayloadHandler } from './dispatch.util';
import type { LineEmitter } from './emitter.module';
import { ask, answer } from './turn.module';

/** The tools whose output (in legacy) is the result of a shell command. */
const SHELL_TOOLS = /^(shell|shell_command|local_shell|exec_command|container\.exec)$/;
/** The recipient of a message addressed to a subagent: "/root/<task>". */
const CHILD_RECIPIENT = /^\/root\/./;

/** Only the reply delivered in the code mode (the other messages are the context sent to the model). */
const message: PayloadHandler = (emitter) => {
  const delivered = deliveredMessage(emitter.line);
  if (!delivered) return;
  emitter.push(SPECIAL.respond(maskedCut(delivered.text)), { key: delivered.id });
  emitter.progress();
};

/** The arguments of a call: `custom_tool_call` brings a free input, `function_call` brings JSON arguments. */
function callInput(payload: Rec): Rec {
  return payload.type === 'custom_tool_call' ? { input: payload.input, command: payload.input } : parseArguments(payload.arguments);
}

/** update_plan directly, or tools.update_plan({...}) in the code mode JS (only the literal is read; nothing is executed). */
function planArgsOf(name: string, input: Rec, payload: Rec): Rec | undefined {
  if (name === 'update_plan') return input;
  return name === 'exec' && typeof payload.input === 'string' ? planFromScript(payload.input) : undefined;
}

/** The plan of an update_plan call becomes the thread's tasks. */
function readPlan(emitter: LineEmitter, planArgs: Rec | undefined): void {
  const tasks = planArgs && planTasks(planArgs);
  if (!tasks) return;
  emitter.state.tasks = tasks;
  emitter.changed();
}

/** function_call / custom_tool_call: the call in progress, the plan it carries and the question or child it opens. */
const toolCall: PayloadHandler = (emitter, payload) => {
  const callId = str(payload.call_id) ?? str(payload.id);
  const name = str(payload.name) ?? 'ferramenta';
  const input = callInput(payload);
  if (callId) setCapped(emitter.state.pending, callId, name);
  if (emitter.state.mode === 'legacy') emitter.countTool();
  readPlan(emitter, planArgsOf(name, input, payload));
  // In-progress activity: the completed item (paginated) comes later with the same id and does not duplicate.
  const { desc, tool } = describeCodexTool(name, input, str(payload.namespace), emitter.from());
  emitter.push(desc, { key: callId, tool, callId });
  if (name === 'request_user_input') ask(emitter, callId ?? emitter.autoKey(), input.questions);
  if (name === 'spawn_agent' && callId) rememberSpawn(emitter, callId, spawnTitle(input));
};

/** local_shell_call: a Bash call in progress. */
const localShellCall: PayloadHandler = (emitter, payload) => {
  const callId = str(payload.call_id) ?? str(payload.id);
  if (callId) emitter.state.pending.set(callId, 'local_shell');
  if (emitter.state.mode === 'legacy') emitter.countTool();
  const text = maskedCut(commandText(rec(payload.action)?.command));
  emitter.push(describeTool('Bash', { command: text }), { key: callId, tool: 'Bash', callId });
};

/** Legacy: the result of a shell command (the completed item does not exist in that format). */
function shellResult(emitter: LineEmitter, callId: string, raw: unknown): void {
  const out = outputOf(raw);
  if (out.exitCode !== undefined && out.exitCode !== 0) {
    emitter.push(SPECIAL.error('Bash', firstLine(out.text)), {
      key: `${callId}:e`,
      tool: 'Bash',
      current: emitter.state.current?.callId === callId,
    });
  }
  emitter.progress();
}

/** function_call_output / custom_tool_call_output: the answer to an open question, or (legacy) the result of a shell call. */
const toolOutput: PayloadHandler = (emitter, payload) => {
  const callId = str(payload.call_id);
  const name = callId ? emitter.state.pending.get(callId) : undefined;
  if (callId) emitter.state.pending.delete(callId);
  // The reply to request_user_input (in both formats; the completed item does not exist for it).
  if (callId && answer(emitter, callId)) return;
  if (emitter.paginated()) return;
  if (!name || !SHELL_TOOLS.test(name)) return;
  shellResult(emitter, callId as string, payload.output);
};

/** web_search_call: a search in progress (legacy only). */
const webSearchCall: PayloadHandler = (emitter, payload) => {
  if (emitter.paginated()) return;
  emitter.push(describeTool('WebSearch', { query: maskedText(rec(payload.action)?.query) }), { tool: 'WebSearch' });
};

/**
 * Multiagent v2: the 1st message addressed to a subagent (recipient /root/<task>; it stays in its rollout) is the task the parent
 * sent and becomes the title (it is not a prompt). At the root (recipient /root) these are the children's results.
 */
const agentMessage: PayloadHandler = (emitter, payload) => {
  const recipient = str(payload.recipient);
  const text = firstText(payload.content);
  if (emitter.state.title !== undefined || !text || !recipient || !CHILD_RECIPIENT.test(recipient)) return;
  const task = messageTask(text);
  if (!task) return;
  emitter.state.title = titleText(task);
  emitter.changed();
};

/** The handler of each response_item type; a type outside the table generates nothing. */
const RESPONSES: Record<string, PayloadHandler> = {
  message,
  function_call: toolCall,
  custom_tool_call: toolCall,
  local_shell_call: localShellCall,
  function_call_output: toolOutput,
  custom_tool_call_output: toolOutput,
  web_search_call: webSearchCall,
  agent_message: agentMessage,
};

/** Handles the payload of a `response_item` line. */
export const parseResponseItem: PayloadHandler = (emitter, payload) => {
  handlerOf(RESPONSES, payload.type)?.(emitter, payload);
};
