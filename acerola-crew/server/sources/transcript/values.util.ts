// Small value helpers shared by the transcript parser (loose JSON in, typed values out).
import { maskedCut } from '../../../shared/activity/activity.module';

const MAX_TRACKED = 512;

/** The string itself when it is a non-blank string; otherwise undefined. */
export function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

/** Whether a flag from a tool input is on (`true`, "true", "1" or "yes"). */
export function truthy(value: unknown): boolean {
  return value === true || (typeof value === 'string' && /^(true|1|yes)$/i.test(value.trim()));
}

/** Sets a map entry as the newest one and drops the oldest when the map grows past `max`. */
export function remember<K, V>(map: Map<K, V>, key: K, value: V, max = MAX_TRACKED): void {
  map.delete(key);
  map.set(key, value);
  if (map.size > max) map.delete(map.keys().next().value as K);
}

/** Epoch ms of an ISO date string, or undefined when it is not a valid date. */
export function toMs(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : time;
}

/** Plain text of a message content (a string or a list of blocks with `text`). */
export function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((block) =>
        block && typeof block === 'object' && typeof (block as { text?: unknown }).text === 'string'
          ? (block as { text: string }).text
          : '',
      )
      .join('\n');
  }
  return '';
}

/** First non-blank line of a text, without tags, masked and cut to `max` characters. */
export function firstLine(text: string, max = 140): string | undefined {
  const line = text.split('\n').find((candidate) => candidate.trim());
  return line ? maskedCut(line.replace(/<\/?[a-z_-]+>/gi, ''), max) : undefined;
}
