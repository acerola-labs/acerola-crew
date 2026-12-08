// A duration in milliseconds as short text.

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

/** "42s", "3min 5s" or "2h 10min" for a duration in milliseconds. */
export function formatDuration(durationMs: number): string {
  const totalSeconds = Math.round(durationMs / MS_PER_SECOND);
  if (totalSeconds < SECONDS_PER_MINUTE) return `${totalSeconds}s`;
  const totalMinutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;
  if (totalMinutes < MINUTES_PER_HOUR) return `${totalMinutes}min${seconds ? ` ${seconds}s` : ''}`;
  const minutes = totalMinutes % MINUTES_PER_HOUR;
  return `${Math.floor(totalMinutes / MINUTES_PER_HOUR)}h${minutes ? ` ${minutes}min` : ''}`;
}
