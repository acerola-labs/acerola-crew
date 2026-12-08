// Timelapse bookkeeping: the live snapshot is kept aside and resumed with its clock advanced.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OfficeSnapshot } from '../../../shared/types.type';
import { ReplayTracker } from './store-replay.module';

const snapshot = (rev: number, serverTime = 0): OfficeSnapshot =>
  ({
    rev,
    serverTime,
    rooms: [],
    agents: [],
    accounts: [],
    meta: { demo: false, sources: [], startedAt: 1, version: 't' },
  }) as OfficeSnapshot;

describe('ReplayTracker', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('is off until begin() and keeps the snapshot that was live', () => {
    const tracker = new ReplayTracker();
    expect(tracker.active).toBe(false);
    tracker.begin(snapshot(1));
    expect(tracker.active).toBe(true);
    expect(tracker.liveSnapshot?.rev).toBe(1);
  });

  it('a second begin() does not replace the kept snapshot', () => {
    const tracker = new ReplayTracker();
    tracker.begin(snapshot(1));
    tracker.begin(snapshot(2));
    expect(tracker.liveSnapshot?.rev).toBe(1);
  });

  it('end() resumes the latest live snapshot with serverTime advanced by the time kept', () => {
    vi.setSystemTime(10_000);
    const tracker = new ReplayTracker();
    tracker.begin(snapshot(1, 500));
    tracker.keep(snapshot(2, 600));
    vi.setSystemTime(12_000);
    const resumed = tracker.end();
    expect(resumed).toMatchObject({ rev: 2, serverTime: 2_600 });
    expect(tracker.active).toBe(false);
  });

  it('end() is null when nothing live was kept, and undefined when no replay was on', () => {
    const tracker = new ReplayTracker();
    expect(tracker.end()).toBeUndefined();
    tracker.begin(null);
    expect(tracker.end()).toBeNull();
  });
});
