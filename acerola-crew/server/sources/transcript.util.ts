// Parsing of Claude Code JSONL transcripts (main session and subagents).
// Each line updates a TranscriptState (titles, tasks, stats...) and may produce
// activities (what the character is doing) and signals (subagent lifecycle).
// Unknown line types are ignored; an invalid line never breaks reading.
import { createReadStream } from 'node:fs';
import type { Activity, AgentStats, PendingReply, TaskItem, TaskStatus } from '../../shared/types.type';
import {
  APP_PLAN_TOOL,
  APP_WRAP_UP_TOOL,
  describePrompt,
  describeShellJob,
  describeTool,
  maskSecrets,
  maskedCut,
  SPECIAL,
  truncate,
  wrapUpReply,
  type ActivityDescription,
} from '../../shared/activity/activity.module';
import type { GitHubEvent } from '../../shared/github.module';
import { detectGitHubNotification, detectGitHubResult, githubCallOf, type GitHubCall } from './github.util';
import type { ShellStart } from './shells.module';
import { LineBuffer, warnOversizedLine } from './tail.module';

// ------------------------------------------------------------------ tasks

/** Operation that changes a transcript's task list. */
export type TaskOp =
  | { op: 'replace'; tasks: TaskItem[] }
  | { op: 'create'; id: string; title: string; activeForm?: string }
  | { op: 'update'; id: string; status?: TaskStatus | 'deleted'; title?: string; activeForm?: string }
  | { op: 'rename'; from: string; to: string }
  /** Completes the step in progress and starts the next pending one (the Claude Code app's `advance`). */
  | { op: 'advance' }
  /** Completes and starts steps by POSITION, from 1 (the Claude Code app's `done`/`start`). */
  | { op: 'mark'; done?: number[]; start?: number }
  /** Closes the step in progress (the turn is over and the app closes the list together with the end-of-turn box). */
  | { op: 'finish' };

const TASK_STATUSES = new Set<string>(['pending', 'in_progress', 'completed']);

/** Applies a task operation to a task list and returns the new list. */
export function applyTaskOp(tasks: TaskItem[], operation: TaskOp): TaskItem[] {
  switch (operation.op) {
    case 'replace':
      return operation.tasks.map((task) => ({ ...task }));
    case 'create': {
      const task: TaskItem = { id: operation.id, title: operation.title, status: 'pending' };
      if (operation.activeForm) task.activeForm = operation.activeForm;
      return [...tasks.filter((x) => x.id !== operation.id), task];
    }
    case 'update': {
      const status = operation.status;
      if (status === 'deleted') return tasks.filter((task) => task.id !== operation.id);
      if (!tasks.some((task) => task.id === operation.id)) return tasks;
      return tasks.map((task) => {
        if (task.id !== operation.id) return task;
        const next: TaskItem = { ...task };
        if (status) next.status = status;
        if (operation.title) next.title = operation.title;
        if (operation.activeForm) next.activeForm = operation.activeForm;
        return next;
      });
    }
    case 'rename':
      return tasks.map((task) => (task.id === operation.from ? { ...task, id: operation.to } : task));
    case 'advance': {
      const next = tasks.map((task) => ({ ...task }));
      for (const task of next) if (task.status === 'in_progress') task.status = 'completed';
      const pending = next.find((task) => task.status === 'pending');
      if (pending) pending.status = 'in_progress';
      return next;
    }
    case 'mark': {
      // Applies only what the call asked for: the one that starts came from `done` in the same call (the app keeps one in progress).
      const next = tasks.map((task) => ({ ...task }));
      for (const i of operation.done ?? []) {
        const task = next[i - 1];
        if (task) task.status = 'completed';
      }
      if (operation.start !== undefined) {
        const task = next[operation.start - 1];
        if (task) task.status = 'in_progress';
      }
      return next;
    }
    case 'finish':
      // Only what was in progress: a step that has not started yet stays pending.
      return tasks.map((task) => (task.status === 'in_progress' ? { ...task, status: 'completed' as TaskStatus } : task));
  }
}

function todosToTasks(raw: unknown): TaskItem[] {
  if (!Array.isArray(raw)) return [];
  const out: TaskItem[] = [];
  raw.forEach((item, i) => {
    if (!item || typeof item !== 'object') return;
    const entry = item as Record<string, unknown>;
    const title = str(entry.content) ?? str(entry.subject) ?? str(entry.title);
    if (!title) return;
    const status = typeof entry.status === 'string' && TASK_STATUSES.has(entry.status) ? (entry.status as TaskStatus) : 'pending';
    const task: TaskItem = { id: str(entry.id) ?? String(i + 1), title: maskedCut(title, 120), status };
    const activeForm = str(entry.activeForm);
    if (activeForm) task.activeForm = maskedCut(activeForm, 120);
    out.push(task);
  });
  return out;
}

/** Position of a step in the app's calls (from 1); anything else is ignored. */
function position(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_TASKS ? value : undefined;
}

function positions(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<number>();
  for (const value of raw.slice(0, MAX_TASKS)) {
    const parsed = position(value);
    if (parsed !== undefined) out.add(parsed);
  }
  return [...out];
}

const MAX_TASKS = 64;

// ------------------------------------------------------------------ state

/** Describes a subagent or workflow launch found in a transcript. */
export interface SpawnInfo {
  toolUseId: string;
  /** 'Agent' | 'Task' | 'Workflow'. */
  tool: string;
  description?: string;
  subagentType?: string;
  name?: string;
  background: boolean;
  at: number;
}

/**
 * Signals for the lifecycle of subagents (extracted from the transcript of whoever spawned them) and of the
 * shells the agent waits on (Bash/Monitor; see shells.ts).
 */
export type TranscriptSignal =
  | { type: 'spawn'; spawn: SpawnInfo }
  | { type: 'launched'; toolUseId: string; agentId?: string; runId?: string; taskId?: string }
  | { type: 'finished'; toolUseId: string; agentId?: string; runId?: string; error: boolean }
  | { type: 'notification'; toolUseId?: string; taskId?: string; status?: string; summary?: string }
  | { type: 'stopped'; taskId: string }
  /** Bash (foreground or background) or Monitor called. */
  | { type: 'shellStart'; shell: ShellStart }
  /** tool_result of a Bash/Monitor: `taskId` = id of the background task, when there is one. */
  | { type: 'shellResult'; toolUseId: string; taskId?: string; error: boolean }
  /** End of turn or interruption: no foreground command keeps running. */
  | { type: 'turnEnd' }
  /** GitHub event (PR, merge, push, CI, release) in a tool result; see github.ts. */
  | { type: 'github'; event: GitHubEvent; toolUseId: string };

/** Signals of interest to the shell tracker (including those at the start of the file, read in the background). */
const SHELL_SIGNALS = new Set<TranscriptSignal['type']>(['shellStart', 'shellResult', 'notification', 'stopped', 'turnEnd']);

/** An activity parsed from a transcript line, with flags telling how to record it. */
export interface ParsedActivity {
  activity: Activity;
  /** Becomes the agent's current activity (errors from old tools only go to the history). */
  current: boolean;
  /** Tool call that originated the activity, when there is one. */
  toolUseId?: string;
  /**
   * Replaces the activity with the same id already in the office (without this, the first one stays). Only Codex uses it: the
   * command in progress (function_call or hook) arrives first and the completed item describes it better (parsed_cmd).
   */
  replace?: boolean;
}

/** Mutable state accumulated while reading one transcript (titles, tasks, stats, pending tools). */
export interface TranscriptState {
  customTitle?: string;
  agentName?: string;
  aiTitle?: string;
  lastPrompt?: string;
  tasks: TaskItem[];
  /** TaskCreate waiting for the real id (tool_use id -> provisional id). */
  pendingTaskCreates: Map<string, string>;
  /** Task operations done since the start of the read window (until the file prefix is merged). */
  taskOpsLog: TaskOp[] | null;
  sawTaskReplace: boolean;
  /** End-of-turn question awaiting an answer (APP_WRAP_UP_TOOL); disappears on the next prompt. */
  reply?: PendingReply;
  stats: AgentStats;
  costSeen: boolean;
  model?: string;
  gitBranch?: string;
  permissionMode?: string;
  firstAt?: number;
  lastAt?: number;
  /** stop_reason of the last assistant line. */
  lastStopReason?: string | null;
  /** The turn ended (end of turn, end_turn or interruption) and nothing new started. */
  ended: boolean;
  /** Tools called that have not had a result yet. */
  pendingTools: Map<string, string>;
  /** Tool names by tool_use id (for errors and subagent results). */
  toolNames: Map<string, string>;
  /** TaskStop/KillShell: tool_use id -> id of the stopped task. */
  stopRequests: Map<string, string>;
  /** Calls that may become a GitHub event (gh/git push, GitHub MCP), until the result. */
  github: Map<string, GitHubCall>;
  /** Token usage already counted per message (a message's lines carry partial usage). */
  usageByMsg: Map<string, { tin: number; tout: number }>;
  /** Ids of the first messages of the read window (so they are not counted twice when merging the prefix). */
  firstMsgIds: Set<string> | null;
  /** Messages whose usage must not be counted (they belong to the window already read). */
  skipUsage?: ReadonlySet<string>;
  current?: { id: string; toolUseId?: string; kind: Activity['kind']; at: number; msgId?: string };
  seq: number;
  /**
   * Transcript of a fork (a subagent that inherits the parent's context). It starts with a
   * 'fork-context-ref' line and a COPY of the parent's Agent call followed by its result ("Fork started…")
   * together with the fork's instruction. 'expect-spawn' = the next assistant line is that copy.
   */
  fork?: 'expect-spawn' | 'expect-result';
  /** tool_use id of the inherited call (the same as in the fork's meta.json): it is not a tool of the fork. */
  inheritedSpawn?: string;
  /** Team member approved its own shutdown (SendMessage with shutdown_response, approve true): it has ended. */
  shutdown?: boolean;
}

/** Team protocol message that approves the shutdown (object or JSON in text): the member ends. */
function approvesShutdown(message: unknown): boolean {
  let payload = message;
  if (typeof payload === 'string') {
    if (!payload.includes('shutdown_response')) return false;
    try {
      payload = JSON.parse(payload) as unknown;
    } catch {
      return false;
    }
  }
  if (!payload || typeof payload !== 'object') return false;
  const record = payload as Record<string, unknown>;
  return record.type === 'shutdown_response' && record.approve === true;
}

/** Creates an empty transcript state, optionally tracking the prefix data needed for merging. */
export function createTranscriptState(opts: { trackPrefix?: boolean } = {}): TranscriptState {
  return {
    tasks: [],
    pendingTaskCreates: new Map(),
    taskOpsLog: opts.trackPrefix ? [] : null,
    sawTaskReplace: false,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    costSeen: false,
    ended: false,
    pendingTools: new Map(),
    toolNames: new Map(),
    stopRequests: new Map(),
    github: new Map(),
    usageByMsg: new Map(),
    firstMsgIds: opts.trackPrefix ? new Set() : null,
    seq: 0,
  };
}

/** Context passed when parsing a transcript line (id prefix, current time, activity switch). */
export interface ParseContext {
  /** Prefix of activity ids (the agent id), so they are unique in the office. */
  idPrefix: string;
  now: number;
  /** false = only updates the state (background prefix read). */
  activities?: boolean;
}

/** What parsing one transcript line produced: activities, signals and whether the state changed. */
export interface LineResult {
  activities: ParsedActivity[];
  signals: TranscriptSignal[];
  /** Title, tasks, stats or metadata changed. */
  changed: boolean;
  /** Epoch ms of the line (its `timestamp` or, without it, the context's `now`). */
  at: number;
}

// ------------------------------------------------------------------ utilities

const MAX_TRACKED = 512;
const FIRST_MSG_IDS = 48;

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function truthy(value: unknown): boolean {
  return value === true || (typeof value === 'string' && /^(true|1|yes)$/i.test(value.trim()));
}

function remember<K, V>(map: Map<K, V>, key: K, value: V, max = MAX_TRACKED): void {
  map.delete(key);
  map.set(key, value);
  if (map.size > max) map.delete(map.keys().next().value as K);
}

function toMs(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : time;
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((block) =>
        block && typeof block === 'object' && typeof (block as { text?: unknown }).text === 'string'
          ? (block as { text: string }).text
          : '',
      )
      .join('\n');
  }
  return '';
}

function firstLine(text: string, max = 140): string | undefined {
  const line = text.split('\n').find((candidate) => candidate.trim());
  return line ? maskedCut(line.replace(/<\/?[a-z_-]+>/gi, ''), max) : undefined;
}

/** Extracts the fields of a `<task-notification>` (result of a background task). */
export function parseTaskNotification(text: string): { taskId?: string; toolUseId?: string; status?: string; summary?: string } {
  const tag = (name: string) => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1]?.trim() || undefined;
  return { taskId: tag('task-id'), toolUseId: tag('tool-use-id'), status: tag('status'), summary: tag('summary') };
}

/**
 * Id of the background task in the tool_result of a Bash/Monitor: `toolUseResult.backgroundTaskId`
 * ("Command running in background with ID: bo0ov3q3l..." in the text) or equivalent fields.
 */
export function backgroundIdOf(tur: Record<string, unknown>, content: unknown, tool?: string): string | undefined {
  for (const k of ['backgroundTaskId', 'backgroundId', 'shellId', 'bash_id', 'monitorId']) {
    const value = str(tur[k]);
    if (value) return value.trim();
  }
  if (tool === 'Monitor') {
    const value = str(tur.taskId) ?? str(tur.task_id);
    if (value) return value.trim();
  }
  if (tool !== 'Bash' && tool !== 'Monitor') return undefined;
  // Only the start of the text, in Claude Code's own form ("Command running in background with ID: x"):
  // the output of a foreground command may contain anything (including this phrase).
  const head = textOf(content).trimStart().split('\n', 1)[0].slice(0, 300);
  const pattern =
    tool === 'Monitor'
      ? /^(?:Monitor|Started|Watching|Task)\b[^"]{0,80}?\b(?:task|monitor)?\s*id\b[':\s]*([A-Za-z0-9_-]{4,})/i
      : /^Command\b[^"]{0,60}?\bbackground\w*\b[^"]{0,60}?\bID:\s*([A-Za-z0-9_-]{4,})/i;
  return pattern.exec(head)?.[1];
}

const INTERRUPTED = /^\[Request interrupted by user/;
const REJECTED = /doesn't want to proceed|tool use was rejected|user rejected/i;
// "System" messages recorded as user (local commands, reminders, bash output...).
const SYSTEM_TAG =
  /^<(local-command-[\w-]+|command-stdout|command-stderr|system-reminder|bash-[\w-]+|user-memory-input|user-prompt-submit-hook|persisted-output)\b/;
// Slash commands that are not work instructions.
const LOCAL_COMMANDS = new Set([
  '/clear',
  '/compact',
  '/model',
  '/cost',
  '/usage',
  '/status',
  '/config',
  '/login',
  '/logout',
  '/exit',
  '/quit',
  '/resume',
  '/context',
  '/mcp',
  '/help',
  '/permissions',
  '/memory',
  '/doctor',
  '/theme',
  '/vim',
  '/terminal-setup',
  '/rename',
  '/agents',
  '/hooks',
  '/ide',
  '/statusline',
  '/output-style',
  '/add-dir',
  '/plugin',
  '/rewind',
  '/export',
  '/release-notes',
  '/upgrade',
]);

// ------------------------------------------------------------------ parser

class LineParser {
  readonly out: LineResult;
  private readonly withActivities: boolean;

  constructor(
    private readonly state: TranscriptState,
    private readonly ctx: ParseContext,
    private readonly j: Record<string, unknown>,
    private readonly lineTime: number,
  ) {
    this.withActivities = ctx.activities !== false;
    this.out = { activities: [], signals: [], changed: false, at: lineTime };
  }

  private nextId(suffix: string): string {
    const uuid = str(this.j.uuid);
    return `${this.ctx.idPrefix}#${uuid ?? `x${++this.state.seq}`}${suffix}`;
  }

  private push(
    desc: ActivityDescription,
    opts: { suffix?: string; tool?: string; toolUseId?: string; current?: boolean; durationMs?: number; msgId?: string } = {},
  ): void {
    if (!this.withActivities) return;
    const activity: Activity = { id: this.nextId(opts.suffix ?? ''), at: this.lineTime, ...desc };
    if (opts.tool) activity.tool = opts.tool;
    if (opts.durationMs !== undefined) activity.durationMs = opts.durationMs;
    if (desc.kind === 'error') activity.error = true;
    const current = opts.current ?? true;
    this.out.activities.push(opts.toolUseId ? { activity, current, toolUseId: opts.toolUseId } : { activity, current });
    if (current) this.state.current = { id: activity.id, toolUseId: opts.toolUseId, kind: desc.kind, at: this.lineTime, msgId: opts.msgId };
  }

  private changed(): void {
    this.out.changed = true;
  }

  private taskOp(operation: TaskOp): void {
    const state = this.state;
    if (operation.op === 'replace') state.sawTaskReplace = true;
    state.tasks = applyTaskOp(state.tasks, operation);
    state.taskOpsLog?.push(operation);
    this.changed();
  }

  /**
   * Claude Code app's task list (APP_PLAN_TOOL): `items` is the whole list, `advance` completes the step in
   * progress and starts the next, and `done`/`start` touch steps by position. A call with none of these changes nothing.
   */
  private planUpdate(input: Record<string, unknown>): void {
    if (Array.isArray(input.items)) return this.taskOp({ op: 'replace', tasks: todosToTasks(input.items) });
    if (truthy(input.advance)) return this.taskOp({ op: 'advance' });
    const done = positions(input.done);
    const start = position(input.start);
    if (!done.length && start === undefined) return;
    this.taskOp({ op: 'mark', ...(done.length ? { done } : {}), ...(start !== undefined ? { start } : {}) });
  }

  run(): void {
    const j = this.j;
    const branch = str(j.gitBranch);
    if (branch && branch !== 'HEAD' && branch !== this.state.gitBranch) {
      this.state.gitBranch = branch;
      this.changed();
    }
    switch (j.type) {
      case 'assistant':
        return this.assistant();
      case 'user':
        return this.user();
      case 'system':
        return this.system();
      case 'custom-title':
        return this.meta('customTitle', j.customTitle);
      case 'agent-name':
        return this.meta('agentName', j.agentName);
      case 'ai-title':
        return this.meta('aiTitle', j.aiTitle);
      case 'last-prompt': {
        const promptText = str(j.lastPrompt);
        if (promptText && !promptText.trimStart().startsWith('<')) this.meta('lastPrompt', maskedCut(promptText, 200));
        return;
      }
      case 'permission-mode':
        return this.meta('permissionMode', j.permissionMode);
      case 'fork-context-ref':
        this.state.fork = 'expect-spawn';
        return;
      case 'cost-state':
        return this.cost();
      case 'queue-operation': {
        const content = str(j.content);
        if (j.operation === 'enqueue' && content?.trimStart().startsWith('<task-notification>')) this.notification(content, false);
        return;
      }
      case 'attachment': {
        const att = j.attachment as Record<string, unknown> | undefined;
        const prompt = str(att?.prompt);
        if (att?.type === 'queued_command' && prompt?.trimStart().startsWith('<task-notification>')) this.notification(prompt, false);
        return;
      }
      default:
        return;
    }
  }

  private meta(key: 'customTitle' | 'agentName' | 'aiTitle' | 'lastPrompt' | 'permissionMode', rawValue: unknown): void {
    const value = str(rawValue)?.trim();
    if (!value || this.state[key] === value) return;
    this.state[key] = value;
    this.changed();
  }

  private cost(): void {
    const j = this.j;
    const stats = this.state.stats;
    if (typeof j.totalCostUSD === 'number') stats.costUSD = Math.round(j.totalCostUSD * 10_000) / 10_000;
    if (typeof j.totalLinesAdded === 'number') stats.linesAdded = j.totalLinesAdded;
    if (typeof j.totalLinesRemoved === 'number') stats.linesRemoved = j.totalLinesRemoved;
    this.state.costSeen = true;
    this.changed();
  }

  private usage(msgId: string, usageData: unknown): void {
    if (!usageData || typeof usageData !== 'object') return;
    const record = usageData as Record<string, unknown>;
    const toNumber = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
    const tin = toNumber(record.input_tokens) + toNumber(record.cache_read_input_tokens) + toNumber(record.cache_creation_input_tokens);
    const tout = toNumber(record.output_tokens);
    const state = this.state;
    if (state.skipUsage?.has(msgId)) return;
    if (state.firstMsgIds && state.firstMsgIds.size < FIRST_MSG_IDS && !state.usageByMsg.has(msgId)) state.firstMsgIds.add(msgId);
    // Lines of the same message repeat the usage (sometimes partial): count only the increment.
    const prev = state.usageByMsg.get(msgId) ?? { tin: 0, tout: 0 };
    const dIn = Math.max(0, tin - prev.tin);
    const dOut = Math.max(0, tout - prev.tout);
    remember(state.usageByMsg, msgId, { tin: Math.max(tin, prev.tin), tout: Math.max(tout, prev.tout) }, 256);
    if (dIn || dOut) {
      state.stats.tokensIn += dIn;
      state.stats.tokensOut += dOut;
      this.changed();
    }
  }

  private assistant(): void {
    const j = this.j;
    const message = j.message as Record<string, unknown> | undefined;
    if (!message || typeof message !== 'object') return;
    const state = this.state;
    if (state.fork === 'expect-spawn') {
      // Copy of the call that created the fork (comes from the parent's transcript): it counts neither as activity,
      // tool, token usage nor subagent spawn of the fork itself.
      const spawn = Array.isArray(message.content)
        ? (message.content as Array<Record<string, unknown>>).find(
            (block) => block?.type === 'tool_use' && (block.name === 'Agent' || block.name === 'Task'),
          )
        : undefined;
      const id = spawn ? str(spawn.id) : undefined;
      if (id) {
        state.fork = 'expect-result';
        state.inheritedSpawn = id;
        return;
      }
      state.fork = undefined;
    }
    const model = str(message.model);
    if (model && model !== '<synthetic>' && model !== state.model) {
      state.model = model;
      this.changed();
    }
    const msgId = str(message.id) ?? str(j.requestId) ?? str(j.uuid) ?? `x${++state.seq}`;
    this.usage(msgId, message.usage);
    state.lastStopReason = typeof message.stop_reason === 'string' ? message.stop_reason : null;
    state.ended = message.stop_reason === 'end_turn' && state.pendingTools.size === 0;

    const blocks = Array.isArray(message.content) ? (message.content as Array<Record<string, unknown>>) : [];
    blocks.forEach((block, i) => {
      if (!block || typeof block !== 'object') return;
      const suffix = `:${i}`;
      if (block.type === 'thinking' || block.type === 'redacted_thinking') {
        // A single "Thinking…" per message.
        const cur = state.current;
        if (cur?.kind === 'think' && (cur.msgId === msgId || this.lineTime - cur.at < 30_000)) return;
        this.push(SPECIAL.think(), { suffix, msgId });
      } else if (block.type === 'text') {
        const text = str(block.text);
        if (text) this.push(SPECIAL.respond(text), { suffix, msgId });
      } else if (block.type === 'tool_use') {
        this.toolUse(block, suffix, msgId);
      }
    });
  }

  private toolUse(block: Record<string, unknown>, suffix: string, msgId: string): void {
    const state = this.state;
    const name = str(block.name) ?? 'ferramenta';
    const id = str(block.id) ?? `${msgId}${suffix}`;
    const input = (block.input && typeof block.input === 'object' ? block.input : {}) as Record<string, unknown>;
    state.stats.toolCalls++;
    state.ended = false;
    remember(state.toolNames, id, name);
    remember(state.pendingTools, id, name, 128);
    this.changed();
    this.push(describeTool(name, input), { suffix, tool: name, toolUseId: id, msgId });
    const githubCall = githubCallOf(name, input);
    if (githubCall) remember(state.github, id, githubCall, 64);

    switch (name) {
      case 'Agent':
      case 'Task':
      case 'Workflow': {
        if (name !== 'Workflow') state.stats.subagents++;
        const spawn: SpawnInfo = { toolUseId: id, tool: name, background: truthy(input.run_in_background), at: this.lineTime };
        const description = str(input.description);
        const subagentType = str(input.subagent_type);
        const agentName = str(input.name);
        if (description) spawn.description = description;
        if (subagentType) spawn.subagentType = subagentType;
        if (agentName) spawn.name = agentName;
        this.out.signals.push({ type: 'spawn', spawn });
        break;
      }
      case 'SendMessage':
        if (approvesShutdown(input.message)) state.shutdown = true;
        break;
      case 'TodoWrite':
        this.taskOp({ op: 'replace', tasks: todosToTasks(input.todos) });
        break;
      case APP_PLAN_TOOL:
        this.planUpdate(input);
        break;
      case APP_WRAP_UP_TOOL: {
        // The app's end-of-turn box: stores the question (with the buttons) to answer through the office.
        const reply = wrapUpReply(id, input, this.lineTime);
        if (reply || this.state.reply) {
          if (reply) this.state.reply = reply;
          else delete this.state.reply;
          this.changed();
        }
        // The app closes the task list together with this box (so the agent does not send an update_plan at the end):
        // the step in progress ended with the turn. With `blocked` it stopped to wait for you, and the step continues.
        if (input.blocked !== true) this.taskOp({ op: 'finish' });
        break;
      }
      case 'TaskCreate': {
        const title = str(input.subject) ?? str(input.description);
        if (!title) break;
        const tid = `pending:${id}`;
        remember(state.pendingTaskCreates, id, tid, 64);
        const activeForm = str(input.activeForm);
        this.taskOp(
          activeForm
            ? { op: 'create', id: tid, title: maskedCut(title, 120), activeForm: maskedCut(activeForm, 120) }
            : { op: 'create', id: tid, title: maskedCut(title, 120) },
        );
        break;
      }
      case 'TaskUpdate': {
        const tid = str(input.taskId) ?? (typeof input.taskId === 'number' ? String(input.taskId) : undefined);
        if (!tid) break;
        const status =
          typeof input.status === 'string' && (TASK_STATUSES.has(input.status) || input.status === 'deleted')
            ? (input.status as TaskStatus | 'deleted')
            : undefined;
        const operation: TaskOp = { op: 'update', id: tid };
        if (status) operation.status = status;
        const title = str(input.subject);
        if (title) operation.title = maskedCut(title, 120);
        const activeForm = str(input.activeForm);
        if (activeForm) operation.activeForm = maskedCut(activeForm, 120);
        this.taskOp(operation);
        break;
      }
      case 'TaskStop':
      case 'KillShell':
      case 'KillBash': {
        const tid = str(input.task_id) ?? str(input.taskId) ?? str(input.shell_id) ?? str(input.bash_id) ?? str(input.id);
        if (tid) remember(state.stopRequests, id, tid, 64);
        break;
      }
      case 'Bash':
      case 'Monitor': {
        const job = describeShellJob(name, input);
        const shell: ShellStart = {
          toolUseId: id,
          label: job.label,
          background: name === 'Monitor' || truthy(input.run_in_background),
          kind: job.kind,
          at: this.lineTime,
        };
        if (job.command) shell.command = job.command;
        if (name === 'Monitor' && typeof input.timeout_ms === 'number' && Number.isFinite(input.timeout_ms))
          shell.timeoutMs = input.timeout_ms;
        this.out.signals.push({ type: 'shellStart', shell });
        break;
      }
      default:
        break;
    }
  }

  private user(): void {
    const j = this.j;
    if (j.isMeta === true) return;
    const message = j.message as Record<string, unknown> | undefined;
    const content = message?.content;
    if (typeof content === 'string') return this.userText(content);
    if (!Array.isArray(content)) return;
    const texts: string[] = [];
    const results: Array<Record<string, unknown>> = [];
    for (const block of content as Array<Record<string, unknown>>) {
      if (!block || typeof block !== 'object') continue;
      if (block.type === 'tool_result') results.push(block);
      else if (block.type === 'text' && typeof block.text === 'string') texts.push(block.text);
    }
    if (this.state.fork === 'expect-result' && results.some((result) => str(result.tool_use_id) === this.state.inheritedSpawn)) {
      // Result of the inherited call ("Fork started…"): it is not the end of anything. The fork's instruction comes
      // in the text, after the <fork-boilerplate> block: it is its "prompt".
      this.state.fork = undefined;
      const directive = forkDirective(texts.join('\n'));
      if (directive) this.userText(directive);
      return;
    }
    const interrupted = texts.some((text) => INTERRUPTED.test(text.trimStart()));
    for (const result of results) this.toolResult(result, interrupted);
    if (interrupted) this.interrupted();
    else if (!results.length && texts.length) this.userText(texts.join('\n'));
  }

  private interrupted(): void {
    this.state.ended = true;
    this.state.pendingTools.clear();
    this.out.signals.push({ type: 'turnEnd' });
    this.push(SPECIAL.interrupted(), { suffix: ':int' });
  }

  private userText(raw: string): void {
    const text = raw.trimStart();
    if (!text) return;
    if (text.startsWith('<task-notification>')) return this.notification(text, true);
    if (INTERRUPTED.test(text)) return this.interrupted();
    if (SYSTEM_TAG.test(text) || text.startsWith('Caveat:')) return;
    let prompt = text;
    if (/^<command-(name|message|args)>/.test(text)) {
      const cmd = /<command-name>([\state\S]*?)<\/command-name>/.exec(text)?.[1]?.trim();
      const args = /<command-args>([\state\S]*?)<\/command-args>/.exec(text)?.[1]?.trim() ?? '';
      if (!cmd || LOCAL_COMMANDS.has(cmd)) return;
      prompt = `${cmd} ${args}`.trim();
    }
    this.state.ended = false;
    // New prompt: the previous end-of-turn question has already been answered (here or in Claude Code).
    if (this.state.reply) {
      delete this.state.reply;
      this.changed();
    }
    this.meta('lastPrompt', truncate(maskSecrets(prompt.slice(0, 1_000)), 200));
    this.push(describePrompt(prompt));
  }

  private notification(text: string, withActivity: boolean): void {
    const parsed = parseTaskNotification(text);
    const sig: TranscriptSignal = { type: 'notification' };
    if (parsed.toolUseId) sig.toolUseId = parsed.toolUseId;
    if (parsed.taskId) sig.taskId = parsed.taskId;
    if (parsed.status) sig.status = parsed.status;
    if (parsed.summary) sig.summary = parsed.summary;
    this.out.signals.push(sig);
    if (withActivity) this.push(SPECIAL.backgroundResult(parsed.summary));
    // CI launched in the background: the outcome is the notification's exit code
    const githubCall = parsed.toolUseId ? this.state.github.get(parsed.toolUseId) : undefined;
    if (githubCall?.background && parsed.toolUseId) {
      this.state.github.delete(parsed.toolUseId);
      const event = detectGitHubNotification(githubCall, parsed.status, parsed.summary, this.state.gitBranch);
      if (event) this.out.signals.push({ type: 'github', event, toolUseId: parsed.toolUseId });
    }
  }

  private toolResult(block: Record<string, unknown>, interrupted: boolean): void {
    const state = this.state;
    const id = str(block.tool_use_id);
    if (!id) return;
    const name = state.toolNames.get(id);
    state.pendingTools.delete(id);
    const isError = block.is_error === true;
    const tur = (this.j.toolUseResult && typeof this.j.toolUseResult === 'object' ? this.j.toolUseResult : {}) as Record<string, unknown>;

    if (isError && !interrupted) {
      const content = textOf(block.content);
      if (REJECTED.test(content)) {
        this.push(SPECIAL.rejected(name), { suffix: `:r:${id}` });
      } else {
        // Only becomes the current activity if it is the error of the tool in progress.
        const current = !state.current || state.current.toolUseId === id;
        this.push(SPECIAL.error(name, firstLine(content)), { suffix: `:e:${id}`, tool: name, current });
      }
    }

    const isSpawn =
      name === 'Agent' || name === 'Task' || name === 'Workflow' || typeof tur.agentId === 'string' || typeof tur.runId === 'string';
    if (isSpawn) {
      const agentId = str(tur.agentId);
      const runId = str(tur.runId);
      // Team member (`teammate_spawned`) lives beyond the turn: it is a launch, not a finish.
      if (tur.status === 'async_launched' || tur.status === 'teammate_spawned' || tur.isAsync === true) {
        const sig: TranscriptSignal = { type: 'launched', toolUseId: id };
        if (agentId) sig.agentId = agentId;
        if (runId) sig.runId = runId;
        // A team member is stopped by name (TaskStop {task_id: "redator"}): the name stands in for the task id.
        const taskId = str(tur.taskId) ?? (tur.status === 'teammate_spawned' ? str(tur.name) : undefined);
        if (taskId) sig.taskId = taskId;
        this.out.signals.push(sig);
      } else {
        const sig: TranscriptSignal = { type: 'finished', toolUseId: id, error: isError };
        if (agentId) sig.agentId = agentId;
        if (runId) sig.runId = runId;
        this.out.signals.push(sig);
      }
    }

    const provisional = state.pendingTaskCreates.get(id);
    if (provisional !== undefined) {
      state.pendingTaskCreates.delete(id);
      const task = tur.task && typeof tur.task === 'object' ? (tur.task as Record<string, unknown>) : undefined;
      const rawId = task?.id ?? tur.taskId ?? tur.id;
      const real =
        (typeof rawId === 'string' || typeof rawId === 'number' ? String(rawId) : undefined) ?? /#(\w+)/.exec(textOf(block.content))?.[1];
      if (real && real !== provisional) this.taskOp({ op: 'rename', from: provisional, to: real });
    }

    const stopped = state.stopRequests.get(id);
    if (stopped !== undefined) {
      state.stopRequests.delete(id);
      // A team member may also come as teammate_id ("redator@session-x"): the name counts (what comes before the "@").
      const taskId = tur.task_type === 'in_process_teammate' ? stopped.replace(/@.*$/, '') : stopped;
      if (!isError) this.out.signals.push({ type: 'stopped', taskId });
    }

    // Bash/Monitor: in the background the result carries the task id; in the foreground, it is the end of the command.
    const bgId = backgroundIdOf(tur, block.content, name);
    if (name === 'Bash' || name === 'Monitor' || (name === undefined && bgId)) {
      const sig: TranscriptSignal = { type: 'shellResult', toolUseId: id, error: isError };
      if (bgId && !isError) sig.taskId = bgId;
      this.out.signals.push(sig);
    }

    // GitHub events: in the background, the outcome arrives in the completion notification.
    const githubCall = state.github.get(id);
    if (githubCall) {
      state.github.delete(id);
      if (bgId && !isError) remember(state.github, id, { ...githubCall, background: true }, 64);
      else {
        const event = detectGitHubResult(githubCall, { content: block.content, tur, isError, branch: state.gitBranch });
        if (event) this.out.signals.push({ type: 'github', event, toolUseId: id });
      }
    }
  }

  private system(): void {
    const j = this.j;
    switch (j.subtype) {
      case 'turn_duration': {
        const millis = typeof j.durationMs === 'number' ? j.durationMs : undefined;
        this.state.ended = true;
        this.out.signals.push({ type: 'turnEnd' });
        this.push(SPECIAL.turnDone(millis), millis !== undefined ? { durationMs: millis } : {});
        return;
      }
      case 'compact_boundary':
        // Outside push: it exits early without activities, and the subagents' prefix also counts.
        this.state.stats.compactions = (this.state.stats.compactions ?? 0) + 1;
        this.changed();
        this.push(SPECIAL.compact());
        return;
      case 'api_error':
        if (this.state.current?.kind === 'wait' && this.lineTime - this.state.current.at < 60_000) return;
        this.push(SPECIAL.apiRetry());
        return;
      default:
        return;
    }
  }
}

/** Instruction of a fork: the text after the <fork-boilerplate> block, without the "Your directive:" label. */
export function forkDirective(text: string): string {
  const end = text.lastIndexOf('</fork-boilerplate>');
  const rest = end >= 0 ? text.slice(end + '</fork-boilerplate>'.length) : text;
  return rest
    .trim()
    .replace(/^your directive:\s*/i, '')
    .trim();
}

/** Interprets a JSONL line. Invalid or unknown lines generate nothing. */
export function parseLine(state: TranscriptState, raw: string, ctx: ParseContext): LineResult {
  let j: unknown;
  try {
    j = JSON.parse(raw);
  } catch {
    return { activities: [], signals: [], changed: false, at: ctx.now };
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { activities: [], signals: [], changed: false, at: ctx.now };
  const rec = j as Record<string, unknown>;
  const timestamp = toMs(rec.timestamp);
  if (timestamp !== undefined) {
    if (state.firstAt === undefined || timestamp < state.firstAt) state.firstAt = timestamp;
    if (state.lastAt === undefined || timestamp > state.lastAt) state.lastAt = timestamp;
  }
  const parser = new LineParser(state, ctx, rec, timestamp ?? ctx.now);
  parser.run();
  return parser.out;
}

/** Displayed title: custom-title > agent-name > ai-title > last prompt (truncated). */
export function titleOf(state: TranscriptState): string | undefined {
  const title = state.customTitle ?? state.agentName ?? state.aiTitle ?? state.lastPrompt;
  return title ? maskedCut(title, 90) : undefined;
}

// ------------------------------------------------------------------ file prefix

// Lines that matter for titles/tasks/stats prior to the window read at boot.
const PREFIX_MARKERS = [
  '"type":"assistant"',
  '"type":"custom-title"',
  '"type":"agent-name"',
  '"type":"ai-title"',
  '"type":"last-prompt"',
  '"type":"cost-state"',
  '"type":"permission-mode"',
  // Start of a fork: the copy of the parent's Agent call right after it is not its own.
  '"type":"fork-context-ref"',
  // Background launches (to match the completion notification with the subagent/workflow).
  '"async_launched"',
  // Background shells: launch and completion (to know which are still running).
  '"backgroundTaskId"',
  '<task-notification>',
  // Compaction boundary: counts in the drawer number, even when reading without activities.
  '"subtype":"compact_boundary"',
];

function prefixRelevant(state: TranscriptState, line: string): boolean {
  if (PREFIX_MARKERS.some((marker) => line.includes(marker))) return true;
  if ((state.pendingTaskCreates.size || state.stopRequests.size) && line.includes('"tool_result"')) {
    for (const id of state.pendingTaskCreates.keys()) if (line.includes(id)) return true;
    for (const id of state.stopRequests.keys()) if (line.includes(id)) return true;
  }
  return false;
}

/** Shell signal with the timestamp of the line that generated it. */
export interface ShellEvent {
  signal: TranscriptSignal;
  at: number;
}

/**
 * Streams (without blocking the event loop) bytes [0, end) of a transcript, only to
 * recover titles, tasks and stats prior to the window read at boot — and the
 * background launches ('launched'), which match future notifications with subagents,
 * and shell signals (`shellEvents`), to find background shells still open.
 * With `keepActivities`, it also returns the last N activities of that stretch (ids with `idPrefix`),
 * so the long timeline does not start only at the end of the file.
 */
export async function scanPrefix(
  path: string,
  end: number,
  skipUsage: ReadonlySet<string>,
  opts: { idPrefix?: string; keepActivities?: number } = {},
): Promise<{ state: TranscriptState; signals: TranscriptSignal[]; activities: Activity[]; shellEvents: ShellEvent[] }> {
  const state = createTranscriptState();
  const signals: TranscriptSignal[] = [];
  const shellEvents: ShellEvent[] = [];
  let activities: Activity[] = [];
  state.skipUsage = skipUsage;
  if (end <= 0) return { state, signals, activities, shellEvents };
  const keep = Math.max(0, opts.keepActivities ?? 0);
  const ctx: ParseContext = { idPrefix: opts.idPrefix ?? '', now: Date.now(), activities: keep > 0 };
  const take = (line: string) => {
    if (!keep && !prefixRelevant(state, line)) return;
    const parsed = parseLine(state, line, ctx);
    for (const sig of parsed.signals) {
      if (sig.type === 'launched') signals.push(sig);
      if (SHELL_SIGNALS.has(sig.type)) shellEvents.push({ signal: sig, at: parsed.at });
    }
    if (keep && parsed.activities.length) {
      for (const entry of parsed.activities) activities.push(entry.activity);
      if (activities.length > keep * 2) activities = activities.slice(-keep);
    }
  };
  const pending = new LineBuffer();
  let discarded = 0;
  const stream = createReadStream(path, { start: 0, end: end - 1, highWaterMark: 1024 * 1024 });
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    const fed = pending.push(chunk);
    discarded += fed.discarded;
    for (const buf of fed.lines) {
      const line = buf.toString('utf8');
      if (line) take(line);
    }
  }
  const rest = pending.flush();
  if (rest?.length) {
    const line = rest.toString('utf8');
    if (line) take(line);
  }
  if (discarded) warnOversizedLine(path);
  state.skipUsage = undefined;
  return { state, signals, activities: activities.slice(-keep), shellEvents };
}

/** Merges what came from the file prefix into the state built from the final window. */
export function mergePrefix(state: TranscriptState, prefix: TranscriptState): void {
  state.customTitle ??= prefix.customTitle;
  state.agentName ??= prefix.agentName;
  state.aiTitle ??= prefix.aiTitle;
  state.lastPrompt ??= prefix.lastPrompt;
  state.model ??= prefix.model;
  state.gitBranch ??= prefix.gitBranch;
  state.permissionMode ??= prefix.permissionMode;
  if (prefix.firstAt !== undefined && (state.firstAt === undefined || prefix.firstAt < state.firstAt)) state.firstAt = prefix.firstAt;
  if (!state.sawTaskReplace && state.taskOpsLog) state.tasks = state.taskOpsLog.reduce(applyTaskOp, prefix.tasks);
  state.taskOpsLog = null;
  state.stats.toolCalls += prefix.stats.toolCalls;
  state.stats.tokensIn += prefix.stats.tokensIn;
  state.stats.tokensOut += prefix.stats.tokensOut;
  state.stats.subagents += prefix.stats.subagents;
  if (prefix.stats.compactions) state.stats.compactions = (state.stats.compactions ?? 0) + prefix.stats.compactions;
  if (!state.costSeen && prefix.costSeen) {
    state.costSeen = true;
    if (prefix.stats.costUSD !== undefined) state.stats.costUSD = prefix.stats.costUSD;
    if (prefix.stats.linesAdded !== undefined) state.stats.linesAdded = prefix.stats.linesAdded;
    if (prefix.stats.linesRemoved !== undefined) state.stats.linesRemoved = prefix.stats.linesRemoved;
  }
  state.firstMsgIds = null;
}
