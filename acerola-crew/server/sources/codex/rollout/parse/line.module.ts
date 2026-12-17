// One line of the rollout: reads the JSON, drops what does not belong to the thread and routes the rest by its `type`.
import { SPECIAL } from '../../../../../shared/activity/activity.module';
import { applyMeta, type CodexLineResult, type CodexParseContext, type CodexState } from '../state.module';
import { parseSessionMeta, type RolloutMeta } from '../meta.util';
import { num, rec, toMs, type Rec } from '../util.util';
import { handlerOf, type PayloadHandler } from './dispatch.util';
import { LineEmitter } from './emitter.module';
import { parseEvent } from './event.module';
import { parseResponseItem } from './response.module';

/** session_meta: the format, the branch and the 'meta' signal. */
const sessionMeta: PayloadHandler = (emitter, payload) => {
  const meta = parseSessionMeta(payload, emitter.timestamp);
  applyMeta(emitter.state, meta);
  emitter.out.signals.push({ type: 'meta', meta });
  emitter.changed();
};

/** The handler of each line type; a type outside the table generates nothing. */
const LINES: Record<string, PayloadHandler> = {
  session_meta: sessionMeta,
  turn_context: (emitter, payload) => emitter.model(payload.model),
  event_msg: parseEvent,
  response_item: parseResponseItem,
  compacted: (emitter) => {
    if (!emitter.paginated()) emitter.push(SPECIAL.compact());
  },
};

/** Routes a line by its type; a line without an object payload generates nothing. */
function run(emitter: LineEmitter): void {
  const payload = rec(emitter.line.payload);
  if (payload) handlerOf(LINES, emitter.line.type)?.(emitter, payload);
}

/**
 * A line that does not belong to this thread: a session_meta after the first (the fork of a subagent copies the parent's one right after the header;
 * a resume repeats the thread's own) or the history inherited from the parent (ordinal below subagent_history_start_ordinal).
 * It generates no activity, signal, title, number or time.
 */
function notOwnLine(state: CodexState, record: Rec): boolean {
  if (!state.meta) return false;
  if (record.type === 'session_meta') return true;
  const start = state.meta.historyStart;
  const ordinal = num(record.ordinal);
  return start !== undefined && ordinal !== undefined && ordinal < start;
}

/** A result with nothing in it. */
function emptyResult(time: number): CodexLineResult {
  return { activities: [], signals: [], changed: false, at: time };
}

/** The line as an object, or undefined when it is not valid JSON or not an object. */
function readRecord(raw: string): Rec | undefined {
  try {
    return rec(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

/** Widens the first and last time the thread was seen to include the line's time. */
function trackTimes(state: CodexState, timestamp: number | undefined): void {
  if (timestamp === undefined) return;
  if (state.firstAt === undefined || timestamp < state.firstAt) state.firstAt = timestamp;
  if (state.lastAt === undefined || timestamp > state.lastAt) state.lastAt = timestamp;
}

/** Interprets one line of the rollout. Invalid, unknown or inherited lines (notOwnLine) generate nothing. */
export function parseRolloutLine(state: CodexState, raw: string, ctx: CodexParseContext): CodexLineResult {
  const record = readRecord(raw);
  if (!record) return emptyResult(ctx.now);
  const timestamp = toMs(record.timestamp);
  if (notOwnLine(state, record)) return emptyResult(timestamp ?? ctx.now);
  trackTimes(state, timestamp);
  const emitter = new LineEmitter(state, ctx, record, timestamp ?? ctx.now);
  try {
    run(emitter);
  } catch {
    // line too strange: keeps what has already come out of it
  }
  return emitter.out;
}

/** The session_meta of a line (the first one of the rollout), or undefined. */
export function metaFromLine(raw: string): RolloutMeta | undefined {
  try {
    const record = rec(JSON.parse(raw));
    const payload = rec(record?.payload);
    return record?.type === 'session_meta' && payload ? parseSessionMeta(payload, toMs(record.timestamp)) : undefined;
  } catch {
    return undefined;
  }
}
