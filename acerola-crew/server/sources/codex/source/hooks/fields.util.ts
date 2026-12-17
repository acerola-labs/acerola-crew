// Readers of the loose JSON that a Codex hook sends.

/** The trimmed text of a value, or undefined when it is not a non-blank string. */
export function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** The value as an object, or undefined when it is not one. */
export function rec(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}
