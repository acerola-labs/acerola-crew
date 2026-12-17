// The writer of one rollout line: it builds the activities and signals the line generates and updates the thread state.
// Every handler of the parser receives it as its first argument.
import { SPECIAL, type ActivityDescription } from '../../../../../shared/activity/activity.module';
import { tr } from '../../../../../shared/i18n.module';
import type { Activity } from '../../../../../shared/types.type';
import type { ParsedActivity } from '../../../transcript.util';
import { codexAgentPath } from '../meta.util';
import { describeCodexPrompt } from '../tools.util';
import { promptText, titleText, type CodexLineResult, type CodexParseContext, type CodexState } from '../state.module';
import { num, str, type Rec } from '../util.util';

/** Options of one pushed activity. */
export interface PushOptions {
  key?: string;
  tool?: string;
  current?: boolean;
  durationMs?: number;
  callId?: string;
  replace?: boolean;
}

/** Window in which a single "Thinking…" stands for the several reasoning pieces. */
const THINK_WINDOW_MS = 30_000;

/** Builds the activity of a description: id from the prefix and key, plus the optional tool, duration and error flag. */
function buildActivity(base: { id: string; at: number }, desc: ActivityDescription, opts: PushOptions): Activity {
  const activity: Activity = { ...base, ...desc };
  if (opts.tool) activity.tool = opts.tool;
  if (opts.durationMs !== undefined) activity.durationMs = opts.durationMs;
  if (desc.kind === 'error') activity.error = true;
  return activity;
}

/** Wraps an activity as the parser's output entry. */
function parsedOf(activity: Activity, current: boolean, opts: PushOptions): ParsedActivity {
  const parsed: ParsedActivity = opts.callId ? { activity, current, toolUseId: opts.callId } : { activity, current };
  if (opts.replace) parsed.replace = true;
  return parsed;
}

/** Collects what one rollout line generates (activities, signals, changed) while its handlers update the thread state. */
export class LineEmitter {
  readonly out: CodexLineResult;
  private readonly withActivities: boolean;
  private autoKeys = 0;

  constructor(
    readonly state: CodexState,
    private readonly ctx: CodexParseContext,
    readonly line: Rec,
    readonly timestamp: number,
  ) {
    this.withActivities = ctx.activities !== false;
    this.out = { activities: [], signals: [], changed: false, at: timestamp };
  }

  /**
   * Stable key of an activity without its own id: the line's `ordinal` (when Codex writes it) or its time,
   * plus the position inside the line. A re-read of the file generates the same keys (so the Office does not duplicate them).
   */
  autoKey(): string {
    const ordinal = num(this.line.ordinal);
    const base = ordinal !== undefined ? `o${ordinal}` : `t${this.timestamp.toString(36)}`;
    const index = this.autoKeys++;
    return index ? `${base}:${index}` : base;
  }

  /** Adds an activity to the result (nothing when the context does not want activities) and makes it the current one by default. */
  push(desc: ActivityDescription, opts: PushOptions = {}): void {
    if (!this.withActivities) return;
    const key = opts.key ?? this.autoKey();
    const activity = buildActivity({ id: `${this.ctx.idPrefix}#${key}`, at: this.timestamp }, desc, opts);
    const current = opts.current ?? true;
    this.out.activities.push(parsedOf(activity, current, opts));
    if (current) this.state.current = { id: activity.id, kind: desc.kind, at: this.timestamp, callId: opts.callId };
  }

  /** Marks the state as changed (title, numbers, model or tasks). */
  changed(): void {
    this.out.changed = true;
  }

  /** Who is calling, for describeCodexTool (the destination of send_message). */
  from(): { agentPath?: string } {
    return { agentPath: codexAgentPath(this.state.meta) };
  }

  /** Whether the thread is in the paginated format. */
  paginated(): boolean {
    return this.state.mode === 'paginated';
  }

  /** A paginated item was seen: that is the format (the window at the end may not have the session_meta). */
  sawPaginated(): void {
    this.state.mode ??= 'paginated';
  }

  /** Emits the 'progress' signal: something finished within the turn. */
  progress(): void {
    this.out.signals.push({ type: 'progress' });
  }

  /** Completed call: leaves the in-progress list and removes the approval wait. */
  done(callId: string | undefined): void {
    if (callId) this.state.pending.delete(callId);
    this.progress();
  }

  /** Counts one more tool call and marks the state as changed. */
  countTool(): void {
    this.state.stats.toolCalls++;
    this.changed();
  }

  /** Sets the model name when it is a new one. */
  model(value: unknown): void {
    const modelName = str(value);
    if (!modelName || modelName === this.state.model) return;
    this.state.model = modelName;
    this.changed();
  }

  /** A "Thinking…" activity, unless one is already the current activity (the reasoning comes in several pieces). */
  think(key?: string): void {
    const cur = this.state.current;
    if (cur?.kind === 'think' && this.timestamp - cur.at < THINK_WINDOW_MS) return;
    this.push(SPECIAL.think(), { key });
  }

  /** An instruction received: the session title (the first one) and the prompt activity. */
  prompt(raw: string, images: number, key?: string): void {
    const text = promptText(raw) || (images ? tr('[imagem]') : '');
    if (!text) return;
    if (this.state.title === undefined) {
      this.state.title = titleText(text);
      this.changed();
    }
    this.push(describeCodexPrompt(text), { key });
  }
}
