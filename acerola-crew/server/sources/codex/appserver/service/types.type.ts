// Shapes of the Codex parallel approval channel: its options, the proxy, the state of each account and of each connection.
import type { PermissionRegistry } from '../../../../permissions/registry.module';
import type { CodexAppServerClient } from '../client.module';
import type { ClosedTurns } from './closed-turns.module';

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

/** One connection to an account's app-server daemon, and what is subscribed on it. */
export interface Conn {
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

/** What the service keeps for one account: its folder, its connection (when there is one) and when to look again. */
export interface AccountState {
  id: string;
  home: string;
  conn?: Conn;
  checking: boolean;
  retryAt: number;
  backoffMs: number;
}

/** What the parts of the service share: the options, the clock, the log, the closed turns and the few actions that call each other. */
export interface ServiceContext {
  readonly opts: CodexAppServerServiceOptions;
  readonly closedTurns: ClosedTurns;
  readonly states: ReadonlyMap<string, AccountState>;
  now(): number;
  say(msg: string): void;
  /** Runs the task; a failure becomes one warning line instead of an unhandled error. */
  guard(task: () => void): void;
  isStopped(): boolean;
  drop(accountState: AccountState, conn: Conn, reason: string): void;
  resume(accountState: AccountState, conn: Conn, threadId: string): void;
  listLoaded(accountState: AccountState, conn: Conn): void;
}

/** A thread on a connection of an account. */
export interface ThreadRef {
  accountState: AccountState;
  conn: Conn;
  threadId: string;
}
