// Timelapse bookkeeping: while an alternative source (ui/timelapse.ts) feeds the store, the live snapshots are kept aside,
// with the time they arrived, so going back to live can resume from the latest one.
import type { OfficeSnapshot } from '../../../../shared/types.type';

/** Keeps the last live snapshot while a replay is on. */
export class ReplayTracker {
  private on = false;
  private live: { snapshot: OfficeSnapshot; arrivedAt: number } | null = null;

  /** Is a replay on? */
  get active(): boolean {
    return this.on;
  }

  /** The last live snapshot kept during the replay (null when there was none). */
  get liveSnapshot(): OfficeSnapshot | null {
    return this.live?.snapshot ?? null;
  }

  /** Turns the replay on (if it is not yet), keeping the snapshot that was live until now. */
  begin(liveNow: OfficeSnapshot | null): void {
    if (this.on) return;
    this.on = true;
    this.live = liveNow ? { snapshot: liveNow, arrivedAt: Date.now() } : null;
  }

  /** Remembers a live snapshot that arrived during the replay. */
  keep(snapshot: OfficeSnapshot): void {
    this.live = { snapshot, arrivedAt: Date.now() };
  }

  /**
   * Turns the replay off. Returns the snapshot to go back to (`serverTime` advanced by the time it was kept: the UI sets its
   * clock from the snapshot that just arrived), or null when there was no live snapshot. `undefined` when no replay was on.
   */
  end(): OfficeSnapshot | null | undefined {
    if (!this.on) return undefined;
    this.on = false;
    const live = this.live;
    this.live = null;
    return live ? { ...live.snapshot, serverTime: live.snapshot.serverTime + (Date.now() - live.arrivedAt) } : null;
  }
}
