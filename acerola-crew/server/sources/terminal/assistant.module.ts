// 'assistant' lines of the transcript: replies, thinking and tool calls. Each line carries ONE block of a message that is
// spread over several lines, so what a message already brought is remembered to drop repeated lines.
import type { TerminalEntry } from '../../../shared/types.type';
import { maskSecrets } from '../../../shared/activity/activity.module';
import { tr } from '../../../shared/i18n.module';
import { MSG_BLOCKS_MAX, TEXT_MAX, THINKING_MAX } from './limits.data';
import type { EntrySink, ForkState, LineContext } from './sink.module';
import { marked, prepare } from './text.util';
import { toolView } from './tool-view.util';
import { pick, rec, str, strOrEmpty, type Rec } from './value.util';

type ToolEntry = Extract<TerminalEntry, { kind: 'tool' }>;
type ThinkingEntry = Extract<TerminalEntry, { kind: 'thinking' }>;

const NO_RESPONSE = /^No response requested\.?$/;

/** A block of an assistant message, with what is needed to turn it into an entry. */
interface BlockScope {
  ctx: LineContext;
  block: Rec;
  /** Id of the entry (line uuid + position of the block). */
  id: string;
  /** Id of the message the block belongs to. */
  msgId: string;
  /** The message is a synthetic one (API error, "No response requested"). */
  synthetic: boolean;
  /** Position of the block in the line. */
  index: number;
}

/** The content blocks of a message (a plain string content is a single text block). */
function messageBlocks(message: Rec): unknown[] {
  if (Array.isArray(message.content)) return message.content;
  return typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : [];
}

/** The plain text of the blocks of an API error message. */
function blocksText(blocks: unknown[]): string {
  return blocks
    .map((block) => rec(block)?.text)
    .filter((part): part is string => typeof part === 'string')
    .join('\n');
}

/** Text of a thinking block, only when it is not redacted and not empty. */
function thinkingText(block: Rec, content: string): string | undefined {
  if (block.type !== 'thinking' || !content.trim()) return undefined;
  return marked(prepare(content, THINKING_MAX)) || undefined;
}

/** Turns the lines of an assistant message into entries. */
export class AssistantReader {
  /** Text/thinking blocks already seen per message (a repeated message does not duplicate entries). */
  private readonly msgBlocks = new Map<string, Set<string>>();
  private readonly readers: Record<string, (scope: BlockScope) => void> = {
    text: (scope) => this.textBlock(scope),
    thinking: (scope) => this.thinkingBlock(scope),
    redacted_thinking: (scope) => this.thinkingBlock(scope),
    tool_use: (scope) => this.toolBlock(scope),
    server_tool_use: (scope) => this.toolBlock(scope),
  };

  constructor(
    private readonly sink: EntrySink,
    private readonly fork: ForkState,
  ) {}

  /** Interprets an 'assistant' line. */
  read(ctx: LineContext): void {
    const message = rec(ctx.j.message);
    if (!message) return;
    const blocks = messageBlocks(message);
    if (this.isInheritedSpawn(blocks)) return;
    const synthetic = message.model === '<synthetic>';
    if (ctx.j.isApiErrorMessage === true || (synthetic && str(ctx.j.error))) {
      this.sink.sysContent({ ctx, content: blocksText(blocks) || tr('Erro da API'), level: 'error' });
      return;
    }
    const msgId = str(message.id) ?? ctx.uuid;
    blocks.forEach((raw, index) => {
      const block = rec(raw);
      const reader = block ? pick(this.readers, block.type) : undefined;
      if (block && reader) reader({ ctx, block, id: `${ctx.uuid}:${index}`, msgId, synthetic, index });
    });
  }

  /** The line is the parent's Agent call copied into a fork: remembers it and tells the caller to skip the line. */
  private isInheritedSpawn(blocks: unknown[]): boolean {
    if (this.fork.phase !== 'expect-spawn') return false;
    const spawn = blocks.map(rec).find((block) => block?.type === 'tool_use' && (block.name === 'Agent' || block.name === 'Task'));
    const id = str(spawn?.id);
    this.fork.phase = id ? 'expect-result' : undefined;
    if (!id) return false;
    this.fork.inheritedSpawn = id;
    return true;
  }

  /** The message has already brought this block (repeated or cumulative lines of the same message). */
  private repeated(msgId: string, key: string): boolean {
    let set = this.msgBlocks.get(msgId);
    if (!set) {
      this.msgBlocks.set(msgId, (set = new Set()));
      if (this.msgBlocks.size > MSG_BLOCKS_MAX) this.msgBlocks.delete(this.msgBlocks.keys().next().value as string);
    }
    if (set.has(key)) return true;
    set.add(key);
    return false;
  }

  private textBlock({ ctx, block, id, msgId, synthetic, index }: BlockScope): void {
    const content = strOrEmpty(block.text);
    if (!content.trim() || this.repeated(msgId, `t${content.length}:${content.slice(0, 64)}`)) return;
    if (synthetic) {
      if (!NO_RESPONSE.test(content.trim())) this.sink.sysContent({ ctx, content, level: 'info', suffix: `:${index}` });
      return;
    }
    const text = marked(prepare(content, TEXT_MAX));
    if (text) this.sink.emit({ kind: 'assistant', id, at: ctx.at, text });
  }

  private thinkingBlock({ ctx, block, id, msgId }: BlockScope): void {
    const content = strOrEmpty(block.thinking);
    const sig = typeof block.signature === 'string' ? block.signature : strOrEmpty(block.data);
    if (this.repeated(msgId, `k${content.length}:${content.slice(0, 64)}:${sig.length}:${sig.slice(-24)}`)) return;
    const entry: ThinkingEntry = { kind: 'thinking', id, at: ctx.at };
    const text = thinkingText(block, content);
    if (text) entry.text = text;
    this.sink.emit(entry);
  }

  private toolBlock({ ctx, block, id }: BlockScope): void {
    const name = str(block.name) ?? 'ferramenta';
    const view = toolView(name, rec(block.input) ?? {}, ctx.cwd);
    const entry: ToolEntry = { kind: 'tool', id: str(block.id) ?? id, at: ctx.at, tool: name, title: maskSecrets(view.title) };
    if (view.input) {
      entry.input = view.input;
      entry.inputKind = view.inputKind;
    }
    this.sink.emit(entry);
  }
}
