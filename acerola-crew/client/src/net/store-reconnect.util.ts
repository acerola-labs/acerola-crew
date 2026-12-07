// Waiting policy between attempts to reopen the server stream.

/** Wait before the first reconnection attempt (ms); it doubles on every failure: 2 s, 4 s, 8 s... */
export const RECONNECT_BASE_MS = 2_000;
/** Longest wait between reconnection attempts (ms). */
export const RECONNECT_MAX_MS = 30_000;

/** How long to wait before reconnection attempt number `attempt` (0 = the first). */
export function reconnectDelay(attempt: number): number {
  return Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** Math.max(0, attempt));
}
