// The per-minute summary of a recorded day and the peaks picked from it.
import { describe, expect, it } from 'vitest';
import type { TimelineAgent, TimelineRecord } from '../../../shared/timeline/timeline.module';
import { buildBuckets, BUCKET_MS, findPeaks, isVisible, silenceLimitMs, type TimelineBucket } from './timeline-buckets.module';

const T0 = Date.UTC(2026, 9, 7, 12, 0, 0);
const agent = (id: string, status: string, demo?: true): TimelineAgent =>
  ({ id, status, ...(demo ? { demo } : {}) }) as unknown as TimelineAgent;
const keyframe = (at: number, agents: TimelineAgent[]): TimelineRecord =>
  ({ t: 'k', at, v: 1, every: 300_000, rooms: [], agents, accounts: [] }) as TimelineRecord;

describe('buildBuckets', () => {
  const view = { includeDemo: true };

  it('is empty without records', () => {
    expect(buildBuckets([], { from: 0, to: 0 }, view)).toEqual([]);
  });

  it('counts present, working and waiting agents per minute and holds them until the next record', () => {
    const records = [
      keyframe(T0, [agent('ana', 'working'), agent('bia', 'waiting'), agent('caio', 'offline')]),
      keyframe(T0 + 3 * BUCKET_MS, [agent('ana', 'idle')]),
      keyframe(T0 + 4 * BUCKET_MS, [agent('ana', 'idle')]),
    ];
    const buckets = buildBuckets(records, { from: T0, to: T0 + 4 * BUCKET_MS }, view);
    expect(buckets).toHaveLength(5);
    expect(buckets[0]).toMatchObject({ present: 2, working: 1, waiting: 1 });
    expect(buckets[2]).toMatchObject({ present: 2, working: 1, waiting: 1 });
    expect(buckets[4]).toMatchObject({ present: 1, working: 0, waiting: 0 });
  });

  it('hides demo agents when the view excludes them', () => {
    const records = [keyframe(T0, [agent('ana', 'working', true)])];
    expect(buildBuckets(records, { from: T0, to: T0 }, { includeDemo: false })[0].present).toBe(0);
    expect(buildBuckets(records, { from: T0, to: T0 }, view)[0].present).toBe(1);
  });

  it('an end marker empties the minutes after it', () => {
    const records = [
      keyframe(T0, [agent('ana', 'working')]),
      { t: 'end', at: T0 + BUCKET_MS },
      keyframe(T0 + 3 * BUCKET_MS, [agent('ana', 'working')]),
    ] as TimelineRecord[];
    const buckets = buildBuckets(records, { from: T0, to: T0 + 3 * BUCKET_MS }, view);
    expect(buckets.map((bucket) => bucket.working)).toEqual([1, 1, 0, 1]);
  });
});

describe('findPeaks', () => {
  const bucket = (minute: number, working: number, present = working): TimelineBucket => ({
    at: minute * BUCKET_MS,
    working,
    present,
    waiting: 0,
  });

  it('picks the busiest minutes, spaced apart, in chronological order', () => {
    const buckets = [bucket(0, 1), bucket(1, 5), bucket(2, 4), bucket(40, 3), bucket(90, 2)];
    const peaks = findPeaks(buckets, 100 * BUCKET_MS);
    expect(peaks.map((peak) => peak.at / BUCKET_MS)).toEqual([1, 40, 90]);
  });

  it('keeps at most four peaks and ignores minutes without work', () => {
    const buckets = Array.from({ length: 10 }, (_, minute) => bucket(minute * 100, minute === 0 ? 0 : minute));
    expect(findPeaks(buckets, 1_000 * BUCKET_MS)).toHaveLength(4);
  });
});

describe('helpers', () => {
  it('silence limit is 1.5 keyframe intervals plus a minute', () => {
    expect(silenceLimitMs(300_000)).toBe(510_000);
  });

  it('demo entries show only when the view includes them', () => {
    expect(isVisible(true, { includeDemo: false })).toBe(false);
    expect(isVisible(true, { includeDemo: true })).toBe(true);
    expect(isVisible(undefined, { includeDemo: false })).toBe(true);
  });
});
