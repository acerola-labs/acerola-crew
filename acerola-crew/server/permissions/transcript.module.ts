// A request answered in the terminal itself: Claude Code shows the permission dialog at the same time it runs the hook
// and, when you answer there, does NOT end the hook (it would keep waiting until the time limit). To take the request
// out of the office, the record looks at the end of the transcript for the request's tool call (the hook does not
// receive the tool_use id, so the search is by name + argument signature) and waits for its tool_result: approved (the
// tool ran) or refused (error result).
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';

/** How much of the end of the transcript is read at each check. */
export const SCAN_TAIL_BYTES = 512 * 1024;
/** Calls older than this (before the request) are not candidates: they belong to earlier turns. */
export const MAX_CALL_AGE_MS = 10 * 60_000;
/** Cut of the texts in the signature (the hook also cuts long arguments before sending). */
const SIG_TEXT_MAX = 2_000;

type Rec = Record<string, unknown>;

function rec(value: unknown): Rec | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined;
}

function cut(value: unknown): unknown {
  if (typeof value === 'string') return value.length > SIG_TEXT_MAX ? value.slice(0, SIG_TEXT_MAX) : value;
  if (Array.isArray(value)) return value.map(cut);
  const record = rec(value);
  if (!record) return value;
  const out: Rec = {};
  for (const k of Object.keys(record).sort()) out[k] = cut(record[k]);
  return out;
}

/**
 * Signature of a tool call, equal for the hook's `tool_input` and the transcript's tool_use `input`. Known tools use only
 * the main argument (Claude Code may fill in optional fields before calling the hook); the others use all arguments
 * (sorted keys, texts cut).
 */
export function callSignature(tool: string, input: unknown): string {
  const record = rec(input) ?? {};
  const build = Object.hasOwn(SIGNATURE_BUILDERS, tool) ? SIGNATURE_BUILDERS[tool] : undefined;
  if (build) return build(tool, record);
  return `${tool}|${JSON.stringify(cut(record))}`;
}

/** Text of a string field of a tool input, cut to the signature limit ('' when it is not a string). */
function fieldText(record: Rec, key: string): string {
  return typeof record[key] === 'string' ? (cut(record[key]) as string) : '';
}

/** Builds the signature of a known tool from its main argument. */
type SignatureBuilder = (tool: string, record: Rec) => string;

const pathSignature: SignatureBuilder = (tool, record) =>
  `${tool}|${fieldText(record, 'file_path') || fieldText(record, 'notebook_path') || fieldText(record, 'path')}`;
const patternSignature: SignatureBuilder = (tool, record) => `${tool}|${fieldText(record, 'pattern')}|${fieldText(record, 'path')}`;

/** Signature builder of each tool whose signature uses only the main argument. */
const SIGNATURE_BUILDERS: Record<string, SignatureBuilder> = {
  Bash: (_tool, record) => `Bash|${fieldText(record, 'command')}`,
  Read: pathSignature,
  Edit: pathSignature,
  MultiEdit: pathSignature,
  Write: pathSignature,
  NotebookEdit: pathSignature,
  LS: pathSignature,
  WebFetch: (_tool, record) => `WebFetch|${fieldText(record, 'url')}`,
  WebSearch: (_tool, record) => `WebSearch|${fieldText(record, 'query')}`,
  Glob: patternSignature,
  Grep: patternSignature,
};

/** Reads the last `bytes` of the file (the first line, possibly cut, is discarded). */
function readTail(path: string, bytes: number): string[] {
  const fileDescriptor = openSync(path, 'r');
  try {
    const size = fstatSync(fileDescriptor).size;
    const start = Math.max(0, size - bytes);
    const len = size - start;
    if (len <= 0) return [];
    const buf = Buffer.alloc(len);
    let read = 0;
    while (read < len) {
      const count = readSync(fileDescriptor, buf, read, len - read, start + read);
      if (count <= 0) break;
      read += count;
    }
    const lines = buf.subarray(0, read).toString('utf8').split('\n');
    if (start > 0) lines.shift();
    return lines;
  } finally {
    closeSync(fileDescriptor);
  }
}

/** Result of looking for a request's tool call in the transcript. */
export interface CallScan {
  /** Call of the request found in the transcript (the most recent match that still had no result). */
  toolUseId?: string;
  /** The call already has a tool_result: the request was answered (in the terminal, or the session went on without it). */
  answered: boolean;
}

/**
 * Looks for the request's tool call at the end of the transcript. With `knownId` (found before), it only checks whether
 * the result arrived. Without it, it picks the most recent call with the same name and signature that still has no
 * result and is not too long before the request. Unreadable file: throws (the caller ignores it).
 */
export function scanToolCall(
  path: string,
  request: { tool: string; signature: string; knownId?: string; createdAt: number },
  tailBytes = SCAN_TAIL_BYTES,
): CallScan {
  const calls: Array<{ id: string; at: number }> = [];
  const results = new Set<string>();
  for (const line of readTail(path, tailBytes)) {
    collectLine(line, request, { calls, results });
  }
  if (request.knownId) return { toolUseId: request.knownId, answered: results.has(request.knownId) };
  for (let i = calls.length - 1; i >= 0; i--) {
    const call = calls[i];
    if (results.has(call.id)) continue;
    if (Number.isFinite(call.at) && call.at < request.createdAt - MAX_CALL_AGE_MS) break;
    return { toolUseId: call.id, answered: false };
  }
  return { answered: false };
}

/** Parses a transcript line and returns its message content blocks and timestamp; undefined when it has none. */
function parseLine(line: string): { content: unknown[]; atMs: number } | undefined {
  // Cheap filter before JSON.parse: only lines with tool_use or tool_result matter.
  if (!line.includes('"tool_use"') && !line.includes('"tool_result"')) return undefined;
  let parsed: Rec | undefined;
  try {
    parsed = rec(JSON.parse(line));
  } catch {
    return undefined;
  }
  const content = rec(parsed?.message)?.content;
  if (!Array.isArray(content)) return undefined;
  const atMs = typeof parsed?.timestamp === 'string' ? Date.parse(parsed.timestamp) : Number.NaN;
  return { content, atMs };
}

/** Whether the block is a tool_use of the request's tool and signature (only when the call is not known yet). */
function matchesRequest(block: Rec, request: { tool: string; signature: string; knownId?: string }): boolean {
  return (
    block.type === 'tool_use' &&
    typeof block.id === 'string' &&
    !request.knownId &&
    block.name === request.tool &&
    callSignature(request.tool, block.input) === request.signature
  );
}

/** Adds the results and the matching calls of one transcript line to the accumulators. */
function collectLine(
  line: string,
  request: { tool: string; signature: string; knownId?: string },
  into: { calls: Array<{ id: string; at: number }>; results: Set<string> },
): void {
  const parsed = parseLine(line);
  if (!parsed) return;
  for (const raw of parsed.content) {
    const block = rec(raw);
    if (!block) continue;
    if (block.type === 'tool_result' && typeof block.tool_use_id === 'string') into.results.add(block.tool_use_id);
    else if (matchesRequest(block, request)) into.calls.push({ id: block.id as string, at: parsed.atMs });
  }
}
