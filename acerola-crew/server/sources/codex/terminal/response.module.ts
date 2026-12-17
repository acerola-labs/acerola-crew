// response_item lines: the tool calls (the entry is born at once) and their outputs (which complete the same entry).
import { parseArguments, userMessagingText } from '../rollout/rollout.util';
import { recordPatch } from './changes.module';
import type { Handler, ParserState } from './state.type';
import { lookup, rec, str, type Rec } from './values.util';
import { bashView, callName, callView, resultText } from './view.util';

/** Output of an exec_command that has not finished yet: the real result comes in the CommandExecution with the same id. */
const RUNNING = /^Process running with session ID\b/m;
/** Exit code in the output text (shell_command: "Exit code: N"; exec_command: "Process exited with code N"). */
const EXIT_CODE = /^(?:Exit code:|Process exited with code)\s*(-?\d+)/m;
/** Failure without an exit code: the command never started, or the patch does not match. */
const FAILED = /^(?:exec_command failed|apply_patch verification failed)/;
const CALLS_MAX = 512;
const OUTPUT_HEAD_CHARS = 500;

/** Remembers the name of a call (by its id) so that its output can become a result. */
function rememberCall(state: ParserState, id: string, name: string): void {
  state.calls.set(id, name);
  if (state.calls.size > CALLS_MAX) state.calls.delete(state.calls.keys().next().value as string);
}

/** The arguments of a call: a custom tool carries its raw input, a function call carries a JSON string. */
function callArguments(payload: Rec): Rec {
  return payload.type === 'custom_tool_call' ? { input: payload.input } : parseArguments(payload.arguments);
}

/** Code mode: `exec` is a JavaScript script; what it does shows up in the items inside it (ids exec-…). */
function isCodeModeExec(state: ParserState, payload: Rec, name: string): boolean {
  return payload.type === 'custom_tool_call' && name === 'exec' && state.mode !== 'legacy';
}

/** function_call / custom_tool_call: the entry is born right away; the output and the item_completed with the same id complete it. */
const recordCall: Handler = (state, { payload, at: timestamp, key }) => {
  const id = str(payload.call_id) ?? key;
  const name = callName(str(payload.name) ?? 'ferramenta', str(payload.namespace));
  if (isCodeModeExec(state, payload, name)) return;
  const args = callArguments(payload);
  // The message for you (user_messaging) is the reply, with the same id as the delivery: never a tool.
  const said = userMessagingText('', name, args);
  if (said) return state.writer.assistant(id, timestamp, said);
  rememberCall(state, id, name);
  if (name === 'apply_patch') return recordPatch(state, { id, at: timestamp }, str(args.input) ?? str(args.patch) ?? '');
  const view = callView(name, args, state.cwd);
  state.writer.tool(id, timestamp, view.tool, view);
};

const recordLocalShell: Handler = (state, { payload, at: timestamp, key }) => {
  const id = str(payload.call_id) ?? key;
  rememberCall(state, id, 'local_shell');
  state.writer.tool(id, timestamp, 'Bash', bashView(rec(payload.action)?.command, state.cwd));
};

/** The output of a known call becomes its result; the output of a command still running does not (its end brings it). */
const recordOutput: Handler = (state, { payload, at: timestamp }) => {
  const id = str(payload.call_id);
  const name = id ? state.calls.get(id) : undefined;
  if (!id || !name) return;
  const text = resultText(payload.output);
  const head = text.slice(0, OUTPUT_HEAD_CHARS);
  if (name === 'exec_command' && state.mode !== 'legacy' && RUNNING.test(head)) return;
  const exit = EXIT_CODE.exec(head)?.[1];
  state.writer.result(id, timestamp, text, exit !== undefined ? exit !== '0' : FAILED.test(head));
};

/** How each kind of response_item becomes entries. */
const RESPONSE_HANDLERS: Record<string, Handler> = {
  function_call: recordCall,
  custom_tool_call: recordCall,
  local_shell_call: recordLocalShell,
  function_call_output: recordOutput,
  custom_tool_call_output: recordOutput,
};

/** Handles a response_item line (tool calls and their outputs). */
export const recordResponseItem: Handler = (state, line) => {
  lookup(RESPONSE_HANDLERS, line.payload.type)?.(state, line);
};
