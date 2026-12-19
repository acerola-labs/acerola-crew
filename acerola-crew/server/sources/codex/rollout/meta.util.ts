// Metadata the Codex rollout keeps outside the conversation: the session_meta (1st line: format, cwd, version, branch, subagent
// and parent thread) and the plan usage (`rate_limits` of the token_count, in windows by duration).
import { truncate } from '../../../../shared/activity/activity.module';
import type { AccountUsage, UsageWindowInfo } from '../../../../shared/types.type';
import { num, rec, str, toMs, type Rec } from './util.util';

/** Codex thread id (UUID). */
const THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Returns true when the value is a Codex thread id (a UUID string). */
export function isThreadId(value: unknown): value is string {
  return typeof value === 'string' && THREAD_ID.test(value);
}

// ------------------------------------------------------------------ session_meta

/** Format of a thread's history: 'paginated' (newer Codex) or 'legacy' (older Codex). */
export type HistoryMode = 'paginated' | 'legacy';

/** What the session_meta (1st line of the rollout) says about the thread. */
export interface RolloutMeta {
  threadId?: string;
  /** Root thread of the session (in a subagent, the main agent's). */
  sessionId?: string;
  cwd?: string;
  cliVersion?: string;
  historyMode: HistoryMode;
  gitBranch?: string;
  startedAt?: number;
  /** Internal Codex thread (guardian, review, compaction, memory...): stays out of the office. */
  internal: boolean;
  /** Subagent (spawn_agent): the parent thread and what is known about it. */
  parentThreadId?: string;
  agentNickname?: string;
  agentRole?: string;
  /** Path of the subagent in multi-agent v2 ("/root/child_task/grandchild_task"), when thread_spawn brings it. */
  agentPath?: string;
  /** subagent_history_start_ordinal: lines with a smaller ordinal are the history inherited from the parent (fork). */
  historyStart?: number;
}

/** Keys of an object in lowercase and without `_` (Codex already wrote `subagent`, `subAgent`, `thread_spawn`...). */
function looseGet(record: Rec, name: string): unknown {
  const want = name.toLowerCase().replace(/_/g, '');
  for (const [key, value] of Object.entries(record)) if (key.toLowerCase().replace(/_/g, '') === want) return value;
  return undefined;
}

/**
 * `source` of the session_meta: "cli", "vscode", "exec", "mcp", {"custom": ...}, {"internal": "guardian"},
 * {"subagent": "review" | "compact" | "memory_consolidation" | {"other": ...} | {"thread_spawn": {...}}}.
 */
function sourceInfo(src: unknown): { internal: boolean; spawn?: Rec } {
  const record = rec(src);
  if (!record) return { internal: false };
  if (looseGet(record, 'internal') !== undefined) return { internal: true };
  const sub = looseGet(record, 'subagent');
  if (sub === undefined) return { internal: false };
  const subRecord = rec(sub);
  const spawn = subRecord ? rec(looseGet(subRecord, 'thread_spawn')) : undefined;
  // review, compact, memory_consolidation and {"other": "guardian"}: internal, with no known parent.
  return spawn ? { internal: false, spawn } : { internal: true };
}

const INTERNAL_THREAD_SOURCES = new Set(['guardian_review', 'memory_consolidation']);

/** Absolute path of an agent in multi-agent v2: "/root" and names in lowercase, digits and `_`. */
const AGENT_PATH = /^\/root(?:\/[a-z0-9_]+)*$/;

/** Path of the agent itself: the main one is "/root"; the subagent's is that of thread_spawn (if it came). */
export function codexAgentPath(meta: RolloutMeta | undefined): string | undefined {
  if (!meta || meta.internal) return undefined;
  return meta.parentThreadId ? meta.agentPath : '/root';
}

/** The object without the fields whose value is undefined (keeps the order of the others). */
function definedOnly<T extends object>(fields: T): T {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as T;
}

/** A non-blank string field of the thread_spawn record of the source. */
function spawnField(spawn: Rec | undefined, name: string): string | undefined {
  return str(spawn ? looseGet(spawn, name) : undefined);
}

/** Who the thread is: ids, folder, version, branch and start time. */
function identityOf(payload: Rec, fallbackAt: number | undefined): Partial<RolloutMeta> {
  const branch = str(rec(payload.git)?.branch);
  return definedOnly({
    threadId: str(payload.id),
    sessionId: str(payload.session_id),
    cwd: str(payload.cwd),
    cliVersion: str(payload.cli_version),
    gitBranch: branch !== 'HEAD' ? branch : undefined,
    startedAt: toMs(payload.timestamp) ?? fallbackAt,
  });
}

/** The session id as the parent of the thread, when the session is another thread's and this one is not internal. */
function sessionAsParent(ids: { id?: string; sessionId?: string; internal: boolean }): string | undefined {
  const { id, sessionId, internal } = ids;
  return sessionId && id && sessionId !== id && !internal ? sessionId : undefined;
}

/** Parent thread of a subagent: from thread_spawn, from the payload, or the session when it is another thread. */
function parentThreadOf(
  payload: Rec,
  spawn: Rec | undefined,
  ids: { id?: string; sessionId?: string; internal: boolean },
): string | undefined {
  const parent = spawnField(spawn, 'parent_thread_id') ?? str(payload.parent_thread_id) ?? sessionAsParent(ids);
  return parent && isThreadId(parent) && parent !== ids.id ? parent : undefined;
}

/** Nickname, role and path of a subagent. */
function agentLabelsOf(payload: Rec, spawn: Rec | undefined): Partial<RolloutMeta> {
  const nickname = spawnField(spawn, 'agent_nickname') ?? str(payload.agent_nickname);
  const role = str(spawn ? (looseGet(spawn, 'agent_role') ?? looseGet(spawn, 'agent_type')) : undefined) ?? str(payload.agent_role);
  const agentPath = spawnField(spawn, 'agent_path');
  return definedOnly({
    agentNickname: nickname ? truncate(nickname, 40) : undefined,
    agentRole: role ? truncate(role, 40) : undefined,
    agentPath: agentPath && AGENT_PATH.test(agentPath) ? agentPath : undefined,
  });
}

/** Builds the thread metadata from the session_meta payload; `fallbackAt` is used when the payload has no timestamp. */
export function parseSessionMeta(payload: Rec, fallbackAt?: number): RolloutMeta {
  const src = sourceInfo(payload.source);
  const internal = src.internal || INTERNAL_THREAD_SOURCES.has(String(payload.thread_source ?? ''));
  const identity = identityOf(payload, fallbackAt);
  const ids = { id: identity.threadId, sessionId: identity.sessionId, internal };
  const historyStart = num(payload.subagent_history_start_ordinal);
  return {
    historyMode: payload.history_mode === 'paginated' ? 'paginated' : 'legacy',
    internal,
    ...identity,
    ...definedOnly({ parentThreadId: parentThreadOf(payload, src.spawn, ids) }),
    ...agentLabelsOf(payload, src.spawn),
    ...(historyStart !== undefined && historyStart >= 0 ? { historyStart } : {}),
  };
}

// ------------------------------------------------------------------ plan usage

/** Codex windows by duration (not by position): 300 min = 5 h session, 10080 min = week. */
const WINDOW_BY_MINUTES: Record<number, 'fiveHour' | 'sevenDay'> = { 300: 'fiveHour', 10080: 'sevenDay' };

/**
 * One window of `rate_limits` ({used_percent, window_minutes, ...}), of any duration. Reset: `resets_at` (epoch in seconds,
 * Codex ≥ 0.50) or `resets_in_seconds` (0.45/0.46, counted from the line's time). No duration or no percentage = undefined.
 */
function usageWindow(raw: unknown, lineAt: number): UsageWindowInfo | undefined {
  const w = rec(raw);
  const minutes = num(w?.window_minutes);
  const used = num(w?.used_percent);
  if (!w || minutes === undefined || minutes <= 0 || used === undefined) return undefined;
  const info: UsageWindowInfo = { windowMinutes: minutes, usedPercent: Math.min(100, Math.max(0, used)) };
  const resets = num(w.resets_at);
  const resetsIn = num(w.resets_in_seconds);
  if (resets !== undefined) info.resetsAt = resets < 1e12 ? Math.round(resets * 1000) : Math.round(resets);
  else if (resetsIn !== undefined) info.resetsAt = lineAt + Math.round(resetsIn * 1000);
  return info;
}

/**
 * `token_count.rate_limits` → account usage (source 'codex', `fetchedAt` = the line's time). `windows` = the meters the plan has,
 * in the order primary, secondary (one window per duration: the first wins); `fiveHour`/`sevenDay` stay filled by duration
 * (300/10080), for those who read the fixed fields. Also accepts the flat format of 0.40 (`primary_used_percent`,
 * `primary_window_minutes`, ...). `primary` null with `rate_limit_reached_type` = no quota or credits (`noQuota`), not 0%.
 * With no window and with quota = undefined.
 */
export function usageFromRateLimits(raw: unknown, lineAt: number): AccountUsage | undefined {
  const limits = rec(raw);
  if (!limits || !isDefaultQuota(limits)) return undefined;
  const usage: AccountUsage = { source: 'codex', fetchedAt: lineAt };
  const windows = collectWindows(limits, lineAt);
  for (const w of windows) {
    const key = WINDOW_BY_MINUTES[w.windowMinutes];
    if (key) usage[key] = w.resetsAt === undefined ? { utilization: w.usedPercent } : { utilization: w.usedPercent, resetsAt: w.resetsAt };
  }
  if (windows.length) usage.windows = windows;
  if (hasNoQuota(limits)) usage.noQuota = true;
  return windows.length || usage.noQuota ? usage : undefined;
}

// Only the default quota ("codex"); models with their own quota (another limit_id) would make the number jump between the two.
function isDefaultQuota(limits: Rec): boolean {
  const limit = str(limits.limit_id);
  return !limit || limit === 'codex';
}

/** `primary` null with a reason for the limit being reached: no quota or credits, which is not 0%. */
function hasNoQuota(limits: Rec): boolean {
  return (limits.primary === null || limits.primary === undefined) && !!str(limits.rate_limit_reached_type);
}

/** The windows of the primary and secondary slots (nested, or in the flat format of 0.40), one per duration: the first wins. */
function collectWindows(limits: Rec, lineAt: number): UsageWindowInfo[] {
  const windows: UsageWindowInfo[] = [];
  for (const slot of ['primary', 'secondary'] as const) {
    const w =
      usageWindow(limits[slot], lineAt) ??
      usageWindow({ used_percent: limits[`${slot}_used_percent`], window_minutes: limits[`${slot}_window_minutes`] }, lineAt);
    if (!w || windows.some((x) => x.windowMinutes === w.windowMinutes)) continue;
    windows.push(w);
  }
  return windows;
}
