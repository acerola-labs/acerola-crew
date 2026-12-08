// Constants of the messages plugin: the default port, the polling timings and the size limits of what goes to Crew.

/** Default Crew port (the same as the server, the mod and docker-compose). */
export const DEFAULT_PORT = 4747;
/** Interval between questions to Crew; when it is offline, it backs off to OFFLINE_POLL_MS until it comes back. */
export const POLL_MS = 2_000;
/** Interval between questions to Crew while it is offline. */
export const OFFLINE_POLL_MS = 30_000;
/** How long to wait for the local Crew to answer (`$.http.fetch` takes no AbortSignal: the race is against a timer). */
export const FETCH_TIMEOUT_MS = 2_000;
/** How long to wait for `$.prompt.submit` to return before counting the message as queued in the session. */
export const SUBMIT_WAIT_MS = 2_000;
/** Every how many rounds the slash command list is read again (30 rounds of 2 s = 1 min). */
export const COMMANDS_EVERY = 30;
/** How many commands go in the list (the question body has a limit on the server). */
export const MAX_COMMANDS = 500;
/** Size of each command description (the question body has a limit on the server). */
export const MAX_DESCRIPTION = 200;
/** Maximum size of a failure reason (it comes from a hook or an exception; the message text is never cut). */
export const MAX_REASON = 500;
