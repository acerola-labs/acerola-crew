// State of a Codex thread (CodexState), the types the parser returns (signals, result, context) and the text helpers of the
// parser, of the tool descriptions and of shells.ts: title, question summary, child task, real instruction, tool output and
// the 1st error line. Only the ones that cut (askSummary, titleText, firstLine) mask BEFORE the cut (see `maskedCut`);
// contentText, promptText and outputOf hand the raw text to whoever masks it later.
import type { GitHubEvent } from '../../../../shared/github.module';
import type { AccountUsage, Activity, AgentStats, TaskItem } from '../../../../shared/types.type';
import type { ParsedActivity } from '../../transcript.util';
import { maskedCut, plainText } from './mask.module';
import type { HistoryMode, RolloutMeta } from './meta.util';
import { num, rec, str, type Rec } from './util.util';

// ------------------------------------------------------------------ state

/** Running state of one Codex thread, updated line by line as its rollout is read. */
export interface CodexState {
  /** session_meta (read from the start of the file, apart from the window at the end). */
  meta?: RolloutMeta;
  /** Format: the session_meta's; without it, deduced (the first paginated item or legacy event decides). */
  mode?: HistoryMode;
  model?: string;
  gitBranch?: string;
  /** First instruction (the session title), already masked and cut. */
  title?: string;
  tasks: TaskItem[];
  stats: AgentStats;
  /** Open turn (task_started without task_complete/turn_aborted); undefined = no turn event seen. */
  turnOpen?: boolean;
  firstAt?: number;
  lastAt?: number;
  /** Tool calls still without a result (call_id → name). */
  pending: Map<string, string>;
  /** Open request_user_input (no output): call_id → summary of the questions (masked and cut). */
  asking: Map<string, string>;
  /** Children of the multi-agent: spawn id (call_id) → child title and whether it was already counted (each child counts once). */
  spawns: Map<string, { title: string; counted: boolean }>;
  /** Latest plan usage (rate_limits) and the plan. */
  usage?: AccountUsage;
  planType?: string;
  current?: { id: string; kind: Activity['kind']; at: number; callId?: string };
}

/** Creates an empty thread state, applying the session_meta when it is already known. */
export function createCodexState(meta?: RolloutMeta): CodexState {
  const state: CodexState = {
    tasks: [],
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    pending: new Map(),
    asking: new Map(),
    spawns: new Map(),
  };
  if (meta) applyMeta(state, meta);
  return state;
}

/** Applies the session_meta to the state (format, branch). */
export function applyMeta(state: CodexState, meta: RolloutMeta): void {
  state.meta = meta;
  state.mode = meta.historyMode;
  if (meta.gitBranch) state.gitBranch ??= meta.gitBranch;
}

/** Signals from a line for whoever follows the thread. */
export type CodexSignal =
  | { type: 'turnStart' }
  | { type: 'turnEnd'; aborted: boolean }
  /** Something finished within the turn (clears the wait for approval). */
  | { type: 'progress' }
  | { type: 'usage'; usage: AccountUsage; plan?: string }
  | { type: 'github'; event: GitHubEvent; key: string }
  | { type: 'meta'; meta: RolloutMeta }
  /** request_user_input open (no output): the agent is waiting for you to answer. */
  | { type: 'asking'; questions: string }
  /** The output of request_user_input arrived (or the turn ended). */
  | { type: 'answered' }
  /** spawn_agent: title of the child (the 1st text of the message), by the child's id when known. */
  | { type: 'spawn'; childThreadId?: string; title: string };

/** Result of parsing one rollout line: the activities, the signals and whether the state changed. */
export interface CodexLineResult {
  activities: ParsedActivity[];
  signals: CodexSignal[];
  /** Title, numbers, model or tasks changed. */
  changed: boolean;
  /** Epoch ms of the line (its `timestamp` or the `now` of the context). */
  at: number;
}

/** Context given to the parser for one line: id prefix, the current time and whether to build activities. */
export interface CodexParseContext {
  /** Prefix of the activity ids (the agent id). */
  idPrefix: string;
  now: number;
  /** false = only updates the state (does not build activities). */
  activities?: boolean;
}

const TITLE_MAX = 90;
/** Largest number of pending tool calls kept in the state. */
export const MAX_PENDING = 128;
const ASK_SUMMARY_MAX = 120;

/** Summary of a request_user_input's questions ("Which bank? · Can I delete dist?"), masked BEFORE the cut. */
export function askSummary(raw: unknown): string {
  const questions = Array.isArray(raw)
    ? raw.map((question) => str(rec(question)?.question)).filter((question): question is string => question !== undefined)
    : [];
  return maskedCut(questions.join(' · '), ASK_SUMMARY_MAX);
}

/** Title (of the session or of a subagent) from free text: masked BEFORE the cut. */
export function titleText(text: string): string {
  return maskedCut(text, TITLE_MAX);
}

/** 1st text of a content: the text itself or the 1st {text} block of the list (the agent_message brings an encrypted block along). */
export function firstText(content: unknown): string | undefined {
  if (typeof content === 'string') return str(content);
  if (!Array.isArray(content)) return undefined;
  for (const block of content) {
    const text = str(rec(block)?.text);
    if (text) return text;
  }
  return undefined;
}

/** Task name from the agent path ("/root/review_tests" → "review_tests"). */
export function agentTask(path: string | undefined): string | undefined {
  const last = path?.split('/').filter(Boolean).pop();
  return last && last !== 'root' ? last : undefined;
}

/**
 * Child's title from spawn_agent: the 1st text of the message (`message`; `prompt`/`task` in old formats), else the task_name.
 * The encrypted message (0.160.1) does not count.
 */
export function spawnTitle(input: Rec): string {
  const text = plainText(firstText(input.message)) ?? plainText(input.prompt) ?? plainText(input.task) ?? plainText(input.task_name);
  return text ? titleText(text) : '';
}

/** Multi-agent envelope in 0.160.1: "Message Type: NEW_TASK\nTask name: /root/…\nSender: …\nPayload:\n<content>". */
const ENVELOPE = /^Message Type:[^\n]*\n/;

/**
 * The task in a message addressed to a child. In the envelope, the content after "Payload:" (if it comes readable; in 0.160.1
 * it comes in a separate encrypted block), else the task name from "Task name"; never the header. Outside the envelope, the
 * text itself, if readable.
 */
export function messageTask(text: string): string | undefined {
  if (!ENVELOPE.test(text)) return plainText(text);
  const position = text.search(/^Payload:/m);
  const payload = position >= 0 ? plainText(text.slice(position + 'Payload:'.length).trim()) : undefined;
  return payload ?? agentTask(/^Task name:[ \t]*(\S+)/m.exec(text)?.[1]);
}
/** Text injected by Codex that is not your instruction. */
const INJECTED =
  /^<(environment_context|user_instructions|turn_aborted|subagent_notification|user_shell_command_output|collaboration_mode)\b/;

/** Text of UserMessage.content ([{type: 'text', text}, {type: 'image'...}]) or of a list of {text} blocks. */
export function contentText(content: unknown): { text: string; images: number } {
  if (typeof content === 'string') return { text: content, images: 0 };
  if (!Array.isArray(content)) return { text: '', images: 0 };
  const texts: string[] = [];
  let images = 0;
  for (const raw of content) {
    const block = rec(raw);
    if (!block) continue;
    const type = String(block.type ?? '').toLowerCase();
    if (typeof block.text === 'string') texts.push(block.text);
    else if (type === 'image' || type === 'local_image' || type === 'input_image') images++;
  }
  return { text: texts.join(''), images };
}

/** Real instruction (not injected context), cleaned; '' = nothing to show. */
export function promptText(raw: string): string {
  const text = raw.trim();
  if (!text || INJECTED.test(text)) return '';
  return text;
}

/** The output of a tool written as JSON {output, metadata: {exit_code}}, or undefined when the text is not that. */
function jsonOutput(raw: string): { text: string; exitCode?: number } | undefined {
  try {
    const parsed = rec(JSON.parse(raw));
    if (parsed && typeof parsed.output === 'string') return { text: parsed.output, exitCode: num(rec(parsed.metadata)?.exit_code) };
  } catch {
    // plain text
  }
  return undefined;
}

/** The output of a tool written as plain text, with the "Exit code: N" header when it has one. */
function textOutput(raw: string): { text: string; exitCode?: number } {
  const exit = /^Exit code:\s*(-?\d+)/m.exec(raw.slice(0, 500))?.[1];
  return { text: raw, exitCode: exit !== undefined ? Number(exit) : undefined };
}

/** Output of a tool (function_call_output): text, JSON {output, metadata: {exit_code}} or blocks. */
export function outputOf(raw: unknown): { text: string; exitCode?: number } {
  if (typeof raw === 'string') return jsonOutput(raw) ?? textOutput(raw);
  const record = rec(raw);
  if (record) return outputOf(record.content ?? record.output ?? record.body ?? '');
  if (Array.isArray(raw)) return { text: contentText(raw).text };
  return { text: '' };
}

/**
 * 1st non-empty line (error detail), masked BEFORE the cut (see `maskedCut`).
 */
export function firstLine(text: string, max = 140): string | undefined {
  const line = text.split('\n').find((row) => row.trim());
  return line ? maskedCut(line, max) : undefined;
}
