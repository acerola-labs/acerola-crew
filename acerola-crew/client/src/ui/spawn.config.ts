// Limits and timings of the "New agent" panel.

/** Maximum length of the request text. */
export const SPAWN_PROMPT_MAX = 8_000;
/** Maximum number of attachments per request. */
export const MAX_FILES = 8;
/** Maximum size of one attachment, in bytes. */
export const MAX_FILE_BYTES = 15 * 1024 * 1024;
/** Interval between polls of a starting session. */
export const POLL_MS = 700;
/**
 * How long the page waits for the request to open: longer than the server takes to give up (queue 30 s + `claude --bg`
 * and `open`, 50 s; server/spawn/spawn.ts), so it never says "not confirmed" about something that is still going to open.
 */
export const WAIT_MS = 90_000;
/** localStorage key of the last chosen folder. */
export const LAST_FOLDER_KEY = 'crew.spawn.folder';
