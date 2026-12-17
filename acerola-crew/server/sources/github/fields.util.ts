// Readers of loose values (JSON, tool result content, numbers) for the GitHub events.

/** A positive integer from a number or a numeric string (up to 7 digits), or undefined. */
export function num(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value;
  if (typeof value === 'string' && /^\d{1,7}$/.test(value)) return Number(value);
  return undefined;
}

/** The text of a tool result content: a string, or the `text` blocks of a list joined by newlines. */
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

/** The JSON in the text when it looks like an object or a list (and is not huge); otherwise undefined. */
export function parseJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[') || trimmed.length > 200_000) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

/** The URI-decoded value, or the value as it came when it is not valid. */
export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The first of the values that is a string. */
export function firstString(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === 'string');
}
