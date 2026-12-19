// item_completed of the paginated format: the conversation (prompts, replies, reasoning) and the finished tool items.
import { tr } from '../../../../shared/i18n.module';
import { toolView } from '../../terminal.module';
import { contentText, isEncryptedText, mcpName, parseArguments, pathFromUri, userMessagingText } from '../rollout/rollout.util';
import { recordCommand, recordFileChange, type EntryRef } from './changes.module';
import type { LineInfo, ParserState } from './state.type';
import { lookup, num, rec, str, type Rec } from './values.util';
import { resultText, titled } from './view.util';

type ItemHandler = (state: ParserState, item: Rec, ref: EntryRef) => void;

/** Marks the thread as paginated (the first item of this format decides it) before running the handler. */
const paginated =
  (handler: ItemHandler): ItemHandler =>
  (state, item, ref) => {
    state.mode ??= 'paginated';
    handler(state, item, ref);
  };

/** The reasoning summary parts joined by blank lines. */
function reasoningSummary(item: Rec): string {
  if (!Array.isArray(item.summary_text)) return '';
  return item.summary_text.filter((part): part is string => typeof part === 'string').join('\n\n');
}

/** An MCP call: the message for the user is the reply; otherwise the tool entry and, when it has one, its result. */
function mcpCall(state: ParserState, item: Rec, { id, at: timestamp }: EntryRef): void {
  const { writer } = state;
  // Code mode: the message for you is the reply (same id as the delivery recorded as response_item).
  const said = userMessagingText(item.server, item.tool, item.arguments);
  if (said) return writer.assistant(id, timestamp, said);
  const name = mcpName(item.server, item.tool);
  writer.tool(id, timestamp, name, toolView(name, rec(item.arguments) ?? parseArguments(item.arguments), state.cwd));
  const error = str(rec(item.error)?.message);
  if (error || item.result !== undefined)
    writer.result(id, timestamp, error ?? resultText(item.result), !!error || item.status === 'failed');
}

/** A call to another agent (spawn, send...): the encrypted prompt (0.160.1) never shows, only a notice in the title. */
function collabCall(state: ParserState, item: Rec, { id, at: timestamp }: EntryRef): void {
  const tool = str(item.tool) ?? 'spawn_agent';
  // Encrypted prompt (0.160.1): the title carries the notice, without the doubled parentheses of toolView; the encrypted text never shows.
  if (isEncryptedText(str(item.prompt) ?? ''))
    return state.writer.tool(id, timestamp, tool, { title: titled(tool, tr('mensagem cifrada')) });
  state.writer.tool(id, timestamp, tool, toolView(tool, str(item.prompt) ? { prompt: item.prompt } : {}, state.cwd));
}

/** How each kind of item_completed becomes entries. */
const ITEM_HANDLERS: Record<string, ItemHandler> = {
  UserMessage: paginated((state, item, { id, at: timestamp }) => {
    const { text, images } = contentText(item.content);
    state.writer.user(id, timestamp, text, images);
  }),
  AgentMessage: paginated((state, item, { id, at: timestamp }) => state.writer.assistant(id, timestamp, contentText(item.content).text)),
  Reasoning: paginated((state, item, { id, at: timestamp }) => state.writer.thinking(id, timestamp, reasoningSummary(item))),
  CommandExecution: paginated((state, item, ref) =>
    recordCommand(state, ref, {
      cmd: item.command,
      output: str(item.aggregated_output) ?? '',
      exitCode: num(item.exit_code),
      status: str(item.status),
    }),
  ),
  FileChange: paginated((state, item, ref) => recordFileChange(state, ref, { raw: item.changes, status: str(item.status) })),
  McpToolCall: paginated(mcpCall),
  WebSearch: (state, item, { id, at: timestamp }) =>
    state.writer.tool(id, timestamp, 'WebSearch', toolView('WebSearch', { query: str(item.query) ?? '' }, state.cwd)),
  ImageView: (state, item, { id, at: timestamp }) =>
    state.writer.tool(id, timestamp, 'view_image', toolView('Read', { file_path: pathFromUri(item.path) ?? '' }, state.cwd)),
  ContextCompaction: (state, _item, { id, at: timestamp }) => state.writer.sys(id, timestamp, tr('Conversa compactada')),
  CollabAgentToolCall: collabCall,
  Plan: (state, item, { id, at: timestamp }) => state.writer.assistant(id, timestamp, str(item.text) ?? ''),
};

/** item_completed. With the id of an already seen call, the tool falls into `seen` and the item only completes the result. */
export function recordItem(state: ParserState, line: LineInfo): void {
  const item = rec(line.payload.item);
  if (!item) return;
  const id = str(item.id) ?? line.key;
  lookup(ITEM_HANDLERS, item.type)?.(state, item, { id, at: line.at });
}
