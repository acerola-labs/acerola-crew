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
import { execFile, spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { tr } from '../../../../shared/i18n.module';
import type { CodexDecision } from '../../../../shared/types.type';
import { errMsg, log } from '../../../log.module';
import type { ParallelRequestInput, ParallelSink, PermissionRegistry } from '../../../permissions/registry.module';
import { unwrapCommand } from '../command.util';
import { CodexAppServerClient, type ApprovalRequest } from './client.module';

/** No connection: interval between the daemon checks of each account. */
export const DISCOVERY_MS = 30_000;
/** Reconnection after a drop: starts at 1 s and doubles up to 30 s (back to 1 s when the connection is ready). */
export const BACKOFF_MIN_MS = 1_000;
/** Upper bound of the reconnection backoff. */
export const BACKOFF_MAX_MS = 30_000;
/** Thread still without a rollout (before the first turn): tries the resume again after this. */
export const RESUME_RETRY_MS = 5_000;
/** Turn closed (setTurnOpen false): unsubscribes the thread after this, if the turn does not reopen first. */
export const UNSUBSCRIBE_AFTER_MS = 60_000;
/**
 * Open turn with no event from the thread (notification or app-server request, reopened turn) for this long: unsubscribes.
 * The same maximum deadline Codex gives an idle thread with no subscribers before unloading it. A long command sends no
 * events (its output comes as deltas, which the Crew ignores): past the deadline, the next requests go back to the hook.
 */
export const STALE_RELEASE_MS = 30 * 60_000;
/** Proxy open without the connection ready (101 + initialize) up to here: drops and retries with backoff. */
export const HANDSHAKE_TIMEOUT_MS = 15_000;
/**
 * Heartbeat of the ready connection: a ping (a thread/loaded/list of 1) every HEARTBEAT_MS; with no answer within
 * HEARTBEAT_TIMEOUT_MS, the connection drops. With the daemon dead, the proxy (a child of the Crew) stays alive and nothing closes.
 */
export const HEARTBEAT_MS = 15_000;
/** Deadline for the heartbeat answer: past it, the connection drops. */
export const HEARTBEAT_TIMEOUT_MS = 10_000;
const DAEMON_CHECK_TIMEOUT_MS = 5_000;
const TICK_MS = 1_000;
/** Request without `availableDecisions`: the office offers all four. */
const ALL_DECISIONS: readonly CodexDecision[] = ['accept', 'acceptForSession', 'decline', 'cancel'];
/** Decisions the card offers (the office never sends cancel): without any of them, the request stays in the terminal only. */
const OFFICE_DECISIONS: ReadonlySet<CodexDecision> = new Set<CodexDecision>(['accept', 'acceptForSession', 'decline']);

/** The `codex app-server proxy` of an account (the process, or a fake one in the tests). */
export interface CodexProxy {
  stdin: NodeJS.WritableStream;
  stdout: NodeJS.ReadableStream;
  kill(): void;
  on(event: 'exit', callback: () => void): void;
}

/** Options of CodexAppServerService: the accounts, the registry, the binary and the test hooks. */
export interface CodexAppServerServiceOptions {
  /** Codex accounts: `id` of the Crew (the same one the registry passes to owns) and the CODEX_HOME folder. */
  accounts: () => Array<{ id: string; home: string }>;
  registry: Pick<PermissionRegistry, 'registerParallel' | 'resolveParallel'>;
  /** Codex executable (findCodexBin from messages/codex.ts); missing = the channel does not start. */
  codexBin?: string;
  spawnProxy?: (bin: string, home: string) => CodexProxy;
  log?: (msg: string) => void;
  /** Crew version (the initialize clientInfo). */
  version?: string;
  /** Checks whether the account's daemon is running (tests); default: daemonRunning. */
  daemonCheck?: (bin: string, home: string) => Promise<boolean>;
  now?: () => number;
  /** Interval of the internal clock (start). */
  tickMs?: number;
  /** Deadline for the connection to be ready (tests); default: HANDSHAKE_TIMEOUT_MS. Real clock, not `now`. */
  handshakeTimeoutMs?: number;
  /** Heartbeat interval and deadline (tests); default: HEARTBEAT_MS and HEARTBEAT_TIMEOUT_MS. Real clock. */
  heartbeatMs?: number;
  heartbeatTimeoutMs?: number;
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** `codex app-server daemon version` with the account's CODEX_HOME: exit code 0 = the daemon is running. Only queries. Never rejects. */
export function daemonRunning(bin: string, home: string): Promise<boolean> {
  return new Promise((done) => {
    try {
      execFile(
        bin,
        ['app-server', 'daemon', 'version'],
        { env: { ...process.env, CODEX_HOME: home }, timeout: DAEMON_CHECK_TIMEOUT_MS, windowsHide: true, maxBuffer: 64 * 1024 },
        (err) => done(!err),
      );
    } catch {
      done(false);
    }
  });
}

/** Opens the account's `codex app-server proxy` (the default socket of the CODEX_HOME). A failure to open (ENOENT) becomes 'exit'. */
export function spawnCodexProxy(bin: string, home: string): CodexProxy {
  const child = spawn(bin, ['app-server', 'proxy'], {
    env: { ...process.env, CODEX_HOME: home },
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  // EPIPE when writing after the proxy exited: the drop is handled by 'exit'.
  child.stdin.on('error', () => {});
  const listeners: Array<() => void> = [];
  let exited = false;
  const onExit = (): void => {
    if (exited) return;
    exited = true;
    for (const callback of listeners.splice(0)) callback();
  };
  child.on('exit', onExit);
  child.on('error', onExit);
  return {
    stdin: child.stdin,
    stdout: child.stdout,
    kill: () => {
      try {
        child.kill();
      } catch {
        // already exited
      }
    },
    on: (_ev, callback) => {
      if (exited) callback();
      else listeners.push(callback);
    },
  };
}

/** Request key in the registry: `<account>:<requestId>` (a string id is quoted: 0 and "0" are distinct requests). */
function requestKey(account: string, requestId: string | number): string {
  return `${account}:${typeof requestId === 'number' ? requestId : JSON.stringify(requestId)}`;
}

interface Conn {
  client: CodexAppServerClient;
  proxy: CodexProxy;
  ready: boolean;
  closed: boolean;
  /** Threads subscribed on this connection (owns). */
  owned: Set<string>;
  /** Subscribed thread -> its last event (subscription, notification or app-server request, reopened turn). */
  activeAt: Map<string, number>;
  /** Threads with the resume in progress. */
  resuming: Set<string>;
  /** Threads to retry (no rollout, or an error): thread -> from when on. */
  retry: Map<string, number>;
  /** Threads of another writer (Desktop, embedded TUI) or guardian: they stay with the hook. */
  notDaemon: Set<string>;
  /** Requests with an open card in the registry: key -> the ORIGINAL id of the request. */
  open: Map<string, string | number>;
  /** The discovery (thread/loaded/list when ready) has already succeeded. */
  discovered: boolean;
  /** thread/loaded/list in progress (one at a time: the request may take up to the RpcPeer deadline). */
  listing: boolean;
  /** After a thread/loaded/list failure, the next listing only starts from here. */
  listAt: number;
  /** The thread/loaded/list failure has already been logged on this connection. */
  listWarned: boolean;
  /** Handshake deadline (until onReady). */
  handshakeTimer?: ReturnType<typeof setTimeout>;
  /** Heartbeat: the next ping, or the deadline of the ping in progress. */
  heartbeatTimer?: ReturnType<typeof setTimeout>;
}

interface AccountState {
  id: string;
  home: string;
  conn?: Conn;
  checking: boolean;
  retryAt: number;
  backoffMs: number;
}

/** Parallel approval channel: joins each account's app-server daemon and hands its approval requests to the permission registry. */
export class CodexAppServerService implements ParallelSink {
  private readonly states = new Map<string, AccountState>();
  /**
   * Closed turns (setTurnOpen false), per account: thread -> when it closed, or null (closed, with no deadline armed: a listing
   * saw the thread unloaded; the deadline arms when it is subscribed again). Outside the connection: survives reconnection.
   */
  private readonly closedTurns = new Map<string, Map<string, number | null>>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private readonly now: () => number;
  private readonly say: (msg: string) => void;

  constructor(private readonly opts: CodexAppServerServiceOptions) {
    this.now = opts.now ?? Date.now;
    this.say = opts.log ?? ((msg) => log.info(msg));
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
      if (accountState.conn) this.drop(accountState, accountState.conn, tr('fechada pelo Crew'));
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
      const ids = new Set(accounts.map((account) => account.id));
      for (const accountState of [...this.states.values()]) {
        if (ids.has(accountState.id)) continue;
        // Removed from the map before the drop: the drop does not report "not ready" for a connection that the Crew itself closed.
        this.states.delete(accountState.id);
        this.closedTurns.delete(accountState.id);
        if (accountState.conn) this.drop(accountState, accountState.conn, tr('a conta saiu da lista'));
      }
      for (const account of accounts) {
        let accountState = this.states.get(account.id);
        if (!accountState) {
          accountState = { id: account.id, home: account.home, checking: false, retryAt: 0, backoffMs: BACKOFF_MIN_MS };
          this.states.set(account.id, accountState);
        }
        if (accountState.conn) {
          if (accountState.conn.ready) this.maintain(accountState, accountState.conn, now);
        } else if (!accountState.checking && now >= accountState.retryAt) this.check(accountState, bin);
      }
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
    const closed = this.closedTurns.get(account) ?? new Map<string, number | null>();
    if (!open) {
      if (typeof closed.get(threadId) !== 'number') closed.set(threadId, this.now());
      this.closedTurns.set(account, closed);
      return;
    }
    this.turnReopened(account, threadId);
    const accountState = this.states.get(account);
    const conn = accountState?.conn;
    if (conn?.owned.has(threadId)) conn.activeAt.set(threadId, this.now());
    if (!accountState || !conn?.ready || conn.closed || conn.owned.has(threadId) || conn.resuming.has(threadId)) return;
    // Retry due: the next listing decides (subscribes if it is loaded; otherwise gives up).
    conn.retry.set(threadId, this.now());
    this.guard(() => this.listLoaded(accountState, conn));
  }

  // ---------------------------------------------------------------- connection

  private check(accountState: AccountState, bin: string): void {
    // Cheap pre-filter: without the socket folder there is no daemon (and no process is opened).
    if (!isDir(join(accountState.home, 'app-server-control'))) {
      accountState.retryAt = this.now() + DISCOVERY_MS;
      return;
    }
    accountState.checking = true;
    let pending: Promise<boolean>;
    try {
      pending = (this.opts.daemonCheck ?? daemonRunning)(bin, accountState.home);
    } catch {
      pending = Promise.resolve(false);
    }
    void pending
      .catch(() => false)
      .then((running) => {
        accountState.checking = false;
        if (this.stopped || this.states.get(accountState.id) !== accountState || accountState.conn) return;
        if (running) this.guard(() => this.connect(accountState, bin));
        else accountState.retryAt = this.now() + DISCOVERY_MS;
      });
  }

  private connect(accountState: AccountState, bin: string): void {
    let proxy: CodexProxy;
    try {
      proxy = (this.opts.spawnProxy ?? spawnCodexProxy)(bin, accountState.home);
    } catch (err) {
      log.warnOnce(
        `codex-appserver-spawn:${errMsg(err)}`,
        tr('Codex ({0}): não consegui abrir o proxy do app-server ({1}).', [accountState.id, errMsg(err)]),
      );
      this.backoff(accountState);
      return;
    }
    const client = new CodexAppServerClient({
      input: proxy.stdout,
      output: proxy.stdin,
      clientName: 'crew',
      version: this.opts.version ?? '0.0.0',
    });
    const conn: Conn = {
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
    accountState.conn = conn;
    // Before the events (a proxy that already exited calls 'exit' right away): the drop clears the deadline.
    const handshakeMs = this.opts.handshakeTimeoutMs ?? HANDSHAKE_TIMEOUT_MS;
    conn.handshakeTimer = setTimeout(
      () => this.guard(() => this.drop(accountState, conn, tr('sem handshake em {0} s', [handshakeMs / 1000]))),
      handshakeMs,
    );
    conn.handshakeTimer.unref?.();
    proxy.on('exit', () => this.drop(accountState, conn, tr('o proxy do app-server saiu')));
    client.on('close', (reason: string) => this.drop(accountState, conn, reason));
    client.on('approval', (req: ApprovalRequest) => this.guard(() => this.onApproval(accountState, conn, req)));
    client.on('approvalResolved', (payload: { requestId: string | number }) =>
      this.guard(() => this.onResolved(accountState, conn, payload.requestId)),
    );
    client.on('threadStarted', (threadId: string) =>
      this.guard(() => {
        // A thread of a known closed turn (its deadline expired, or was left unarmed): another client has just loaded it. The
        // deadline restarts now, instead of disappearing: the thread is subscribed and, with no new turn, releases UNSUBSCRIBE_AFTER_MS
        // later (the "closed" does not come again). With the deadline still running, nothing changes (the daemon may announce
        // thread/started to whoever resumes the thread). Without a mark, none is created: the turn may be open.
        this.rearm(accountState.id, threadId);
        this.resume(accountState, conn, threadId);
      }),
    );
    client.on('threadClosed', (threadId: string) => this.guard(() => this.forget(conn, threadId)));
    client.on('threadActivity', (threadId: string) => {
      if (conn.owned.has(threadId)) conn.activeAt.set(threadId, this.now());
    });
    client.start().then(
      () => this.guard(() => this.onReady(accountState, conn)),
      () => {
        // The client's 'close' has already handled the drop.
      },
    );
  }

  private onReady(accountState: AccountState, conn: Conn): void {
    if (accountState.conn !== conn || conn.closed) return;
    clearTimeout(conn.handshakeTimer);
    conn.ready = true;
    accountState.backoffMs = BACKOFF_MIN_MS;
    this.say(
      tr(
        'Codex ({0}): ligado ao daemon do app-server; os pedidos de aprovação do codex no terminal também podem ser respondidos pelo escritório.',
        [accountState.id],
      ),
    );
    this.listLoaded(accountState, conn);
    this.heartbeat(accountState, conn);
  }

  /**
   * Schedules the next ping (one at a time). Answer: schedules the following one. No answer within the deadline: the connection
   * drops (it closes its cards and kills the proxy through the child process). A ping that fails while the connection is up (no
   * answer within the RpcPeer deadline) also drops it.
   */
  private heartbeat(accountState: AccountState, conn: Conn): void {
    if (conn.closed) return;
    const intervalMs = this.opts.heartbeatMs ?? HEARTBEAT_MS;
    const timeoutMs = this.opts.heartbeatTimeoutMs ?? HEARTBEAT_TIMEOUT_MS;
    conn.heartbeatTimer = setTimeout(
      () =>
        this.guard(() => {
          if (conn.closed) return;
          conn.heartbeatTimer = setTimeout(() => this.guard(() => this.drop(accountState, conn, tr('o daemon não responde'))), timeoutMs);
          conn.heartbeatTimer.unref?.();
          conn.client.ping().then(
            () =>
              this.guard(() => {
                if (conn.closed) return;
                clearTimeout(conn.heartbeatTimer);
                this.heartbeat(accountState, conn);
              }),
            (err) => this.guard(() => this.drop(accountState, conn, tr('o daemon não responde ({0})', [errMsg(err)]))),
          );
        }),
      intervalMs,
    );
    conn.heartbeatTimer.unref?.();
  }

  /**
   * Connection ready, on every tick: arms the deadline of the subscribed threads of a closed turn with no deadline (subscribed by
   * the listing, without thread/started), unsubscribes those whose turn has been closed for UNSUBSCRIBE_AFTER_MS and those with an
   * open turn and no event for STALE_RELEASE_MS, and lists again (a discovery that failed, retries that came due).
   */
  private maintain(accountState: AccountState, conn: Conn, now: number): void {
    const closed = this.closedTurns.get(accountState.id);
    for (const threadId of [...conn.owned]) {
      if (closed?.get(threadId) === null) closed.set(threadId, now);
      else if (this.idle(accountState.id, threadId, now)) this.release(conn, threadId);
      else if (!closed?.has(threadId) && now - (conn.activeAt.get(threadId) ?? now) >= STALE_RELEASE_MS) {
        this.release(conn, threadId);
        this.say(
          tr(
            'Codex ({0}): uma thread assinada ficou {1} min com o turno aberto e sem nenhum evento (o terminal fechou?); o Crew a soltou, e os pedidos dela voltam ao hook ({2}).',
            [accountState.id, STALE_RELEASE_MS / 60_000, threadId],
          ),
        );
      }
    }
    if (now < conn.listAt) return;
    if (!conn.discovered || [...conn.retry.values()].some((dueAt) => now >= dueAt)) this.listLoaded(accountState, conn);
  }

  /**
   * thread/loaded/list (one at a time) and resume of what is loaded: everything at the discovery; afterwards, only the retries
   * that came due. A retry of a thread that is no longer loaded: gives up (the resume would make the daemon load it again). A
   * failure with the connection up (the RpcPeer request deadline, a daemon error): warns once per connection and lists again after
   * DISCOVERY_MS, without losing the retries and without dropping the connection (with an unknown method, reconnecting would not
   * help). If the connection dropped in the middle, the reconnection lists again.
   */
  private listLoaded(accountState: AccountState, conn: Conn): void {
    if (conn.listing || conn.closed) return;
    conn.listing = true;
    conn.client.listLoadedThreads().then(
      (ids) =>
        this.guard(() => {
          conn.listing = false;
          if (conn.closed) return;
          const now = this.now();
          const loaded = new Set(ids);
          const all = !conn.discovered;
          conn.discovered = true;
          conn.listAt = 0;
          this.forgetUnloaded(accountState.id, loaded);
          for (const [threadId, dueAt] of [...conn.retry]) {
            if (!loaded.has(threadId)) conn.retry.delete(threadId);
            else if (now >= dueAt) this.resume(accountState, conn, threadId);
          }
          if (all) for (const id of ids) this.resume(accountState, conn, id);
        }),
      (err) =>
        this.guard(() => {
          conn.listing = false;
          if (conn.closed) return;
          conn.listAt = this.now() + DISCOVERY_MS;
          if (conn.listWarned) return;
          conn.listWarned = true;
          this.say(
            tr(
              'Codex ({0}): o thread/loaded/list falhou ({1}); tento de novo em {2} s. Até lá, só as threads que começarem agora entram no canal paralelo.',
              [accountState.id, errMsg(err), DISCOVERY_MS / 1000],
            ),
          );
        }),
    );
  }

  /**
   * End of a connection (only once): closes its requests, kills the proxy and schedules the reconnection. A drop before it is
   * ready (proxy that exited, handshake or initialize refused, handshake deadline) goes to the log once per account and reason,
   * except when the Crew itself closed it (stop, account removed from the list).
   */
  private drop(accountState: AccountState, conn: Conn, reason: string): void {
    if (conn.closed) return;
    conn.closed = true;
    clearTimeout(conn.handshakeTimer);
    clearTimeout(conn.heartbeatTimer);
    const wasReady = conn.ready;
    conn.ready = false;
    // The client forgets the requests without emitting the resolved: this connection's cards close here.
    for (const key of conn.open.keys()) this.opts.registry.resolveParallel(key);
    conn.open.clear();
    conn.owned.clear();
    conn.activeAt.clear();
    conn.client.close();
    conn.proxy.kill();
    if (accountState.conn !== conn) return;
    accountState.conn = undefined;
    this.backoff(accountState);
    if (this.stopped) return;
    if (wasReady)
      this.say(
        tr('Codex ({0}): a conexão com o app-server caiu ({1}); os pedidos voltam ao hook até reconectar.', [accountState.id, reason]),
      );
    else if (this.states.get(accountState.id) === accountState)
      log.warnOnce(
        `codex-appserver-refused:${accountState.id}:${reason}`,
        tr('Codex ({0}): o app-server não ficou pronto ({1}); os pedidos seguem com o hook e tento de novo.', [accountState.id, reason]),
      );
  }

  private backoff(accountState: AccountState): void {
    accountState.retryAt = this.now() + accountState.backoffMs;
    accountState.backoffMs = Math.min(accountState.backoffMs * 2, BACKOFF_MAX_MS);
  }

  private guard(task: () => void): void {
    try {
      task();
    } catch (err) {
      log.warnOnce(`codex-appserver:${errMsg(err)}`, tr('Codex: falha no canal paralelo ({0}).', [errMsg(err)]));
    }
  }

  // ---------------------------------------------------------------- threads

  /** Subscribes a loaded thread (only the caller knows: it came from the current thread/loaded/list or from thread/started). */
  private resume(accountState: AccountState, conn: Conn, threadId: string): void {
    // Leaves the retries before any exit: a retry that came due and was left over (thread already subscribed, from another writer,
    // or of a closed turn) would make it list on every tick.
    conn.retry.delete(threadId);
    if (conn.closed || conn.owned.has(threadId) || conn.resuming.has(threadId) || conn.notDaemon.has(threadId)) return;
    // Turn closed for UNSUBSCRIBE_AFTER_MS: does not hold the thread (subscribes again when the turn reopens).
    if (this.idle(accountState.id, threadId, this.now())) return;
    conn.resuming.add(threadId);
    void conn.client.resumeThread(threadId).then((result) =>
      this.guard(() => {
        // Not in `resuming` anymore = the thread closed (or the connection dropped) in the middle: the result no longer counts.
        if (!conn.resuming.delete(threadId) || conn.closed) return;
        if (result === 'ok') this.own(conn, threadId);
        else if (result === 'not-daemon') conn.notDaemon.add(threadId);
        else {
          // Daemon error (or no answer): the thread does not join the channel until it works; one line per account and thread.
          if (result === 'error')
            log.warnOnce(
              `codex-appserver-resume:${accountState.id}:${threadId}`,
              tr(
                'Codex ({0}): o thread/resume de uma thread falhou ({1}); os pedidos dela seguem com o hook e tento de novo a cada {2} s.',
                [accountState.id, threadId, DISCOVERY_MS / 1000],
              ),
            );
          conn.retry.set(threadId, this.now() + (result === 'no-rollout' ? RESUME_RETRY_MS : DISCOVERY_MS));
        }
      }),
    );
  }

  /** The thread is now subscribed on this connection: the no-event deadline starts now. */
  private own(conn: Conn, threadId: string): void {
    if (!conn.owned.has(threadId)) conn.activeAt.set(threadId, this.now());
    conn.owned.add(threadId);
  }

  /** thread/closed: the subscription ended (the client has already closed its open requests through approvalResolved). */
  private forget(conn: Conn, threadId: string): void {
    conn.owned.delete(threadId);
    conn.activeAt.delete(threadId);
    conn.resuming.delete(threadId);
    conn.retry.delete(threadId);
    conn.notDaemon.delete(threadId);
  }

  /** Turn closed for UNSUBSCRIBE_AFTER_MS: leaves the thread (the client closes its open requests through approvalResolved). */
  private release(conn: Conn, threadId: string): void {
    this.forget(conn, threadId);
    void conn.client.unsubscribe(threadId);
  }

  /** The turn closed UNSUBSCRIBE_AFTER_MS ago or more (and did not reopen): the Crew neither subscribes to nor holds the thread. */
  private idle(account: string, threadId: string, now: number): boolean {
    const closedAt = this.closedTurns.get(account)?.get(threadId);
    return typeof closedAt === 'number' && now - closedAt >= UNSUBSCRIBE_AFTER_MS;
  }

  /** Thread of a known closed turn loaded again: the expired or unarmed deadline restarts now. Without a mark, nothing. */
  private rearm(account: string, threadId: string): void {
    const closed = this.closedTurns.get(account);
    const closedAt = closed?.get(threadId);
    if (!closed || closedAt === undefined) return;
    const now = this.now();
    if (closedAt === null || now - closedAt >= UNSUBSCRIBE_AFTER_MS) closed.set(threadId, now);
  }

  /** The turn reopened (or the thread was loaded again): cancels the unsubscribe. */
  private turnReopened(account: string, threadId: string): void {
    const closed = this.closedTurns.get(account);
    if (!closed) return;
    closed.delete(threadId);
    if (closed.size === 0) this.closedTurns.delete(account);
  }

  /**
   * Closed turns of threads the daemon has already unloaded stay without a deadline (the turn remains closed): the deadline arms
   * again when the thread is subscribed again (thread/started, or the listing and maintain).
   */
  private forgetUnloaded(account: string, loaded: ReadonlySet<string>): void {
    const closed = this.closedTurns.get(account);
    if (!closed) return;
    for (const threadId of [...closed.keys()]) if (!loaded.has(threadId)) closed.set(threadId, null);
  }

  // ---------------------------------------------------------------- requests

  private onApproval(accountState: AccountState, conn: Conn, req: ApprovalRequest): void {
    if (conn.closed) return;
    // The app-server only sends the request to whoever subscribes to the thread.
    this.own(conn, req.threadId);
    conn.activeAt.set(req.threadId, this.now());
    conn.retry.delete(req.threadId);
    // availableDecisions missing = all four; present without accept, acceptForSession or decline (only cancel, or only policy
    // amendments) = the office has nothing to answer with (it never sends cancel): no card, the terminal counts (the thread stays
    // subscribed, so its hook goes without deciding).
    const decisions = req.decisions ?? [...ALL_DECISIONS];
    if (!decisions.some((decision) => OFFICE_DECISIONS.has(decision))) {
      this.say(
        tr(
          'Codex ({0}): pedido de aprovação sem nenhuma decisão que o escritório saiba dar (aprovar, aprovar nesta sessão ou recusar); fica só com o terminal.',
          [accountState.id],
        ),
      );
      return;
    }
    const key = requestKey(accountState.id, req.requestId);
    const input: ParallelRequestInput = {
      key,
      account: accountState.id,
      threadId: req.threadId,
      tool: req.kind === 'command' ? 'exec_command' : 'apply_patch',
      // The command comes the way the shell receives it (`pwsh.exe -NoProfile -Command '…'`): the card shows the inner one.
      input: { command: req.kind === 'command' ? unwrapCommand(req.command ?? '').text : (req.patch ?? '') },
      decisions,
    };
    if (req.cwd) input.cwd = req.cwd;
    if (req.reason) input.reason = req.reason;
    // skip (agent outside the office, too many requests): no card, the terminal counts.
    if ('id' in this.opts.registry.registerParallel(input)) conn.open.set(key, req.requestId);
  }

  private onResolved(accountState: AccountState, conn: Conn, requestId: string | number): void {
    const key = requestKey(accountState.id, requestId);
    if (conn.open.delete(key)) this.opts.registry.resolveParallel(key);
  }
}
