// Joining an account's daemon: checking that it is running, opening the proxy and wiring the client to the service.
import { join } from 'node:path';
import { tr } from '../../../../../shared/i18n.module';
import { errMsg, log } from '../../../../log.module';
import { CodexAppServerClient, type ApprovalRequest } from '../client.module';
import { onApproval, onResolved } from './approval.module';
import { BACKOFF_MIN_MS, DISCOVERY_MS, HANDSHAKE_TIMEOUT_MS } from './constants.data';
import { backoff, onReady } from './lifecycle.module';
import { daemonRunning, isDirectory, spawnCodexProxy } from './proxy.module';
import { forgetThread } from './threads.module';
import type { AccountState, CodexProxy, Conn, ServiceContext } from './types.type';

/** The state of a new account: no connection, nothing to wait for. */
export function newAccountState(id: string, home: string): AccountState {
  return { id, home, checking: false, retryAt: 0, backoffMs: BACKOFF_MIN_MS };
}

/** Opens the account's proxy; a failure to open is logged once and schedules the next attempt. */
function openProxy(ctx: ServiceContext, accountState: AccountState, bin: string): CodexProxy | undefined {
  try {
    return (ctx.opts.spawnProxy ?? spawnCodexProxy)(bin, accountState.home);
  } catch (err) {
    log.warnOnce(
      `codex-appserver-spawn:${errMsg(err)}`,
      tr('Codex ({0}): não consegui abrir o proxy do app-server ({1}).', [accountState.id, errMsg(err)]),
    );
    backoff(ctx, accountState);
    return undefined;
  }
}

/** A connection that is not ready yet: nothing subscribed, nothing open. */
function newConn(client: CodexAppServerClient, proxy: CodexProxy): Conn {
  return {
    client,
    proxy,
    ready: false,
    closed: false,
    owned: new Set(),
    activeAt: new Map(),
    resuming: new Set(),
    retry: new Map(),
    notDaemon: new Set(),
    open: new Map(),
    discovered: false,
    listing: false,
    listAt: 0,
    listWarned: false,
  };
}

/** A thread another client has just loaded. */
function onThreadStarted(ctx: ServiceContext, accountState: AccountState, conn: Conn, threadId: string): void {
  // A thread of a known closed turn (its deadline expired, or was left unarmed): another client has just loaded it. The
  // deadline restarts now, instead of disappearing: the thread is subscribed and, with no new turn, releases UNSUBSCRIBE_AFTER_MS
  // later (the "closed" does not come again). With the deadline still running, nothing changes (the daemon may announce
  // thread/started to whoever resumes the thread). Without a mark, none is created: the turn may be open.
  ctx.closedTurns.rearm(accountState.id, threadId, ctx.now());
  ctx.resume(accountState, conn, threadId);
}

/** Listens to what the client reports: approvals, thread events and the end of the connection. */
function wireClient(ctx: ServiceContext, accountState: AccountState, conn: Conn): void {
  const { client } = conn;
  client.on('close', (reason: string) => ctx.drop(accountState, conn, reason));
  client.on('approval', (req: ApprovalRequest) => ctx.guard(() => onApproval(ctx, accountState, conn, req)));
  client.on('approvalResolved', (payload: { requestId: string | number }) =>
    ctx.guard(() => onResolved(ctx, accountState, conn, payload.requestId)),
  );
  client.on('threadStarted', (threadId: string) => ctx.guard(() => onThreadStarted(ctx, accountState, conn, threadId)));
  client.on('threadClosed', (threadId: string) => ctx.guard(() => forgetThread(conn, threadId)));
  client.on('threadActivity', (threadId: string) => {
    if (conn.owned.has(threadId)) conn.activeAt.set(threadId, ctx.now());
  });
}

/** Connects to the account's daemon through the proxy; the connection is ready when the handshake finishes. */
function connect(ctx: ServiceContext, accountState: AccountState, bin: string): void {
  const proxy = openProxy(ctx, accountState, bin);
  if (!proxy) return;
  const client = new CodexAppServerClient({
    input: proxy.stdout,
    output: proxy.stdin,
    clientName: 'crew',
    version: ctx.opts.version ?? '0.0.0',
  });
  const conn = newConn(client, proxy);
  accountState.conn = conn;
  // Before the events (a proxy that already exited calls 'exit' right away): the drop clears the deadline.
  const handshakeMs = ctx.opts.handshakeTimeoutMs ?? HANDSHAKE_TIMEOUT_MS;
  conn.handshakeTimer = setTimeout(
    () => ctx.guard(() => ctx.drop(accountState, conn, tr('sem handshake em {0} s', [handshakeMs / 1000]))),
    handshakeMs,
  );
  conn.handshakeTimer.unref?.();
  proxy.on('exit', () => ctx.drop(accountState, conn, tr('o proxy do app-server saiu')));
  wireClient(ctx, accountState, conn);
  client.start().then(
    () => ctx.guard(() => onReady(ctx, accountState, conn)),
    () => {
      // The client's 'close' has already handled the drop.
    },
  );
}

/** Starts the daemon check; a check that throws counts as "not running". */
function startDaemonCheck(ctx: ServiceContext, accountState: AccountState, bin: string): Promise<boolean> {
  try {
    return (ctx.opts.daemonCheck ?? daemonRunning)(bin, accountState.home);
  } catch {
    return Promise.resolve(false);
  }
}

/** The daemon check finished: connects if it is running (and nothing changed meanwhile), else looks again later. */
function onDaemonChecked(ctx: ServiceContext, accountState: AccountState, bin: string, running: boolean): void {
  accountState.checking = false;
  if (ctx.isStopped() || ctx.states.get(accountState.id) !== accountState || accountState.conn) return;
  if (running) ctx.guard(() => connect(ctx, accountState, bin));
  else accountState.retryAt = ctx.now() + DISCOVERY_MS;
}

/** Looks for the account's daemon: a cheap folder check first, then `daemon version`; connects only if it is running. */
export function checkDaemon(ctx: ServiceContext, accountState: AccountState, bin: string): void {
  // Cheap pre-filter: without the socket folder there is no daemon (and no process is opened).
  if (!isDirectory(join(accountState.home, 'app-server-control'))) {
    accountState.retryAt = ctx.now() + DISCOVERY_MS;
    return;
  }
  accountState.checking = true;
  void startDaemonCheck(ctx, accountState, bin)
    .catch(() => false)
    .then((running) => onDaemonChecked(ctx, accountState, bin, running));
}
