// Tool results that become activities: a shell command, a file change and an MCP call (the same code for the paginated
// completed item and for the legacy end event).
import { describeTool, SPECIAL } from '../../../../../shared/activity/activity.module';
import { tr } from '../../../../../shared/i18n.module';
import { detectGitHubResult, githubCallOf } from '../../../github.util';
import { maskedCut } from '../mask.module';
import { contentText, firstLine } from '../state.module';
import {
  commandText,
  fileChanges,
  mcpName,
  parsedCmdActivity,
  parseArguments,
  userMessagingText,
  type FileChangeEntry,
} from '../tools.util';
import { rec, type Rec } from '../util.util';
import type { LineEmitter } from './emitter.module';

/** A shell command that ended. */
export interface CommandResult {
  id?: string;
  command: unknown;
  parsed?: unknown;
  exitCode?: number;
  output: string;
  status?: string;
}

/** An MCP tool call that ended. */
export interface McpResult {
  id?: string;
  server: unknown;
  tool: unknown;
  args: unknown;
  result?: Rec;
  error?: string;
  status?: string;
}

/** Most files of one change that become an activity. */
const MAX_FILES = 8;

/** Whether the command failed: Codex said so, or the exit code is not zero. */
function commandFailed(cmd: CommandResult): boolean {
  return cmd.status === 'failed' || (cmd.exitCode !== undefined && cmd.exitCode !== 0);
}

/** The detail of a failed command: its first output line, else the exit code. */
function commandError(cmd: CommandResult): string | undefined {
  if (cmd.exitCode === undefined) return firstLine(cmd.output);
  return firstLine(cmd.output) ?? tr('Código de saída {0}', [cmd.exitCode]);
}

/** GitHub: the same detection as Claude Code, with the command, the output and the exit code. */
function commandGithub(emitter: LineEmitter, cmd: CommandResult, text: string, key: string): void {
  const githubCall = text ? githubCallOf('Bash', { command: text }) : undefined;
  if (!githubCall) return;
  const failed = commandFailed(cmd);
  const content = failed ? `Exit code ${cmd.exitCode ?? 1}\n${cmd.output}` : cmd.output;
  const event = detectGitHubResult(githubCall, { content, tur: {}, isError: failed, branch: emitter.state.gitBranch });
  if (event) emitter.out.signals.push({ type: 'github', event, key });
}

/**
 * Ended by Codex itself at the end of the turn (0.160.1: the code mode process writes the CommandExecution with code -1 after
 * task_complete, with or without output): it is neither an error nor what the agent is doing now; it is left out.
 */
function endedByCodex(emitter: LineEmitter, cmd: CommandResult): boolean {
  if (emitter.state.turnOpen !== false || cmd.exitCode !== -1) return false;
  if (cmd.id) emitter.state.pending.delete(cmd.id);
  return true;
}

/** A finished shell command: the Bash activity, then the refusal or the error, then the GitHub event. */
export function command(emitter: LineEmitter, cmd: CommandResult): void {
  if (endedByCodex(emitter, cmd)) return;
  const text = commandText(cmd.command);
  emitter.done(cmd.id);
  const key = cmd.id ?? emitter.autoKey();
  // The function_call (or the PreToolUse hook) with the same id already put the Bash heuristic in the office: the type coming
  // from parsed_cmd asks to replace it (without this the office keeps the first one).
  const parsed = parsedCmdActivity(cmd.parsed);
  const desc = parsed ?? describeTool('Bash', { command: maskedCut(text) });
  emitter.push(desc, { key, tool: 'Bash', callId: cmd.id, replace: parsed !== undefined });
  if (cmd.status === 'declined') {
    emitter.push(SPECIAL.rejected('Bash'), { key: `${key}:r` });
    return;
  }
  if (commandFailed(cmd)) emitter.push(SPECIAL.error('Bash', commandError(cmd)), { key: `${key}:e`, tool: 'Bash' });
  commandGithub(emitter, cmd, text, key);
}

/** One changed file as an Edit or Write activity (only the first one carries the call id). */
function pushChange(emitter: LineEmitter, change: FileChangeEntry, index: number, call: { key: string; id?: string }): void {
  const tool = change.kind === 'add' ? 'Write' : 'Edit';
  emitter.push(describeTool(tool, { file_path: change.movePath ?? change.path }), {
    key: index ? `${call.key}:${index}` : call.key,
    tool,
    callId: index ? undefined : call.id,
  });
}

/** A file change: one activity per file (up to MAX_FILES), then the refusal or the error. */
export function fileChange(emitter: LineEmitter, id: string | undefined, changes: unknown, status: string | undefined): void {
  emitter.done(id);
  const key = id ?? emitter.autoKey();
  const list = fileChanges(changes).slice(0, MAX_FILES);
  if (!list.length) emitter.push(describeTool('Edit', {}), { key, tool: 'Edit', callId: id });
  list.forEach((change, index) => pushChange(emitter, change, index, { key, id }));
  if (status === 'declined') emitter.push(SPECIAL.rejected('Edit'), { key: `${key}:r` });
  else if (status === 'failed') emitter.push(SPECIAL.error('Edit'), { key: `${key}:e`, tool: 'Edit' });
}

/** Whether the MCP call failed: an error message, Codex's status or the result flag. */
function mcpFailed(call: McpResult): boolean {
  return !!call.error || call.status === 'failed' || call.result?.isError === true || call.result?.is_error === true;
}

/** The GitHub event of an MCP call, when it is a GitHub tool. */
function mcpGithub(emitter: LineEmitter, call: McpResult, tool: { name: string; input: Rec; key: string; failed: boolean }): void {
  const githubCall = githubCallOf(tool.name, tool.input);
  if (!githubCall) return;
  const content = contentText(call.result?.content).text;
  const event = detectGitHubResult(githubCall, { content, tur: {}, isError: tool.failed, branch: emitter.state.gitBranch });
  if (event) emitter.out.signals.push({ type: 'github', event, key: tool.key });
}

/** A finished MCP call: its activity (or the reply, in code mode), the error and the GitHub event. */
export function mcp(emitter: LineEmitter, call: McpResult): void {
  emitter.done(call.id);
  const name = mcpName(call.server, call.tool);
  const input = rec(call.args) ?? parseArguments(call.args);
  const key = call.id ?? emitter.autoKey();
  // Code mode: the message for you is the reply (the same key as the delivery saved as response_item).
  const said = userMessagingText(call.server, call.tool, input);
  if (said) {
    emitter.push(SPECIAL.respond(maskedCut(said)), { key });
    return;
  }
  emitter.push(describeTool(name, input), { key, tool: name, callId: call.id });
  const failed = mcpFailed(call);
  if (failed) {
    const detail = firstLine(call.error ?? contentText(call.result?.content).text);
    emitter.push(SPECIAL.error(name, detail), { key: `${key}:e`, tool: name });
  }
  mcpGithub(emitter, call, { name, input, key, failed });
}
