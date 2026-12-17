// Shapes shared by the parts of the subagent follower.
import type { FileTail } from '../../tail.module';
import type { LineResult, TranscriptState } from '../../transcript.util';
import type { SessionTracker, SubTracker } from '../tracker.type';

/** How a subagent file shows up: just created, already there when the session was opened, or written again after it left. */
export type OpenMode = 'new' | 'replay' | 'regrown';

/** The beginning of a subagent's life in the office: its tail, its parsed state and the lines read so far. */
export interface SubStart {
  tail: FileTail;
  state: TranscriptState;
  /** Byte where the read started (0 = the whole file was read). */
  start: number;
  id: string;
  results: LineResult[];
}

/** What a scan cycle knows: the time and whether it is the first scan of the session. */
export interface ScanCycle {
  now: number;
  firstScan: boolean;
}

/** What the per-cycle handling of a subagent needs. */
export interface PumpInput {
  tracker: SessionTracker;
  sub: SubTracker;
  fresh: number;
  now: number;
}
