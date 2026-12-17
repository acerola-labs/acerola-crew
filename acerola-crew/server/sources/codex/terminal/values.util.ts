// Small readers of the loosely typed JSON of a rollout line: each one returns the value in the shape asked for, or undefined.

/** A JSON object with unknown fields. */
export type Rec = Record<string, unknown>;

/** The value as an object (not an array), or undefined. */
export function rec(value: unknown): Rec | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined;
}

/** The value as a string that has something besides blanks, or undefined. */
export function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

/** The value as a finite number, or undefined. */
export function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** A timestamp string as epoch milliseconds, or undefined when it is not a date. */
export function toMs(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : time;
}

/** The own entry of a table for a key that may be any JSON value (never an inherited one such as "constructor"). */
export function lookup<T>(table: Record<string, T>, key: unknown): T | undefined {
  return typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined;
}
