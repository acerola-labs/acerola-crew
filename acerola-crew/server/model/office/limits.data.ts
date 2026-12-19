// Time limits and sizes of the office model.

/** Grace period before a closed main session leaves the office, in milliseconds. */
export const OFFLINE_GRACE_MS = 20_000;
/** Grace period before a finished subagent leaves its room, in milliseconds. */
export const DONE_GRACE_MS = 25_000;
/** Cooldown before a freed room slot is given out again, in milliseconds. */
export const SLOT_COOLDOWN_MS = 30_000;
/** Window in which a repeated notice is dropped, in milliseconds (the default). */
export const NOTICE_DEDUPE_MS = 10_000;
/** "Waiting for the shell" notice: at most one every 10 min per agent. */
export const SHELL_NOTICE_DEDUPE_MS = 600_000;
/** GitHub event older than this (an old line read again) does not animate the room or raise a notice. */
export const GITHUB_LIVE_MS = 120_000;
/** Activities kept in the `recent` list of an agent. */
export const RECENT_LIMIT = 30;
/**
 * Activities per agent that go in the snapshot (SSE). The whole snapshot goes out on every change, and the full `recent`
 * was ~87% of it; the long timeline comes from GET /api/agents/:id, and the feed already sends each activity separately.
 */
export const SNAPSHOT_RECENT = 8;
/** Activities kept in the long history of an agent. */
export const HISTORY_LIMIT = 200;
/** Items kept in the feed. */
export const FEED_LIMIT = 200;
