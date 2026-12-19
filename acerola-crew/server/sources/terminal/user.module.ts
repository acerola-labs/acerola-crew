// 'user' lines of the transcript: prompts, tool results, slash commands, interruptions and the fork's instruction.
import { tr } from '../../../shared/i18n.module';
import { forkDirective } from '../transcript.util';
import { emitNotification } from './notification.module';
import { emitToolResult, resultText } from './result.module';
import type { EntrySink, ForkState, LineContext } from './sink.module';
import { TAG_HANDLERS } from './tags.module';
import { REMINDER } from './text.util';
import { pick, rec, str, type Rec } from './value.util';

const INTERRUPTED = /^\[Request interrupted by user/;

/** What the parser shares between lines: where entries go and the state of a fork transcript. */
export interface ParserState {
  sink: EntrySink;
  fork: ForkState;
}

/** What the blocks of one user message held. */
interface BlockScan {
  texts: string[];
  images: number;
  results: number;
  forkResult: boolean;
}

/** `[imagem]` markers for the pasted images (at most 10). */
function picturesMarker(images: number): string {
  return images ? Array.from({ length: Math.min(images, 10) }, () => tr('[imagem]')).join(' ') : '';
}

/** Handles the texts with a meaning of their own (notification, interruption, caveat, tag). True when it handled the text. */
function handleSpecialText(sink: EntrySink, ctx: LineContext, text: string): boolean {
  if (text.startsWith('<task-notification>')) {
    emitNotification(sink, ctx, text);
    return true;
  }
  if (INTERRUPTED.test(text)) {
    sink.sys(ctx, tr('Interrompido pelo usuário'), { level: 'warn' });
    return true;
  }
  if (text.startsWith('Caveat:')) return true;
  const handler = pick(TAG_HANDLERS, /^<([a-z][\w-]*)/.exec(text)?.[1]);
  handler?.(sink, ctx, text);
  return handler !== undefined;
}

/** A text typed by the user (or the output of a local command), with the number of pasted images. */
export function emitUserText(sink: EntrySink, ctx: LineContext, raw: string, images = 0): void {
  const text = (raw.includes('<system-reminder>') ? raw.replace(REMINDER, '') : raw).trim();
  const pics = picturesMarker(images);
  if (!text) {
    if (pics) sink.userEntry(ctx, pics);
    return;
  }
  if (handleSpecialText(sink, ctx, text)) return;
  // Pasted images already show up in the text as "[Image #1]"; without that marker, the marker goes at the end.
  sink.userEntry(ctx, pics && !/\[Image\b/.test(text) ? `${text}\n${pics}` : text);
}

/** The block is the result of the Agent call that the fork inherited from its parent. */
function isInheritedResult(fork: ForkState, block: Rec): boolean {
  return fork.phase === 'expect-result' && str(block.tool_use_id) === fork.inheritedSpawn;
}

/** Sorts the blocks of a user message into texts, images and results (emitting the results as it goes). */
function scanBlocks(state: ParserState, ctx: LineContext, content: unknown[]): BlockScan {
  const scan: BlockScan = { texts: [], images: 0, results: 0, forkResult: false };
  for (const raw of content) {
    const block = rec(raw);
    if (!block) continue;
    if (block.type === 'tool_result') {
      scan.results++;
      if (isInheritedResult(state.fork, block)) scan.forkResult = true;
      else emitToolResult(state.sink, ctx, block);
    } else if (block.type === 'text' && typeof block.text === 'string') scan.texts.push(block.text);
    else if (block.type === 'image') scan.images++;
  }
  return scan;
}

/** A user message made of blocks. */
function emitUserBlocks(state: ParserState, ctx: LineContext, content: unknown[]): void {
  const { texts, images, results, forkResult } = scanBlocks(state, ctx, content);
  if (forkResult) {
    // Result of the inherited call ("Fork started…"): the fork's instruction comes in the text. It is its prompt.
    state.fork.phase = undefined;
    const directive = forkDirective(texts.join('\n'));
    if (directive) state.sink.userEntry(ctx, directive);
    return;
  }
  // An image next to a tool_result belongs to the result; alone (or with text), it belongs to the prompt.
  if (texts.length || (images && !results)) emitUserText(state.sink, ctx, texts.join('\n'), results ? 0 : images);
}

/** Interprets a 'user' line. */
export function readUserLine(state: ParserState, ctx: LineContext): void {
  const j = ctx.j;
  if (j.isMeta === true) return;
  const content = rec(j.message)?.content;
  if (j.isCompactSummary === true) {
    const text = typeof content === 'string' ? content : resultText(content);
    state.sink.sys(ctx, tr('Resumo da conversa compactada'), { detail: text });
    return;
  }
  if (typeof content === 'string') return emitUserText(state.sink, ctx, content);
  if (Array.isArray(content)) emitUserBlocks(state, ctx, content);
}
