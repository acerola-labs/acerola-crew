// Incremental reading of append-only files (JSONL): returns only the new complete lines, keeps the partial line for the
// next cycle (up to MAX_LINE_BYTES) and detects truncation/rotation.
import { closeSync, fstatSync, openSync, readSync, statSync } from 'node:fs';
import { log } from '../log.module';
import { tr } from '../../shared/i18n.module';

/** Result of one incremental read of a file. */
export interface TailRead {
  lines: string[];
  /** The file was truncated or replaced: the read started again from the beginning. */
  reset: boolean;
  /** The file does not exist (yet, or anymore). */
  missing: boolean;
  /** There are still unread bytes (the per-read limit was reached). */
  more: boolean;
}

const NEWLINE = 0x0a;
/** How much of the start of the file to keep to confirm a swap that only the birthtime points to (see `replaced`). */
const HEAD_BYTES = 256;
/**
 * Ceiling of one JSONL line. In real Claude Code and Codex conversations the largest line was 5.8 MiB (a large tool_result,
 * which must be read whole to become activity). 8 MiB covers that comfortably; above it, the line is discarded up to the `\n`.
 */
export const MAX_LINE_BYTES = 8 * 1024 * 1024;

/** Warns once per file that a line went over the ceiling and was ignored. Without the line's content. */
export function warnOversizedLine(path: string): void {
  const megabytes = MAX_LINE_BYTES / (1024 * 1024);
  log.warnOnce(`oversize-line:${path}`, tr('Linha com mais de {0} MiB em {1} foi ignorada até a próxima quebra.', [megabytes, path]));
}

/**
 * Incomplete line in pieces: only joins when it finds `\n`. Each read copies only the new piece; above `max`, drops what
 * accumulated and discards up to the next line break.
 */
export class LineBuffer {
  private pieces: Buffer[] = [];
  private bytes = 0;
  private skipping = false;

  constructor(private readonly max = MAX_LINE_BYTES) {}

  reset(): void {
    this.pieces = [];
    this.bytes = 0;
    this.skipping = false;
  }

  /** Consumes `chunk` and returns the closed lines, without the `\n`. */
  push(chunk: Buffer): { lines: Buffer[]; discarded: number } {
    const lines: Buffer[] = [];
    let discarded = 0;
    let i = 0;
    while (i < chunk.length) {
      if (this.skipping) {
        const skipNewline = chunk.indexOf(NEWLINE, i);
        if (skipNewline === -1) return { lines, discarded };
        this.skipping = false;
        i = skipNewline + 1;
        continue;
      }
      const newline = chunk.indexOf(NEWLINE, i);
      if (newline === -1) {
        const rest = chunk.length - i;
        if (rest > 0 && this.bytes + rest > this.max) {
          this.pieces = [];
          this.bytes = 0;
          this.skipping = true;
          discarded++;
        } else if (rest > 0) {
          this.pieces.push(Buffer.from(chunk.subarray(i)));
          this.bytes += rest;
        }
        return { lines, discarded };
      }
      const total = this.bytes + (newline - i);
      if (total > this.max) discarded++;
      else if (total > 0) lines.push(this.take(chunk.subarray(i, newline)));
      this.pieces = [];
      this.bytes = 0;
      i = newline + 1;
    }
    return { lines, discarded };
  }

  /** Rest without `\n` at the end of the file; null if it is empty or if the line overflowed the ceiling. */
  flush(): Buffer | null {
    if (this.skipping || this.bytes === 0) return null;
    const out = this.pieces.length === 1 ? this.pieces[0] : Buffer.concat(this.pieces);
    this.pieces = [];
    this.bytes = 0;
    return out;
  }

  private take(tail: Buffer): Buffer {
    if (this.pieces.length === 0) return tail;
    if (tail.length === 0) return this.pieces.length === 1 ? this.pieces[0] : Buffer.concat(this.pieces);
    return Buffer.concat([...this.pieces, tail]);
  }
}

/** The first `max` bytes of the file, in a positional read (does not touch the incremental read's offset). */
function readHead(descriptor: number, max: number): Buffer {
  const buf = Buffer.alloc(max);
  return max > 0 ? buf.subarray(0, readSync(descriptor, buf, 0, max, 0)) : buf;
}

/** Reads a file incrementally, returning only the complete lines appended since the last read. */
export class FileTail {
  /** Next byte to read. */
  offset = 0;
  size = 0;
  mtimeMs = 0;
  /** Line still without `\n`. Above MAX_LINE_BYTES, the rest is discarded up to the break. */
  private pending = new LineBuffer();
  private ino: number | undefined;
  /** Creation moment of the file (0 when the file system does not report it). */
  private birthtimeMs = 0;
  /** Start of the file (up to HEAD_BYTES); null = not read yet. */
  private head: Buffer | null = null;
  private readonly maxChunk: number;

  constructor(
    private _path: string,
    opts: { maxChunk?: number } = {},
  ) {
    this.maxChunk = opts.maxChunk ?? 8 * 1024 * 1024;
  }

  get path(): string {
    return this._path;
  }

  /**
   * The file moved to another folder (Claude Code moves the transcript when the session enters a worktree): continues from the
   * same point on the new path. If another file is there (different inode), the next read reports it with `reset`.
   */
  relocate(path: string): void {
    this._path = path;
  }

  /**
   * Positions the read on the last `maxBytes` of the file, aligned at the start of the next line (the cut line is discarded).
   * Returns the chosen offset (0 = whole file).
   */
  seekTail(maxBytes: number): number {
    this.pending.reset();
    let descriptor: number;
    try {
      descriptor = openSync(this.path, 'r');
    } catch {
      this.offset = 0;
      return 0;
    }
    try {
      const stat = fstatSync(descriptor);
      this.ino = stat.ino;
      this.birthtimeMs = stat.birthtimeMs;
      this.size = stat.size;
      this.mtimeMs = stat.mtimeMs;
      this.head = readHead(descriptor, Math.min(stat.size, HEAD_BYTES));
      if (stat.size <= maxBytes) {
        this.offset = 0;
        return 0;
      }
      // Looks for the first line break from (start of the window - 1).
      let pos = stat.size - maxBytes - 1;
      const buf = Buffer.allocUnsafe(64 * 1024);
      while (pos < stat.size) {
        const bytesRead = readSync(descriptor, buf, 0, buf.length, pos);
        if (bytesRead <= 0) break;
        const i = buf.subarray(0, bytesRead).indexOf(NEWLINE);
        if (i !== -1) {
          this.offset = pos + i + 1;
          return this.offset;
        }
        pos += bytesRead;
      }
      this.offset = stat.size;
      return this.offset;
    } finally {
      closeSync(descriptor);
    }
  }

  /** Positions at the end of the file (only what is written from now on will be read). */
  seekEnd(): void {
    this.pending.reset();
    this.head = null;
    try {
      const stat = statSync(this.path);
      this.ino = stat.ino;
      this.birthtimeMs = stat.birthtimeMs;
      this.size = stat.size;
      this.mtimeMs = stat.mtimeMs;
      this.offset = stat.size;
    } catch {
      this.offset = 0;
    }
  }

  /**
   * Was the file swapped for another? A different inode is enough, but the file system may reuse the number of a deleted file
   * (ext4): so, when both sides report the creation moment, it also counts. But on Linux without statx (WSL1, old seccomp) Node
   * returns the ctime in its place, and the ctime changes on every write: the birthtime change only counts if the start of the
   * file also changed. A new file that starts with the same bytes passes as the same, as before the birthtime counted.
   * The same goes for the mtime: rewriting the file in the same inode (`writeFileSync` over it) does not change the inode or the
   * birthtime, and with the same (or larger) size the `size < offset` does not catch it either. Appending lines changes the
   * mtime without touching the start, so only a change at the start counts as a swap.
   */
  private replaced(descriptor: number, stat: { ino: number; birthtimeMs: number; mtimeMs: number }): boolean {
    if (this.ino === undefined) return false;
    if (stat.ino !== this.ino) return true;
    const born = this.birthtimeMs > 0 && stat.birthtimeMs > 0 && stat.birthtimeMs !== this.birthtimeMs;
    const written = stat.mtimeMs !== this.mtimeMs;
    if (!born && !written) return false;
    return !!this.head && !readHead(descriptor, this.head.length).equals(this.head);
  }

  read(): TailRead {
    let descriptor: number;
    try {
      descriptor = openSync(this.path, 'r');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { lines: [], reset: false, missing: true, more: false };
      throw err;
    }
    try {
      return this.readFrom(descriptor);
    } finally {
      closeSync(descriptor);
    }
  }

  /** Reads what was appended since the last read from the open file (starting over when the file was replaced or shrank). */
  private readFrom(descriptor: number): TailRead {
    const stat = fstatSync(descriptor);
    const reset = this.resetIfReplaced(descriptor, stat);
    this.ino = stat.ino;
    this.birthtimeMs = stat.birthtimeMs;
    this.size = stat.size;
    this.mtimeMs = stat.mtimeMs;
    // The start is only reread while the file has not yet reached HEAD_BYTES.
    const headLen = Math.min(stat.size, HEAD_BYTES);
    if (!this.head || this.head.length < headLen) this.head = readHead(descriptor, headLen);
    const avail = stat.size - this.offset;
    if (avail <= 0) return { lines: [], reset, missing: false, more: false };
    const len = Math.min(avail, this.maxChunk);
    const chunk = Buffer.allocUnsafe(len);
    const bytesRead = readSync(descriptor, chunk, 0, len, this.offset);
    this.offset += bytesRead;
    const fed = this.pending.push(chunk.subarray(0, bytesRead));
    if (fed.discarded) warnOversizedLine(this.path);
    return { lines: textLines(fed.lines), reset, missing: false, more: avail > len };
  }

  /** The file was swapped or shrank: forgets the position and what was half read. True = it started over. */
  private resetIfReplaced(descriptor: number, stat: { ino: number; birthtimeMs: number; mtimeMs: number; size: number }): boolean {
    if (!this.replaced(descriptor, stat) && stat.size >= this.offset) return false;
    this.offset = 0;
    this.pending.reset();
    this.head = null;
    return true;
  }
}

/** The non-blank lines of the buffers, as text without the carriage return. */
function textLines(buffers: readonly Buffer[]): string[] {
  const lines: string[] = [];
  for (const buf of buffers) {
    const line = buf.toString('utf8').replace(/\r$/, '');
    if (line.trim()) lines.push(line);
  }
  return lines;
}
