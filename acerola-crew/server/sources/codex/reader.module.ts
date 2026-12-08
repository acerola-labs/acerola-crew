// Reverse scan of the Codex rollouts: from the end to the start, in blocks, up to the most recent turn boundary. Codex turns
// run to several MB: the fixed 1 MB window at the end does not find the task_started and would show "idle" in the middle of
// the work. Positional reads only (openSync 'r' + readSync), never the whole file. The read is synchronous (at boot and when
// a new thread appears), so it has a ceiling: what lies before it is read later, as a stream.
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { MAX_LINE_BYTES, warnOversizedLine } from '../tail.module';

/** Block of the reverse scan. */
export const SCAN_BLOCK_BYTES = 1024 * 1024;
/** Ceiling of the scan: if it passes this from the end without finding the boundary, it gives up (`hitBoundary: false`). */
export const SCAN_MAX_BYTES = 8 * 1024 * 1024;

const NEWLINE = 0x0a;

/** event_msg types that open or close a turn (Codex accepts turn_started/turn_complete as aliases). */
const TURN_BOUNDARIES = new Set(['task_started', 'turn_started', 'task_complete', 'turn_complete', 'turn_aborted']);
/** Cheap filter before JSON.parse (inside a JSON string the quotes would come escaped and not match). */
const TURN_BOUNDARY_HINT = /"type"\s*:\s*"(?:task_started|turn_started|task_complete|turn_complete|turn_aborted)"/;

function isObj(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function parseRecord(line: string): Record<string, unknown> | undefined {
  try {
    const rec: unknown = JSON.parse(line);
    return isObj(rec) ? rec : undefined;
  } catch {
    return undefined;
  }
}

/** task_started, task_complete or turn_aborted (event_msg), in any format of Codex 0.160.1. */
export function isTurnBoundary(line: string): boolean {
  if (!TURN_BOUNDARY_HINT.test(line)) return false;
  const rec = parseRecord(line);
  if (rec?.type !== 'event_msg' || !isObj(rec.payload)) return false;
  const type = rec.payload.type;
  return typeof type === 'string' && TURN_BOUNDARIES.has(type);
}

/** `timestamp` of the line in epoch ms (undefined if missing/invalid). */
export function lineTimestamp(line: string): number | undefined {
  const raw = parseRecord(line)?.timestamp;
  if (typeof raw !== 'string') return undefined;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Reads `length` bytes from `position` (fewer, if the file ends first). */
function readAt(descriptor: number, position: number, length: number): Buffer {
  const buf = Buffer.allocUnsafe(length);
  let got = 0;
  while (got < length) {
    const count = readSync(descriptor, buf, got, length - got, position + got);
    if (count <= 0) break;
    got += count;
  }
  return got < length ? buf.subarray(0, got) : buf;
}

/**
 * Reads backwards, in blocks, until it finds a boundary line (inclusive) or hits `maxBytes`. Only complete lines (the last one
 * without `\n` is left out). `start` = byte of the 1st line returned; `end` = byte right after the last complete line (the tail
 * continues from there).
 *
 * Reads only up to `size` (what the file grew after the stat is left for the tail), never beyond the real end. With the ceiling,
 * only the lines that start in the last `maxBytes` before `size` get in. Blank lines are skipped and the final `\r` is removed;
 * a line bigger than `maxLineBytes` (the same ceiling as FileTail) is skipped without joining the pieces. Missing file → nothing
 * read; other read errors bubble up (as in FileTail).
 */
export function scanBackward(
  path: string,
  opts: { size: number; isBoundary?: (line: string) => boolean; blockBytes?: number; maxBytes?: number; maxLineBytes?: number },
): { lines: string[]; start: number; end: number; hitBoundary: boolean } {
  const isBoundary = opts.isBoundary ?? isTurnBoundary;
  const blockBytes = Math.max(1, Math.floor(opts.blockBytes ?? SCAN_BLOCK_BYTES));
  const maxBytes = Math.max(0, Math.floor(opts.maxBytes ?? SCAN_MAX_BYTES));
  const maxLineBytes = Math.max(1, Math.floor(opts.maxLineBytes ?? MAX_LINE_BYTES));
  let descriptor: number;
  try {
    descriptor = openSync(path, 'r');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { lines: [], start: 0, end: 0, hitBoundary: false };
    throw err;
  }
  try {
    const size = Math.min(Math.max(0, Math.floor(opts.size)), fstatSync(descriptor).size);
    const floor = Math.max(0, size - maxBytes);
    const reversed: string[] = [];
    let end = -1; // right after the last \n (-1 = still inside the partial line at the end)
    let start = -1;

    /** Keeps a complete line (scanning backwards); true = it is the boundary (stop here). */
    const take = (bytes: Buffer, startByte: number): boolean => {
      const line = bytes.toString('utf8').replace(/\r$/, '');
      if (!line.trim()) return false;
      reversed.push(line);
      start = startByte;
      return isBoundary(line);
    };
    /** Pieces (in order) of a line that started before the current block; it ends at a \n already read. */
    let carry: Buffer[] = [];
    let carryBytes = 0;
    /** The current line went over maxLineBytes: its pieces are not kept, and it is skipped. */
    let tooLong = false;
    let skipped = false;
    const result = (hitBoundary: boolean) => {
      if (skipped) warnOversizedLine(path);
      const endByte = end < 0 ? floor : end;
      return { lines: reversed.reverse(), start: start < 0 ? endByte : start, end: endByte, hitBoundary };
    };
    /** Start of a line found (`piece` + the pieces kept): keeps it and checks the boundary, or skips it. */
    const finish = (piece: Buffer, startByte: number): boolean => {
      const long = tooLong || piece.length + carryBytes > maxLineBytes;
      const bytes = long ? undefined : carry.length ? Buffer.concat([piece, ...carry]) : piece;
      carry = [];
      carryBytes = 0;
      tooLong = false;
      if (!bytes) {
        skipped = true;
        return false;
      }
      return take(bytes, startByte);
    };
    /** Piece from the start of the block, of a line that started before it. */
    const keep = (head: Buffer): void => {
      carryBytes += head.length;
      if (tooLong || carryBytes > maxLineBytes) {
        tooLong = true;
        carry = [];
      } else carry = [head, ...carry];
    };
    let pos = size;
    while (pos > floor) {
      const from = Math.max(floor, pos - blockBytes);
      const block = readAt(descriptor, from, pos - from);
      if (block.length < pos - from) break; // the file shrank during the read
      let lineEnd = block.length;
      if (end < 0) {
        const newline = block.lastIndexOf(NEWLINE);
        if (newline === -1) {
          pos = from; // everything here is still the partial line at the end: discard
          continue;
        }
        end = from + newline + 1;
        lineEnd = newline;
      }
      while (lineEnd > 0) {
        const newline = block.lastIndexOf(NEWLINE, lineEnd - 1);
        if (newline === -1) break;
        if (finish(block.subarray(newline + 1, lineEnd), from + newline + 1)) return result(true);
        lineEnd = newline;
      }
      const head = block.subarray(0, lineEnd);
      // The line starts in the block if it is the start of the file, or if it is the ceiling and the byte before it is a \n.
      if (from === 0 || (from === floor && readAt(descriptor, from - 1, 1)[0] === NEWLINE)) {
        if (finish(head, from)) return result(true);
      } else {
        keep(head); // at the ceiling, with no \n before: the line started beyond it and is left out
      }
      pos = from;
    }
    return result(false);
  } finally {
    closeSync(descriptor);
  }
}
