// The day at a glance: how many agents were present, working and waiting minute by minute (for the timelapse chart), and the
// peak moments picked from it.
import { applyChanges, emptyFrame, frameOf, type TimelineFrame, type TimelineRecord } from '../../../../shared/timeline/timeline.module';

/** One minute of the timeline: the most agents present, working and waiting for you. */
export interface TimelineBucket {
  at: number;
  present: number;
  working: number;
  waiting: number;
}

/** A peak moment: when the most agents were working at once. */
export interface TimelinePeak {
  at: number;
  working: number;
  present: number;
}

/** What the player shows: demo agents may be hidden. */
export interface ReplayView {
  /** Show the demo-mode agents. */
  includeDemo: boolean;
}

/** Length of one bucket (ms): a minute. */
export const BUCKET_MS = 60_000;
/** Keyframe interval assumed until the first keyframe says otherwise (ms). */
export const DEFAULT_KEYFRAME_EVERY_MS = 300_000;
/** Slack over ~1.5 keyframe intervals without any record: from then on, "no data". */
const GAP_SLACK_MS = 60_000;
/** Most buckets a day can have (two days' worth of minutes, a guard against corrupted timestamps). */
const MAX_BUCKETS = 2 * 1441;
const MAX_PEAKS = 4;
const MIN_PEAK_SPACING_MS = 10 * 60_000;
const MAX_PEAK_SPACING_MS = 60 * 60_000;
/** Peaks are at least 1/8 of the recorded span apart (within the min and max above). */
const PEAK_SPACING_SPAN_FRACTION = 8;

/** How long without any record before the timeline reads "no data" (the server must have stopped). */
export function silenceLimitMs(keyframeEvery: number): number {
  return keyframeEvery * 1.5 + GAP_SLACK_MS;
}

/** Is an entry shown by this view (demo entries only when the view includes them)? */
export function isVisible(demo: boolean | undefined, view: ReplayView): boolean {
  return view.includeDemo || !demo;
}

/** Agents present, working and waiting in one frame. */
interface Counts {
  present: number;
  working: number;
  waiting: number;
}

const NO_AGENTS: Counts = { present: 0, working: 0, waiting: 0 };

/** Counts the visible agents of a frame (offline and done ones are not present). */
function countAgents(frame: TimelineFrame, view: ReplayView): Counts {
  const counts = { ...NO_AGENTS };
  for (const agent of frame.agents.values()) {
    if (!isVisible(agent.demo, view) || agent.status === 'offline' || agent.status === 'done') continue;
    counts.present++;
    if (agent.status === 'working') counts.working++;
    else if (agent.status === 'waiting') counts.waiting++;
  }
  return counts;
}

/** The minute grid: `buckets[i]` covers the minute starting at `base + i * BUCKET_MS`. */
interface BucketGrid {
  base: number;
  buckets: TimelineBucket[];
}

/** Raises every bucket from `fromAt` up to `until` to at least `counts`. */
function paint(grid: BucketGrid, range: { fromAt: number; until: number }, counts: Counts): void {
  const { base, buckets } = grid;
  const first = Math.max(0, Math.floor((range.fromAt - base) / BUCKET_MS));
  for (let i = first; i < buckets.length && base + i * BUCKET_MS <= range.until; i++) {
    const bucket = buckets[i];
    bucket.present = Math.max(bucket.present, counts.present);
    bucket.working = Math.max(bucket.working, counts.working);
    bucket.waiting = Math.max(bucket.waiting, counts.waiting);
  }
}

/** Where the scan of the records stands. */
interface Scan {
  frame: TimelineFrame;
  every: number;
  ended: boolean;
  counts: Counts;
  lastAt: number;
}

/** Applies one record to the scan: keyframes replace the frame, deltas change it, an end marker stops the server. */
function absorb(scan: Scan, record: TimelineRecord): void {
  if (record.t === 'k') {
    scan.frame = frameOf(record);
    scan.every = record.every;
    scan.ended = false;
  } else if (record.t === 'd') {
    applyChanges(scan.frame, record);
    scan.ended = false;
  } else scan.ended = true;
}

/** Empty minute grid covering `from` to `to`. */
function emptyGrid(span: { from: number; to: number }): BucketGrid {
  const base = Math.floor(span.from / BUCKET_MS) * BUCKET_MS;
  const length = Math.min(MAX_BUCKETS, Math.floor((span.to - base) / BUCKET_MS) + 1);
  const buckets = Array.from({ length }, (_, i) => ({ at: base + i * BUCKET_MS, present: 0, working: 0, waiting: 0 }));
  return { base, buckets };
}

/** Agents present, working and waiting, minute by minute, replaying the records once (an empty list for no records). */
export function buildBuckets(records: readonly TimelineRecord[], span: { from: number; to: number }, view: ReplayView): TimelineBucket[] {
  if (!records.length) return [];
  const grid = emptyGrid(span);
  const scan: Scan = { frame: emptyFrame(), every: DEFAULT_KEYFRAME_EVERY_MS, ended: false, counts: NO_AGENTS, lastAt: span.from };
  for (const record of records) {
    // From the previous record to this one the state did not change (except for a long silence = server stopped).
    const until = scan.ended ? scan.lastAt : Math.min(record.at, scan.lastAt + silenceLimitMs(scan.every));
    paint(grid, { fromAt: scan.lastAt, until }, scan.counts);
    absorb(scan, record);
    scan.counts = scan.ended ? NO_AGENTS : countAgents(scan.frame, view);
    scan.lastAt = record.at;
    paint(grid, { fromAt: record.at, until: record.at }, scan.counts);
  }
  return grid.buckets;
}

/** Minimum distance between two peaks: 1/8 of the recorded span, between 10 min and 1 h. */
function peakSpacing(span: number): number {
  return Math.min(MAX_PEAK_SPACING_MS, Math.max(MIN_PEAK_SPACING_MS, span / PEAK_SPACING_SPAN_FRACTION));
}

/** Peak moments (most agents working at once), spaced apart, in chronological order. */
export function findPeaks(buckets: readonly TimelineBucket[], span: number): TimelinePeak[] {
  const ranked = buckets
    .filter((bucket) => bucket.working > 0)
    .sort((left, right) => right.working - left.working || right.present - left.present || left.at - right.at);
  const peaks: TimelinePeak[] = [];
  const spacing = peakSpacing(span);
  for (const bucket of ranked) {
    if (peaks.length >= MAX_PEAKS) break;
    if (peaks.some((peak) => Math.abs(peak.at - bucket.at) < spacing)) continue;
    peaks.push({ at: bucket.at, working: bucket.working, present: bucket.present });
  }
  return peaks.sort((left, right) => left.at - right.at);
}
