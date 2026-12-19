// Protocol types about agents and what they do: kinds, status, activities, shell jobs, questions, tasks and the agent
// info itself. Shared between the server (Node) and the client (browser). Pure code: no Node or DOM APIs.
//
// Evolution rule: changes here must be ADDITIVE (new optional fields). Renaming/removing fields breaks the server, the
// world and the UI at the same time.
import type { AppearanceParts } from './appearance/appearance.module';
import type { PermissionRequestInfo } from './permission.type';

/** Whether an agent is a session's main agent or a subagent it spawned. */
export type AgentKind = 'main' | 'sub';

/**
 * Which tool an agent comes from (or the account, the source, the session, the request). In the protocol types the `provider`
 * field is optional and ABSENT means 'claude' (everything that existed before Codex stays the same).
 * - claude: Claude Code;
 * - codex: OpenAI Codex (the `codex` CLI and the desktop app, which write to the same CODEX_HOME);
 * - opencode: OpenCode (`opencode serve` server, API v2; source in sources/opencode/);
 */
export type Provider = 'claude' | 'codex' | 'opencode';

/** An engine as the user named it (editable in the settings): the display name and the identification color (#rrggbb). */
export interface EngineInfo {
  id: Provider;
  name: string;
  color: string;
  /** URL of the icon the user uploaded (GET /api/engines/:id/icon, with a version so a new icon refreshes caches). Absent: the built-in one. */
  icon?: string;
}

/**
 * High-level state of an agent — what drives the character's behavior.
 * - working: processing a turn (busy). Stays at the desk typing.
 * - waiting: needs the user (permission, question, dialog). Stays at the desk with a raised hand.
 * - idle: finished the turn and waits for the next instruction. Wanders the office (coffee, water cooler...).
 * - shell: finished the turn, but there are shell(s) running in the background (see `shells`); it is waiting for the shell to
 *   finish. Stays at the desk, watching the terminal. (The Claude Code registry writes "shell" when the session is idle
 *   with background shells.)
 * - done: a subagent finished. Hands the result to the main agent and leaves.
 * - offline: session ended. Leaves (if it is the last one in the room, turns the light off).
 */
export type AgentStatus = 'working' | 'waiting' | 'idle' | 'shell' | 'done' | 'offline';

/** A shell command the agent is waiting to finish. */
export interface ShellJob {
  /** Id of the background task (e.g. "bo0ov3q3l") or, in the foreground, the id of the tool_use. */
  id: string;
  /** Short PT-BR text: the Bash description or a summary of the command (secrets masked). */
  label: string;
  /** Full command (masked, up to ~300 characters), when there is one. */
  command?: string;
  /** Epoch ms when the command started. */
  startedAt: number;
  /** true = run_in_background (the agent ended the turn and waits for the notification); false = foreground command still without a result. */
  background: boolean;
  /** 'monitor' = Monitor tool (follows a process); 'shell' = Bash. */
  kind: 'shell' | 'monitor';
}

/** What an activity is about, to pick its icon and behavior. */
export type ActivityKind =
  | 'prompt' // received a new instruction from the user
  | 'think' // thinking (thinking block)
  | 'respond' // writing a text answer
  | 'read'
  | 'search'
  | 'edit'
  | 'write'
  | 'run' // terminal command
  | 'test'
  | 'git'
  | 'web'
  | 'browser'
  | 'plan' // tasks / planning
  | 'delegate' // spawned subagent(s)
  | 'communicate' // message to another agent / notice
  | 'ask' // question to the user
  | 'mcp'
  | 'skill'
  | 'wait'
  | 'error'
  | 'compact' // context compaction
  | 'done' // finished the turn
  | 'other';

/** One thing an agent did (or is doing): a tool call, a prompt, an answer... */
export interface Activity {
  /** Unique per activity (e.g. the entry uuid + the block index). */
  id: string;
  kind: ActivityKind;
  /** Emoji that represents the activity. */
  icon: string;
  /** Short PT-BR text (up to ~46 characters). E.g. "Editing App.tsx" (in PT). */
  text: string;
  /** Optional detail (full command, path, query...), up to ~300 characters. */
  detail?: string;
  /** Raw name of the tool, when there is one. */
  tool?: string;
  /** Epoch ms. */
  at: number;
  durationMs?: number;
  error?: boolean;
  /** Full AskUserQuestion questions (kind 'ask'), so the office can show the options. */
  questions?: AskQuestion[];
  /**
   * How many AskUserQuestion questions the office does NOT show (above MAX_QUESTIONS). Above zero, answering from here is
   * not possible and the page says so: the hook needs an answer for all of them, and the office does not have them all.
   */
  questionsHidden?: number;
}

/**
 * An AskUserQuestion question, already masked and cut. With the request in the office (PermissionRequestInfo.questions),
 * it can be answered there; otherwise the answer is given in Claude Code.
 */
export interface AskQuestion {
  /** Position of the question in `tool_input.questions` (invalid entries are skipped, so there may be gaps). */
  index: number;
  question: string;
  header?: string;
  multiSelect?: boolean;
  /** `index` = position of the option in the original `options`: it is what comes back in the answer (PermissionAnswer). */
  options: Array<{ index: number; label: string; description?: string }>;
}

/**
 * End-of-turn question that can be answered through the office by sending a message (POST /api/messages). It comes from the
 * Claude Code app tool that builds the "next step" box (APP_WRAP_UP_TOOL in shared/activity.module.ts). It is not a
 * permission request: the session is not held waiting, and the answer is text, as if typed.
 * It holds until the session receives a new prompt (the parser erases it at the next prompt).
 */
export interface PendingReply {
  /** Id of the tool_use that asked the question: changes with every new question. */
  id: string;
  /** The question ("Commit this change?", in PT). */
  ask: string;
  /** Summary of what the agent did, when the call brings it. */
  recap?: string;
  /** Answer buttons, in the order of the call (the first one is the agent's recommendation). */
  options: ReplyOption[];
  /** Epoch ms of the question. */
  at: number;
  /** The agent said it is stopped waiting for the answer. */
  blocked?: true;
}

/** One answer button of an end-of-turn question. */
export interface ReplyOption {
  /** Button text ("Commit", in PT). */
  label: string;
  /** What goes to the session on click. Absent = only Claude Code does it (see `appAction`). */
  message?: string;
  /** Action of the Claude Code app itself (commit, create_pr...), which Crew cannot do. */
  appAction?: string;
}

/** Where a task of an agent's list stands. */
export type TaskStatus = 'pending' | 'in_progress' | 'completed';

/** One item of an agent's task list. */
export interface TaskItem {
  id: string;
  title: string;
  status: TaskStatus;
  /** Gerund form ("Writing tests", in PT), when available. */
  activeForm?: string;
}

/** Counters of what an agent has done. */
export interface AgentStats {
  toolCalls: number;
  /** input + cache read + cache creation. */
  tokensIn: number;
  tokensOut: number;
  costUSD?: number;
  linesAdded?: number;
  linesRemoved?: number;
  /** Total subagents spawned by this agent. */
  subagents: number;
  /** Times the conversation was compacted; absent = none (or the provider does not report it). */
  compactions?: number;
}

/** Everything the office knows about one agent. */
export interface AgentInfo {
  /**
   * Stable while the agent exists. Claude Code: main "<account>:<pid>", sub "<sessionId>:<agentId>".
   * Codex: main and sub "<account>:<threadId>" (the sub with `parentId`).
   */
  id: string;
  kind: AgentKind;
  /** The agent's tool; absent = 'claude'. */
  provider?: Provider;
  /** For subagents: id of the agent that spawned it. */
  parentId?: string;
  roomId: string;
  /** Unique human name in the office. E.g. "Marina". */
  name: string;
  /** Presentation hint of the name (used by the art to vary the look). */
  look: 'f' | 'm';
  /** Role. Main: "Agente principal" (main agent). Sub: the subagent type ("Explore", "Plan", "fork"...). */
  role: string;
  /** Session title (main) or task description (sub). */
  title?: string;
  sessionId: string;
  /** Origin account = AccountInfo.id (basename of the config dir, e.g. ".claude", ".claude-conta2"). */
  account: string;
  status: AgentStatus;
  /** Reason in PT-BR when status === 'waiting'. E.g. "approve a permission" (in PT). */
  waitingFor?: string;
  /** Current (or most recent) activity. */
  activity?: Activity;
  /** Latest activities, oldest to newest (max ~30). */
  recent: Activity[];
  tasks: TaskItem[];
  /** Running shells the agent waits for: in the background and the foreground command still without a result. */
  shells?: ShellJob[];
  model?: string;
  gitBranch?: string;
  permissionMode?: string;
  startedAt: number;
  lastEventAt: number;
  /** When the status last changed (epoch ms). */
  statusSince: number;
  stats: AgentStats;
  /** 32-bit seed for the character's deterministic appearance. */
  seed: number;
  /** Parts picked in the character editor, applied on top of the `seed` appearance (see shared/appearance.module.ts). */
  parts?: AppearanceParts;
  /** Uses the character picked for the project (the room): the panel offers "Back to random". */
  custom?: true;
  /** Subagent running in the background. */
  background?: boolean;
  /**
   * Permission request that can be answered through Crew (PermissionRequest hook; the oldest, if there are several). While
   * it exists, the agent shows as 'waiting'. See PermissionRequestInfo.
   */
  permission?: PermissionRequestInfo;
  /**
   * This agent can be messaged through Crew (main agents only): the session has the crew-mensagens plugin and asked the
   * inbox a moment ago. See POST /api/messages.
   */
  canMessage?: boolean;
  /** End-of-turn question waiting for an answer (see PendingReply). Answering = sending a message. */
  reply?: PendingReply;
}
