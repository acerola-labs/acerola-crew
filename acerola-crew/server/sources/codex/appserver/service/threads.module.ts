// The threads of a connection: subscribing (resume), keeping track of what is subscribed and letting go.
import { tr } from '../../../../../shared/i18n.module';
import { log } from '../../../../log.module';
import type { CodexAppServerClient } from '../client.module';
import { DISCOVERY_MS, RESUME_RETRY_MS } from './constants.data';
import type { AccountState, Conn, ServiceContext, ThreadRef } from './types.type';

/** What the client says about a thread/resume. */
type ResumeResult = Awaited<ReturnType<CodexAppServerClient['resumeThread']>>;

/** The thread is now subscribed on this connection: the no-event deadline starts now. */
export function ownThread(conn: Conn, threadId: string, now: number): void {
  if (!conn.owned.has(threadId)) conn.activeAt.set(threadId, now);
  conn.owned.add(threadId);
}

/** thread/closed: the subscription ended (the client has already closed its open requests through approvalResolved). */
export function forgetThread(conn: Conn, threadId: string): void {
  conn.owned.delete(threadId);
  conn.activeAt.delete(threadId);
  conn.resuming.delete(threadId);
  conn.retry.delete(threadId);
  conn.notDaemon.delete(threadId);
}

/** Turn closed for UNSUBSCRIBE_AFTER_MS: leaves the thread (the client closes its open requests through approvalResolved). */
export function releaseThread(conn: Conn, threadId: string): void {
  forgetThread(conn, threadId);
  void conn.client.unsubscribe(threadId);
}

/** Daemon error (or no answer): the thread does not join the channel until it works; one line per account and thread. */
function retryLater(ctx: ServiceContext, { accountState, conn, threadId }: ThreadRef, result: ResumeResult): void {
  if (result === 'error')
    log.warnOnce(
      `codex-appserver-resume:${accountState.id}:${threadId}`,
      tr('Codex ({0}): o thread/resume de uma thread falhou ({1}); os pedidos dela seguem com o hook e tento de novo a cada {2} s.', [
        accountState.id,
        threadId,
        DISCOVERY_MS / 1000,
      ]),
    );
  conn.retry.set(threadId, ctx.now() + (result === 'no-rollout' ? RESUME_RETRY_MS : DISCOVERY_MS));
}

/** What the answer to the resume changes: subscribed, left to the hook for good, or tried again later. */
function onResumed(ctx: ServiceContext, thread: ThreadRef, result: ResumeResult): void {
  const { conn, threadId } = thread;
  // Not in `resuming` anymore = the thread closed (or the connection dropped) in the middle: the result no longer counts.
  if (!conn.resuming.delete(threadId) || conn.closed) return;
  if (result === 'ok') ownThread(conn, threadId, ctx.now());
  else if (result === 'not-daemon') conn.notDaemon.add(threadId);
  else retryLater(ctx, thread, result);
}

/** Subscribes a loaded thread (only the caller knows: it came from the current thread/loaded/list or from thread/started). */
export function resumeThread(ctx: ServiceContext, accountState: AccountState, conn: Conn, threadId: string): void {
  // Leaves the retries before any exit: a retry that came due and was left over (thread already subscribed, from another writer,
  // or of a closed turn) would make it list on every tick.
  conn.retry.delete(threadId);
  if (conn.closed || conn.owned.has(threadId) || conn.resuming.has(threadId) || conn.notDaemon.has(threadId)) return;
  // Turn closed for UNSUBSCRIBE_AFTER_MS: does not hold the thread (subscribes again when the turn reopens).
  if (ctx.closedTurns.isIdle(accountState.id, threadId, ctx.now())) return;
  conn.resuming.add(threadId);
  void conn.client.resumeThread(threadId).then((result) => ctx.guard(() => onResumed(ctx, { accountState, conn, threadId }, result)));
}
