// Requests (turns) of a transcript: where each one starts and ends, the tools it used, the reply, the files sent to the user and
// the screens captured inside it.
import type { TerminalEntry } from '../../../shared/types.type';
import type { TerminalParser } from '../../sources/terminal.module';

const CAPTURES_PER_DELIVERY = 2;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'apply_patch']);

/** A request of the user and what the agent did until the next one. */
export interface Turn {
  start: TerminalEntry & { kind: 'user' };
  tools: number;
  edited: Set<string>;
  text: string;
  textAt: number;
  files: Array<{ path: string; caption?: string }>;
  captures: Array<{ type: string; data: string }>;
  /** The transcript marks the stop reason (Claude Code): only the text that ended the turn (end_turn) counts as a delivery. */
  marksStop: boolean;
  ended: boolean;
}

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec | undefined => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined);

/** The parsed JSON line when it is an object of the wanted `type` with a message content list; otherwise undefined. */
function contentOf(line: string, type: string): unknown[] | undefined {
  let parsed: Rec | undefined;
  try {
    parsed = rec(JSON.parse(line));
  } catch {
    return undefined;
  }
  const content = rec(parsed?.message)?.content;
  return parsed?.type === type && Array.isArray(content) ? content : undefined;
}

/** An empty turn that starts at the user's entry. */
function newTurn(start: TerminalEntry & { kind: 'user' }): Turn {
  return { start, tools: 0, edited: new Set(), text: '', textAt: start.at, files: [], captures: [], marksStop: false, ended: false };
}

/** The capture in a content block, if it is a base64 image of a type the browser shows. */
function captureOf(block: unknown): { type: string; data: string } | undefined {
  const src = rec(rec(block)?.source);
  if (rec(block)?.type !== 'image' || src?.type !== 'base64') return undefined;
  if (typeof src.data !== 'string' || typeof src.media_type !== 'string') return undefined;
  return /^image\/(png|jpeg|webp|gif)$/.test(src.media_type) ? { type: src.media_type, data: src.data } : undefined;
}

/** Images inside tool results (screen captures), in order. */
function capturesIn(line: string): Array<{ type: string; data: string }> {
  if (!line.includes('"image"')) return [];
  const content = contentOf(line, 'user');
  if (!content) return [];
  const out: Array<{ type: string; data: string }> = [];
  for (const block of content) {
    const results = rec(block)?.type === 'tool_result' ? rec(block)?.content : undefined;
    if (!Array.isArray(results)) continue;
    for (const item of results) {
      const capture = captureOf(item);
      if (capture) out.push(capture);
    }
  }
  return out;
}

/** The files of one SendUserFile call in a content block (none when the block is something else). */
function sentFilesOf(block: unknown): Array<{ path: string; caption?: string }> {
  const record = rec(block);
  if (record?.type !== 'tool_use' || record.name !== 'SendUserFile') return [];
  const input = rec(record.input);
  const caption = typeof input?.caption === 'string' && input.caption.trim() ? input.caption.trim() : undefined;
  const files = Array.isArray(input?.files) ? input.files : [];
  return files.filter((file): file is string => typeof file === 'string').map((file) => ({ path: file, caption }));
}

/** Files sent with SendUserFile (path and caption). */
function sentFilesIn(line: string): Array<{ path: string; caption?: string }> {
  if (!line.includes('"SendUserFile"')) return [];
  const content = contentOf(line, 'assistant');
  return content ? content.flatMap(sentFilesOf) : [];
}

/** Stop reason of a Claude Code reply line ('end_turn', 'tool_use'...), if any. */
function stopReasonOf(line: string): string | null | undefined {
  if (!line.includes('"stop_reason"')) return undefined;
  const match = /"stop_reason"\s*:\s*(null|"([a-z_]+)")/.exec(line);
  return match ? (match[2] ?? null) : undefined;
}

/** Records the agent's reply in the turn, and whether the transcript says that it ended the turn. */
function recordReply(turn: Turn, entry: TerminalEntry & { kind: 'assistant' }, line: string): void {
  turn.text = entry.text;
  turn.textAt = entry.at;
  const stop = stopReasonOf(line);
  if (stop === undefined || stop === null) return;
  turn.marksStop = true;
  turn.ended = stop === 'end_turn';
}

/** Records a tool call in the turn (and the file it edited, if it is an edit tool). */
function recordTool(turn: Turn, entry: TerminalEntry & { kind: 'tool' }): void {
  turn.tools++;
  if (EDIT_TOOLS.has(entry.tool)) turn.edited.add(entry.title);
}

/** The turns closed so far and the one still open. */
interface TurnCollector {
  turns: Turn[];
  cur?: Turn;
}

/** Applies one entry of the transcript to the collector: a user entry opens a turn; the others fill the open one. */
function collect(state: TurnCollector, entry: TerminalEntry, line: string): void {
  if (entry.kind === 'user') {
    if (state.cur) state.turns.push(state.cur);
    state.cur = newTurn(entry);
    return;
  }
  if (!state.cur) return;
  if (entry.kind === 'assistant') recordReply(state.cur, entry, line);
  else if (entry.kind === 'tool') recordTool(state.cur, entry);
}

/** Reads the end of a transcript and separates the requests. */
export function parseTurns(lines: Iterable<string>, parser: TerminalParser): { turns: Turn[]; last?: Turn } {
  const state: TurnCollector = { turns: [] };
  for (const line of lines) {
    for (const entry of parser.push(line)) collect(state, entry, line);
    const cur = state.cur;
    if (!cur) continue;
    cur.files.push(...sentFilesIn(line));
    const caps = capturesIn(line);
    if (caps.length) cur.captures = [...cur.captures, ...caps].slice(-CAPTURES_PER_DELIVERY);
  }
  return { turns: state.turns, last: state.cur };
}
