// Deadlines and tables of the Codex parallel approval channel (the rules that use them live in the neighbouring modules).
import type { CodexDecision } from '../../../../../shared/types.type';

/** No connection: interval between the daemon checks of each account. */
export const DISCOVERY_MS = 30_000;
/** Reconnection after a drop: starts at 1 s and doubles up to 30 s (back to 1 s when the connection is ready). */
export const BACKOFF_MIN_MS = 1_000;
/** Upper bound of the reconnection backoff. */
export const BACKOFF_MAX_MS = 30_000;
/** Thread still without a rollout (before the first turn): tries the resume again after this. */
export const RESUME_RETRY_MS = 5_000;
/** Turn closed (setTurnOpen false): unsubscribes the thread after this, if the turn does not reopen first. */
export const UNSUBSCRIBE_AFTER_MS = 60_000;
/**
 * Open turn with no event from the thread (notification or app-server request, reopened turn) for this long: unsubscribes.
 * The same maximum deadline Codex gives an idle thread with no subscribers before unloading it. A long command sends no
 * events (its output comes as deltas, which the Crew ignores): past the deadline, the next requests go back to the hook.
 */
export const STALE_RELEASE_MS = 30 * 60_000;
/** Proxy open without the connection ready (101 + initialize) up to here: drops and retries with backoff. */
export const HANDSHAKE_TIMEOUT_MS = 15_000;
/**
 * Heartbeat of the ready connection: a ping (a thread/loaded/list of 1) every HEARTBEAT_MS; with no answer within
 * HEARTBEAT_TIMEOUT_MS, the connection drops. With the daemon dead, the proxy (a child of the Crew) stays alive and nothing closes.
 */
export const HEARTBEAT_MS = 15_000;
/** Deadline for the heartbeat answer: past it, the connection drops. */
export const HEARTBEAT_TIMEOUT_MS = 10_000;
/** How long `codex app-server daemon version` may take before the daemon counts as not running. */
export const DAEMON_CHECK_TIMEOUT_MS = 5_000;
/** Default interval of the internal clock. */
export const TICK_MS = 1_000;
/** Request without `availableDecisions`: the office offers all four. */
export const ALL_DECISIONS: readonly CodexDecision[] = ['accept', 'acceptForSession', 'decline', 'cancel'];
/** Decisions the card offers (the office never sends cancel): without any of them, the request stays in the terminal only. */
export const OFFICE_DECISIONS: ReadonlySet<CodexDecision> = new Set<CodexDecision>(['accept', 'acceptForSession', 'decline']);
