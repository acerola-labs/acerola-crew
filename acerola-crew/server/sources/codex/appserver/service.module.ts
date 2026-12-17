// Codex parallel approval channel (spec R2.8 and §8.2, contract C6): per Codex account, it joins the app-server daemon that
// the TUI has already started (it NEVER starts or configures it), subscribes to the daemon's threads (thread/loaded/list and
// thread/started -> thread/resume without overrides), and passes the command and file approval requests to the
// PermissionRegistry ('parallel'). The first answer (office or terminal) wins; serverRequest/resolved closes the card.
//
// - Daemon running: a pre-filter on the <CODEX_HOME>/app-server-control/ folder (the AF_UNIX socket file does not show up for
//   Node on Windows; the folder does), and confirmation by `codex app-server daemon version` (exit code 0). Only then it opens
//   `codex app-server proxy` (relays bytes between stdio and the socket). No shell, no window, with the account's CODEX_HOME in
//   the environment; nothing is written to CODEX_HOME.
// - No daemon: checks again every DISCOVERY_MS. Connection drop (the proxy exited, the daemon restarted, or the daemon did not
//   answer the heartbeat: with the daemon dead, the proxy stays alive and nothing closes): the open requests of that connection
//   close (their resolved will no longer come), owns() turns false (the next request of the thread goes back to the hook), and
//   the reconnection waits from BACKOFF_MIN_MS to BACKOFF_MAX_MS. A proxy that is open without the connection ready within
//   HANDSHAKE_TIMEOUT_MS also drops; a drop before it is ready leaves a line in the log with the reason.
// - owns(): the thread was subscribed on this connection (resume 'ok', or one of its requests arrived: the app-server only sends
//   requests to whoever subscribes to the thread, and it subscribes subagents by itself when they are born with the connection
//   open). 'not-daemon' (another writer, or guardian) stays with the hook; 'no-rollout' (before the first turn) retries after
//   RESUME_RETRY_MS.
// - It never holds a thread the user closed (subscribed, the thread stays loaded in the daemon with the writer lock held): it
//   only subscribes a thread that is in the current thread/loaded/list or that just arrived in thread/started (resuming an
//   unloaded thread would make the daemon load it), and unsubscribes UNSUBSCRIBE_AFTER_MS after its turn closes (setTurnOpen),
//   until the turn reopens. With the turn open and no event from the thread for STALE_RELEASE_MS (the TUI closed in the middle of
//   the turn, waiting for an approval, for example), it also unsubscribes: presence is not a signal, because the Crew's
//   subscription keeps the thread loaded and the lock held.
import { tr } from '../../../../shared/i18n.module';
import type { CodexDecision } from '../../../../shared/types.type';
import { errMsg, log } from '../../../log.module';
import type { ParallelSink } from '../../../permissions/registry.module';
import { ClosedTurns } from './service/closed-turns.module';
import { checkDaemon, newAccountState } from './service/connect.module';
import { TICK_MS } from './service/constants.data';
import { listLoaded, maintain } from './service/discovery.module';
import { dropConnection } from './service/lifecycle.module';
import { resumeThread } from './service/threads.module';
import type { AccountState, CodexAppServerServiceOptions, ServiceContext } from './service/types.type';

export {
  BACKOFF_MAX_MS,
  BACKOFF_MIN_MS,
  DISCOVERY_MS,
  HANDSHAKE_TIMEOUT_MS,
  HEARTBEAT_MS,
  HEARTBEAT_TIMEOUT_MS,
  RESUME_RETRY_MS,
  STALE_RELEASE_MS,
  UNSUBSCRIBE_AFTER_MS,
} from './service/constants.data';
export { daemonRunning, spawnCodexProxy } from './service/proxy.module';
export type { CodexAppServerServiceOptions, CodexProxy } from './service/types.type';

/** Parallel approval channel: joins each account's app-server daemon and hands its approval requests to the permission registry. */
export class CodexAppServerService implements ParallelSink {
  private readonly states = new Map<string, AccountState>();
  /** Closed turns per account. Outside the connection: survives reconnection. */
  private readonly closedTurns = new ClosedTurns();
  private timer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private readonly now: () => number;
  private readonly say: (msg: string) => void;
  private readonly context: ServiceContext;

  constructor(private readonly opts: CodexAppServerServiceOptions) {
    this.now = opts.now ?? Date.now;
    this.say = opts.log ?? ((msg) => log.info(msg));
    this.context = {
      opts,
      closedTurns: this.closedTurns,
      states: this.states,
      now: () => this.now(),
      say: (msg) => this.say(msg),
      guard: (task) => this.guard(task),
      isStopped: () => this.stopped,
      drop: (accountState, conn, reason) => dropConnection(this.context, accountState, conn, reason),
      resume: (accountState, conn, threadId) => resumeThread(this.context, accountState, conn, threadId),
      listLoaded: (accountState, conn) => listLoaded(this.context, accountState, conn),
    };
  }

  start(): void {
    if (this.timer || this.stopped) return;
    if (!this.opts.codexBin) {
      this.say(tr('Codex: sem o binário do Codex (codex no PATH ou CREW_CODEX_BIN): os pedidos do codex no terminal ficam só com o hook.'));
      return;
    }
    this.timer = setInterval(() => this.tick(), this.opts.tickMs ?? TICK_MS);
    this.timer.unref?.();
    this.tick();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const accountState of [...this.states.values()])
      if (accountState.conn) this.context.drop(accountState, accountState.conn, tr('fechada pelo Crew'));
    this.states.clear();
    this.closedTurns.clear();
  }

  /** One cycle: new or removed accounts, the daemon check and new resume attempts. Public for the tests. */
  tick(): void {
    const bin = this.opts.codexBin;
    if (this.stopped || !bin) return;
    try {
      const now = this.now();
      const accounts = this.opts.accounts();
      this.removeGoneAccounts(new Set(accounts.map((account) => account.id)));
      for (const account of accounts) this.tickAccount(this.stateOf(account), bin, now);
    } catch (err) {
      log.warnOnce(`codex-appserver-tick:${errMsg(err)}`, tr('Codex: falha no relógio do canal paralelo ({0}).', [errMsg(err)]));
    }
  }

  decide(key: string, decision: CodexDecision): Promise<'ok' | 'gone' | 'unavailable'> {
    for (const accountState of this.states.values()) {
      const conn = accountState.conn;
      const requestId = conn?.open.get(key);
      if (!conn || requestId === undefined) continue;
      if (!conn.ready || conn.closed) return Promise.resolve('unavailable');
      // The card stays until the resolved: the answer may have lost the race to the terminal.
      conn.client.respond(requestId, decision);
      return Promise.resolve('ok');
    }
    return Promise.resolve('gone');
  }

  owns(account: string, threadId: string): boolean {
    const conn = this.states.get(account)?.conn;
    return !!conn && conn.ready && !conn.closed && conn.owned.has(threadId);
  }

  /**
   * The thread's turn opened or closed (`account` = the account id, the same as in the `<account>:<requestId>` key and the agent's
   * id). Closed: unsubscribes UNSUBSCRIBE_AFTER_MS later (on the tick; its open requests close and the new ones go back to the
   * hook). Open: cancels the unsubscribe; if the thread is not subscribed, lists again and subscribes it only if it is still loaded
   * in the daemon. Also applies without a connection (the next connection respects it).
   */
  setTurnOpen(account: string, threadId: string, open: boolean): void {
    if (this.stopped) return;
    if (!open) this.closedTurns.close(account, threadId, this.now());
    else this.turnOpened(account, threadId);
  }

  /** The turn reopened: the unsubscribe is cancelled; a thread that is not subscribed is listed again and subscribed if still loaded. */
  private turnOpened(account: string, threadId: string): void {
    this.closedTurns.reopen(account, threadId);
    const accountState = this.states.get(account);
    const conn = accountState?.conn;
    if (conn?.owned.has(threadId)) conn.activeAt.set(threadId, this.now());
    if (!accountState || !conn?.ready || conn.closed || conn.owned.has(threadId) || conn.resuming.has(threadId)) return;
    // Retry due: the next listing decides (subscribes if it is loaded; otherwise gives up).
    conn.retry.set(threadId, this.now());
    this.guard(() => listLoaded(this.context, accountState, conn));
  }

  /** Accounts that left the list: their connection closes and their closed turns are forgotten. */
  private removeGoneAccounts(ids: ReadonlySet<string>): void {
    for (const accountState of [...this.states.values()]) {
      if (ids.has(accountState.id)) continue;
      // Removed from the map before the drop: the drop does not report "not ready" for a connection that the Crew itself closed.
      this.states.delete(accountState.id);
      this.closedTurns.dropAccount(accountState.id);
      if (accountState.conn) this.context.drop(accountState, accountState.conn, tr('a conta saiu da lista'));
    }
  }

  /** The state of an account of the list (created the first time it shows up). */
  private stateOf(account: { id: string; home: string }): AccountState {
    let accountState = this.states.get(account.id);
    if (!accountState) {
      accountState = newAccountState(account.id, account.home);
      this.states.set(account.id, accountState);
    }
    return accountState;
  }

  /** One account on a tick: upkeep of a ready connection, or a look for the daemon when there is none and the wait is over. */
  private tickAccount(accountState: AccountState, bin: string, now: number): void {
    if (accountState.conn) {
      if (accountState.conn.ready) maintain(this.context, accountState, accountState.conn, now);
    } else if (!accountState.checking && now >= accountState.retryAt) checkDaemon(this.context, accountState, bin);
  }

  private guard(task: () => void): void {
    try {
      task();
    } catch (err) {
      log.warnOnce(`codex-appserver:${errMsg(err)}`, tr('Codex: falha no canal paralelo ({0}).', [errMsg(err)]));
    }
  }
}
