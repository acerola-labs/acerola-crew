// User lines that open with a tag (`<command-name>`, `<bash-stdout>`...): one handler per tag, in a table.
import { tr } from '../../../shared/i18n.module';
import { forkDirective } from '../transcript.util';
import { TEXT_MAX } from './limits.data';
import type { EntrySink, LineContext } from './sink.module';
import { inner, marked, prepare, shortLines } from './text.util';

/** What to do with a user text that opens with a given tag. */
export type TagHandler = (sink: EntrySink, ctx: LineContext, text: string) => void;

const OUTPUT_TAGS = ['local-command-stdout', 'local-command-stderr', 'command-stdout', 'command-stderr'] as const;

const slashCommand: TagHandler = (sink, ctx, text) => {
  const msg = inner(text, 'command-message')?.trim();
  const name = inner(text, 'command-name')?.trim() || (msg ? `/${msg}` : undefined);
  if (!name) return;
  const cmd = name.startsWith('/') ? name : `/${name}`;
  sink.userEntry(ctx, `${cmd} ${inner(text, 'command-args')?.trim() ?? ''}`.trim());
};

const commandOutput: TagHandler = (sink, ctx, text) => {
  const out = OUTPUT_TAGS.map((outputTag) => inner(text, outputTag)?.trim())
    .filter(Boolean)
    .join('\n');
  // Becomes a regular reply (it shows in every filter, without "details"): that is how Claude Code shows it.
  const reply = marked(prepare(shortLines(out), TEXT_MAX));
  if (reply) sink.emit({ kind: 'assistant', id: `${ctx.uuid}:o`, at: ctx.at, text: reply });
};

const bashInput: TagHandler = (sink, ctx, text) => {
  // The user's bash mode ("! command"): the output comes on the next line.
  const cmd = inner(text, 'bash-input')?.trim();
  if (cmd) sink.userEntry(ctx, `! ${cmd}`);
};

const bashOutput: TagHandler = (sink, ctx, text) => {
  const out = [inner(text, 'bash-stdout'), inner(text, 'bash-stderr')]
    .map((x) => x?.trim())
    .filter(Boolean)
    .join('\n');
  sink.sys(ctx, tr('Saída do comando'), { detail: out || tr('(sem saída)') });
};

const scheduledTask: TagHandler = (sink, ctx, text) => {
  const body = text.replace(/^<scheduled-task\b[^>]*>/, '').replace(/<\/scheduled-task>\s*$/, '');
  if (body.trim()) sink.userEntry(ctx, body);
};

const forkBoilerplate: TagHandler = (sink, ctx, text) => {
  const directive = forkDirective(text);
  if (directive) sink.userEntry(ctx, directive);
};

const userMemory: TagHandler = (sink, ctx, text) => {
  const memory = inner(text, 'user-memory-input')?.trim();
  if (memory) sink.userEntry(ctx, `# ${memory}`);
};

const ignored: TagHandler = () => {};

/** Handler of each tag a user text can open with; a tag that is not here is an ordinary prompt. */
export const TAG_HANDLERS: Record<string, TagHandler> = {
  'command-name': slashCommand,
  'command-message': slashCommand,
  'command-args': slashCommand,
  'local-command-stdout': commandOutput,
  'local-command-stderr': commandOutput,
  'command-stdout': commandOutput,
  'command-stderr': commandOutput,
  'bash-input': bashInput,
  'bash-stdout': bashOutput,
  'bash-stderr': bashOutput,
  'scheduled-task': scheduledTask,
  'fork-boilerplate': forkBoilerplate,
  'user-memory-input': userMemory,
  'local-command-caveat': ignored,
  'user-prompt-submit-hook': ignored,
};
