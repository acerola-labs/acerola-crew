// 'attachment' lines of the transcript: only the commands queued while the agent was busy matter.
import { emitNotification } from './notification.module';
import type { EntrySink, LineContext } from './sink.module';
import { emitUserText } from './user.module';
import { rec, type Rec } from './value.util';

/** The text and the number of images of a queued prompt (a string or a list of blocks). */
function queuedPrompt(prompt: unknown): { text: string; images: number } {
  if (typeof prompt === 'string') return { text: prompt, images: 0 };
  if (!Array.isArray(prompt)) return { text: '', images: 0 };
  const texts: string[] = [];
  let images = 0;
  for (const raw of prompt) {
    const block = rec(raw);
    if (block?.type === 'text' && typeof block.text === 'string') texts.push(block.text);
    else if (block?.type === 'image') images++;
  }
  return { text: texts.join('\n'), images };
}

/** Only the queued commands matter; those from other agents (peer/coordinator) are meta. */
function isUserQueuedCommand(payload: Rec | undefined, line: Rec): payload is Rec {
  return !!payload && payload.type === 'queued_command' && payload.isMeta !== true && line.isMeta !== true;
}

/** Interprets an 'attachment' line. */
export function readAttachmentLine(sink: EntrySink, ctx: LineContext): void {
  const payload = rec(ctx.j.attachment);
  if (!isUserQueuedCommand(payload, ctx.j)) return;
  const { text, images } = queuedPrompt(payload.prompt);
  if (text.trimStart().startsWith('<task-notification>')) return emitNotification(sink, ctx, text.trim());
  if (payload.commandMode !== undefined && payload.commandMode !== 'prompt') return;
  emitUserText(sink, ctx, text, images);
}
