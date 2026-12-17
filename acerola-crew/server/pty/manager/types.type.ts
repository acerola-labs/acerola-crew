// Shapes of the interactive terminal manager: the node-pty process, accounts, agents, screens, its options and its internal records.
import type { ServerResponse } from 'node:http';
import type { PtyInfo } from '../../../shared/types.type';
import type { ProcInfo, ProcParent } from '../procinfo.util';

/** What the manager uses from node-pty (allows swapping it out in tests). */
export interface PtyProcess {
  readonly pid: number;
  onData(callback: (data: string) => void): void;
  onExit(callback: (event: { exitCode: number }) => void): void;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
}

/** `args` as text: the command line already escaped, passed through as is (Windows only, as in node-pty). */
export type SpawnPty = (
  file: string,
  args: string[] | string,
  opts: { cwd: string; cols: number; rows: number; env: NodeJS.ProcessEnv },
) => PtyProcess;

/** A configured Claude Code account: its id, its config folder and whether it is the default one. */
export interface PtyAccount {
  id: string;
  /** Account config folder (becomes CLAUDE_CONFIG_DIR, except for the default account). */
  dir: string;
  isDefault: boolean;
}

/** What the manager needs to know about a main agent in order to stop or take it over. */
export interface PtyAgentRef {
  id: string;
  kind: 'main' | 'sub';
  account: string;
  sessionId: string;
  cwd?: string;
}

/**
 * Screen of a terminal on the server: receives the output and returns, for whoever connects later (or switches
 * tab), a sequence that rebuilds the current screen with the modes the program turned on (bracketed paste,
 * application keys, alternate screen). `write` may process later: the callback says when that chunk went in.
 */
export interface PtyScreen {
  write(data: string, done?: () => void): void;
  resize(cols: number, rows: number): void;
  serialize(): string;
  dispose(): void;
}

/** Creates a PtyScreen of the given size. */
export type ScreenFactory = (cols: number, rows: number) => PtyScreen;

/** Options that connect the PtyManager to the real process, accounts, agents and environment (tests swap them out). */
export interface PtyManagerOptions {
  spawn: SpawnPty | null;
  /** Why the feature is turned off (when `spawn` is null). */
  disabledReason?: string;
  claudeBin: string;
  accounts: () => PtyAccount[];
  agent: (id: string) => PtyAgentRef | undefined;
  onChange: () => void;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  /**
   * Kills a process from outside (tests). Default: on Windows, kills it and clears its terminal modes
   * (pty/winkill.ts, which checks the exact start again); elsewhere, SIGTERM (Claude Code exits and cleans up by itself).
   */
  killPid?: (pid: number, proc: ProcInfo) => void | Promise<void>;
  /** Forces a kill when the process does not exit in time while taking over (default: SIGKILL; on Windows, TerminateProcess). */
  forceKill?: (pid: number) => void;
  /** Start time and executable of a live process (default: pty/procinfo.ts). */
  procInfo?: (pid: number) => Promise<ProcInfo | undefined>;
  /** Reads `<account>/sessions/<pid>.json` (tests). */
  readSession?: (accountDir: string, pid: number) => unknown;
  /**
   * Does the session already have a recorded conversation (`<account>/projects/<folder>/<session>.jsonl`)? Without it,
   * `claude --resume` exits with "No conversation found": taking over a session that has not received any message yet opens a new one (tests).
   */
  hasConversation?: (accountDir: string, sessionId: string) => boolean;
  /** PIDs with a record in `<account>/sessions/` (tests). */
  sessionPids?: (accountDir: string) => number[];
  /** Parent of each live process (default: pty/procinfo.ts). */
  parents?: () => Promise<Map<number, ProcParent>>;
  /** Screen of each terminal, replayed for whoever connects (default: raw output only; see pty/screen.ts). */
  createScreen?: ScreenFactory;
  isAlive?: (pid: number) => boolean;
  sleep?: (delayMs: number) => Promise<void>;
}

/** One terminal the manager holds: its public info, its process, its screen and the clients watching it. */
export interface Pty {
  info: PtyInfo;
  proc: PtyProcess;
  screen: PtyScreen;
  clients: Set<ServerResponse>;
  /** Connecting: these keep new output in a queue until the saved screen is ready. */
  pending: Map<ServerResponse, string[]>;
}

/** Session opened in another terminal, checked: its PID and what the system reports about it. */
export interface ExternalProc {
  pid: number;
  proc: ProcInfo;
}

/** What a new session needs, already validated (folder, account and size). */
export interface SpawnPlan {
  cwd: string;
  account: PtyAccount;
  cols: number;
  rows: number;
}
