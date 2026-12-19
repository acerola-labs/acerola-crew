// Pure helpers that turn the session rate limits into the usage record the Crew server reads.
import type { SessionRateLimit } from 'claude-code';
import { accountIdOf } from './paths.util.ts';

/** Highest percentage a plan window can report. */
const MAX_PERCENT = 100;

/** One window in the tap format: percentage 0-100 and reset time in SECONDS since the epoch. */
export interface UsageWindow {
  utilization: number;
  resets_at?: number;
}

/** The usage file: the tap format plus `source`, to tell who wrote it. */
export interface UsageRecord {
  accountId: string;
  configDir: string;
  fetchedAt: number;
  five_hour?: UsageWindow;
  seven_day?: UsageWindow;
  source: 'mod';
}

/**
 * One window of `$.session.usage().rateLimits` in the tap format. `percentUsed` comes from 0 to 100 (it goes over
 * 100 only on a blown spend limit, which we do not write); `resetsAt` comes as ISO 8601 and the tap writes SECONDS.
 */
export function windowOf(limit: SessionRateLimit | undefined): UsageWindow | undefined {
  if (!limit || typeof limit.percentUsed !== 'number' || !Number.isFinite(limit.percentUsed)) return undefined;
  const window: UsageWindow = { utilization: Math.min(MAX_PERCENT, Math.max(0, limit.percentUsed)) };
  const resetMs = typeof limit.resetsAt === 'string' ? Date.parse(limit.resetsAt) : Number.NaN;
  if (Number.isFinite(resetMs)) window.resets_at = Math.round(resetMs / 1_000);
  return window;
}

/**
 * The record to write, or undefined when there is no usable window (outside a subscription, or before the first
 * API answer, `rateLimits` is empty). Only `five_hour` and `seven_day`: a gateway's `spend_limit` is not a plan limit.
 */
export function usageRecord(rateLimits: readonly SessionRateLimit[], configDir: string, now: number): UsageRecord | undefined {
  const accountId = accountIdOf(configDir);
  if (!accountId) return undefined;
  const fiveHour = windowOf(rateLimits.find((limit) => limit.kind === 'five_hour'));
  const sevenDay = windowOf(rateLimits.find((limit) => limit.kind === 'seven_day'));
  if (!fiveHour && !sevenDay) return undefined;
  const record: UsageRecord = { accountId, configDir, fetchedAt: now, source: 'mod' };
  if (fiveHour) record.five_hour = fiveHour;
  if (sevenDay) record.seven_day = sevenDay;
  return record;
}
