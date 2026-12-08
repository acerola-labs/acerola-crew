import { COUNT_KEYS, TIMED_STATUSES, type StatsCounts, type StatusMs, type TimedStatus } from './stats-keys.data';
import { HOUR_MS } from './stats-limits.config';

const TIMED_STATUS_SET: ReadonlySet<string> = new Set(TIMED_STATUSES);

/** A time span as `[from, to)` in epoch milliseconds. */
export type Interval = [number, number];

/** Milliseconds in every status, all zero. */
export function zeroMs(): StatusMs {
  return { waiting: 0, working: 0, idle: 0, shell: 0 };
}

/** Counters, all zero. */
export function zeroCounts(): StatsCounts {
  return { prompts: 0, toolCalls: 0, tasksDone: 0, tokensIn: 0, tokensOut: 0, costUSD: 0 };
}

/** Sum of the time in every status. */
export function totalMs(statusMs: StatusMs): number {
  return statusMs.waiting + statusMs.working + statusMs.idle + statusMs.shell;
}

/** Whether `status` is one of the statuses whose time is counted. */
export function isTimedStatus(status: string): status is TimedStatus {
  return TIMED_STATUS_SET.has(status);
}

/** A copy of `ms` with every status rounded to whole milliseconds. */
export function roundMs(statusMs: StatusMs): StatusMs {
  return {
    waiting: Math.round(statusMs.waiting),
    working: Math.round(statusMs.working),
    idle: Math.round(statusMs.idle),
    shell: Math.round(statusMs.shell),
  };
}

/** Adds the time of `source` into `target`, status by status. */
export function addMsTo(target: StatusMs, source: StatusMs): void {
  for (const key of TIMED_STATUSES) target[key] += source[key];
}

/** Adds the counters of `source` into `target`, counter by counter. */
export function addCountsTo(target: StatsCounts, source: StatsCounts): void {
  for (const key of COUNT_KEYS) target[key] += source[key];
}

/** Start (epoch ms) of the UTC-aligned hour that contains `time`. */
export function hourStart(time: number): number {
  return Math.floor(time / HOUR_MS) * HOUR_MS;
}

/** Calls `visit` for each piece of [from, end) that lies inside one hour (aligned in UTC). */
export function forEachHour(from: number, end: number, visit: (hour: number, pieceMs: number) => void): void {
  let cursor = from;
  while (cursor < end) {
    const hour = hourStart(cursor);
    const pieceEnd = Math.min(end, hour + HOUR_MS);
    visit(hour, pieceEnd - cursor);
    cursor = pieceEnd;
  }
}

/** Merges overlapping intervals (for the wall-clock time with someone waiting). */
export function mergeIntervals(list: ReadonlyArray<readonly [number, number]>): Interval[] {
  const sorted = list.filter(([start, end]) => end > start).sort((left, right) => left[0] - right[0]);
  const merged: Interval[] = [];
  for (const [start, end] of sorted) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/** Any finite number that is zero or more; everything else becomes 0. */
export function finiteNonNegative(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}
