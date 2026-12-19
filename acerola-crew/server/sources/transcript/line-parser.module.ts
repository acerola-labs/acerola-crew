// Interpretation of one transcript JSON line: dispatches on its type and collects activities and signals.
import type { Activity } from '../../../shared/types.type';
import { maskedCut, SPECIAL, type ActivityDescription } from '../../../shared/activity/activity.module';
import { handleAssistant } from './assistant.module';
import type { LineResult, ParseContext, TranscriptState } from './state.type';
import { applyTaskOp, type TaskOp } from './tasks.util';
import { handleNotification, handleUser } from './user.module';
import { str } from './values.util';

/** Options of {@link LineParser.push}: how the activity is recorded. */
export interface PushOptions {
  suffix?: string;
  tool?: string;
  toolUseId?: string;
  current?: boolean;
  durationMs?: number;
  msgId?: string;
}

type MetaKey = 'customTitle' | 'agentName' | 'aiTitle' | 'lastPrompt' | 'permissionMode';

/** Collects what one parsed line produces (activities, signals, state changes). */
export class LineParser {
  readonly out: LineResult;
  private readonly withActivities: boolean;

  constructor(
    readonly state: TranscriptState,
    readonly ctx: ParseContext,
    readonly j: Record<string, unknown>,
    readonly lineTime: number,
  ) {
    this.withActivities = ctx.activities !== false;
    this.out = { activities: [], signals: [], changed: false, at: lineTime };
  }

  private nextId(suffix: string): string {
    const uuid = str(this.j.uuid);
    return `${this.ctx.idPrefix}#${uuid ?? `x${++this.state.seq}`}${suffix}`;
  }

  /** Records an activity of this line (does nothing in a state-only read). */
  push(desc: ActivityDescription, opts: PushOptions = {}): void {
    if (!this.withActivities) return;
    const activity: Activity = { id: this.nextId(opts.suffix ?? ''), at: this.lineTime, ...desc };
    if (opts.tool) activity.tool = opts.tool;
    if (opts.durationMs !== undefined) activity.durationMs = opts.durationMs;
    if (desc.kind === 'error') activity.error = true;
    const current = opts.current ?? true;
    this.out.activities.push(opts.toolUseId ? { activity, current, toolUseId: opts.toolUseId } : { activity, current });
    if (current) this.state.current = { id: activity.id, toolUseId: opts.toolUseId, kind: desc.kind, at: this.lineTime, msgId: opts.msgId };
  }

  /** Marks that the line changed the state (title, tasks, stats or metadata). */
  changed(): void {
    this.out.changed = true;
  }

  /** Applies an operation to the task list and logs it for the prefix merge. */
  taskOp(operation: TaskOp): void {
    const state = this.state;
    if (operation.op === 'replace') state.sawTaskReplace = true;
    state.tasks = applyTaskOp(state.tasks, operation);
    state.taskOpsLog?.push(operation);
    this.changed();
  }

  /** Sets a metadata field of the state when the new value is non-blank and different. */
  meta(key: MetaKey, rawValue: unknown): void {
    const value = str(rawValue)?.trim();
    if (!value || this.state[key] === value) return;
    this.state[key] = value;
    this.changed();
  }

  /** Reads the line: tracks the git branch, then runs the handler of its type (unknown types are ignored). */
  run(): void {
    const branch = str(this.j.gitBranch);
    if (branch && branch !== 'HEAD' && branch !== this.state.gitBranch) {
      this.state.gitBranch = branch;
      this.changed();
    }
    LINE_HANDLERS.get(this.j.type)?.(this);
  }
}

function recordCost(parser: LineParser): void {
  const j = parser.j;
  const stats = parser.state.stats;
  if (typeof j.totalCostUSD === 'number') stats.costUSD = Math.round(j.totalCostUSD * 10_000) / 10_000;
  if (typeof j.totalLinesAdded === 'number') stats.linesAdded = j.totalLinesAdded;
  if (typeof j.totalLinesRemoved === 'number') stats.linesRemoved = j.totalLinesRemoved;
  parser.state.costSeen = true;
  parser.changed();
}

function recordLastPrompt(parser: LineParser): void {
  const promptText = str(parser.j.lastPrompt);
  if (promptText && !promptText.trimStart().startsWith('<')) parser.meta('lastPrompt', maskedCut(promptText, 200));
}

function recordQueuedNotification(parser: LineParser): void {
  const content = str(parser.j.content);
  if (parser.j.operation === 'enqueue' && content?.trimStart().startsWith('<task-notification>'))
    handleNotification(parser, content, false);
}

function recordAttachmentNotification(parser: LineParser): void {
  const attachment = parser.j.attachment as Record<string, unknown> | undefined;
  const prompt = str(attachment?.prompt);
  if (attachment?.type === 'queued_command' && prompt?.trimStart().startsWith('<task-notification>'))
    handleNotification(parser, prompt, false);
}

function recordTurnDuration(parser: LineParser): void {
  const millis = typeof parser.j.durationMs === 'number' ? parser.j.durationMs : undefined;
  parser.state.ended = true;
  parser.out.signals.push({ type: 'turnEnd' });
  parser.push(SPECIAL.turnDone(millis), millis !== undefined ? { durationMs: millis } : {});
}

function recordCompactBoundary(parser: LineParser): void {
  // Outside push: it exits early without activities, and the subagents' prefix also counts.
  parser.state.stats.compactions = (parser.state.stats.compactions ?? 0) + 1;
  parser.changed();
  parser.push(SPECIAL.compact());
}

function recordApiError(parser: LineParser): void {
  if (parser.state.current?.kind === 'wait' && parser.lineTime - parser.state.current.at < 60_000) return;
  parser.push(SPECIAL.apiRetry());
}

const SYSTEM_HANDLERS = new Map<unknown, (parser: LineParser) => void>([
  ['turn_duration', recordTurnDuration],
  ['compact_boundary', recordCompactBoundary],
  ['api_error', recordApiError],
]);

const LINE_HANDLERS = new Map<unknown, (parser: LineParser) => void>([
  ['assistant', handleAssistant],
  ['user', handleUser],
  ['system', (parser) => SYSTEM_HANDLERS.get(parser.j.subtype)?.(parser)],
  ['custom-title', (parser) => parser.meta('customTitle', parser.j.customTitle)],
  ['agent-name', (parser) => parser.meta('agentName', parser.j.agentName)],
  ['ai-title', (parser) => parser.meta('aiTitle', parser.j.aiTitle)],
  ['last-prompt', recordLastPrompt],
  ['permission-mode', (parser) => parser.meta('permissionMode', parser.j.permissionMode)],
  ['fork-context-ref', (parser) => void (parser.state.fork = 'expect-spawn')],
  ['cost-state', recordCost],
  ['queue-operation', recordQueuedNotification],
  ['attachment', recordAttachmentNotification],
]);
