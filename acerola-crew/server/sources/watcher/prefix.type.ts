// A request to read the beginning of a transcript in the background (after the end window was read).
import type { Activity } from '../../../shared/types.type';
import type { ShellEvent, TranscriptSignal, TranscriptState } from '../transcript.util';

/** What the background read of the start of a transcript needs, and what to do with what it finds. */
export interface PrefixRequest {
  path: string;
  /** Byte where the end window started: the read goes from the start of the file up to here. */
  end: number;
  state: TranscriptState;
  done: (signals: TranscriptSignal[], older: Activity[], shellEvents: ShellEvent[]) => void;
  opts?: { idPrefix?: string; keepActivities?: number };
}
