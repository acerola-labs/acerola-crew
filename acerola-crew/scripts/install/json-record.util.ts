// Small helpers shared by the host installers to read loosely typed JSON.

/** A plain JSON object with unknown values. */
export type JsonRecord = Record<string, unknown>;

/** The value as a plain JSON object, or undefined for anything else (null, arrays, scalars). */
export function asRecord(value: unknown): JsonRecord | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : undefined;
}

/** A non-empty string, or undefined. */
export function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}
