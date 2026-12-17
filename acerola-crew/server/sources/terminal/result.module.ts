// Tool results (the user line that answers a tool_use) and the text they carry.
import type { TerminalEntry } from '../../../shared/types.type';
import { tr } from '../../../shared/i18n.module';
import { RESULT_MAX, RESULT_MAX_LINES } from './limits.data';
import type { EntrySink, LineContext } from './sink.module';
import { inner, prepare } from './text.util';
import { pick, rec, str, type Rec } from './value.util';

type ResultEntry = Extract<TerminalEntry, { kind: 'result' }>;

const REJECTED = /doesn't want to proceed|tool use was rejected|user rejected/i;

/** Text of each kind of content block of a tool_result. */
const BLOCK_TEXT: Record<string, (block: Rec) => string | undefined> = {
  text: (block) => (typeof block.text === 'string' ? block.text : undefined),
  image: () => tr('[imagem]'),
  document: () => '[documento]',
  tool_reference: (block) => (typeof block.tool_name === 'string' ? block.tool_name : undefined),
};

/** Text of a tool_result: a string or blocks (text; image -> "[imagem]"; tool reference -> name). */
export function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const raw of content) {
    const block = rec(raw);
    const part = block ? pick(BLOCK_TEXT, block.type)?.(block) : undefined;
    if (part !== undefined) parts.push(part);
  }
  return parts.join('\n');
}

/** The text of an error result: the `<tool_use_error>` wrapper is removed and a rejection becomes a readable message. */
function normalizedResultText(block: Rec): string {
  const error = block.is_error === true;
  let raw = resultText(block.content);
  const wrapped = /^\s*<tool_use_error>/.test(raw) ? inner(raw, 'tool_use_error') : undefined;
  if (wrapped !== undefined) raw = wrapped;
  if (error && REJECTED.test(raw.slice(0, 300))) {
    const feedback = /the user said:\s*([\s\S]*)$/i.exec(raw)?.[1]?.trim();
    raw = feedback ? tr('Recusado pelo usuário: {0}', [feedback]) : tr('Recusado pelo usuário');
  }
  return raw;
}

/** Emits the 'result' entry of one tool_result block. */
export function emitToolResult(sink: EntrySink, ctx: LineContext, block: Rec): void {
  const id = str(block.tool_use_id);
  if (!id) return;
  const result = prepare(normalizedResultText(block), RESULT_MAX, RESULT_MAX_LINES);
  const entry: ResultEntry = { kind: 'result', id: `${id}:r`, at: ctx.at, toolUseId: id, text: result.text || tr('(sem saída)') };
  if (block.is_error === true) entry.error = true;
  if (result.truncated) entry.truncated = true;
  sink.emit(entry);
}
