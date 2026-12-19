// Reading a rollout when the session is opened (source.ts): the turn boundary of the reverse scan, the time of the last
// line read, and the start of a large rollout, read as a stream later, in the background.
import { createReadStream } from 'node:fs';
import type { Activity } from '../../../../shared/types.type';
import { LineBuffer, warnOversizedLine } from '../../tail.module';
import { isTurnBoundary, lineTimestamp } from '../reader.module';
import { createCodexState, parseRolloutLine, type CodexState } from '../rollout/rollout.util';

/**
 * Turn boundary for the reverse scan, but only after gathering `minBytes` from the end: the recent activities and the
 * last token_count/rate_limits come along, as in the old fixed window, even when the turn has just closed.
 */
export function boundaryAfter(minBytes: number): (line: string) => boolean {
  let bytes = 0;
  return (line) => {
    bytes += Buffer.byteLength(line) + 1;
    return bytes >= minBytes && isTurnBoundary(line);
  };
}

/** `timestamp` of the last line that has one (lines come in file order). */
export function lastLineAt(lines: string[]): number | undefined {
  for (let i = lines.length - 1; i >= 0; i--) {
    const timestamp = lineTimestamp(lines[i]);
    if (timestamp !== undefined) return timestamp;
  }
  return undefined;
}

/** What to read of a rollout: the bytes [0, end) of `path`, the id prefix of the activities, how many to keep and the source clock. */
export interface PrefixScan {
  path: string;
  end: number;
  idPrefix: string;
  keep: number;
  now: number;
}

/**
 * Streams (without blocking the event loop) the bytes [0, end) of a rollout: the numbers, the title and the last `keep`
 * distinct activities before the scan done when the session is opened. `now` = the source clock (the time of the lines
 * without `timestamp`).
 */
export async function scanPrefix({ path, end, idPrefix, keep, now }: PrefixScan): Promise<{ state: CodexState; activities: Activity[] }> {
  const state = createCodexState();
  if (end <= 0) return { state, activities: [] };
  const ctx = { idPrefix, now, activities: keep > 0 };
  // Keyed by id, in arrival order: the same call on two lines (function_call and the CommandExecution with the same call_id)
  // becomes a single entry, as in Office.addActivity: with `replace`, the newer version takes the place (and time) of the
  // first; without it, the first stays.
  const byId = new Map<string, Activity>();
  const take = (line: string) => {
    const result = parseRolloutLine(state, line, ctx);
    for (const entry of result.activities) {
      const old = byId.get(entry.activity.id);
      if (!old) byId.set(entry.activity.id, entry.activity);
      else if (entry.replace) byId.set(entry.activity.id, { ...entry.activity, at: old.at });
    }
    if (byId.size > keep * 2) for (const id of [...byId.keys()].slice(0, byId.size - keep)) byId.delete(id);
  };
  const pending = new LineBuffer();
  let discarded = 0;
  const stream = createReadStream(path, { start: 0, end: end - 1, highWaterMark: 1024 * 1024 });
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    const fed = pending.push(chunk);
    discarded += fed.discarded;
    for (const buf of fed.lines) {
      const line = buf.toString('utf8');
      if (line) take(line);
    }
  }
  const rest = pending.flush();
  if (rest?.length) take(rest.toString('utf8'));
  if (discarded) warnOversizedLine(path);
  return { state, activities: [...byId.values()].slice(-keep) };
}
