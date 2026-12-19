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

/** Whether the value is a plain object (not null, not an array). */
function isObj(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** The JSON object in the line, or undefined when it is not valid JSON or not an object. */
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

/** Options of the reverse scan. */
interface ScanOptions {
  size: number;
  isBoundary?: (line: string) => boolean;
  blockBytes?: number;
  maxBytes?: number;
  maxLineBytes?: number;
}

/** What the reverse scan found. */
interface ScanResult {
  lines: string[];
  start: number;
  end: number;
  hitBoundary: boolean;
}

/** The limits of one scan, already normalized. */
interface ScanLimits {
  isBoundary: (line: string) => boolean;
  blockBytes: number;
  maxLineBytes: number;
  floor: number;
}

/** State of one backward scan over an open file: the lines kept so far and the line that crosses the current block. */
class ReverseScan {
  private readonly reversed: string[] = [];
  private end = -1; // right after the last newline (-1 = still inside the partial line at the end)
  private start = -1;
  /** Pieces (in order) of a line that started before the current block; it ends at a newline already read. */
  private carry: Buffer[] = [];
  private carryBytes = 0;
  /** The current line went over maxLineBytes: its pieces are not kept, and it is skipped. */
  private tooLong = false;
  private skipped = false;

  constructor(
    private readonly path: string,
    private readonly descriptor: number,
    private readonly size: number,
    private readonly limits: ScanLimits,
  ) {}

  /** Reads block by block, from the end, until the boundary is found, the ceiling is reached or the file shrinks. */
  run(): ScanResult {
    let pos = this.size;
    while (pos > this.limits.floor) {
      const from = Math.max(this.limits.floor, pos - this.limits.blockBytes);
      const block = readAt(this.descriptor, from, pos - from);
      if (block.length < pos - from) break; // the file shrank during the read
      if (this.scanBlock(block, from)) return this.result(true);
      pos = from;
    }
    return this.result(false);
  }

  /** The outcome of the scan: the lines in file order and the byte range they cover. */
  private result(hitBoundary: boolean): ScanResult {
    if (this.skipped) warnOversizedLine(this.path);
    const endByte = this.end < 0 ? this.limits.floor : this.end;
    return { lines: this.reversed.reverse(), start: this.start < 0 ? endByte : this.start, end: endByte, hitBoundary };
  }

  /** Keeps a complete line (scanning backwards); true = it is the boundary (stop here). */
  private take(bytes: Buffer, startByte: number): boolean {
    const line = bytes.toString('utf8').replace(/\r$/, '');
    if (!line.trim()) return false;
    this.reversed.push(line);
    this.start = startByte;
    return this.limits.isBoundary(line);
  }

  /** Start of a line found (`piece` + the pieces kept): keeps it and checks the boundary, or skips it. */
  private finish(piece: Buffer, startByte: number): boolean {
    const long = this.tooLong || piece.length + this.carryBytes > this.limits.maxLineBytes;
    const bytes = long ? undefined : this.carry.length ? Buffer.concat([piece, ...this.carry]) : piece;
    this.carry = [];
    this.carryBytes = 0;
    this.tooLong = false;
    if (!bytes) {
      this.skipped = true;
      return false;
    }
    return this.take(bytes, startByte);
  }

  /** Piece from the start of the block, of a line that started before it. */
  private keep(head: Buffer): void {
    this.carryBytes += head.length;
    if (this.tooLong || this.carryBytes > this.limits.maxLineBytes) {
      this.tooLong = true;
      this.carry = [];
    } else this.carry = [head, ...this.carry];
  }

  /** The line starts in the block if it is the start of the file, or if it is the ceiling and the byte before it is a 
. */
  private lineStartsInBlock(from: number): boolean {
    return from === 0 || (from === this.limits.floor && readAt(this.descriptor, from - 1, 1)[0] === NEWLINE);
  }

  /** Processes one block; true = the boundary was found in it. */
  private scanBlock(block: Buffer, from: number): boolean {
    let lineEnd = block.length;
    if (this.end < 0) {
      const newline = block.lastIndexOf(NEWLINE);
      if (newline === -1) return false; // everything here is still the partial line at the end: discard
      this.end = from + newline + 1;
      lineEnd = newline;
    }
    while (lineEnd > 0) {
      const newline = block.lastIndexOf(NEWLINE, lineEnd - 1);
      if (newline === -1) break;
      if (this.finish(block.subarray(newline + 1, lineEnd), from + newline + 1)) return true;
      lineEnd = newline;
    }
    const head = block.subarray(0, lineEnd);
    if (this.lineStartsInBlock(from)) return this.finish(head, from);
    this.keep(head); // at the ceiling, with no \n before: the line started beyond it and is left out
    return false;
  }
}

/** The file descriptor for reading, or undefined when the file does not exist (other errors bubble up). */
function openForScan(path: string): number | undefined {
  try {
    return openSync(path, 'r');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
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
export function scanBackward(path: string, opts: ScanOptions): ScanResult {
  const isBoundary = opts.isBoundary ?? isTurnBoundary;
  const blockBytes = Math.max(1, Math.floor(opts.blockBytes ?? SCAN_BLOCK_BYTES));
  const maxBytes = Math.max(0, Math.floor(opts.maxBytes ?? SCAN_MAX_BYTES));
  const maxLineBytes = Math.max(1, Math.floor(opts.maxLineBytes ?? MAX_LINE_BYTES));
  const descriptor = openForScan(path);
  if (descriptor === undefined) return { lines: [], start: 0, end: 0, hitBoundary: false };
  try {
    const size = Math.min(Math.max(0, Math.floor(opts.size)), fstatSync(descriptor).size);
    const floor = Math.max(0, size - maxBytes);
    return new ReverseScan(path, descriptor, size, { isBoundary, blockBytes, maxLineBytes, floor }).run();
  } finally {
    closeSync(descriptor);
  }
}
