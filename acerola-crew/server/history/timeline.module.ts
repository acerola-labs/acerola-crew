// Timelapse recorder of the office. Writes, through a TimelineStorage (Postgres: history.timeline_frames), a keyframe
// every ~5 min and at the day change (local day; format in shared/timeline.ts) and, on each new Office snapshot in
// which something the player draws changed, a delta (at most one per second). It keeps only the summaries that
// /api/snapshot already exposes (masked activities): no transcript.
//
// Limits: past ~20 MB in the day, it records less (delta every 15 s, keyframe every 15 min); past ~30 MB, it stops
// until the day change. Retention: the last 7 days (the older ones are deleted). The records leave in batches, in
// order, and the player reads the day as JSON lines (NDJSON).
// A storage failure never brings the server down: the recorder warns in the log once, waits 1 min and tries again
// (with a keyframe, since the deltas of the interval were lost).
import type { OfficeSnapshot } from '../../shared/types.type';
import {
  compactSnapshot,
  dayKey,
  diffFrames,
  isDemoId,
  keyframeOf,
  shiftDay,
  type TimelineFrame,
  type TimelineRecord,
} from '../../shared/timeline/timeline.module';
import { errMsg, log } from '../log.module';

/** Interval between keyframes (full snapshots) while the day is recording normally. */
export const KEYFRAME_MS = 5 * 60_000;
/** Minimum time between two deltas. */
export const THROTTLE_MS = 1_000;
/** Above this (bytes in the day), it records less often. */
export const SOFT_LIMIT_BYTES = 20 * 1024 * 1024;
/** Above this, it stops recording until the day changes. */
export const HARD_LIMIT_BYTES = 30 * 1024 * 1024;
/** Minimum time between two deltas once the day is past the soft limit. */
export const SLOW_THROTTLE_MS = 15_000;
/** Interval between keyframes once the day is past the soft limit. */
export const SLOW_KEYFRAME_MS = 15 * 60_000;
/** Days kept on disk, counting today. */
export const RETENTION_DAYS = 7;
/** Wait before trying to save again after a failure. */
export const RETRY_MS = 60_000;
const TICK_MS = 500;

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

/** Storage that lives only in this process (tests). */
export class MemoryTimelineStorage implements TimelineStorage {
  readonly rows: TimelineRow[] = [];

  async append(rows: TimelineRow[]): Promise<void> {
    this.rows.push(...rows);
  }

  async dayBytes(day: string): Promise<number> {
    return this.rows.filter((row) => row.day === day).reduce((total, row) => total + row.bytes, 0);
  }

  async pruneBefore(day: string): Promise<void> {
    for (let i = this.rows.length - 1; i >= 0; i--) if (this.rows[i].day < day) this.rows.splice(i, 1);
  }

  async days(): Promise<TimelineDayInfo[]> {
    const out = new Map<string, TimelineDayInfo>();
    for (const row of this.rows) {
      const info = out.get(row.day);
      if (info) {
        info.bytes += row.bytes;
        info.from = Math.min(info.from, row.at);
        info.to = Math.max(info.to, row.at);
      } else out.set(row.day, { day: row.day, bytes: row.bytes, from: row.at, to: row.at });
    }
    return [...out.values()].sort((first, second) => (first.day < second.day ? 1 : first.day > second.day ? -1 : 0));
  }

  async *lines(day: string): AsyncIterable<string> {
    for (const row of this.rows) if (row.day === day) yield `${JSON.stringify(row.record)}\n`;
  }

  /** The records of a day, for tests. */
  records(day: string): TimelineRecord[] {
    return this.rows.filter((row) => row.day === day).map((row) => row.record);
  }
}

/** Options for TimelineRecorder: the storage and the limits (the defaults are the module's constants). */
export interface TimelineRecorderOptions {
  storage: TimelineStorage;
  now?: () => number;
  /** Which agents belong to demo mode (recorded with `demo: true`). Default: ids with the "demo:" prefix. */
  isDemo?: (id: string) => boolean;
  keyframeMs?: number;
  throttleMs?: number;
  softBytes?: number;
  hardBytes?: number;
  slowThrottleMs?: number;
  slowKeyframeMs?: number;
  /** Days kept (counting today); 0 or Infinity = never deletes. */
  retentionDays?: number;
  retryMs?: number;
}

/** Records the office timeline: keyframes, deltas and the day rollover, saved in batches through a TimelineStorage. */
export class TimelineRecorder {
  private readonly storage: TimelineStorage;
  private readonly now: () => number;
  private readonly isDemo: (id: string) => boolean;
  private readonly keyframeMs: number;
  private readonly throttleMs: number;
  private readonly softBytes: number;
  private readonly hardBytes: number;
  private readonly slowThrottleMs: number;
  private readonly slowKeyframeMs: number;
  private readonly retentionDays: number;
  private readonly retryMs: number;

  /** Last state received. */
  private latest: TimelineFrame | null = null;
  /** State that what was written rebuilds up to the last record. */
  private written: TimelineFrame | null = null;
  private day: string | null = null;
  private bytes = 0;
  /** What the storage already had of the day the server started on (see `init`). */
  private initial: { day: string; bytes: number } | null = null;
  private lastKeyAt = 0;
  private lastDeltaAt = 0;
  private pending = false;
  private needKeyframe = true;
  private booted = false;
  /** The day reached the limit: nothing more until the rollover. */
  private limited = false;
  private failedAt: number | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Records not yet sent to the storage. */
  private buffer: TimelineRow[] = [];
  /** One storage operation at a time, in the order they were asked for. */
  private queue: Promise<void> = Promise.resolve();

  constructor(opts: TimelineRecorderOptions) {
    this.storage = opts.storage;
    this.now = opts.now ?? Date.now;
    this.isDemo = opts.isDemo ?? isDemoId;
    this.keyframeMs = opts.keyframeMs ?? KEYFRAME_MS;
    this.throttleMs = opts.throttleMs ?? THROTTLE_MS;
    this.softBytes = opts.softBytes ?? SOFT_LIMIT_BYTES;
    this.hardBytes = opts.hardBytes ?? HARD_LIMIT_BYTES;
    this.slowThrottleMs = opts.slowThrottleMs ?? SLOW_THROTTLE_MS;
    this.slowKeyframeMs = opts.slowKeyframeMs ?? SLOW_KEYFRAME_MS;
    this.retentionDays = opts.retentionDays ?? RETENTION_DAYS;
    this.retryMs = opts.retryMs ?? RETRY_MS;
  }

  /**
   * Before recording: reads the size of today (a server restarted in the middle of the day goes on from where it stopped,
   * and past the hard limit it stays stopped until the rollover). Without this the day starts at zero.
   */
  async init(): Promise<void> {
    const day = dayKey(this.now());
    try {
      this.initial = { day, bytes: await this.storage.dayBytes(day) };
    } catch (err) {
      log.warnOnce('timeline-init', `could not read the size of today's timeline (${errMsg(err)}); counting from zero.`);
    }
  }

  /** Internal clock: pending deltas (throttle), periodic keyframes and the day rollover. */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref?.();
  }

  /** Stops the clock and marks the end in the day (the player shows "no data" after that). Wait before closing the database. */
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const now = this.now();
    if (this.written && !this.limited && this.day === dayKey(now) && this.failedAt === null) {
      if (this.pending) this.writeDelta(now);
      this.append({ t: 'end', at: now });
    }
    await this.flush();
  }

  /** New Office snapshot (the hub calls it on every commit with a change). */
  ingest(snap: OfficeSnapshot): void {
    try {
      this.latest = compactSnapshot(snap, this.isDemo);
      this.pending = true;
    } catch (err) {
      log.warnOnce(`timeline-ingest:${errMsg(err)}`, `snapshot ignored by the timeline: ${errMsg(err)}`);
      return;
    }
    this.tick();
  }

  tick(): void {
    try {
      this.pump();
      this.send();
    } catch (err) {
      log.warnOnce(`timeline-tick:${errMsg(err)}`, `timeline recorder failed: ${errMsg(err)}`);
    }
  }

  /** Resolves when everything written so far has reached the storage (tests, shutdown). */
  flush(): Promise<void> {
    this.send(true);
    return this.queue;
  }

  /** For the tests and /api/health. */
  get state(): { day: string | null; bytes: number; limited: boolean; failing: boolean; slow: boolean } {
    return { day: this.day, bytes: this.bytes, limited: this.limited, failing: this.failedAt !== null, slow: this.bytes >= this.softBytes };
  }

  // ---------------------------------------------------------------- internals

  private pump(): void {
    if (!this.latest) return;
    const now = this.now();
    if (this.failedAt !== null && now - this.failedAt < this.retryMs) return;
    const day = dayKey(now);
    if (day !== this.day) this.openDay(day);
    if (this.limited) return;
    if (this.bytes >= this.hardBytes) return this.hitLimit(now);
    const slow = this.bytes >= this.softBytes;
    const every = slow ? this.slowKeyframeMs : this.keyframeMs;
    if (this.needKeyframe || !this.written || now - this.lastKeyAt >= every) {
      this.writeKeyframe(now, every);
      return;
    }
    if (this.pending && now - this.lastDeltaAt >= (slow ? this.slowThrottleMs : this.throttleMs)) this.writeDelta(now);
  }

  private openDay(day: string): void {
    this.day = day;
    this.written = null;
    this.needKeyframe = true;
    this.bytes = this.initial?.day === day ? this.initial.bytes : 0;
    // Server restarted after the limit: stays stopped until the rollover (the 'end' is already in the day).
    this.limited = this.bytes >= this.hardBytes;
    this.prune(day);
  }

  private writeKeyframe(now: number, every: number): void {
    const latest = this.latest!;
    if (!this.append(keyframeOf(latest, now, every, !this.booted))) return;
    this.booted = true;
    this.written = latest;
    this.lastKeyAt = now;
    this.lastDeltaAt = now;
    this.pending = false;
    this.needKeyframe = false;
  }

  private writeDelta(now: number): void {
    const latest = this.latest!;
    this.pending = false;
    const changes = this.written ? diffFrames(this.written, latest) : null;
    if (!changes) return;
    if (!this.append({ t: 'd', at: now, ...changes })) return;
    this.written = latest;
    this.lastDeltaAt = now;
  }

  private hitLimit(now: number): void {
    this.limited = true;
    this.append({ t: 'end', at: now, reason: 'limit' });
    log.warn(`timeline of ${this.day} reached ${Math.round(this.bytes / 1024 / 1024)} MB: recording stops until the day changes.`);
  }

  /** Puts the record in the send queue. Returns false if no day is open (nothing to write). */
  private append(rec: TimelineRecord): boolean {
    if (!this.day) return false;
    const bytes = Buffer.byteLength(JSON.stringify(rec)) + 1;
    this.buffer.push({ day: this.day, at: rec.at, record: rec, bytes });
    this.bytes += bytes;
    return true;
  }

  /**
   * Sends what is in the queue to the storage, in a batch and in order. On failure the batch is lost (as the disk used to lose it):
   * warns once, waits `retryMs` and comes back with a keyframe, which rebuilds the state without the missing deltas.
   */
  private send(force = false): void {
    if (!this.buffer.length) return;
    if (!force && this.failedAt !== null && this.now() - this.failedAt < this.retryMs) return;
    this.queue = this.queue.then(async () => {
      const batch = this.buffer.splice(0);
      if (!batch.length) return;
      try {
        await this.storage.append(batch);
      } catch (err) {
        this.failedAt = this.now();
        this.needKeyframe = true;
        log.warnOnce(
          'timeline-write',
          `could not save the timeline (${errMsg(err)}); trying again in ${Math.round(this.retryMs / 1000)} s.`,
        );
        return;
      }
      if (this.failedAt !== null) {
        this.failedAt = null;
        log.clearOnce('timeline-write');
        log.info('timeline: recording again.');
      }
    });
  }

  /** Deletes the days outside the retention. */
  private prune(today: string): void {
    if (!(this.retentionDays > 0) || !Number.isFinite(this.retentionDays)) return;
    const oldest = shiftDay(today, -(this.retentionDays - 1));
    this.queue = this.queue
      .then(() => this.storage.pruneBefore(oldest))
      .catch((err) => log.warnOnce('timeline-prune', `could not delete old timeline days (${errMsg(err)}).`));
  }
}
