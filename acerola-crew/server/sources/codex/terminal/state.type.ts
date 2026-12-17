// What the handlers of one Codex terminal parser share: the rollout format, the cwd, the open turn and the calls seen.
import type { HistoryMode, RolloutMeta } from '../rollout/rollout.util';
import type { EntryWriter } from './entries.module';

/** State of one parser, read and changed by the handlers of each kind of rollout line. */
export interface ParserState {
  /** The 1st session_meta (or the one read separately): the following ones belong to the parent (fork) or are repeats (resume). */
  meta?: RolloutMeta;
  mode?: HistoryMode;
  cwd?: string;
  /** Epoch ms of the last line that had a timestamp. */
  lastAt?: number;
  /** Counter of lines without an ordinal (their key is `l<N>`). */
  seq: number;
  /** Turn open (task_started) or closed (task_complete / turn_aborted); undefined = not known yet. */
  turnOpen?: boolean;
  /** Calls seen (call_id -> name): only the output of a known call becomes a result. */
  readonly calls: Map<string, string>;
  readonly writer: EntryWriter;
}

/** What a handler gets about the line: the whole record, its payload, its timestamp and the key that names it when it has no id. */
export interface LineInfo {
  record: Record<string, unknown>;
  payload: Record<string, unknown>;
  at: number;
  key: string;
}

/** Handles one kind of rollout line or payload. */
export type Handler = (state: ParserState, line: LineInfo) => void;
