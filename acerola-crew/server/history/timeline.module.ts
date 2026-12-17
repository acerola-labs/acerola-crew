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
// The storage contract, the limits and the in-memory storage live in `timeline/`; this file keeps the recorder.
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
import { resolveLimits, type TimelineLimits, type TimelineRecorderOptions } from './timeline/limits.config';
import type { TimelineRow, TimelineStorage } from './timeline/storage.type';

export {
  HARD_LIMIT_BYTES,
  KEYFRAME_MS,
  RETENTION_DAYS,
  RETRY_MS,
  SLOW_KEYFRAME_MS,
  SLOW_THROTTLE_MS,
  SOFT_LIMIT_BYTES,
  THROTTLE_MS,
  type TimelineRecorderOptions,
} from './timeline/limits.config';
export { MemoryTimelineStorage } from './timeline/memory.module';
export type { TimelineDayInfo, TimelineRow, TimelineStorage } from './timeline/storage.type';

const TICK_MS = 500;

/** Records the office timeline: keyframes, deltas and the day rollover, saved in batches through a TimelineStorage. */
export class TimelineRecorder {
  private readonly storage: TimelineStorage;
  private readonly now: () => number;
  private readonly isDemo: (id: string) => boolean;
  private readonly limits: TimelineLimits;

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
    this.limits = resolveLimits(opts);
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
    return {
      day: this.day,
      bytes: this.bytes,
      limited: this.limited,
      failing: this.failedAt !== null,
      slow: this.bytes >= this.limits.softBytes,
    };
  }

  // ---------------------------------------------------------------- internals

  /** After a storage failure it waits `retryMs` before trying again. */
  private waitingToRetry(now: number): boolean {
    return this.failedAt !== null && now - this.failedAt < this.limits.retryMs;
  }

  private pump(): void {
    if (!this.latest) return;
    const now = this.now();
    if (this.waitingToRetry(now)) return;
    const day = dayKey(now);
    if (day !== this.day) this.openDay(day);
    if (this.limited) return;
    if (this.bytes >= this.limits.hardBytes) return this.hitLimit(now);
    this.writeDue(now);
  }

  /** Writes a keyframe when one is due; otherwise the pending delta, when the throttle allows it. */
  private writeDue(now: number): void {
    const slow = this.bytes >= this.limits.softBytes;
    const every = slow ? this.limits.slowKeyframeMs : this.limits.keyframeMs;
    if (this.needKeyframe || !this.written || now - this.lastKeyAt >= every) return this.writeKeyframe(now, every);
    const throttle = slow ? this.limits.slowThrottleMs : this.limits.throttleMs;
    if (this.pending && now - this.lastDeltaAt >= throttle) this.writeDelta(now);
  }

  private openDay(day: string): void {
    this.day = day;
    this.written = null;
    this.needKeyframe = true;
    this.bytes = this.initial?.day === day ? this.initial.bytes : 0;
    // Server restarted after the limit: stays stopped until the rollover (the 'end' is already in the day).
    this.limited = this.bytes >= this.limits.hardBytes;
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
    if (!force && this.waitingToRetry(this.now())) return;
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
          `could not save the timeline (${errMsg(err)}); trying again in ${Math.round(this.limits.retryMs / 1000)} s.`,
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
    const days = this.limits.retentionDays;
    if (!(days > 0) || !Number.isFinite(days)) return;
    const oldest = shiftDay(today, -(days - 1));
    this.queue = this.queue
      .then(() => this.storage.pruneBefore(oldest))
      .catch((err) => log.warnOnce('timeline-prune', `could not delete old timeline days (${errMsg(err)}).`));
  }
}
