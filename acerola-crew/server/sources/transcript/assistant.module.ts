// Assistant lines of a transcript: model, token usage, thinking, text and tool calls.
import { SPECIAL } from '../../../shared/activity/activity.module';
import type { LineParser } from './line-parser.module';
import { handleToolUse } from './tool-use.module';
import type { TranscriptState } from './state.type';
import { remember, str } from './values.util';

const MAX_FIRST_MSG_IDS = 48;
const THINKING_REUSE_MS = 30_000;

type Block = Record<string, unknown>;

function toNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function tokenTotals(usageData: unknown): { tin: number; tout: number } {
  const record = usageData as Record<string, unknown>;
  const tin = toNumber(record.input_tokens) + toNumber(record.cache_read_input_tokens) + toNumber(record.cache_creation_input_tokens);
  return { tin, tout: toNumber(record.output_tokens) };
}

function trackFirstMessage(state: TranscriptState, msgId: string): void {
  if (state.firstMsgIds && state.firstMsgIds.size < MAX_FIRST_MSG_IDS && !state.usageByMsg.has(msgId)) state.firstMsgIds.add(msgId);
}

function recordUsage(parser: LineParser, msgId: string, usageData: unknown): void {
  if (!usageData || typeof usageData !== 'object') return;
  const { tin, tout } = tokenTotals(usageData);
  const state = parser.state;
  if (state.skipUsage?.has(msgId)) return;
  trackFirstMessage(state, msgId);
  // Lines of the same message repeat the usage (sometimes partial): count only the increment.
  const prev = state.usageByMsg.get(msgId) ?? { tin: 0, tout: 0 };
  const dIn = Math.max(0, tin - prev.tin);
  const dOut = Math.max(0, tout - prev.tout);
  remember(state.usageByMsg, msgId, { tin: Math.max(tin, prev.tin), tout: Math.max(tout, prev.tout) }, 256);
  if (!dIn && !dOut) return;
  state.stats.tokensIn += dIn;
  state.stats.tokensOut += dOut;
  parser.changed();
}

/** Whether the line is the copy of the Agent call that created a fork (it is then swallowed). */
function swallowForkCopy(state: TranscriptState, message: Record<string, unknown>): boolean {
  if (state.fork !== 'expect-spawn') return false;
  // Copy of the call that created the fork (comes from the parent's transcript): it counts neither as activity,
  // tool, token usage nor subagent spawn of the fork itself.
  const spawn = Array.isArray(message.content)
    ? (message.content as Block[]).find((block) => block?.type === 'tool_use' && (block.name === 'Agent' || block.name === 'Task'))
    : undefined;
  const id = spawn ? str(spawn.id) : undefined;
  if (id) {
    state.fork = 'expect-result';
    state.inheritedSpawn = id;
    return true;
  }
  state.fork = undefined;
  return false;
}

function recordModel(parser: LineParser, message: Record<string, unknown>): void {
  const model = str(message.model);
  if (!model || model === '<synthetic>' || model === parser.state.model) return;
  parser.state.model = model;
  parser.changed();
}

interface BlockContext {
  parser: LineParser;
  block: Block;
  suffix: string;
  msgId: string;
}

function thinkingBlock({ parser, suffix, msgId }: BlockContext): void {
  // A single "Thinking…" per message.
  const cur = parser.state.current;
  if (cur?.kind === 'think' && (cur.msgId === msgId || parser.lineTime - cur.at < THINKING_REUSE_MS)) return;
  parser.push(SPECIAL.think(), { suffix, msgId });
}

function textBlock({ parser, block, suffix, msgId }: BlockContext): void {
  const text = str(block.text);
  if (text) parser.push(SPECIAL.respond(text), { suffix, msgId });
}

const BLOCK_HANDLERS = new Map<unknown, (context: BlockContext) => void>([
  ['thinking', thinkingBlock],
  ['redacted_thinking', thinkingBlock],
  ['text', textBlock],
  ['tool_use', ({ parser, block, suffix, msgId }) => handleToolUse(parser, { block, suffix, msgId })],
]);

/** Handles an assistant line: model, usage, stop reason and each content block. */
export function handleAssistant(parser: LineParser): void {
  const message = parser.j.message as Record<string, unknown> | undefined;
  if (!message || typeof message !== 'object') return;
  const state = parser.state;
  if (swallowForkCopy(state, message)) return;
  recordModel(parser, message);
  const msgId = str(message.id) ?? str(parser.j.requestId) ?? str(parser.j.uuid) ?? `x${++state.seq}`;
  recordUsage(parser, msgId, message.usage);
  state.lastStopReason = typeof message.stop_reason === 'string' ? message.stop_reason : null;
  state.ended = message.stop_reason === 'end_turn' && state.pendingTools.size === 0;

  const blocks = Array.isArray(message.content) ? (message.content as Block[]) : [];
  blocks.forEach((block, i) => {
    if (!block || typeof block !== 'object') return;
    BLOCK_HANDLERS.get(block.type)?.({ parser, block, suffix: `:${i}`, msgId });
  });
}
