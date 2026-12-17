// The open requests and their lifecycle: ids, long-poll waiters, and the outcome that closes a request.
import { randomBytes } from 'node:crypto';
import { WAIT_MAX_MS } from './limits.data';
import type { OfficeLike, Pending, ReleaseReason, WaitResult, Waiter } from './types.type';

/** A wait for a decision: the answer to come, and how to turn the wait off. */
export interface WaitHandle {
  result: Promise<WaitResult>;
  cancel: () => void;
}

/** Owns the pending requests of the registry: keeps them, hands out ids, resolves and releases them, and serves the long-polls. */
export class RequestStore {
  /** Requests by id (open ones, and decided ones that wait for the hook to come and collect them). */
  readonly pending = new Map<string, Pending>();
  /** ParallelRequestInput.key → id of the open 'parallel' request. */
  private readonly byKey = new Map<string, string>();
  private seq = 0;

  constructor(
    private readonly now: () => number,
    private readonly office: OfficeLike,
  ) {}

  /** Open requests (without a decision). */
  get size(): number {
    let count = 0;
    for (const request of this.pending.values()) if (!request.outcome) count++;
    return count;
  }

  /** A new request id: time, sequence and a random part. */
  newId(now: number): string {
    return `p-${now.toString(36)}-${++this.seq}-${randomBytes(9).toString('base64url')}`;
  }

  /** The id of the open 'parallel' request with this key. */
  idOfKey(key: string): string | undefined {
    return this.byKey.get(key);
  }

  /** Remembers the id of the 'parallel' request with this key. */
  bindKey(key: string, id: string): void {
    this.byKey.set(key, id);
  }

  /** Forgets the key (the app-server reuses the requestId). */
  unbindKey(key: string): void {
    this.byKey.delete(key);
  }

  /**
   * Waits for the decision on a request for up to `timeoutMs`. undefined = unknown id (the hook gives up). `cancel`
   * turns the wait off (connection closed). A decision already taken comes back right away.
   */
  wait(id: string, timeoutMs: number): WaitHandle | undefined {
    const request = this.pending.get(id);
    if (!request) return undefined;
    if (request.outcome) {
      const outcome = request.outcome;
      // Delivered: no need to keep it any more.
      this.pending.delete(id);
      return { result: Promise.resolve(outcome), cancel: () => {} };
    }
    let waiter: Waiter | undefined;
    const result = new Promise<WaitResult>((done) => {
      const timer = setTimeout(
        () => this.dropWaiter(request, waiter!, { status: 'pending' }),
        Math.max(0, Math.min(timeoutMs, WAIT_MAX_MS)),
      );
      timer.unref?.();
      waiter = { done, timer };
      request.waiters.add(waiter);
    });
    return { result, cancel: () => waiter && this.dropWaiter(request, waiter) };
  }

  private dropWaiter(request: Pending, waiter: Waiter, result?: WaitResult): void {
    if (!request.waiters.delete(waiter)) return;
    clearTimeout(waiter.timer);
    if (!request.waiters.size) request.idleSince = this.now();
    if (result) waiter.done(result);
  }

  /** Closes the request with the outcome: whoever waits gets it now; otherwise it stays until the hook comes back. */
  resolve(request: Pending, outcome: Exclude<WaitResult, { status: 'pending' }>): void {
    request.outcome = outcome;
    request.resolvedAt = this.now();
    const delivered = request.waiters.size > 0;
    for (const waiter of [...request.waiters]) this.dropWaiter(request, waiter, outcome);
    // Delivered to whoever was waiting: gone already; otherwise it stays stored until the hook comes back (or RESOLVED_KEEP_MS).
    // 'parallel' request: no hook comes to collect it, it goes right away, and the key is freed (the app-server reuses the requestId).
    if (delivered || request.parallel) this.pending.delete(request.info.id);
    if (request.parallel && this.byKey.get(request.parallel.key) === request.info.id) this.byKey.delete(request.parallel.key);
    this.office.markDirty();
  }

  /** Closes the request without a decision (the hook exits and the terminal goes on). */
  release(request: Pending, reason: ReleaseReason): void {
    this.resolve(request, { status: 'released', reason });
  }
}
