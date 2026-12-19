// Reading the start and the end of a rollout file: the session_meta, the first instruction and the times of the lines.
import { open } from 'node:fs/promises';
import { createCodexState, metaFromLine, parseRolloutLine, type CodexState } from '../rollout/rollout.util';
import type { RolloutHead, RolloutSummary } from './types.type';

/** Start read from each rollout (the session_meta usually fits; otherwise it reads more, up to META_MAX). */
const HEAD_BYTES = 64 * 1024;
const META_MAX = 1024 * 1024;
/** The stretch after the session_meta where the first instruction is searched for. */
const PROMPT_BYTES = 128 * 1024;
const TAIL_BYTES = 64 * 1024;

type ReadAt = (start: number, length: number) => Promise<Buffer>;

/** Opens the file (of size `size`) for reading only, and gives `callback` one read per chunk. */
export async function withFile<T>(path: string, size: number, callback: (read: ReadAt) => Promise<T>): Promise<T> {
  const fileHandle = await open(path, 'r');
  try {
    return await callback(async (start, length) => {
      const buf = Buffer.alloc(Math.max(0, Math.min(length, size - start)));
      const { bytesRead } = await fileHandle.read(buf, 0, buf.length, start);
      return buf.subarray(0, bytesRead);
    });
  } finally {
    await fileHandle.close();
  }
}

/** 1st line of the rollout (up to META_MAX); undefined = the \n is still missing (still being written). */
export async function readRolloutHead(path: string, size: number): Promise<RolloutHead | undefined> {
  return withFile(path, size, async (read) => {
    let head = await read(0, HEAD_BYTES);
    let newline = head.indexOf(0x0a);
    // Large session_meta (base instructions, tools): reads more, up to META_MAX.
    while (newline === -1 && head.length < Math.min(size, META_MAX)) {
      const more = await read(head.length, HEAD_BYTES * 4);
      if (!more.length) break;
      head = Buffer.concat([head, more]);
      newline = head.indexOf(0x0a);
    }
    if (newline !== -1) {
      const meta = metaFromLine(head.toString('utf8', 0, newline));
      return meta ? { meta, end: newline + 1 } : { end: newline + 1 };
    }
    // No \n up to META_MAX: a line too large (it has no meta, like an unreadable one); before that, it is still being written.
    return head.length >= META_MAX ? {} : undefined;
  });
}

/** Feeds the lines after the session_meta to a state until it finds the first instruction. */
async function scanFirstInstruction(read: ReadAt, size: number, head: RolloutHead & { end: number }): Promise<CodexState> {
  const state = createCodexState(head.meta);
  const ctx = { idPrefix: '', now: 0, activities: false };
  const after = await read(head.end, PROMPT_BYTES);
  const lines = after.toString('utf8').split('\n');
  if (head.end + after.length < size) lines.pop(); // cut
  for (const line of lines) {
    if (!line.trim()) continue;
    parseRolloutLine(state, line, ctx);
    if (state.title !== undefined) break;
  }
  return state;
}

/** The most recent `timestamp` among the lines at the end of the rollout; undefined = none. */
async function lastTimestamp(read: ReadAt, size: number): Promise<number | undefined> {
  const tailStart = Math.max(0, size - TAIL_BYTES);
  const tail = (await read(tailStart, TAIL_BYTES)).toString('utf8').split('\n');
  if (tailStart > 0) tail.shift(); // cut
  let lastAt: number | undefined;
  for (const line of tail) {
    const stamp = /"timestamp":"([^"]+)"/.exec(line.slice(0, 200))?.[1];
    const time = stamp ? Date.parse(stamp) : NaN;
    if (!Number.isNaN(time) && (lastAt === undefined || time > lastAt)) lastAt = time;
  }
  return lastAt;
}

/** The title of the conversation: the one already known, or the first instruction searched for (with the state it left). */
async function findTitle(
  read: ReadAt,
  size: number,
  head: RolloutHead,
  prev?: RolloutSummary,
): Promise<{ title?: string; state?: CodexState }> {
  if (prev?.title !== undefined) return { title: prev.title };
  if (head.end === undefined) return {};
  const state = await scanFirstInstruction(read, size, { ...head, end: head.end });
  return { title: state.title || undefined, state };
}

/** The rest of the rollout: first instruction (searched for only while not found; it does not change) and times. */
export async function readRolloutRest(path: string, size: number, head: RolloutHead, prev?: RolloutSummary): Promise<RolloutSummary> {
  return withFile(path, size, async (read) => {
    const summary: RolloutSummary = {};
    if (head.meta) summary.meta = head.meta;
    const { title, state } = await findTitle(read, size, head, prev);
    if (title !== undefined) summary.title = title;
    const lastAt = await lastTimestamp(read, size);
    if (lastAt !== undefined) summary.lastAt = lastAt;
    const first = head.meta?.startedAt ?? prev?.firstAt ?? state?.firstAt;
    if (first !== undefined) summary.firstAt = first;
    if (summary.lastAt === undefined && state?.lastAt !== undefined) summary.lastAt = state.lastAt;
    return summary;
  });
}

/** Reads the start and the end of the rollout (of size `size`): session_meta, first instruction and times. */
export async function readRolloutSummary(path: string, size: number): Promise<RolloutSummary> {
  return readRolloutRest(path, size, (await readRolloutHead(path, size)) ?? {});
}
