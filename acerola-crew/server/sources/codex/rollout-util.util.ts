// Tolerant reading of the loose values of the Codex rollout JSON (object, text, number, date). It is the leaf of rollout.ts:
// the rollout-*.ts modules import from here, and none of them imports from rollout.ts.

/** A JSON object read without a type: every key holds any value. */
export type Rec = Record<string, unknown>;

/** The value as a plain object (arrays and null excluded), or undefined. */
export function rec(value: unknown): Rec | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined;
}

/** The value as a non-blank string, or undefined. */
export function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

/** The value as a finite number, or undefined. */
export function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Parses an ISO date string into epoch milliseconds, or undefined when it is not a valid date. */
export function toMs(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : time;
}
