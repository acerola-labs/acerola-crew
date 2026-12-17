// The life of a connection: ready, heartbeat, and the end (drop and reconnection backoff).
import { tr } from '../../../../../shared/i18n.module';
import { errMsg, log } from '../../../../log.module';
import { BACKOFF_MAX_MS, BACKOFF_MIN_MS, HEARTBEAT_MS, HEARTBEAT_TIMEOUT_MS } from './constants.data';
import type { AccountState, Conn, ServiceContext } from './types.type';

/** Schedules the next connection attempt of the account and doubles the wait (up to BACKOFF_MAX_MS). */
export function backoff(ctx: ServiceContext, accountState: AccountState): void {
  accountState.retryAt = ctx.now() + accountState.backoffMs;
  accountState.backoffMs = Math.min(accountState.backoffMs * 2, BACKOFF_MAX_MS);
}

/** A ping goes out; with no answer within the deadline the connection drops, and an answer schedules the following ping. */
function ping(ctx: ServiceContext, accountState: AccountState, conn: Conn): void {
  if (conn.closed) return;
  const timeoutMs = ctx.opts.heartbeatTimeoutMs ?? HEARTBEAT_TIMEOUT_MS;
  conn.heartbeatTimer = setTimeout(() => ctx.guard(() => ctx.drop(accountState, conn, tr('o daemon não responde'))), timeoutMs);
  conn.heartbeatTimer.unref?.();
  conn.client.ping().then(
    () =>
      ctx.guard(() => {
        if (conn.closed) return;
        clearTimeout(conn.heartbeatTimer);
        heartbeat(ctx, accountState, conn);
      }),
    (err) => ctx.guard(() => ctx.drop(accountState, conn, tr('o daemon não responde ({0})', [errMsg(err)]))),
  );
}

/**
 * Schedules the next ping (one at a time). Answer: schedules the following one. No answer within the deadline: the connection
 * drops (it closes its cards and kills the proxy through the child process). A ping that fails while the connection is up (no
 * answer within the RpcPeer deadline) also drops it.
 */
function heartbeat(ctx: ServiceContext, accountState: AccountState, conn: Conn): void {
  if (conn.closed) return;
  const intervalMs = ctx.opts.heartbeatMs ?? HEARTBEAT_MS;
  conn.heartbeatTimer = setTimeout(() => ctx.guard(() => ping(ctx, accountState, conn)), intervalMs);
  conn.heartbeatTimer.unref?.();
}

/** The connection is ready (initialize answered): the backoff resets, the threads are listed and the heartbeat starts. */
export function onReady(ctx: ServiceContext, accountState: AccountState, conn: Conn): void {
  if (accountState.conn !== conn || conn.closed) return;
  clearTimeout(conn.handshakeTimer);
  conn.ready = true;
  accountState.backoffMs = BACKOFF_MIN_MS;
  ctx.say(
    tr(
      'Codex ({0}): ligado ao daemon do app-server; os pedidos de aprovação do codex no terminal também podem ser respondidos pelo escritório.',
      [accountState.id],
    ),
  );
  ctx.listLoaded(accountState, conn);
  heartbeat(ctx, accountState, conn);
}

/** Says why a connection ended: a ready one that fell goes to the log; one that never got ready, once per account and reason. */
function reportDrop(ctx: ServiceContext, accountState: AccountState, wasReady: boolean, reason: string): void {
  if (wasReady) {
    ctx.say(tr('Codex ({0}): a conexão com o app-server caiu ({1}); os pedidos voltam ao hook até reconectar.', [accountState.id, reason]));
  } else if (ctx.states.get(accountState.id) === accountState) {
    log.warnOnce(
      `codex-appserver-refused:${accountState.id}:${reason}`,
      tr('Codex ({0}): o app-server não ficou pronto ({1}); os pedidos seguem com o hook e tento de novo.', [accountState.id, reason]),
    );
  }
}

/**
 * End of a connection (only once): closes its requests, kills the proxy and schedules the reconnection. A drop before it is
 * ready (proxy that exited, handshake or initialize refused, handshake deadline) goes to the log once per account and reason,
 * except when the Crew itself closed it (stop, account removed from the list).
 */
export function dropConnection(ctx: ServiceContext, accountState: AccountState, conn: Conn, reason: string): void {
  if (conn.closed) return;
  conn.closed = true;
  clearTimeout(conn.handshakeTimer);
  clearTimeout(conn.heartbeatTimer);
  const wasReady = conn.ready;
  conn.ready = false;
  // The client forgets the requests without emitting the resolved: this connection's cards close here.
  for (const key of conn.open.keys()) ctx.opts.registry.resolveParallel(key);
  conn.open.clear();
  conn.owned.clear();
  conn.activeAt.clear();
  conn.client.close();
  conn.proxy.kill();
  if (accountState.conn !== conn) return;
  accountState.conn = undefined;
  backoff(ctx, accountState);
  if (ctx.isStopped()) return;
  reportDrop(ctx, accountState, wasReady, reason);
}
