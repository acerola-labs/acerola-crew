// Types of the timeline storage: the records it keeps and the contract of where they live.
import type { TimelineRecord } from '../../../shared/timeline/timeline.module';

/** One record, with what the storage needs to index it. */
export interface TimelineRow {
  /** YYYY-MM-DD (local day of the server). */
  day: string;
  at: number;
  record: TimelineRecord;
  /** Size of the record as a JSON line, newline included. */
  bytes: number;
}

/** Summary of one day stored in the timeline. */
export interface TimelineDayInfo {
  /** YYYY-MM-DD. */
  day: string;
  bytes: number;
  /** Time of the first and of the last record (epoch ms). */
  from: number;
  to: number;
}

/** Where the records live. Records of a day are read back in the order they were appended. */
export interface TimelineStorage {
  append(rows: TimelineRow[]): Promise<void>;
  /** Bytes stored for the day (0 = nothing recorded). */
  dayBytes(day: string): Promise<number>;
  /** Deletes the days before `day` (YYYY-MM-DD). */
  pruneBefore(day: string): Promise<void>;
  /** Days with records, most recent first. */
  days(): Promise<TimelineDayInfo[]>;
  /** The records of a day as JSON lines (each one ends with a newline), in order. */
  lines(day: string): AsyncIterable<string>;
}
