// Protocol types of the terminal (the session conversation rebuilt from the transcript), of the recent sessions history and
// of the interactive terminals opened by Crew. Pure code: no Node or DOM APIs.
import type { Provider } from './agent.type';

/**
 * How to show the `input` of a tool call:
 * - command: shell command; diff: "- old" / "+ new" lines (Edit/Write); json: raw arguments; text: free text.
 */
export type TerminalInputKind = 'command' | 'diff' | 'json' | 'text';

/**
 * One terminal entry: the session conversation rebuilt from the JSONL transcript, in the format Claude Code shows it. All
 * text already comes with secrets masked and truncated. Entries are only appended (never edited): the result of a tool
 * arrives later, in a 'result' entry that points to the 'tool' through `toolUseId`.
 */
export type TerminalEntry =
  /** User prompt or slash command (e.g. "/model"). */
  | { kind: 'user'; id: string; at: number; text: string }
  /** Text of the agent's answer (markdown). */
  | { kind: 'assistant'; id: string; at: number; text: string }
  /** Reasoning block; `text` absent when the transcript only keeps the signature. */
  | { kind: 'thinking'; id: string; at: number; text?: string }
  /**
   * Tool call. `id` = id of the tool_use. `title` in the Claude Code style: "Bash(npm test)", "Read(server/index.ts)".
   * `input` = relevant arguments (command, diff...), when there are any.
   */
  | { kind: 'tool'; id: string; at: number; tool: string; title: string; input?: string; inputKind?: TerminalInputKind }
  /** Result of a tool. `truncated` = the text was cut (result too long). */
  | { kind: 'result'; id: string; at: number; toolUseId: string; text: string; error?: boolean; truncated?: boolean }
  /** Session event: compaction, interruption, background result, API error... */
  | { kind: 'system'; id: string; at: number; text: string; detail?: string; level?: 'info' | 'warn' | 'error' };

/** `init` event of the terminal stream: the recent conversation (replaces everything the client has). */
export interface TerminalInit {
  agentId: string;
  /** Oldest to newest. */
  entries: TerminalEntry[];
  /** There is earlier conversation that was not loaded (the transcript is larger than the window read). */
  truncated: boolean;
}

/**
 * Terminal stream (Server-Sent Events) at GET /api/agents/:id/terminal.
 * On connect (and on every reconnection, or if the transcript is truncated/replaced) an `init` arrives; afterwards,
 * `append` with the new entries. Errors before the stream answer JSON `{error}`: 403 (feature off or access that is not
 * local), 404 (unknown agent/transcript), 429 (too many open terminals).
 */
export type TerminalMessage = { type: 'init'; data: TerminalInit } | { type: 'append'; data: TerminalEntry[] };

/**
 * A recent session (open or already ended) in the terminal history, at GET /api/sessions/recent. The conversation of an ended
 * session comes, with the same protocol as the agent terminal (TerminalMessage), from
 * GET /api/sessions/:account/:sessionId/terminal.
 */
export interface RecentSession {
  /** = AccountInfo.id. */
  account: string;
  /** The session's tool; absent = 'claude'. */
  provider?: Provider;
  sessionId: string;
  /** Project path (the `cwd` of the first transcript lines); absent if it could not be found out. */
  project?: string;
  /** Name of the project folder in `projects/` (the encoded cwd), for when `project` is missing. */
  projectDir: string;
  /** Title like the agent's: /rename > agent name > automatic title > last prompt (or the first). */
  title?: string;
  /** First and last activity with a timestamp (epoch ms); `lastAt` falls back to the file mtime with no timestamp at the end. */
  firstAt?: number;
  lastAt: number;
  /** Size of the transcript in bytes. */
  size: number;
  /** The session is still open: `agentId` is its main agent in the office. */
  open: boolean;
  agentId?: string;
}

/** Response of GET /api/sessions/recent: from the most recent activity to the oldest. */
export interface RecentSessionsResponse {
  sessions: RecentSession[];
  /** Window of the listing (days) and maximum sessions. */
  days: number;
  limit: number;
}

/** State of the interactive terminal (OfficeSnapshot.meta.pty). */
export interface PtyStatus {
  enabled: boolean;
  /** Why it is off. */
  reason?: string;
}

/** Interactive terminal opened by Crew (node-pty on the server, xterm.js in the browser). */
export interface PtyInfo {
  id: string;
  /** PID of Claude Code: the matching agent is `${account}:${pid}` (= agentId). */
  pid: number;
  cwd: string;
  account: string;
  agentId: string;
  /** Resumed session (`claude --resume`), when the terminal took over a session that already existed. */
  resumed?: string;
  /** Agent this terminal took over (the old id, of the ended process). */
  fromAgent?: string;
  startedAt: number;
  exitedAt?: number;
  exitCode?: number;
}
