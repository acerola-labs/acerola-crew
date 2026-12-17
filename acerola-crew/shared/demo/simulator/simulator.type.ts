// Types of the demo simulator: the fake projects, the per-agent state machine and the whole mutable simulation state.
import type { AccountInfo, AgentInfo, FeedItem, Notice, RoomInfo } from '../../types.type';
import type { RoomEffects } from '../../github.module';
import type { ShellOutcome } from '../../activity/activity.module';

/** A fake project the simulated agents work on: its files, prompts, tasks and typical commands. */
export interface DemoProject {
  name: string;
  files: string[];
  prompts: string[];
  tasks: string[];
  queries: string[];
  commands: string[];
  greps: string[];
}

/** An account of the demo: an `AccountInfo` before usage and session counts are filled in. */
export type DemoAccount = Omit<AccountInfo, 'sessions' | 'usage' | 'usageStatus'>;

/** The channel a fake request arrives through: the blocking hook (with a deadline) or the parallel channel (Codex). */
export type PermissionChannel = 'blocking' | 'parallel';

/** Where a simulated agent is in its life cycle. */
export type Phase = 'working' | 'waiting' | 'idle' | 'delegating' | 'shell' | 'leaving';

/** A simulated agent: the public info plus everything that drives its behavior. */
export interface SimAgent {
  info: AgentInfo;
  project: DemoProject;
  rng: () => number;
  phase: Phase;
  phaseUntil: number;
  nextActionAt: number;
  actionsLeft: number;
  children: string[];
  closeAt: number;
  removeAt?: number;
  taskCursor: number;
  /** End (and outcome) of each running background shell, by job id. */
  shellEnds: Map<string, { at: number; outcome: ShellOutcome }>;
  /** A foreground command is running until this instant. */
  foregroundUntil?: number;
  /** Already fired a shell (background) or a long command (foreground) in this turn. */
  shelledThisTurn: boolean;
  foregroundThisTurn: boolean;
  /** Codex: messages in the session queue (they enter when it goes idle) and from when they enter. */
  inbox?: string[];
  inboxAt?: number;
  /** Codex in the TUI linked to the app-server daemon: approval requests arrive through the parallel channel. */
  parallel?: boolean;
}

/** What one `tick` of the simulator produced. */
export interface DemoTickResult {
  changed: boolean;
  feed: FeedItem[];
  notices: Notice[];
}

/** Options of the simulator. */
export interface DemoOptions {
  seed?: number;
  /** Speed multiplier (2 = everything happens 2x faster). */
  speed?: number;
  /** How many main sessions to keep open (approximately). */
  sessions?: number;
  /** Id prefix (the server uses "demo:" so ids do not clash with real data). */
  idPrefix?: string;
  /** Codex account always "out of quota" (screenshots and tests); without it, it is out of quota only from time to time. */
  codexNoQuota?: boolean;
}

/** The fake usage counters of an account. */
export interface UsageCounters {
  five: number;
  week: number;
  fiveReset: number;
  weekReset: number;
}

/** The whole mutable state of one simulation. */
export interface SimState {
  rng: () => number;
  speed: number;
  /** How many main sessions to keep open. */
  target: number;
  prefix: string;
  /** Mark of this instance: agent/activity/notice ids do not repeat when the demo is turned on again. */
  tag: string;
  accounts: DemoAccount[];
  agents: Map<string, SimAgent>;
  rooms: Map<string, RoomInfo>;
  slotFreedAt: Map<number, number>;
  rev: number;
  dirty: boolean;
  seq: number;
  nextSpawnAt: number;
  startedAt: number;
  pendingFeed: FeedItem[];
  pendingNotices: Notice[];
  usage: Map<string, UsageCounters>;
  /** Fake GitHub events (room party/alarm): its own draw, without touching the rest. */
  ghRng: () => number;
  effects: RoomEffects;
  nextGitHubAt: number;
  prSeq: number;
  /** The Codex account (comes after the Claude Code ones in the snapshot). */
  codexAccount: DemoAccount;
  /** The Codex own draw (usage, "out of quota"): does not touch the rest of the sequence. */
  codexRng: () => number;
  /** When the Codex usage numbers were last "read": the last activity of a Codex session. */
  codexFetchedAt: number;
  /** Codex "out of quota": always (option) or in windows of a few minutes, from time to time. */
  codexNoQuotaAlways: boolean;
  noQuotaFrom: number;
  noQuotaUntil: number;
  /** The last read of the Codex usage came back "out of quota". */
  codexReadNoQuota: boolean;
  /** Main sessions opened so far (the 2nd of the opening is the Codex one sharing the 1st's room). */
  mainsSpawned: number;
}
