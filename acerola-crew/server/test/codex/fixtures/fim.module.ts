// SYNTHETIC constructors for the end of a Codex turn: the task_complete of a turn that ends with an error, in the format of the
// TurnCompleteEvent of 0.160.1 (`error: {message, codex_error_info}`; e.g. the usage limit). The message is invented;
// nothing comes from real conversations.

const isoTime = (timeMs: number) => new Date(timeMs).toISOString();

/** Synthetic message of a reached usage limit. */
export const LIMIT_MESSAGE = 'Limite de uso sintético atingido. Tente de novo mais tarde.';

/** task_complete of a turn that ended with an error (no final answer). */
// quality-allow: positional fixture builder, called with these arguments by many test files outside this change
export function taskCompleteError(
  turn: string,
  timeMs: number,
  durationMs: number,
  message = LIMIT_MESSAGE,
  info = 'usage_limit_exceeded',
): string {
  return JSON.stringify({
    timestamp: isoTime(timeMs),
    type: 'event_msg',
    payload: {
      type: 'task_complete',
      turn_id: turn,
      last_agent_message: null,
      error: { message, codex_error_info: info },
      duration_ms: durationMs,
    },
  });
}
