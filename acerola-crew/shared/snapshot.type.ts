// Protocol types of the office snapshot and of what the server streams to the page: rooms, agents, accounts, the live feed,
// notices and the summary for the Claude Code mod. Pure code: no Node or DOM APIs.
import type { AccountInfo } from './account.type';
import type { Activity, AgentInfo, EngineInfo, Provider } from './agent.type';
import type { RoomInfo } from './room.type';
import type { PtyInfo, PtyStatus } from './terminal.type';

/** One place the server reads agents from (an account config dir or another tool). */
export interface SourceInfo {
  /** Label of the account (basename of the config dir). */
  label: string;
  /** The source's tool; absent = 'claude'. */
  provider?: Provider;
  path: string;
  /** Open sessions detected in this source. */
  sessions: number;
  ok: boolean;
  error?: string;
}

/** The whole office at one instant: rooms, agents, accounts and what the server offers. */
export interface OfficeSnapshot {
  /** Increments on every change. */
  rev: number;
  serverTime: number;
  rooms: RoomInfo[];
  agents: AgentInfo[];
  /** Interactive terminals opened by Crew (Claude Code running inside the browser). */
  ptys?: PtyInfo[];
  /** Claude accounts detected (with 5h/weekly usage when available). */
  accounts: AccountInfo[];
  /** The engines with the names the user chose. Absent from an older server: use the built-in names. */
  engines?: EngineInfo[];
  meta: {
    demo: boolean;
    sources: SourceInfo[];
    startedAt: number;
    version: string;
    /**
     * Identifier of the client build the server is serving (bundle name, e.g. "main-BFqheOCa"). A page opened with another
     * build is out of date and must reload. Absent in dev mode.
     */
    build?: string;
    /**
     * Terminal (GET /api/agents/:id/terminal) available: only when Crew is not exposed beyond the own computer (local bind).
     * Absent/false = feature off.
     */
    terminal?: boolean;
    /**
     * Messages through the office on (POST /api/messages): the same lock as the terminal and CREW_MENSAGENS not turned off.
     * Who receives now is told by AgentInfo.canMessage. Absent/false = feature off.
     */
    messages?: boolean;
    /** The file store (S3 bucket) is on: the custom brand and the engine icons work. Absent/false = off. */
    files?: boolean;
    /**
     * Interactive terminal (open/take over sessions and end agents through the office): only outside Docker, with node-pty
     * and local access. Absent = feature off.
     */
    pty?: PtyStatus;
  };
}

/**
 * What THIS page can do (GET /api/access): everything holds only for the local Host. `local` = opened from the own computer
 * (edit the character and rename rooms).
 */
export interface AccessInfo {
  local: boolean;
  permissions: boolean;
  messages: boolean;
  terminal: boolean;
  /** Can open new agents in the Claude app (POST /api/spawn). */
  spawn: boolean;
}

/** One item of the live feed: an activity with who did it and where. */
export interface FeedItem {
  id: string;
  agentId: string;
  roomId: string;
  agentName: string;
  roomName: string;
  /** Account of the agent (= AccountInfo.id). */
  account?: string;
  activity: Activity;
}

/** How loud a notice is. */
export type NoticeLevel = 'info' | 'success' | 'warn' | 'alert';

/** A notice (toast) the server sends to the page. */
export interface Notice {
  id: string;
  level: NoticeLevel;
  text: string;
  agentId?: string;
  roomId?: string;
  at: number;
}

/**
 * Server messages over SSE at GET /api/stream.
 * Each message arrives as a named SSE event (`event: snapshot|feed|notice`) whose `data` is the JSON of `data`.
 * On connect, the server sends a full `snapshot` and a `feed` with the recent items.
 */
export type ServerMessage =
  | { type: 'snapshot'; data: OfficeSnapshot }
  | { type: 'feed'; data: FeedItem[] }
  | { type: 'notice'; data: Notice };

/** Response of GET /api/agents/:id */
export interface AgentDetail {
  agent: AgentInfo;
  /** Longer history (max ~200), oldest to newest. */
  history: Activity[];
}

// ------------------------------------------------------------------ Claude Code mod

/**
 * Response of GET /api/mod/summary: the minimum the Claude Code mod (mod/crew) needs for the "needs you" line under the
 * prompt and for the /crew command. Only real agents (the demo is left out) and present ones (without those that already
 * ended or delivered); with `?session=` (and `?account=`), without the asker's own session: its main agent and the subagents.
 */
export interface ModSummary {
  /** Crew version in use. */
  version: string;
  /** Agents present and how many are working. */
  agents: number;
  working: number;
  /** Who needs you, from the one waiting longest to the one waiting least. */
  waiting: ModWaitingAgent[];
}

/** An agent that needs the user, in the mod summary. */
export interface ModWaitingAgent {
  /** = AgentInfo.id. */
  id: string;
  name: string;
  /** Display name of the room (project). */
  room: string;
  /** = AccountInfo.id. */
  account: string;
  /** Reason in PT-BR (AgentInfo.waitingFor), e.g. "approve a permission" (in PT). */
  waitingFor: string;
  /** Since when it waits (epoch ms). */
  since?: number;
  /** There is a permission request to answer through the office (AgentInfo.permission). */
  answerable: boolean;
}
