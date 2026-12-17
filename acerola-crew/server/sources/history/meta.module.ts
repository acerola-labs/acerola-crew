// What the start and the end of a Claude Code transcript say about the session: project, title and times.
import { open, type FileHandle } from 'node:fs/promises';
import { truncate } from '../../../shared/activity/activity.module';
import { sessionDirOf } from '../subagents.module';
import { createTerminalParser } from '../terminal.module';
import { createTranscriptState, parseLine, titleOf, type ParseContext, type TranscriptState } from '../transcript.util';
import { readCustomTitleFile } from '../watcher.module';

/** Start of the file that is read: project (cwd), first activity and the first prompt. */
export const HEAD_BYTES = 64 * 1024;
/** End of the file that is read: Claude Code rewrites the title and last prompt on every turn, so they sit near the end. */
export const TAIL_BYTES = 64 * 1024;
/** No title in the last 64 KB (e.g. a huge result at the end of the file): looks in a larger stretch, once. */
export const TAIL_RETRY_BYTES = 512 * 1024;
const TITLE_MAX = 90;
/** Lines that give the session its title (the same compact format that transcript.ts looks for in the prefix). */
const TITLE_MARKERS = ['"type":"custom-title"', '"type":"agent-name"', '"type":"ai-title"', '"type":"last-prompt"'];

/** What the start and the end of the transcript say about the session. */
export interface SessionMeta {
  project?: string;
  title?: string;
  firstAt?: number;
  lastAt?: number;
}

type ReadText = (start: number, length: number) => Promise<string>;

function isTitleLine(line: string): boolean {
  return TITLE_MARKERS.some((marker) => line.includes(marker));
}

function splitLines(text: string, dropFirst: boolean, dropLast: boolean): string[] {
  const lines = text.split('\n');
  if (dropFirst) lines.shift();
  if (dropLast) lines.pop();
  return lines.map((entry) => entry.replace(/\r$/, '')).filter((entry) => entry.trim());
}

/** The `cwd` of the first line that has it (the conversation lines carry the project directory). */
function projectOf(lines: readonly string[]): string | undefined {
  for (const line of lines) {
    if (!line.includes('"cwd"')) continue;
    try {
      const cwd = (JSON.parse(line) as { cwd?: unknown }).cwd;
      if (typeof cwd === 'string' && cwd.trim()) return cwd.trim();
    } catch {
      // invalid line: tries the next one
    }
  }
  return undefined;
}

/** No title in the transcript: the first prompt (already cleaned and with secrets masked by the terminal parser). */
function firstPrompt(lines: readonly string[]): string | undefined {
  const parser = createTerminalParser();
  for (const line of lines) {
    let entries;
    try {
      entries = parser.push(line);
    } catch {
      continue;
    }
    const user = entries.find((entry) => entry.kind === 'user');
    if (user?.kind === 'user' && user.text.trim()) return truncate(user.text, TITLE_MAX);
  }
  return undefined;
}

/** A reader of text chunks of an open file. */
function textReader(handle: FileHandle): ReadText {
  return async (start, length) => {
    const buf = Buffer.alloc(Math.max(0, length));
    const { bytesRead } = await handle.read(buf, 0, buf.length, start);
    return buf.toString('utf8', 0, bytesRead);
  };
}

/** The lines at the start and at the end of the file (the same lines when the file is small enough to be read whole). */
async function readEnds(read: ReadText, size: number): Promise<{ head: string[]; tail: string[] }> {
  if (size <= HEAD_BYTES + TAIL_BYTES) {
    const all = splitLines(await read(0, size), false, false);
    return { head: all, tail: all };
  }
  // The last line of the start and the first line of the end come out cut: they are dropped.
  return {
    head: splitLines(await read(0, HEAD_BYTES), false, true),
    tail: splitLines(await read(size - TAIL_BYTES, TAIL_BYTES), true, false),
  };
}

/** The end did not bring any title line (e.g. a huge result last): looks a little earlier. */
function needsEarlierTitle(state: TranscriptState, tail: readonly string[], size: number): boolean {
  return size > HEAD_BYTES + TAIL_BYTES && !tail.some(isTitleLine) && !(state.customTitle ?? state.agentName ?? state.aiTitle);
}

/** Reads a larger stretch before the end and feeds its title lines to the state. */
async function parseEarlierTitles(read: ReadText, size: number, state: TranscriptState, ctx: ParseContext): Promise<void> {
  const len = Math.min(TAIL_RETRY_BYTES, size - HEAD_BYTES);
  for (const line of splitLines(await read(size - len, len), true, false)) if (isTitleLine(line)) parseLine(state, line, ctx);
}

/** The first and last activity of the state, and the project of the lines at the start. */
function timesAndProject(state: TranscriptState, head: readonly string[]): SessionMeta {
  const meta: SessionMeta = {};
  if (state.firstAt !== undefined) meta.firstAt = state.firstAt;
  if (state.lastAt !== undefined) meta.lastAt = state.lastAt;
  const project = projectOf(head);
  if (project) meta.project = project;
  return meta;
}

/** The metadata of the session from the lines at the start and at the end of its transcript. */
async function extractMeta(path: string, size: number, read: ReadText): Promise<SessionMeta> {
  const { head, tail } = await readEnds(read, size);
  const state = createTranscriptState();
  const ctx = { idPrefix: '', now: 0, activities: false };
  for (const line of head) parseLine(state, line, ctx);
  if (tail !== head) for (const line of tail) parseLine(state, line, ctx);
  const meta = timesAndProject(state, head);

  // As in the watcher: the transcript's /rename counts for more; the session's custom-title.json covers what the end did not bring.
  state.customTitle ??= readCustomTitleFile(sessionDirOf(path));
  if (needsEarlierTitle(state, tail, size)) await parseEarlierTitles(read, size, state, ctx);
  const title = titleOf(state) ?? firstPrompt(head);
  if (title) meta.title = title;
  return meta;
}

/** Reads the start and the end of the transcript (of `size` bytes) and extracts the project, title and times. */
export async function readSessionMeta(path: string, size: number): Promise<SessionMeta> {
  const handle = await open(path, 'r');
  try {
    return await extractMeta(path, size, textReader(handle));
  } finally {
    await handle.close();
  }
}
