// Start of a rollout file: the session_meta (1st line) and the first instruction (the title). Read-only.
import { closeSync, openSync, readSync } from 'node:fs';
import { createCodexState, metaFromLine, parseRolloutLine, type RolloutMeta } from './rollout.util';

/** Maximum read back from the end of the first line (session_meta carries the base instructions: tens of KB). */
export const META_MAX_BYTES = 4 * 1024 * 1024;
/** Excerpt after the session_meta read back from the first instruction (the title). */
export const HEAD_SCAN_BYTES = 256 * 1024;
const FIRST_LINE_CHUNK_BYTES = 64 * 1024;
const NEWLINE = 0x0a;

/** Head of a rollout file: its metadata, its first instruction (title) and its first timestamp. */
export interface RolloutHead {
  meta?: RolloutMeta;
  /** First instruction (already masked and cut). */
  title?: string;
  firstAt?: number;
}

/** Reads `length` bytes from `start` (synchronous). */
function readRange(fileDescriptor: number, start: number, length: number): Buffer {
  const buf = Buffer.alloc(Math.max(0, length));
  const bytesRead = length > 0 ? readSync(fileDescriptor, buf, 0, length, start) : 0;
  return buf.subarray(0, bytesRead);
}

/** The first line of the file (up to META_MAX_BYTES) and the position of its newline (-1 = there is none). */
function readFirstLine(fileDescriptor: number): { first: string; newlineAt: number } {
  const chunks: Buffer[] = [];
  let pos = 0;
  let newlineAt = -1;
  while (pos < META_MAX_BYTES) {
    const chunk = readRange(fileDescriptor, pos, FIRST_LINE_CHUNK_BYTES);
    if (!chunk.length) break;
    const i = chunk.indexOf(NEWLINE);
    if (i !== -1) {
      chunks.push(chunk.subarray(0, i));
      newlineAt = pos + i;
      break;
    }
    chunks.push(chunk);
    pos += chunk.length;
  }
  return { first: Buffer.concat(chunks).toString('utf8'), newlineAt };
}

/** Parses the lines after the session_meta until the first instruction shows up; adds its title and first timestamp to the head. */
function addTitleFrom(head: RolloutHead, fileDescriptor: number, newlineAt: number): void {
  const rest = readRange(fileDescriptor, newlineAt + 1, HEAD_SCAN_BYTES)
    .toString('utf8')
    .split('\n');
  rest.pop(); // the last line may have been cut off
  const state = createCodexState(head.meta);
  const ctx = { idPrefix: '', now: 0, activities: false };
  for (const line of rest) {
    if (!line.trim()) continue;
    parseRolloutLine(state, line, ctx);
    if (state.title !== undefined) break;
  }
  if (state.title) head.title = state.title;
  if (head.firstAt === undefined && state.firstAt !== undefined) head.firstAt = state.firstAt;
}

function readHead(fileDescriptor: number): RolloutHead {
  const { first, newlineAt } = readFirstLine(fileDescriptor);
  const head: RolloutHead = {};
  const meta = metaFromLine(first);
  if (meta) {
    head.meta = meta;
    if (meta.startedAt !== undefined) head.firstAt = meta.startedAt;
  }
  if (newlineAt >= 0) addTitleFrom(head, fileDescriptor, newlineAt);
  return head;
}

/**
 * The start of the rollout: the session_meta (1st line) and the first instruction. The end window read when opening a
 * long session has neither of the two.
 */
export function readRolloutHead(path: string): RolloutHead {
  let fileDescriptor: number;
  try {
    fileDescriptor = openSync(path, 'r');
  } catch {
    return {};
  }
  try {
    return readHead(fileDescriptor);
  } catch {
    return {};
  } finally {
    closeSync(fileDescriptor);
  }
}
