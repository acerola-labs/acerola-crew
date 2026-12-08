// Long wait of the rounds of the host helper (scripts/codex-bridge.ts): instead of asking every half second, it asks with
// `?wait=1` and the response stays parked here until work arrives (or until HOST_WAIT_MS). While it waits, the helper
// counts as present.

/** How long a round stays parked waiting for work (the helper asks again right after). */
export const HOST_WAIT_MS = 20_000;

/** Parks the helper's poll rounds until work arrives, and tracks whether the helper is present. */
export class HostWait {
  private readonly waiters = new Set<() => void>();
  private seenAt = -Infinity;

  constructor(
    private readonly presenceMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** The helper is waiting now or was seen less than `presenceMs` ago. */
  present(): boolean {
    return this.waiters.size > 0 || this.now() - this.seenAt <= this.presenceMs;
  }

  seen(): void {
    this.seenAt = this.now();
  }

  /** Work arrived: releases whoever waits. */
  wake(): void {
    const list = [...this.waiters];
    this.waiters.clear();
    for (const done of list) done();
  }

  /** Waits for wake(), `waitMs` or `signal` (the helper's connection dropped). */
  wait(waitMs: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted || waitMs <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', done);
        this.waiters.delete(done);
        this.seen();
        resolve();
      };
      const timer = setTimeout(done, waitMs);
      timer.unref?.();
      signal?.addEventListener('abort', done, { once: true });
      this.waiters.add(done);
    });
  }
}

/**
 * Poll round with wait: returns what `take` has right away; if it is empty, waits for work and tries again. With the
 * connection dropped in the middle, returns empty without taking anything from the queue.
 */
export async function pollWithWait<T>(wait: HostWait, take: () => T[], waitMs: number, signal?: AbortSignal): Promise<T[]> {
  wait.seen();
  const now = take();
  if (now.length || waitMs <= 0) return now;
  await wait.wait(waitMs, signal);
  return signal?.aborted ? [] : take();
}
