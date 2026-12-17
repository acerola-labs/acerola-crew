// The paginated conversation: each `item_completed` of the rollout (UserMessage, AgentMessage, Reasoning, CommandExecution,
// FileChange, McpToolCall...) is routed by its type to the handler that turns it into activities, signals and numbers.
import { describeTool, SPECIAL } from '../../../../../shared/activity/activity.module';
import { maskedCut, maskedText } from '../mask.module';
import { contentText } from '../state.module';
import { describeCodexTool, pathFromUri } from '../tools.util';
import { num, rec, str, type Rec } from '../util.util';
import { collabAgentToolCall, planItem, subAgentActivity } from './agents.module';
import { command, fileChange, mcp } from './calls.module';
import { handlerOf } from './dispatch.util';
import type { LineEmitter } from './emitter.module';
import { extension } from './extension.module';

/** A handler of one completed item: `id` is the item's id (also the call_id of a tool call). */
type ItemHandler = (emitter: LineEmitter, item: Rec, id: string | undefined) => void;

/** Wraps a handler so that seeing the item also marks the thread as paginated. */
function paginated(handler: ItemHandler): ItemHandler {
  return (emitter, item, id) => {
    emitter.sawPaginated();
    handler(emitter, item, id);
  };
}

/** Wraps a handler of a tool call: the call also counts as a tool call. */
function counted(handler: ItemHandler): ItemHandler {
  return paginated((emitter, item, id) => {
    emitter.countTool();
    handler(emitter, item, id);
  });
}

const userMessage: ItemHandler = (emitter, item, id) => {
  const { text, images } = contentText(item.content);
  emitter.prompt(text, images, id);
};

const agentMessage: ItemHandler = (emitter, item, id) => {
  const text = contentText(item.content).text.trim();
  if (text) emitter.push(SPECIAL.respond(maskedCut(text)), { key: id });
  emitter.progress();
};

const reasoning: ItemHandler = (emitter, _item, id) => {
  emitter.progress();
  emitter.think(id);
};

const commandExecution: ItemHandler = (emitter, item, id) =>
  command(emitter, {
    id,
    command: item.command,
    parsed: item.parsed_cmd,
    exitCode: num(item.exit_code),
    output: str(item.aggregated_output) ?? '',
    status: str(item.status),
  });

const fileChangeItem: ItemHandler = (emitter, item, id) => fileChange(emitter, id, item.changes, str(item.status));

const mcpToolCall: ItemHandler = (emitter, item, id) =>
  mcp(emitter, {
    id,
    server: item.server,
    tool: item.tool,
    args: item.arguments,
    result: rec(item.result),
    error: str(rec(item.error)?.message),
    status: str(item.status),
  });

const webSearch: ItemHandler = (emitter, item, id) => {
  emitter.done(id);
  emitter.push(describeTool('WebSearch', { query: maskedText(item.query) }), { key: id, tool: 'WebSearch', callId: id });
};

const imageView: ItemHandler = (emitter, item, id) => {
  const path = pathFromUri(item.path);
  emitter.done(id);
  emitter.push(describeTool('Read', { file_path: path ?? 'imagem.png' }), { key: id, tool: 'Read', callId: id });
};

const contextCompaction: ItemHandler = (emitter, _item, id) => emitter.push(SPECIAL.compact(), { key: id });

const dynamicToolCall: ItemHandler = (emitter, item, id) => {
  emitter.done(id);
  const name = str(item.tool) ?? 'ferramenta';
  const { desc, tool } = describeCodexTool(name, rec(item.arguments) ?? {}, str(item.namespace), emitter.from());
  emitter.push(desc, { key: id, tool, callId: id });
};

/** The handler of each item type; a type outside the table generates nothing. */
const ITEMS: Record<string, ItemHandler> = {
  UserMessage: paginated(userMessage),
  AgentMessage: paginated(agentMessage),
  Reasoning: paginated(reasoning),
  CommandExecution: counted(commandExecution),
  FileChange: counted(fileChangeItem),
  McpToolCall: counted(mcpToolCall),
  WebSearch: counted(webSearch),
  ImageView: paginated(imageView),
  ContextCompaction: paginated(contextCompaction),
  CollabAgentToolCall: paginated((emitter, item, id) => collabAgentToolCall(emitter, item, id)),
  // Multiagent v2 and extensions do not mark the format: in legacy the function_call already counted them.
  SubAgentActivity: (emitter, item, id) => subAgentActivity(emitter, item, id),
  Extension: (emitter, item, id) => extension(emitter, item, id),
  Plan: paginated((emitter, _item, id) => planItem(emitter, id)),
  DynamicToolCall: paginated(dynamicToolCall),
};

/** Handles the `item` of an item_completed event; a missing or unknown item generates nothing. */
export function parseItem(emitter: LineEmitter, item: Rec | undefined): void {
  if (!item) return;
  handlerOf(ITEMS, item.type)?.(emitter, item, str(item.id));
}
