// Legacy events (old threads): `event_msg` user_message/agent_message/agent_reasoning and the end events of commands, patches
// and MCP calls. Basics only; a paginated thread ignores all of them (its conversation comes from the completed items).
import { SPECIAL } from '../../../../../shared/activity/activity.module';
import { maskedCut } from '../mask.module';
import { num, rec, str } from '../util.util';
import { command, fileChange, mcp } from './calls.module';
import type { PayloadHandler } from './dispatch.util';

/** Wraps a handler so that it only runs in a thread that is not paginated. */
function legacyOnly(handler: PayloadHandler): PayloadHandler {
  return (emitter, payload) => {
    if (!emitter.paginated()) handler(emitter, payload);
  };
}

/** Wraps a handler of the conversation events: the first one also settles the thread as legacy. */
function settingLegacy(handler: PayloadHandler): PayloadHandler {
  return legacyOnly((emitter, payload) => {
    emitter.state.mode ??= 'legacy';
    handler(emitter, payload);
  });
}

const userMessage: PayloadHandler = (emitter, payload) => {
  const images = Array.isArray(payload.images) ? payload.images.length : 0;
  emitter.prompt(str(payload.message) ?? '', images);
};

const agentMessage: PayloadHandler = (emitter, payload) => {
  const text = str(payload.message);
  if (text) emitter.push(SPECIAL.respond(maskedCut(text)));
  emitter.progress();
};

const execCommandEnd: PayloadHandler = (emitter, payload) =>
  command(emitter, {
    id: str(payload.call_id),
    command: payload.command,
    parsed: payload.parsed_cmd,
    exitCode: num(payload.exit_code),
    output: str(payload.aggregated_output) ?? str(payload.formatted_output) ?? str(payload.stdout) ?? '',
    status: str(payload.status),
  });

const patchApplyEnd: PayloadHandler = (emitter, payload) =>
  fileChange(emitter, str(payload.call_id), payload.changes, payload.success === false ? 'failed' : str(payload.status));

const mcpToolCallEnd: PayloadHandler = (emitter, payload) => {
  const invocation = rec(payload.invocation) ?? {};
  mcp(emitter, {
    id: str(payload.call_id),
    server: invocation.server,
    tool: invocation.tool,
    args: invocation.arguments,
    result: rec(payload.result),
  });
};

/** The handler of each legacy event type. */
export const LEGACY_EVENTS: Record<string, PayloadHandler> = {
  user_message: settingLegacy(userMessage),
  agent_message: settingLegacy(agentMessage),
  agent_reasoning: legacyOnly((emitter) => emitter.think()),
  exec_command_end: legacyOnly(execCommandEnd),
  patch_apply_end: legacyOnly(patchApplyEnd),
  mcp_tool_call_end: legacyOnly(mcpToolCallEnd),
  context_compacted: legacyOnly((emitter) => emitter.push(SPECIAL.compact())),
};
