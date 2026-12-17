// Timings and limits of the OpenCode source.

/** Session with no activity and stopped for longer than this leaves the office. */
export const RECENT_MS = 30 * 60_000;
/** Server down for longer than this: the source's agents disappear. */
export const OFFLINE_GRACE_MS = 15_000;
/** Sweep interval (sessions that aged out leave; stopped activity goes back to "thinking"). */
export const SWEEP_MS = 10_000;
/** Wait between reconnection attempts: grows from RETRY_MIN_MS up to RETRY_MAX_MS. */
export const RETRY_MIN_MS = 1_000;
/** Longest wait between reconnection attempts. */
export const RETRY_MAX_MS = 30_000;
/** Event stream without any byte for this long: dead connection, reconnect. */
export const STALL_MS = 120_000;
/** Newest sessions requested at boot. */
export const RECENT_LIMIT = 100;
/** Maximum depth when resolving parents (session under session under session...). */
export const MAX_DEPTH = 4;

/** Source timings (the defaults are the production ones; the tests shorten them). */
export interface OpenCodeTiming {
  recentMs: number;
  graceMs: number;
  sweepMs: number;
  retryMinMs: number;
  retryMaxMs: number;
  stallMs: number;
}
