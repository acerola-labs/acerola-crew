// The parser of the Codex terminal: reads the rollout lines in file order and hands each one to the handler of its kind.
import { tr } from '../../../../shared/i18n.module';
import type { TerminalParser } from '../../terminal.module';
import { deliveredMessage, parseSessionMeta, type RolloutMeta } from '../rollout/rollout.util';
import { EntryWriter } from './entries.module';
import { recordEvent } from './event.module';
import { recordResponseItem } from './response.module';
import type { Handler, ParserState } from './state.type';
import { lookup, rec, str, toMs, type Rec } from './values.util';

/** Takes the thread's format, cwd and meta from a session_meta. */
function useMeta(state: ParserState, meta: RolloutMeta): void {
  state.meta = meta;
  state.mode = meta.historyMode;
  state.cwd = meta.cwd;
}

/** A line that does not belong to this thread: a session_meta after the 1st, or history inherited from the parent (ordinal < historyStart). */
function notOwn(state: ParserState, record: Rec): boolean {
  if (!state.meta) return false;
  if (record.type === 'session_meta') return true;
  const start = state.meta.historyStart;
  return start !== undefined && typeof record.ordinal === 'number' && record.ordinal < start;
}

/** Reply delivered in the app's code mode: it counts in any format (the id is the one of the call that sent it). */
const recordResponse: Handler = (state, line) => {
  const delivered = deliveredMessage(line.record);
  if (delivered) return state.writer.assistant(delivered.id ?? line.key, line.at, delivered.text);
  recordResponseItem(state, line);
};

/** How each kind of rollout line changes the state or becomes entries. */
const LINE_HANDLERS: Record<string, Handler> = {
  session_meta: (state, { payload }) => useMeta(state, parseSessionMeta(payload)),
  turn_context: (state, { payload }) => {
    state.cwd ??= str(payload.cwd);
  },
  event_msg: recordEvent,
  response_item: recordResponse,
  compacted: (state, { at: timestamp, key }) => {
    if (state.mode === 'legacy') state.writer.sys(key, timestamp, tr('Conversa compactada'));
  },
};

/** The JSON object of a line, or undefined when it is not JSON. */
function parseRecord(raw: string): Rec | undefined {
  try {
    return rec(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

class CodexTerminalParser implements TerminalParser {
  private readonly state: ParserState = { seq: 0, calls: new Map(), writer: new EntryWriter() };

  constructor(opts: { meta?: RolloutMeta }) {
    if (opts.meta) useMeta(this.state, opts.meta);
  }

  push(line: string): ReturnType<TerminalParser['push']> {
    this.state.writer.begin();
    try {
      this.line(line);
    } catch {
      // A line that is too strange: whatever already came out of it stays; the read goes on.
    }
    return this.state.writer.entries();
  }

  private line(raw: string): void {
    if (raw.length < 2) return;
    const { state } = this;
    const record = parseRecord(raw);
    const payload = rec(record?.payload);
    if (!record || !payload || notOwn(state, record)) return;
    const stamp = toMs(record.timestamp);
    if (stamp !== undefined) state.lastAt = stamp;
    const occurredAt = stamp ?? state.lastAt ?? Date.now();
    const key = typeof record.ordinal === 'number' ? `o${record.ordinal}` : `l${++state.seq}`;
    lookup(LINE_HANDLERS, record.type)?.(state, { record, payload, at: occurredAt, key });
  }
}

/**
 * Stateful parser of the Codex terminal: one instance per file read, fed in file order.
 * `meta` = the session_meta read separately, for when the end window has no header (format, cwd and where the own history of a
 * subagent with fork starts).
 */
export function createCodexTerminalParser(opts: { meta?: RolloutMeta } = {}): TerminalParser {
  return new CodexTerminalParser(opts);
}
