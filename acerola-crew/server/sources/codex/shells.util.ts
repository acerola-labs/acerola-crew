// Background commands of Codex, read from the raw rollout lines (status 'shell'). The C7 has no shell signal, so this
// detector runs alongside it, line by line, and only says when a process starts running on its own and when it ends;
// the source's ShellTracker (the same one Claude uses) keeps the live processes.
//
// Unified exec: the exec_command whose output says "Process running with session ID N" (in the header, before
// "\nOutput:\n") left process N running after giving the turn back to the model; the write_stdin on session N whose
// output says "Process exited with code X" and the item_completed CommandExecution with `process_id: "N"` say it has
// ended. Code mode: the exec (custom tool with JS) whose output says "Script running with cell ID N" left cell N
// running; the wait {cell_id: N} whose output no longer says "Script running" says how it ended ("Script failed",
// "Script terminated" or the rest). An exec_command that ends in its own output ran in the foreground: it is not a shell.
//
// The process is identified by the call_id of its start (unique), never by the session or cell number, which repeats
// across threads and can come back after the process dies. Only the end of a process this scan saw start comes out:
// almost every command has a CommandExecution with `process_id`, including the foreground ones.
//
// Lines inherited from a fork (ordinal < subagent_history_start_ordinal) do not count: the process belongs to the parent.
import { describeShellJob } from '../../../shared/activity/activity.module';
import { tr } from '../../../shared/i18n.module';
import { commandText, contentText, maskedCut, parseArguments } from './rollout/rollout.util';

/** How a background process ended: normal exit, failure, or killed. */
export type CodexShellStatus = 'completed' | 'failed' | 'killed';

/** `callId` = the call_id of the call that left the process running; `taskId` = "proc:N" (session) or "cell:N" (cell). */
export type CodexShellEvent =
  | { type: 'start'; callId: string; taskId: string; label: string; command?: string }
  | { type: 'end'; callId: string; taskId: string; status: CodexShellStatus; summary?: string };

interface ShellCall {
  name: 'exec_command' | 'write_stdin' | 'wait' | 'exec';
  /** exec_command: the unwrapped command. */
  command?: string;
  /** write_stdin: the session; wait: the cell. */
  ref?: string;
}

/** Running state of the shell calls seen so far in a rollout. */
export interface CodexShellScan {
  /** Shell calls still without output, by call_id (at most CALLS_MAX; the oldest one leaves). */
  calls: Map<string, ShellCall>;
  /** Processes this scan saw start and has not yet seen end: "proc:N"/"cell:N" → call_id of the start. */
  open: Map<string, string>;
}

const CALLS_MAX = 256;
/** Only the lines that may matter go through JSON.parse. */
const PREFILTER = /"(?:function_call|custom_tool_call|function_call_output|custom_tool_call_output)"|"process_id"/;
const PROC_RUNNING = /^Process running with session ID (\d+)/m;
const PROC_EXITED = /^Process exited with code (-?\d+)/m;
const CELL_RUNNING = /^Script running with cell ID (\S+)/;

type Rec = Record<string, unknown>;

const rec = (value: unknown): Rec | undefined => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined);
const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const idOf = (value: unknown): string | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? String(value) : str(value)?.trim() || undefined;

/** Creates an empty scan, with no calls and no open processes. */
export function createShellScan(): CodexShellScan {
  return { calls: new Map(), open: new Map() };
}

/** Text of a tool's output: a string, a list of blocks ({type: 'input_text', text}) or an object with content/output/body. */
function outputText(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) return contentText(raw).text;
  const obj = rec(raw);
  return obj ? outputText(obj.content ?? obj.output ?? obj.body ?? '') : '';
}

/** The unified exec header (Chunk ID, Wall time, Process ...), without the process output. */
function header(text: string): string {
  const cut = text.indexOf('\nOutput:\n');
  return (cut >= 0 ? text.slice(0, cut) : text).slice(0, 2_000);
}

/** Capped map: the new (or renewed) entry goes to the end and the oldest one leaves. */
function capped<T>(map: Map<string, T>, key: string, value: T): void {
  map.delete(key);
  map.set(key, value);
  if (map.size > CALLS_MAX) map.delete(map.keys().next().value as string);
}

function remember(scan: CodexShellScan, callId: string, call: ShellCall): void {
  capped(scan.calls, callId, call);
}

/** A process that started running on its own: the call that left it running and the id and label it gets. */
interface StartedProcess {
  callId: string;
  taskId: string;
  label: string;
  command?: string;
}

/** A process that started running on its own. The same session again is another process (the previous one died without notice). */
function started(scan: CodexShellScan, { callId, taskId, label, command }: StartedProcess): CodexShellEvent[] {
  capped(scan.open, taskId, callId);
  const event: CodexShellEvent = { type: 'start', callId, taskId, label };
  if (command) event.command = command;
  return [event];
}

/** End of a process: only one this scan saw start. */
function ended(scan: CodexShellScan, taskId: string, status: CodexShellStatus, summary?: string): CodexShellEvent[] {
  const callId = scan.open.get(taskId);
  if (!callId) return [];
  scan.open.delete(taskId);
  const event: CodexShellEvent = { type: 'end', callId, taskId, status };
  if (summary) event.summary = summary;
  return [event];
}

/** Remembers a function call that may leave a process running (exec_command, write_stdin or wait). */
function onFunctionCall(scan: CodexShellScan, callId: string, name: string, payload: Rec): void {
  if (name !== 'exec_command' && name !== 'write_stdin' && name !== 'wait') return;
  const args = parseArguments(payload.arguments);
  if (name === 'exec_command') {
    // Masked BEFORE describeShellJob: its label cuts the search pattern at 24 characters before masking.
    const command = maskedCut(commandText(args.cmd));
    remember(scan, callId, command ? { name, command } : { name });
    return;
  }
  // write_stdin {session_id}; wait {cell_id} (the multi-agent v1 wait, with `ids`, is not from code mode)
  const ref = idOf(name === 'write_stdin' ? args.session_id : args.cell_id);
  if (ref) remember(scan, callId, { name, ref });
}

function onCall(scan: CodexShellScan, payload: Rec): void {
  const callId = str(payload.call_id);
  const name = str(payload.name);
  if (!callId || !name) return;
  if (payload.type === 'custom_tool_call') {
    if (name === 'exec') remember(scan, callId, { name: 'exec' });
    return;
  }
  onFunctionCall(scan, callId, name, payload);
}

/** What a call's output means, given the call, its call_id and the output text. */
type OutputReader = (scan: CodexShellScan, call: ShellCall, callId: string, text: string) => CodexShellEvent[];

/** How the output of each kind of call says that a process started or ended. */
const OUTPUT_READERS: Record<ShellCall['name'], OutputReader> = {
  exec_command(scan, call, callId, text) {
    const session = PROC_RUNNING.exec(header(text))?.[1];
    if (!session) return [];
    const job = describeShellJob('Bash', { command: call.command ?? '' });
    return started(scan, { callId, taskId: `proc:${session}`, label: job.label, command: job.command });
  },
  write_stdin(scan, call, _callId, text) {
    const code = PROC_EXITED.exec(header(text))?.[1];
    if (code === undefined) return [];
    return ended(scan, `proc:${call.ref}`, Number(code) === 0 ? 'completed' : 'failed', `exit code ${Number(code)}`);
  },
  exec(scan, _call, callId, text) {
    const cell = CELL_RUNNING.exec(text.trimStart())?.[1];
    return cell ? started(scan, { callId, taskId: `cell:${cell}`, label: tr('Rodando script') }) : [];
  },
  wait(scan, call, _callId, text) {
    const head = text.trimStart();
    if (CELL_RUNNING.test(head)) return [];
    const status: CodexShellStatus = head.startsWith('Script terminated')
      ? 'killed'
      : head.startsWith('Script failed')
        ? 'failed'
        : 'completed';
    return ended(scan, `cell:${call.ref}`, status);
  },
};

function onOutput(scan: CodexShellScan, payload: Rec): CodexShellEvent[] {
  const callId = str(payload.call_id);
  const call = callId ? scan.calls.get(callId) : undefined;
  if (!callId || !call) return [];
  scan.calls.delete(callId);
  return OUTPUT_READERS[call.name](scan, call, callId, outputText(payload.output));
}

/** item_completed CommandExecution with process_id: the process of session N has ended. */
function onItem(scan: CodexShellScan, payload: Rec): CodexShellEvent[] {
  const item = rec(payload.item);
  const session = idOf(item?.process_id);
  if (!item || item.type !== 'CommandExecution' || !session) return [];
  const exit = typeof item.exit_code === 'number' && Number.isFinite(item.exit_code) ? item.exit_code : undefined;
  const failed = item.status === 'failed' || (exit !== undefined && exit !== 0);
  return ended(scan, `proc:${session}`, failed ? 'failed' : 'completed', exit !== undefined ? `exit code ${exit}` : undefined);
}

/** Parses a raw rollout line into an object, or undefined when it is not JSON or not an object. */
function parseLine(raw: string): Rec | undefined {
  try {
    return rec(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

/** True when the line was inherited from the parent thread (its ordinal comes before the subagent history start). */
function isInherited(line: Rec, historyStart: number | undefined): boolean {
  const ordinal = typeof line.ordinal === 'number' ? line.ordinal : undefined;
  return historyStart !== undefined && ordinal !== undefined && ordinal < historyStart;
}

/** Shell events of the payload of a response_item line. */
function onResponseItem(scan: CodexShellScan, payload: Rec): CodexShellEvent[] {
  if (payload.type === 'function_call' || payload.type === 'custom_tool_call') {
    onCall(scan, payload);
    return [];
  }
  if (payload.type === 'function_call_output' || payload.type === 'custom_tool_call_output') return onOutput(scan, payload);
  return [];
}

/**
 * Shell events of a raw rollout line. `historyStart` is the thread's subagent_history_start_ordinal (the lines with a
 * smaller ordinal are inherited from the parent). An invalid or uninteresting line returns [].
 */
export function scanShellLine(scan: CodexShellScan, raw: string, opts: { historyStart?: number } = {}): CodexShellEvent[] {
  if (!PREFILTER.test(raw)) return [];
  const line = parseLine(raw);
  if (!line || isInherited(line, opts.historyStart)) return [];
  const payload = rec(line.payload);
  if (!payload) return [];
  if (line.type === 'event_msg') return payload.type === 'item_completed' ? onItem(scan, payload) : [];
  return line.type === 'response_item' ? onResponseItem(scan, payload) : [];
}
