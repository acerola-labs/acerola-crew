// User lines of a transcript: prompts, interruptions, notifications and the tool results they carry.
import { describePrompt, maskSecrets, SPECIAL, truncate } from '../../../shared/activity/activity.module';
import { detectGitHubNotification } from '../github.util';
import { INTERRUPTED, LOCAL_COMMANDS, SYSTEM_TAG } from './patterns.data';
import type { LineParser } from './line-parser.module';
import type { TranscriptSignal } from './state.type';
import { forkDirective, parseTaskNotification } from './text.util';
import { handleToolResult } from './tool-result.module';
import { str } from './values.util';

type Block = Record<string, unknown>;

/** Records a `<task-notification>`: the signal, the optional activity and the outcome of a background CI run. */
export function handleNotification(parser: LineParser, text: string, withActivity: boolean): void {
  const parsed = parseTaskNotification(text);
  const sig: TranscriptSignal = { type: 'notification' };
  if (parsed.toolUseId) sig.toolUseId = parsed.toolUseId;
  if (parsed.taskId) sig.taskId = parsed.taskId;
  if (parsed.status) sig.status = parsed.status;
  if (parsed.summary) sig.summary = parsed.summary;
  parser.out.signals.push(sig);
  if (withActivity) parser.push(SPECIAL.backgroundResult(parsed.summary));
  // CI launched in the background: the outcome is the notification's exit code
  const githubCall = parsed.toolUseId ? parser.state.github.get(parsed.toolUseId) : undefined;
  if (githubCall?.background && parsed.toolUseId) {
    parser.state.github.delete(parsed.toolUseId);
    const event = detectGitHubNotification(githubCall, parsed.status, parsed.summary, parser.state.gitBranch);
    if (event) parser.out.signals.push({ type: 'github', event, toolUseId: parsed.toolUseId });
  }
}

function handleInterrupted(parser: LineParser): void {
  parser.state.ended = true;
  parser.state.pendingTools.clear();
  parser.out.signals.push({ type: 'turnEnd' });
  parser.push(SPECIAL.interrupted(), { suffix: ':int' });
}

/** The prompt a text stands for: slash commands become "/cmd args"; undefined = not a work instruction. */
function promptOf(text: string): string | undefined {
  if (!/^<command-(name|message|args)>/.test(text)) return text;
  const cmd = /<command-name>([\s\S]*?)<\/command-name>/.exec(text)?.[1]?.trim();
  const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim() ?? '';
  if (!cmd || LOCAL_COMMANDS.has(cmd)) return undefined;
  return `${cmd} ${args}`.trim();
}

function handleUserText(parser: LineParser, raw: string): void {
  const text = raw.trimStart();
  if (!text) return;
  if (text.startsWith('<task-notification>')) return handleNotification(parser, text, true);
  if (INTERRUPTED.test(text)) return handleInterrupted(parser);
  if (SYSTEM_TAG.test(text) || text.startsWith('Caveat:')) return;
  const prompt = promptOf(text);
  if (prompt === undefined) return;
  parser.state.ended = false;
  // New prompt: the previous end-of-turn question has already been answered (here or in Claude Code).
  if (parser.state.reply) {
    delete parser.state.reply;
    parser.changed();
  }
  parser.meta('lastPrompt', truncate(maskSecrets(prompt.slice(0, 1_000)), 200));
  parser.push(describePrompt(prompt));
}

/** Result of the inherited call of a fork ("Fork started…"): not the end of anything; its text carries the fork's prompt. */
function handleForkResult(parser: LineParser, texts: string[]): void {
  parser.state.fork = undefined;
  const directive = forkDirective(texts.join('\n'));
  if (directive) handleUserText(parser, directive);
}

/** The text blocks and the tool_result blocks of a user message, in order. */
function splitBlocks(content: Block[]): { texts: string[]; results: Block[] } {
  const texts: string[] = [];
  const results: Block[] = [];
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    if (block.type === 'tool_result') results.push(block);
    else if (block.type === 'text' && typeof block.text === 'string') texts.push(block.text);
  }
  return { texts, results };
}

/** Handles a user line: a plain prompt, or blocks of tool results and text. */
export function handleUser(parser: LineParser): void {
  if (parser.j.isMeta === true) return;
  const message = parser.j.message as Record<string, unknown> | undefined;
  const content = message?.content;
  if (typeof content === 'string') return handleUserText(parser, content);
  if (!Array.isArray(content)) return;
  const { texts, results } = splitBlocks(content as Block[]);
  const state = parser.state;
  if (state.fork === 'expect-result' && results.some((result) => str(result.tool_use_id) === state.inheritedSpawn)) {
    return handleForkResult(parser, texts);
  }
  const interrupted = texts.some((text) => INTERRUPTED.test(text.trimStart()));
  for (const result of results) handleToolResult(parser, result, interrupted);
  if (interrupted) handleInterrupted(parser);
  else if (!results.length && texts.length) handleUserText(parser, texts.join('\n'));
}
