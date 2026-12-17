// Entry point of the line parser: JSON in, activities and signals out.
import { LineParser } from './line-parser.module';
import type { LineResult, ParseContext, TranscriptState } from './state.type';
import { toMs } from './values.util';

function emptyResult(now: number): LineResult {
  return { activities: [], signals: [], changed: false, at: now };
}

function trackTimestamps(state: TranscriptState, timestamp: number | undefined): void {
  if (timestamp === undefined) return;
  if (state.firstAt === undefined || timestamp < state.firstAt) state.firstAt = timestamp;
  if (state.lastAt === undefined || timestamp > state.lastAt) state.lastAt = timestamp;
}

/** Interprets a JSONL line. Invalid or unknown lines generate nothing. */
export function parseLine(state: TranscriptState, raw: string, ctx: ParseContext): LineResult {
  let j: unknown;
  try {
    j = JSON.parse(raw);
  } catch {
    return emptyResult(ctx.now);
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return emptyResult(ctx.now);
  const rec = j as Record<string, unknown>;
  const timestamp = toMs(rec.timestamp);
  trackTimestamps(state, timestamp);
  const parser = new LineParser(state, ctx, rec, timestamp ?? ctx.now);
  parser.run();
  return parser.out;
}
