// Tool-call entries of the demo terminal: a tool call followed by its result, shell commands (with the background
// variant) and Codex apply_patch edits.
import type { Activity, TerminalEntry } from '../../types.type';
import { SHELL_WAIT_TOOL } from '../../activity/activity.module';
import { tr } from '../../i18n.module';
import { demoPatchText } from '../permission.module';
import { commandOutput } from './output.util';
import type { TerminalContext, ToolEntry } from './context.type';
import { numberBetween, shortHash } from './seed.util';

/** What a tool call entry needs. */
interface ToolCall {
  out: TerminalEntry[];
  activity: Activity;
  tool: string;
  title: string;
  result: string;
  input?: Pick<ToolEntry, 'input' | 'inputKind'>;
}

/** A tool call followed by its result. */
export function pushToolCall({ out, activity, tool, title, result, input }: ToolCall): void {
  const id = `${activity.id}:t`;
  const entry: ToolEntry = { kind: 'tool', id, at: activity.at, tool, title };
  if (input?.input) Object.assign(entry, input);
  out.push(entry, { kind: 'result', id: `${activity.id}:r`, at: activity.at, toolUseId: id, text: result });
}

/** A command launched in the background: in the same batch (same instant) comes the "Waiting for the shell" balloon. */
function isBackground(index: number, ctx: TerminalContext): boolean {
  const { at: startedAt } = ctx.history[index];
  for (let next = index + 1; next < ctx.history.length && ctx.history[next].at === startedAt; next++) {
    if (ctx.history[next].tool === SHELL_WAIT_TOOL) return true;
  }
  return false;
}

/** What a shell call entry needs. */
export interface ShellCall {
  out: TerminalEntry[];
  activity: Activity;
  index: number;
  command: string;
  seed: number;
  ctx: TerminalContext;
  /** The output to show; made up from the command when absent. */
  output?: string;
}

/** The result a background command shows right away, in the way of each agent kind. */
function backgroundResult(seed: number, ctx: TerminalContext): string {
  return ctx.codex
    ? tr('Comando rodando em segundo plano (sessão {0}).', [numberBetween(seed, 1000, 9999)])
    : tr('Comando rodando em segundo plano (id b{0}). Você recebe um aviso quando ele terminar.', [shortHash(seed)]);
}

/** A shell command call (Bash for Claude Code, Shell for Codex) with its output. */
export function pushShellCall({ out, activity, index, command, seed, ctx, output }: ShellCall): void {
  const result = isBackground(index, ctx) ? backgroundResult(seed, ctx) : (output ?? commandOutput(command, seed, ctx));
  const firstLine = command.split('\n')[0];
  const tool = ctx.codex ? 'Shell' : 'Bash';
  pushToolCall({
    out,
    activity,
    tool,
    title: `${tool}(${firstLine}${command.includes('\n') ? ' …' : ''})`,
    result,
    input: { input: command, inputKind: 'command' },
  });
}

/** What a Codex patch call entry needs. */
export interface PatchCall {
  out: TerminalEntry[];
  activity: Activity;
  file: string;
  lines: readonly string[];
  add: boolean;
}

/** Codex: an edit through apply_patch (the patch is what gets approved) and its answer. */
export function pushPatchCall({ out, activity, file, lines, add }: PatchCall): void {
  const result = `Success. Updated the following files:\n${add ? 'A' : 'M'} ${file}`;
  pushToolCall({
    out,
    activity,
    tool: 'apply_patch',
    title: `apply_patch(${file})`,
    result,
    input: { input: demoPatchText(file, lines, add), inputKind: 'diff' },
  });
}
