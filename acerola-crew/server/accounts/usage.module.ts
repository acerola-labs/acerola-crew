// Plan usage (5-hour and weekly session) per account, from local sources:
// - 'statusline': rate_limits that Claude Code sends to the statusline, written by
//   the Crew mod (recommended: live);
// - 'cache': cachedUsageUtilization written by Claude Code itself (when someone runs /usage);
// - 'codex': rate_limits from the Codex session files, pushed by the Codex source (AccountsService.setUsage).
// The source with the most recent numbers (highest fetchedAt) always wins. None of them reads credentials
// or makes network calls: they are only files that Claude Code already writes on the machine.
import type { AccountInfo, AccountUsage, UsageWindow } from '../../shared/types.type';

/** Where a plan-usage reading came from. */
export type UsageSource = AccountUsage['source'];
/** The status shown with an account's plan usage. */
export type UsageStatus = AccountInfo['usageStatus'];

/** Numbers older than 30 min are shown as "stale". */
export const STALE_AFTER_MS = 30 * 60_000;
const WINDOW_KEYS = ['fiveHour', 'sevenDay', 'sevenDayOpus', 'sevenDaySonnet'] as const;
/** Each window as Claude Code writes it, and the field of AccountUsage it fills. */
const WINDOW_FIELDS = [
  ['five_hour', 'fiveHour'],
  ['seven_day', 'sevenDay'],
  ['seven_day_opus', 'sevenDayOpus'],
  ['seven_day_sonnet', 'sevenDaySonnet'],
] as const;

function num(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

/** Converts an ISO date, epoch in ms or epoch in seconds to epoch ms. */
export function toEpochMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? Math.round(value * 1000) : Math.round(value);
  if (typeof value === 'string' && value.trim()) {
    const time = Date.parse(value);
    return Number.isNaN(time) ? undefined : time;
  }
  return undefined;
}

/** One window in the Claude Code format ({utilization, resets_at}) -> UsageWindow. */
function parseWindow(raw: unknown): UsageWindow | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const record = raw as Record<string, unknown>;
  const utilization = num(record.utilization);
  if (utilization === undefined) return undefined;
  const w: UsageWindow = { utilization: Math.min(100, Math.max(0, utilization)) };
  const resets = toEpochMs(record.resets_at ?? record.resetsAt);
  if (resets !== undefined) w.resetsAt = resets;
  return w;
}

/**
 * Normalizes the usage windows into the format that Claude Code writes (the /usage cache) and sends to the statusline:
 * {five_hour, seven_day, seven_day_opus, seven_day_sonnet, ...}. Without any window -> undefined.
 */
export function usageFromWindows(raw: unknown, source: UsageSource, fetchedAt: number): AccountUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const record = raw as Record<string, unknown>;
  const usage: AccountUsage = { source, fetchedAt };
  let found = false;
  for (const [rawKey, key] of WINDOW_FIELDS) {
    const window = parseWindow(record[rawKey]);
    if (!window) continue;
    usage[key] = window;
    found = true;
  }
  return found ? usage : undefined;
}

/** `cachedUsageUtilization` from .claude.json ({fetchedAtMs, utilization:{...}}) -> AccountUsage. */
export function usageFromCache(cached: unknown): AccountUsage | undefined {
  if (!cached || typeof cached !== 'object') return undefined;
  const record = cached as Record<string, unknown>;
  const fetchedAt = toEpochMs(record.fetchedAtMs ?? record.fetchedAt);
  if (fetchedAt === undefined) return undefined;
  return usageFromWindows(record.utilization, 'cache', fetchedAt);
}

/**
 * Windows whose reset has already passed since the collection are left WITHOUT DATA (the fixed fields fiveHour/sevenDay...
 * are omitted): the old percentage no longer holds and it is not possible to know how much was used in the new window —
 * showing 0% would make the quota look full. They come back when the source brings new numbers. The `windows` list (Codex)
 * stays whole: it is what says which meters the plan has, and the client shows "—" on the window whose `resetsAt` has
 * already passed.
 */
export function rollover(usage: AccountUsage, now: number): AccountUsage {
  const out: AccountUsage = { ...usage };
  for (const key of WINDOW_KEYS) {
    const w = usage[key];
    if (w?.resetsAt !== undefined && w.resetsAt <= now) delete out[key];
  }
  return out;
}

/** What the page shows for an account's plan usage: the numbers (if any) and the status. */
export interface UsageView {
  usage?: AccountUsage;
  status: UsageStatus;
}

/** Keeps each source's numbers per account and decides what to show. */
export class UsageStore {
  private entries = new Map<string, Map<UsageSource, AccountUsage>>();

  /** Records the numbers of a source. Returns true if something changed. */
  set(accountId: string, usage: AccountUsage): boolean {
    let sources = this.entries.get(accountId);
    if (!sources) this.entries.set(accountId, (sources = new Map()));
    const prev = sources.get(usage.source);
    sources.set(usage.source, usage);
    return JSON.stringify(prev) !== JSON.stringify(usage);
  }

  clear(accountId: string, source: UsageSource): boolean {
    return this.entries.get(accountId)?.delete(source) ?? false;
  }

  /** Forgets all the sources of the account (it left). Returns true if there was something. */
  forget(accountId: string): boolean {
    const had = !!this.entries.get(accountId)?.size;
    this.entries.delete(accountId);
    return had;
  }

  view(accountId: string, now: number): UsageView {
    const all = [...(this.entries.get(accountId)?.values() ?? [])];
    const best = all.reduce<AccountUsage | undefined>(
      (current, candidate) => (!current || candidate.fetchedAt > current.fetchedAt ? candidate : current),
      undefined,
    );
    if (!best) return { status: 'disabled' };
    return { usage: rollover(best, now), status: now - best.fetchedAt > STALE_AFTER_MS ? 'stale' : 'ok' };
  }
}
