// Types of the permission request registry: what it needs from Office, what it answers and what it keeps per request.
import type {
  Activity,
  AgentInfo,
  CodexDecision,
  PermissionAnswer,
  PermissionDecision,
  PermissionRequestInfo,
  PlainExplanation,
} from '../../../shared/types.type';
import type { AskFormat } from '../registry-parse.module';

/** What the registry uses from Office (minimal interface: makes testing easier). */
export interface OfficeLike {
  get(id: string): AgentInfo | undefined;
  list(): AgentInfo[];
  markDirty(): void;
  addActivity(id: string, activity: Activity, current: boolean, opts?: { feed?: boolean }): void;
  /** Warning "asks permission" or "has a question" (same dedupe as the "needs you" warning of the status). */
  noticePermission(id: string, what: string, kind?: 'permission' | 'question'): void;
}

/** Options for PermissionRegistry: the office, the viewers, the transcript lookup, the Codex account, demo hooks, clock and limits. */
export interface RegistryOptions {
  office: OfficeLike;
  /** Connected local pages (Hub.localSize): with none, the request is not diverted from the terminal. */
  viewers: () => number;
  /** Transcript of a present agent (ClaudeWatcher.transcriptPathOf). */
  transcriptPathOf?: (agentId: string) => string | undefined;
  /**
   * Codex account (AgentInfo.account) of a Codex hook request, by the CODEX_HOME folder it sends (the basename the hook
   * computes does not know the disambiguated ids, e.g. ".codex~2"). undefined = the hook's account applies.
   */
  codexAccount?: (account: string | undefined, codexHome: string | undefined) => string | undefined;
  /** Decision for a fictitious demo request (Office.decideDemoPermission); true = it was a demo one. */
  demoDecide?: (id: string, decision: PermissionDecision) => boolean;
  /** Detail of a fictitious demo request (the snapshot already carries it). */
  demoDetail?: (id: string) => PermissionRequestInfo | undefined;
  /** The user's home folder, to say "in Claude Code's internal notebook" instead of the path (default: os.homedir()). */
  home?: () => string | undefined;
  /**
   * Refines the plain-language explanation (CREW_EXPLICAR=claude, permissions/explain-claude.ts): returns the new `what`
   * or undefined to keep the heuristic one. Runs after the registry; the risk never changes.
   */
  refine?: (info: PermissionRequestInfo, plain: PlainExplanation) => Promise<string | undefined>;
  now?: () => number;
  /** Interval of the internal clock (start). */
  tickMs?: number;
  orphanMs?: number;
  resolvedKeepMs?: number;
  maxPending?: number;
}

/** parallel = the thread is served by Codex's parallel channel (the request arrives through the app-server). */
export type SkipReason = 'no-viewers' | 'unknown-session' | 'unsupported-tool' | 'too-many' | 'parallel';
/** Result of register: the request id and its expiry, or the reason it was skipped. */
export type RegisterResult = { id: string; expiresAt: number } | { skip: SkipReason };
/** replaced = Codex hook request swapped for the 'parallel' request of the same thread (the hook exits without deciding). */
export type ReleaseReason = 'terminal' | 'answered' | 'expired' | 'orphan' | 'gone' | 'unwatched' | 'shutdown' | 'replaced';

/** Approval request from Codex's parallel channel (app-server), for registerParallel. */
export interface ParallelRequestInput {
  /** Unique key of the request in the channel (e.g. `<account>:<requestId>`). */
  key: string;
  /** Codex account (Crew's id, already disambiguated) and thread. */
  account: string;
  threadId: string;
  tool: string; // 'exec_command' | 'apply_patch' (names from codexToolView)
  input: Record<string, unknown>;
  cwd?: string;
  reason?: string;
  decisions: CodexDecision[];
}

/** The Codex app-server channel the registry hands decisions to and asks about served threads. */
export interface ParallelSink {
  /** Passes the decision on to the app-server. 'gone' = the request was already answered/cancelled there. */
  decide(key: string, decision: CodexDecision): Promise<'ok' | 'gone' | 'unavailable'>;
  /** The thread is now served by the parallel channel (the hook must exit without deciding). */
  owns(account: string, threadId: string): boolean;
}

/**
 * Answer to a hook wait. `answer`: the answers by position (the hook swaps them for the original texts of the
 * AskUserQuestion it received from Claude Code).
 */
export type WaitResult =
  | { status: 'pending' }
  | { status: 'decided'; behavior: 'allow' | 'deny'; message?: string; interrupt?: boolean; suggestion?: number }
  | { status: 'decided'; behavior: 'answer'; answers: PermissionAnswer[] }
  | { status: 'released'; reason: ReleaseReason };

/**
 * invalid = unknown rule suggestion (or `forSession` on a Claude Code request); invalid-answer = decision that does not
 * fit the kind of request (a question is answered with `answer`, and only that) or answers that do not match the
 * questions; unsupported = Codex does not accept it (interrupting, "always allow" or, on a 'parallel' request, a
 * decision it does not offer); unavailable = 'parallel' request whose channel with the app-server is not available (the
 * decision did not go out).
 */
export type DecideResult = 'ok' | 'not-found' | 'conflict' | 'invalid' | 'invalid-answer' | 'unsupported' | 'unavailable';

/** A long-poll waiting for the decision: how to answer it and the timer that ends the wait. */
export interface Waiter {
  done: (result: WaitResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** What is kept for the 'parallel' (app-server channel) request. */
export interface ParallelState {
  key: string;
  /** The office's decision on its way to the app-server or already delivered (only one per request). */
  sent?: CodexDecision;
  /** When the app-server accepted the decision from here (the card waits for resolveParallel). */
  sentAt?: number;
}

/** A request the registry holds: what the page sees plus the bookkeeping to expire, release and answer it. */
export interface Pending {
  /** Full version (with `input`): GET /api/permissions/:id. */
  info: PermissionRequestInfo;
  /** Codex request (without the lookup of the answer in the transcript). */
  codex?: boolean;
  /** Question (AskUserQuestion): the format of `tool_input.questions`, by position (undefined = invalid input). */
  askFormat?: Array<AskFormat | undefined>;
  agentId: string;
  sessionId: string;
  /** agent_id of the hook (subagent request). */
  hookAgentId?: string;
  signature: string;
  toolUseId?: string;
  lastScanAt: number;
  /** The session registry already showed the main agent waiting (the dialog opened in the terminal). */
  sawWaiting?: boolean;
  /** Since when it stopped waiting (after having waited). */
  notWaitingSince?: number;
  waiters: Set<Waiter>;
  /** Since when no hook is waiting. */
  idleSince: number;
  outcome?: Exclude<WaitResult, { status: 'pending' }>;
  resolvedAt?: number;
  /** 'parallel' request (app-server channel). In it, `sessionId` is the thread. */
  parallel?: ParallelState;
}
