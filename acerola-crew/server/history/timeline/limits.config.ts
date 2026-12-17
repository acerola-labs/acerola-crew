// Intervals and limits of the timeline recorder, and the options that override them.
import type { TimelineStorage } from './storage.type';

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

/** The limits the recorder runs with. */
export interface TimelineLimits {
  keyframeMs: number;
  throttleMs: number;
  softBytes: number;
  hardBytes: number;
  slowThrottleMs: number;
  slowKeyframeMs: number;
  retentionDays: number;
  retryMs: number;
}

/** The limits the options asked for, or the defaults. */
export function resolveLimits(opts: TimelineRecorderOptions): TimelineLimits {
  return {
    keyframeMs: opts.keyframeMs ?? KEYFRAME_MS,
    throttleMs: opts.throttleMs ?? THROTTLE_MS,
    softBytes: opts.softBytes ?? SOFT_LIMIT_BYTES,
    hardBytes: opts.hardBytes ?? HARD_LIMIT_BYTES,
    slowThrottleMs: opts.slowThrottleMs ?? SLOW_THROTTLE_MS,
    slowKeyframeMs: opts.slowKeyframeMs ?? SLOW_KEYFRAME_MS,
    retentionDays: opts.retentionDays ?? RETENTION_DAYS,
    retryMs: opts.retryMs ?? RETRY_MS,
  };
}
