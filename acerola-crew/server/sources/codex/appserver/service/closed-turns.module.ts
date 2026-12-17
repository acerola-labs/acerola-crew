// The turns the Crew knows are closed, per account: thread -> when it closed, or null (closed, with no deadline armed: a listing
// saw the thread unloaded; the deadline arms when it is subscribed again). Outside the connection: survives reconnection.
import { UNSUBSCRIBE_AFTER_MS } from './constants.data';

/** The closed turns of every account, and the deadline rules that go with them. */
export class ClosedTurns {
  private readonly byAccount = new Map<string, Map<string, number | null>>();

  /** The turn closed: starts the deadline, unless one is already running (a second "closed" does not postpone it). */
  close(account: string, threadId: string, now: number): void {
    const closed = this.byAccount.get(account) ?? new Map<string, number | null>();
    if (typeof closed.get(threadId) !== 'number') closed.set(threadId, now);
    this.byAccount.set(account, closed);
  }

  /** The turn reopened (or the thread was loaded again): cancels the unsubscribe. */
  reopen(account: string, threadId: string): void {
    const closed = this.byAccount.get(account);
    if (!closed) return;
    closed.delete(threadId);
    if (closed.size === 0) this.byAccount.delete(account);
  }

  /** The turn closed UNSUBSCRIBE_AFTER_MS ago or more (and did not reopen): the Crew neither subscribes to nor holds the thread. */
  isIdle(account: string, threadId: string, now: number): boolean {
    const closedAt = this.byAccount.get(account)?.get(threadId);
    return typeof closedAt === 'number' && now - closedAt >= UNSUBSCRIBE_AFTER_MS;
  }

  /** Whether the turn is known as closed, with or without a deadline. */
  has(account: string, threadId: string): boolean {
    return this.byAccount.get(account)?.has(threadId) ?? false;
  }

  /** Closed turn with no deadline armed (a listing saw the thread unloaded). */
  isUnarmed(account: string, threadId: string): boolean {
    return this.byAccount.get(account)?.get(threadId) === null;
  }

  /** Arms the deadline of a closed turn that has none. */
  arm(account: string, threadId: string, now: number): void {
    this.byAccount.get(account)?.set(threadId, now);
  }

  /** Thread of a known closed turn loaded again: the expired or unarmed deadline restarts now. Without a mark, nothing. */
  rearm(account: string, threadId: string, now: number): void {
    const closed = this.byAccount.get(account);
    const closedAt = closed?.get(threadId);
    if (!closed || closedAt === undefined) return;
    if (closedAt === null || now - closedAt >= UNSUBSCRIBE_AFTER_MS) closed.set(threadId, now);
  }

  /**
   * Closed turns of threads the daemon has already unloaded stay without a deadline (the turn remains closed): the deadline arms
   * again when the thread is subscribed again (thread/started, or the listing and maintain).
   */
  forgetUnloaded(account: string, loaded: ReadonlySet<string>): void {
    const closed = this.byAccount.get(account);
    if (!closed) return;
    for (const threadId of [...closed.keys()]) if (!loaded.has(threadId)) closed.set(threadId, null);
  }

  /** Forgets everything about an account (it left the list). */
  dropAccount(account: string): void {
    this.byAccount.delete(account);
  }

  /** Forgets everything (the service stopped). */
  clear(): void {
    this.byAccount.clear();
  }
}
