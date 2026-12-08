/** Milliseconds in one hour. */
export const HOUR_MS = 3_600_000;
/** Milliseconds in one day of 24 hours. */
export const DAY_MS = 24 * HOUR_MS;
/** A gap between samples longer than this is not integrated (stalled server, sleeping computer). */
export const MAX_GAP_MS = 120_000;
/**
 * Baseline window: in the first seconds of an agent that already existed (boot, resumed session) the cumulative numbers only
 * raise the reference, because reading the start of a long transcript arrives later and is not new usage.
 */
export const SETTLE_MS = 20_000;
/** Agents seen right at boot get a longer window (the reads of the start of each file are queued). */
export const BOOT_SETTLE_MS = 90_000;
/** An agent that left the office keeps its baseline for this long (if it comes back, it is not counted again). */
export const KEEP_GONE_MS = 6 * HOUR_MS;
/** A wait shorter than this (a registry blink) is counted neither in the totals nor in the ranking. */
export const MIN_WAIT_MS = 3_000;
/** Waits kept per file day (the shortest ones leave first). */
export const MAX_WAITS_PER_DAY = 1_000;
/** Longest waits returned by a query. */
export const TOP_WAITS = 10;
/** Days kept besides today. */
export const RETENTION_DAYS = 30;
/**
 * Window in which a jump is impossible within one sample (dozens of tools or millions of tokens in seconds): it is a re-read
 * (start of the transcript, rewritten file), not new usage, and it only moves the baseline.
 */
export const JUMP_WINDOW_MS = 10_000;
/** Largest plausible growth of each cumulative number inside the jump window. */
export const JUMP_LIMITS = { toolCalls: 60, tokensIn: 5_000_000, tokensOut: 500_000, costUSD: 50 } as const;
/** Two waits of the same agent separated by less than this become one. */
export const WAIT_JOIN_MS = 1_500;
/** A wait whose last sample is newer than this is still going on. */
export const ONGOING_WAIT_MS = 10_000;
/** Colour shown for an account whose colour is unknown or invalid. */
export const DEFAULT_ACCOUNT_COLOR = '#8b98b3';
/** Short label shown for an account whose label is unknown. */
export const DEFAULT_ACCOUNT_SHORT = '?';
