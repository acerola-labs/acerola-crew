// Timelapse in the browser: rebuilds the office at any instant of a day recorded by the server (format in shared/timeline.ts).
// The rebuild starts from the previous keyframe and applies the deltas up to the instant; moving forward, it only applies what
// is missing. It also summarizes the day (agents present and working per minute) for the chart and the peaks.
// Fetching the recording is in timeline-fetch.module.ts; the per-minute summary in timeline-buckets.module.ts.
import type { Activity, OfficeSnapshot } from '../../../shared/types.type';
import {
  applyChanges,
  emptyFrame,
  frameOf,
  toAccountInfo,
  toActivity,
  toAgentInfo,
  toRoomInfo,
  type TimelineAgent,
  type TimelineFrame,
  type TimelinePatch,
  type TimelineRecord,
} from '../../../shared/timeline/timeline.module';
import {
  buildBuckets,
  DEFAULT_KEYFRAME_EVERY_MS,
  findPeaks,
  isVisible,
  silenceLimitMs,
  type ReplayView,
  type TimelineBucket,
  type TimelinePeak,
} from './timeline-buckets.module';

export { fetchTimelineDay, fetchTimelineDays, type TimelineDayInfo, type TimelineDays } from './timeline-fetch.module';
export { BUCKET_MS, type ReplayView, type TimelineBucket, type TimelinePeak } from './timeline-buckets.module';

/** Recent activities of each agent in the rebuilt snapshot (like the server's SNAPSHOT_RECENT). */
const RECENT = 8;

/** What the records tell about the day: where the keyframes are and whether demo and real agents appear. */
interface RecordsSummary {
  keys: number[];
  hasDemo: boolean;
  hasReal: boolean;
}

/** Finds the keyframes of a day and whether it holds demo and/or real agents. */
function summarizeRecords(records: readonly TimelineRecord[]): RecordsSummary {
  const summary: RecordsSummary = { keys: [], hasDemo: false, hasReal: false };
  const note = (demo: boolean | null | undefined) => {
    if (demo) summary.hasDemo = true;
    else summary.hasReal = true;
  };
  records.forEach((record, index) => {
    if (record.t === 'k') {
      summary.keys.push(index);
      record.agents.forEach((agent) => note(agent.demo));
    } else if (record.t === 'd') {
      for (const [, patch] of record.agents ?? []) if (patch && typeof patch.id === 'string') note(patch.demo);
    }
  });
  return summary;
}

/** The office of one recorded day, rebuilt on demand at any instant. */
export class TimelineReplay {
  readonly from: number;
  readonly to: number;
  readonly hasDemo: boolean;
  readonly hasReal: boolean;
  /** Indexes of the keyframes in `records`. */
  private readonly keys: number[];
  private frame: TimelineFrame = emptyFrame();
  /** Last record applied (-1 = before the first). */
  private cursor = -1;
  /** Keyframe interval in force at the current point. */
  private every = DEFAULT_KEYFRAME_EVERY_MS;
  private recent = new Map<string, Activity[]>();
  private rev = 0;
  private readonly createdAt = Date.now();
  private bucketCache = new Map<boolean, TimelineBucket[]>();

  constructor(
    readonly day: string,
    readonly records: TimelineRecord[],
  ) {
    const summary = summarizeRecords(records);
    this.keys = summary.keys;
    this.hasDemo = summary.hasDemo;
    this.hasReal = summary.hasReal;
    this.from = records[0]?.at ?? 0;
    this.to = records[records.length - 1]?.at ?? this.from;
  }

  /** The day has no records. */
  get empty(): boolean {
    return this.records.length === 0;
  }

  /** Moves the rebuild to instant `instant` (backwards or far: restarts from the previous keyframe). */
  moveTo(instant: number): void {
    const target = this.indexAt(instant);
    if (target === this.cursor) return;
    if (target < 0) {
      this.frame = emptyFrame();
      this.recent.clear();
      this.cursor = -1;
      return;
    }
    const goingBack = target < this.cursor || this.cursor < 0;
    const start = goingBack ? this.restartPoint(target) : this.forwardStart(target);
    for (let i = start; i <= target; i++) this.apply(i);
    this.cursor = target;
  }

  /** Backwards (or from scratch): restarts from the previous keyframe, with no "future" activities in `recent`. */
  private restartPoint(target: number): number {
    const keyframe = this.keyAtOrBefore(target);
    this.recent.clear();
    if (keyframe >= 0) return keyframe;
    this.frame = emptyFrame();
    return 0;
  }

  /** Forward: if there is a keyframe on the way, jumps straight to it. */
  private forwardStart(target: number): number {
    const keyframe = this.keyAtOrBefore(target);
    return keyframe > this.cursor ? keyframe : this.cursor + 1;
  }

  /** No data at `instant`: before the recording, server stopped (marked end) or too long a silence. */
  isOff(instant: number): boolean {
    if (this.cursor < 0) return true;
    const last = this.records[this.cursor];
    if (last.t === 'end') return true;
    return instant - last.at > silenceLimitMs(this.every);
  }

  /** The most recent marked end was caused by the day's size limit. */
  get limited(): boolean {
    const last = this.records[this.cursor];
    return last?.t === 'end' && last.reason === 'limit';
  }

  /** Snapshot of instant `instant` (call moveTo(instant) first), as if it came from the server. */
  snapshot(instant: number, view: ReplayView): OfficeSnapshot {
    const off = this.isOff(instant);
    const agents = off
      ? []
      : [...this.frame.agents.values()]
          .filter((agent) => isVisible(agent.demo, view))
          .map((agent) => toAgentInfo(agent, this.recent.get(agent.id) ?? []));
    const rooms = off ? [] : [...this.frame.rooms.values()].filter((room) => isVisible(room.demo, view)).map(toRoomInfo);
    const accounts = [...this.frame.accounts.values()]
      .filter((account) => isVisible(account.demo, view))
      .map((account) => toAccountInfo(account, instant));
    return {
      rev: ++this.rev,
      serverTime: instant,
      rooms: rooms.sort((left, right) => left.slot - right.slot),
      agents,
      accounts,
      meta: {
        demo: agents.some((agent) => this.frame.agents.get(agent.id)?.demo),
        sources: [],
        startedAt: this.createdAt,
        version: 'timelapse',
        // No terminal in the replay: the conversation belongs to the present, not to the replayed instant.
        terminal: false,
      },
    };
  }

  /** Agents present, working and waiting, minute by minute (for the timeline chart). */
  buckets(view: ReplayView): TimelineBucket[] {
    const cached = this.bucketCache.get(view.includeDemo);
    if (cached) return cached;
    const buckets = buildBuckets(this.records, { from: this.from, to: this.to }, view);
    if (!this.empty) this.bucketCache.set(view.includeDemo, buckets);
    return buckets;
  }

  /** Peak moments (most agents working at the same time), spaced apart, in chronological order. */
  peaks(view: ReplayView): TimelinePeak[] {
    return findPeaks(this.buckets(view), this.to - this.from);
  }

  private apply(index: number): void {
    const record = this.records[index];
    if (record.t === 'k') {
      this.frame = frameOf(record);
      this.every = record.every;
      for (const id of [...this.recent.keys()]) if (!this.frame.agents.has(id)) this.recent.delete(id);
      for (const agent of record.agents) this.remember(agent);
    } else if (record.t === 'd') {
      applyChanges(this.frame, record);
      for (const [id, patch] of record.agents ?? []) this.rememberPatched(id, patch);
    }
  }

  /** After a delta: forgets the agent that left, remembers the new activity of one that changed. */
  private rememberPatched(id: string, patch: TimelinePatch<TimelineAgent> | null): void {
    if (!patch) {
      this.recent.delete(id);
      return;
    }
    const agent = patch.activity ? this.frame.agents.get(id) : undefined;
    if (agent) this.remember(agent);
  }

  /** Accumulates the agent's current activity into its `recent` (without repeating the last one). */
  private remember(agent: TimelineAgent): void {
    if (!agent.activity) return;
    const activity = toActivity(agent.id, agent.activity);
    const list = this.recent.get(agent.id) ?? [];
    if (list[list.length - 1]?.id === activity.id) return;
    list.push(activity);
    if (list.length > RECENT) list.splice(0, list.length - RECENT);
    this.recent.set(agent.id, list);
  }

  /** Last record with `at` <= instant (-1 = before the first). Records are in `at` order. */
  private indexAt(instant: number): number {
    let low = 0;
    let high = this.records.length - 1;
    let found = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (this.records[middle].at <= instant) {
        found = middle;
        low = middle + 1;
      } else high = middle - 1;
    }
    return found;
  }

  /** Index of the last keyframe at or before record `index` (-1 = none). */
  private keyAtOrBefore(index: number): number {
    let found = -1;
    for (const key of this.keys) {
      if (key > index) break;
      found = key;
    }
    return found;
  }
}
