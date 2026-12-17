// Types of the office model: what it gets from outside (OfficeDeps), the inputs of each mutation, the record kept per agent
// and what a commit hands the hub.
import type {
  AccountInfo,
  Activity,
  AgentInfo,
  AgentStats,
  AgentStatus,
  EngineInfo,
  FeedItem,
  NoticeLevel,
  Notice,
  OfficeSnapshot,
  PendingReply,
  PermissionRequestInfo,
  Provider,
  PtyInfo,
  PtyStatus,
  ShellJob,
  SourceInfo,
  TaskItem,
} from '../../../shared/types.type';
import type { AppearanceParts } from '../../../shared/appearance/appearance.module';
import type { NameStore } from '../names.module';

/** Everything the office gets from outside: names, sources, accounts and the optional features. */
export interface OfficeDeps {
  names: NameStore;
  /** Name the user chose for the folder's room (model/room-aliases.ts), if any. */
  roomAlias?: (path: string) => string | undefined;
  /** Names the room after the title of the main session when there is no alias (CREW_ROOM_TITLES). */
  roomTitles?: boolean;
  version: string;
  /** Build of the served client (see OfficeSnapshot.meta.build); absent in dev mode and in tests. */
  build?: () => string | undefined;
  startedAt: number;
  /** Real accounts, with the number of open sessions of each. */
  accounts: (sessions: ReadonlyMap<string, number>) => AccountInfo[];
  /** The file store is on (see meta.files). */
  files?: boolean;
  /** Engines with the names the user chose; without it the snapshot carries none and the client uses the built-in names. */
  engines?: () => EngineInfo[];
  sources: () => SourceInfo[];
  /** Friendly name of the account (e.g. "Conta D") for the notices. */
  accountName: (id: string) => string | undefined;
  /** Terminal turned on (see OfficeSnapshot.meta.terminal and ServerConfig.terminal). */
  terminal?: boolean;
  /** Pending permission requests per agent (PermissionRegistry.snapshot), put in the snapshot. */
  permissions?: () => ReadonlyMap<string, PermissionRequestInfo>;
  /**
   * Agents whose session the message registry sees connected (MessageRegistry.reachable): they become AgentInfo.canMessage.
   * Absent = messages through the office turned off (OfficeSnapshot.meta.messages).
   */
  messages?: () => ReadonlySet<string>;
  /** Interactive terminals (PtyManager): the feature's state and the open ones. */
  ptys?: () => { status: PtyStatus; list: PtyInfo[] };
  now?: () => number;
}

/** What the transcript knows about the agent (applied at once). */
export interface TranscriptSummary {
  title?: string;
  tasks: TaskItem[];
  /** End-of-turn question waiting for an answer (AgentInfo.reply). */
  reply?: PendingReply;
  stats: AgentStats;
  model?: string;
  gitBranch?: string;
  permissionMode?: string;
  /** First known event (subagents: the real start, after reading the start of the file). */
  firstAt?: number;
  lastAt?: number;
}

/** Data to register a main agent (a session) in its room. */
export interface MainInput {
  id: string;
  /** Tool of the agent (AgentInfo.provider); absent = 'claude'. Subagents inherit the main agent's. */
  provider?: Provider;
  account: string;
  sessionId: string;
  cwd: string;
  role: string;
  startedAt: number;
  status: AgentStatus;
  waitingFor?: string;
}

/** Data to register a subagent under its parent agent. */
export interface SubInput {
  id: string;
  parentId: string;
  sessionId: string;
  role: string;
  /** Type of the subagent ("code-reviewer"), when the call named one: it becomes the character's name. */
  subagentType?: string;
  title?: string;
  background: boolean;
  startedAt: number;
  /** Enters idle (a team member waiting for the next task). */
  idle?: boolean;
  /** Tool of the subagent when it is not its parent's (e.g. OpenCode under a Claude Code agent); absent = the parent's. */
  provider?: Provider;
  /** Account of the subagent when it is not its parent's (OpenCode under a Claude Code agent: the tokens go to its account); absent = the parent's. */
  account?: string;
}

/** What the office keeps about one agent: its public info plus the bookkeeping behind the bubbles. */
export interface AgentRecord {
  info: AgentInfo;
  history: Activity[];
  removeAt?: number;
  /** Start of the current turn (for the "finished in X" activity). */
  turnStart?: number;
  /** "Done" activity synthesized by the status change (replaced by the transcript's, if it comes). */
  synthDone?: { id: string; at: number };
  /** "Needs you" activity synthesized; when leaving the wait, the previous activity becomes the current one again. */
  synthWait?: { id: string; prev?: Activity };
  /** "Waiting for the shell" bubble synthesized in this episode of the 'shell' status (and the activity it covered). */
  shellWait?: { id: string; prev?: Activity };
}

/** What finished (for the 'ShellDone' activity and its notice). */
export interface ShellDoneInput {
  /** Id of the job (background task or tool_use): makes the activity idempotent when re-read. */
  id: string;
  label: string;
  startedAt: number;
  command?: string;
}

/** Character chosen in the editor (already validated: see shared/appearance.ts). */
export interface CharacterInput {
  name: string;
  seed: number;
  parts: AppearanceParts;
}

/** Outcome of an editor change: 'ok', 'not-found' (no such main agent), or 'conflict' with the reason. */
export type CharacterResult = { result: 'ok' } | { result: 'not-found' } | { result: 'conflict'; message: string };

/** What commit() hands the hub: the snapshot, whether it changed, and the feed and notices to send. */
export interface CommitResult {
  snapshot: OfficeSnapshot;
  changed: boolean;
  feed: FeedItem[];
  notices: Notice[];
}

/** Kinds of notice the office raises (with the agent id or room id as the key, they make the dedupe key). */
export type NoticeKind = 'arrive' | 'room' | 'wait' | 'deliver' | 'done' | 'leave' | 'shell' | 'shellDone' | 'github' | 'character';

/** What `notice` needs: the kind and key (dedupe), the level and text, the room, and the dedupe overrides. */
export interface NoticeInput {
  kind: NoticeKind;
  key: string;
  level: NoticeLevel;
  text: string;
  roomId?: string;
  dedupeKey?: string;
  dedupeMs?: number;
}
