// Loose-JSON readers: the transcripts are untyped, so every field is checked before use.

/** A JSON object with unknown fields. */
export type Rec = Record<string, unknown>;

/** The value as an object (not null, not an array), or undefined. */
export function rec(value: unknown): Rec | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined;
}

/** The value as a non-blank string, or undefined. */
export function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

/** A timestamp (epoch ms number or date string) as epoch ms, or undefined. */
export function toMs(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string') return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : time;
}

/** The objects inside an array value (anything else is dropped); [] when it is not an array. */
export function recList(value: unknown): Rec[] {
  return Array.isArray(value) ? value.map((item) => rec(item)).filter((item): item is Rec => !!item) : [];
}

/** The string value, or '' when it is not a string. */
export function strOrEmpty(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** The table entry for `key`, only when it is an own property (a `constructor` key must not hit the prototype). */
export function pick<T>(table: Record<string, T>, key: unknown): T | undefined {
  return typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined;
}
