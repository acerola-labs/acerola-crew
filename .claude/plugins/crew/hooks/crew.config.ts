// Constants of the Crew mod: the default port and the timings of the polling loop and of the usage file.

/** Default Crew port (the same as the server, the permission hook and docker-compose). */
export const DEFAULT_PORT = 4747;
/** Interval between questions to Crew; when it is offline, it backs off to OFFLINE_POLL_MS until it comes back. */
export const POLL_MS = 5_000;
/** Interval between questions to Crew while it is offline. */
export const OFFLINE_POLL_MS = 30_000;
/** How long to wait for the local Crew to answer (`$.http.fetch` takes no AbortSignal: the race is against a timer). */
export const FETCH_TIMEOUT_MS = 2_000;
/** Identical values written less than this long ago are not rewritten (the same rule as the tap). */
export const MIN_REWRITE_MS = 10_000;
/** Names shown on the line under the prompt before the "and N more". */
export const MAX_NAMES = 3;
