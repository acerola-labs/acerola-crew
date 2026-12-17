// Types of the transcript parser: the state accumulated while reading, signals and line results.
import type { Activity, AgentStats, PendingReply, TaskItem } from '../../../shared/types.type';
import type { GitHubEvent } from '../../../shared/github.module';
import type { GitHubCall } from '../github.util';
import type { ShellStart } from '../shells.module';
import type { TaskOp } from './tasks.util';

/** Describes a subagent or workflow launch found in a transcript. */
export interface SpawnInfo {
  toolUseId: string;
  /** 'Agent' | 'Task' | 'Workflow'. */
  tool: string;
  description?: string;
  subagentType?: string;
  name?: string;
  background: boolean;
  at: number;
}

/**
 * Signals for the lifecycle of subagents (extracted from the transcript of whoever spawned them) and of the
 * shells the agent waits on (Bash/Monitor; see shells.ts).
 */
export type TranscriptSignal =
  | { type: 'spawn'; spawn: SpawnInfo }
  | { type: 'launched'; toolUseId: string; agentId?: string; runId?: string; taskId?: string }
  | { type: 'finished'; toolUseId: string; agentId?: string; runId?: string; error: boolean }
  | { type: 'notification'; toolUseId?: string; taskId?: string; status?: string; summary?: string }
  | { type: 'stopped'; taskId: string }
  /** Bash (foreground or background) or Monitor called. */
  | { type: 'shellStart'; shell: ShellStart }
  /** tool_result of a Bash/Monitor: `taskId` = id of the background task, when there is one. */
  | { type: 'shellResult'; toolUseId: string; taskId?: string; error: boolean }
  /** End of turn or interruption: no foreground command keeps running. */
  | { type: 'turnEnd' }
  /** GitHub event (PR, merge, push, CI, release) in a tool result; see github.ts. */
  | { type: 'github'; event: GitHubEvent; toolUseId: string };

/** An activity parsed from a transcript line, with flags telling how to record it. */
export interface ParsedActivity {
  activity: Activity;
  /** Becomes the agent's current activity (errors from old tools only go to the history). */
  current: boolean;
  /** Tool call that originated the activity, when there is one. */
  toolUseId?: string;
  /**
   * Replaces the activity with the same id already in the office (without this, the first one stays). Only Codex uses it: the
   * command in progress (function_call or hook) arrives first and the completed item describes it better (parsed_cmd).
   */
  replace?: boolean;
}

/** Mutable state accumulated while reading one transcript (titles, tasks, stats, pending tools). */
export interface TranscriptState {
  customTitle?: string;
  agentName?: string;
  aiTitle?: string;
  lastPrompt?: string;
  tasks: TaskItem[];
  /** TaskCreate waiting for the real id (tool_use id -> provisional id). */
  pendingTaskCreates: Map<string, string>;
  /** Task operations done since the start of the read window (until the file prefix is merged). */
  taskOpsLog: TaskOp[] | null;
  sawTaskReplace: boolean;
  /** End-of-turn question awaiting an answer (APP_WRAP_UP_TOOL); disappears on the next prompt. */
  reply?: PendingReply;
  stats: AgentStats;
  costSeen: boolean;
  model?: string;
  gitBranch?: string;
  permissionMode?: string;
  firstAt?: number;
  lastAt?: number;
  /** stop_reason of the last assistant line. */
  lastStopReason?: string | null;
  /** The turn ended (end of turn, end_turn or interruption) and nothing new started. */
  ended: boolean;
  /** Tools called that have not had a result yet. */
  pendingTools: Map<string, string>;
  /** Tool names by tool_use id (for errors and subagent results). */
  toolNames: Map<string, string>;
  /** TaskStop/KillShell: tool_use id -> id of the stopped task. */
  stopRequests: Map<string, string>;
  /** Calls that may become a GitHub event (gh/git push, GitHub MCP), until the result. */
  github: Map<string, GitHubCall>;
  /** Token usage already counted per message (a message's lines carry partial usage). */
  usageByMsg: Map<string, { tin: number; tout: number }>;
  /** Ids of the first messages of the read window (so they are not counted twice when merging the prefix). */
  firstMsgIds: Set<string> | null;
  /** Messages whose usage must not be counted (they belong to the window already read). */
  skipUsage?: ReadonlySet<string>;
  current?: { id: string; toolUseId?: string; kind: Activity['kind']; at: number; msgId?: string };
  seq: number;
  /**
   * Transcript of a fork (a subagent that inherits the parent's context). It starts with a
   * 'fork-context-ref' line and a COPY of the parent's Agent call followed by its result ("Fork started…")
   * together with the fork's instruction. 'expect-spawn' = the next assistant line is that copy.
   */
  fork?: 'expect-spawn' | 'expect-result';
  /** tool_use id of the inherited call (the same as in the fork's meta.json): it is not a tool of the fork. */
  inheritedSpawn?: string;
  /** Team member approved its own shutdown (SendMessage with shutdown_response, approve true): it has ended. */
  shutdown?: boolean;
}

/** Context passed when parsing a transcript line (id prefix, current time, activity switch). */
export interface ParseContext {
  /** Prefix of activity ids (the agent id), so they are unique in the office. */
  idPrefix: string;
  now: number;
  /** false = only updates the state (background prefix read). */
  activities?: boolean;
}

/** What parsing one transcript line produced: activities, signals and whether the state changed. */
export interface LineResult {
  activities: ParsedActivity[];
  signals: TranscriptSignal[];
  /** Title, tasks, stats or metadata changed. */
  changed: boolean;
  /** Epoch ms of the line (its `timestamp` or, without it, the context's `now`). */
  at: number;
}

/** Shell signal with the timestamp of the line that generated it. */
export interface ShellEvent {
  signal: TranscriptSignal;
  at: number;
}
