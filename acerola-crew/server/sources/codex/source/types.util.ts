// Types of the Codex source (source.ts and the source-* modules next to it): the options, the account, the tracker of each
// thread and the new tracker of a thread that has just appeared.
import type { FSWatcher } from 'node:fs';
import type { AccountUsage, AgentStatus } from '../../../../shared/types.type';
import type { AccountsService } from '../../../accounts/service.module';
import type { Office } from '../../../model/office.module';
import type { FileTail } from '../../tail.module';
import type { LockInfo, RolloutIndex } from '../files.module';
import type { LockProber } from '../locks.util';
import { createCodexState, type CodexLineResult, type CodexState, type RolloutMeta } from '../rollout/rollout.util';
import { createShellScan, type CodexShellScan } from '../shells.util';

/** Options of the Codex source (the reader of the Codex rollouts of each account). */
export interface CodexSourceOptions {
  accounts: AccountsService;
  office: Office;
  /** Codex folders read by this process (in Docker, the mounted ones), one per account. */
  dirs: string[];
  env?: NodeJS.ProcessEnv;
  home?: string;
  now?: () => number;
  pollMs?: number;
  /**
   * Minimum read from the end of each rollout when the session opens (default 1 MB, the recent activity); the reading goes
   * on backwards up to the turn boundary (at most SCAN_MAX_BYTES).
   */
  tailBytes?: number;
  /** Ceiling of that read (tests); default SCAN_MAX_BYTES. Without the boundary inside it, the turn comes out of the start, read later. */
  scanMaxBytes?: number;
  /** Turns off fs.watch (tests). */
  watch?: boolean;
  /** Probing of the locks (tests); default `createLockProber({ platform: process.platform, inDocker: detectDocker(env) })`. */
  lockProber?: LockProber;
  /**
   * A thread's turn (main, subagent or internal) opened or closed, so the parallel channel releases the thread of a closed
   * TUI. `account` = the account id (the prefix of the agent id, `<account>:<threadId>`); `threadId` as Codex writes it (the
   * `id` of the session_meta). When the rollout opens (and for a thread still without a rollout), the turn state comes out
   * once; afterwards only the changes: task_started, task_complete/turn_aborted live, the hook's SessionEnd, leaving the
   * office and the end of the thread. The same value in a row does not come out again.
   */
  onTurn?: (account: string, threadId: string, open: boolean) => void;
}

/** A Codex account: its folders, its rollout index and what was read from it. */
export interface CodexAccount {
  id: string;
  /** Folder read by this process. */
  dir: string;
  /** Folder to show (in Docker, the host's one). */
  configDir: string;
  index: RolloutIndex;
  /** Locks seen in the last cycle, with the probe state (null = no locks folder). */
  locks: Map<string, LockInfo> | null;
  /** No-locks mode: candidates to open (rollouts with a recent mtime), reviewed every 10 s. */
  recent: Set<string>;
  recentAt: number;
  /** Last reading of the usage by the rollouts (boot or a reread every USAGE_RESCAN_MS). */
  usageScanAt: number;
  usage?: AccountUsage;
  plan?: string;
  error?: string;
}

/** The state the source keeps for one Codex thread (main, subagent or internal). */
export interface ThreadTracker {
  key: string;
  acc: CodexAccount;
  threadId: string;
  /** main/sub from the session_meta (or from the hook); internal = stays out of the office. */
  kind: 'main' | 'sub' | 'internal';
  parentThreadId?: string;
  meta?: RolloutMeta;
  rolloutPath?: string;
  nextResolveAt: number;
  tail?: FileTail;
  state: CodexState;
  /** Shell calls (exec_command, write_stdin, exec, wait) still without output, to find the background processes. */
  shellScan: CodexShellScan;
  /** Results read before the agent entered the office (they go as history, without a feed). */
  backlog: CodexLineResult[];
  inOffice: boolean;
  hookCwd?: string;
  hookRole?: string;
  status: AgentStatus;
  /** When the status was decided (rollout line or hook event): older information does not change it. */
  statusAt: number;
  waitingFor?: string;
  lastHookAt?: number;
  /**
   * Last write to the rollout: the `timestamp` of the last line read when opening, then the moment the tail saw the file
   * grow. Never the mtime.
   */
  lastWriteAt?: number;
  /** Rollout size already seen (anything beyond it is a new write). */
  sizeSeen?: number;
  endedAt?: number;
  missingSince?: number;
  /** Subagent that has already delivered (turn finished). */
  subDone: boolean;
  /** Created now by a hook (SubagentStart): comes in even without a turn seen. */
  hookSpawned?: boolean;
  /** Last turn state reported to onTurn by this tracker (undefined = nothing yet). */
  turnSent?: boolean;
  /** Time of the last live line that moved with the tracker idle and the turn open, in the current reading. */
  reviveAt?: number;
  watcher?: FSWatcher;
}

/** Creates the tracker of a thread that has just appeared, with the initial (idle) state. */
export function newTracker(acc: CodexAccount, threadId: string): ThreadTracker {
  return {
    key: `${acc.id}:${threadId}`,
    acc,
    threadId,
    kind: 'main',
    nextResolveAt: 0,
    state: createCodexState(),
    shellScan: createShellScan(),
    backlog: [],
    inOffice: false,
    status: 'idle',
    statusAt: 0,
    subDone: false,
  };
}
