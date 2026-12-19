// Which threads the daemon has loaded: the listing that finds them, and the per-tick upkeep (deadlines, retries).
import { tr } from '../../../../../shared/i18n.module';
import { errMsg } from '../../../../log.module';
import { DISCOVERY_MS, STALE_RELEASE_MS } from './constants.data';
import { releaseThread } from './threads.module';
import type { AccountState, Conn, ServiceContext, ThreadRef } from './types.type';

/** The thread listed as loaded: the retries that came due are tried, the ones no longer loaded are given up. */
function onListed(ctx: ServiceContext, accountState: AccountState, conn: Conn, ids: string[]): void {
  conn.listing = false;
  if (conn.closed) return;
  const now = ctx.now();
  const loaded = new Set(ids);
  const all = !conn.discovered;
  conn.discovered = true;
  conn.listAt = 0;
  ctx.closedTurns.forgetUnloaded(accountState.id, loaded);
  for (const [threadId, dueAt] of [...conn.retry]) {
    if (!loaded.has(threadId)) conn.retry.delete(threadId);
    else if (now >= dueAt) ctx.resume(accountState, conn, threadId);
  }
  if (all) for (const id of ids) ctx.resume(accountState, conn, id);
}

/** The listing failed with the connection up: warns once per connection and waits DISCOVERY_MS before listing again. */
function onListFailed(ctx: ServiceContext, accountState: AccountState, conn: Conn, err: unknown): void {
  conn.listing = false;
  if (conn.closed) return;
  conn.listAt = ctx.now() + DISCOVERY_MS;
  if (conn.listWarned) return;
  conn.listWarned = true;
  ctx.say(
    tr(
      'Codex ({0}): o thread/loaded/list falhou ({1}); tento de novo em {2} s. Até lá, só as threads que começarem agora entram no canal paralelo.',
      [accountState.id, errMsg(err), DISCOVERY_MS / 1000],
    ),
  );
}

/**
 * thread/loaded/list (one at a time) and resume of what is loaded: everything at the discovery; afterwards, only the retries
 * that came due. A retry of a thread that is no longer loaded: gives up (the resume would make the daemon load it again). A
 * failure with the connection up (the RpcPeer request deadline, a daemon error): warns once per connection and lists again after
 * DISCOVERY_MS, without losing the retries and without dropping the connection (with an unknown method, reconnecting would not
 * help). If the connection dropped in the middle, the reconnection lists again.
 */
export function listLoaded(ctx: ServiceContext, accountState: AccountState, conn: Conn): void {
  if (conn.listing || conn.closed) return;
  conn.listing = true;
  conn.client.listLoadedThreads().then(
    (ids) => ctx.guard(() => onListed(ctx, accountState, conn, ids)),
    (err) => ctx.guard(() => onListFailed(ctx, accountState, conn, err)),
  );
}

/** Upkeep of one subscribed thread: arms a missing deadline, or lets go of it when its deadline passed or it went silent. */
function maintainThread(ctx: ServiceContext, { accountState, conn, threadId }: ThreadRef, now: number): void {
  const account = accountState.id;
  if (ctx.closedTurns.isUnarmed(account, threadId)) ctx.closedTurns.arm(account, threadId, now);
  else if (ctx.closedTurns.isIdle(account, threadId, now)) releaseThread(conn, threadId);
  else if (!ctx.closedTurns.has(account, threadId) && now - (conn.activeAt.get(threadId) ?? now) >= STALE_RELEASE_MS) {
    releaseThread(conn, threadId);
    ctx.say(
      tr(
        'Codex ({0}): uma thread assinada ficou {1} min com o turno aberto e sem nenhum evento (o terminal fechou?); o Crew a soltou, e os pedidos dela voltam ao hook ({2}).',
        [account, STALE_RELEASE_MS / 60_000, threadId],
      ),
    );
  }
}

/**
 * Connection ready, on every tick: arms the deadline of the subscribed threads of a closed turn with no deadline (subscribed by
 * the listing, without thread/started), unsubscribes those whose turn has been closed for UNSUBSCRIBE_AFTER_MS and those with an
 * open turn and no event for STALE_RELEASE_MS, and lists again (a discovery that failed, retries that came due).
 */
export function maintain(ctx: ServiceContext, accountState: AccountState, conn: Conn, now: number): void {
  for (const threadId of [...conn.owned]) maintainThread(ctx, { accountState, conn, threadId }, now);
  if (now < conn.listAt) return;
  if (!conn.discovered || [...conn.retry.values()].some((dueAt) => now >= dueAt)) listLoaded(ctx, accountState, conn);
}
