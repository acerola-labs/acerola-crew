// Reading a day file: one JSON record per line, tolerant of lines that are cut, corrupted or out of order.
import type { TimelineRecord } from './timeline.type';

/** The shape check of each kind of record, by its `t`. */
const RECORD_SHAPES: Record<string, (record: Record<string, unknown>) => boolean> = {
  k: (record) =>
    Array.isArray(record.rooms) && Array.isArray(record.agents) && Array.isArray(record.accounts) && typeof record.every === 'number',
  d: (record) => ['rooms', 'agents', 'accounts'].every((key) => record[key] === undefined || Array.isArray(record[key])),
  end: () => true,
};

/** Whether a parsed line is a well-formed record: an object with a finite `at` and the fields its kind needs. */
function isRecord(value: unknown): value is TimelineRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  if (typeof record.at !== 'number' || !Number.isFinite(record.at)) return false;
  return typeof record.t === 'string' && Object.hasOwn(RECORD_SHAPES, record.t) && RECORD_SHAPES[record.t](record);
}

/** The JSON of a line, or undefined when it does not parse. */
function parseLine(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

/**
 * Interprets the content of a day file. Invalid lines (cut, corrupted) are ignored; a clock that went back in time does not
 * disorder the records (the time is held at the previous one).
 */
export function parseTimeline(text: string): TimelineRecord[] {
  const out: TimelineRecord[] = [];
  let latest = -Infinity;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const record = parseLine(line);
    if (!isRecord(record)) continue;
    if (record.at < latest) record.at = latest;
    latest = record.at;
    out.push(record);
  }
  return out;
}
