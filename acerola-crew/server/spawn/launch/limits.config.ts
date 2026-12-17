// Limits and deadlines of the spawn requests.

/** Maximum size of the request (the whole link goes through the command line of `open`). */
export const PROMPT_MAX = 8_000;
/** Maximum length of the folder path of a request. */
export const FOLDER_MAX = 1_024;
/** Deadline of `open`. */
export const OPEN_TIMEOUT_MS = 10_000;
/** Deadline of `claude --bg` (it starts the background service the first time and comes back). */
export const CLI_TIMEOUT_MS = 30_000;
/** Maximum length of the name of a background session. */
export const NAME_MAX = 48;
/** The helper counts as present until this long after its last round. */
export const HOST_PRESENCE_MS = 10_000;
/**
 * A request that was fetched but not confirmed becomes a failure; so does one nobody fetched. Whoever runs it may take
 * `claude --bg` plus `open` (CLI_TIMEOUT_MS + OPEN_TIMEOUT_MS): the "fetched" deadline covers both with some slack, and
 * the page waits longer than the sum of the two deadlines (client/src/ui/spawn.ts), so it never says "not confirmed"
 * about something that still opens.
 */
export const SENT_TIMEOUT_MS = CLI_TIMEOUT_MS + OPEN_TIMEOUT_MS + 10_000;
/** A request nobody fetched from the helper within this time becomes a failure. */
export const QUEUED_TIMEOUT_MS = 30_000;
/** Resolved requests stay this long for the GET. */
export const KEEP_MS = 10 * 60_000;
/** Requests waiting to open at the same time (the next one is refused). */
export const MAX_OPEN = 5;
/** Maximum length of an error text kept from a request. */
export const ERROR_MAX = 300;
