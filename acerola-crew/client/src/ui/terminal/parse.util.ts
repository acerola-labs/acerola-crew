// Reading the stream of the terminal: URLs of the endpoints and validation of what arrives.
import type { TerminalEntry, TerminalInit } from '../../../../shared/types.type';

type RawEntry = Record<string, unknown>;

/** Whether `value` is a string. */
const isString = (value: unknown): boolean => typeof value === 'string';

/** What each kind of entry must carry, besides an `id` string. */
const ENTRY_VALIDATORS: Record<TerminalEntry['kind'], (raw: RawEntry) => boolean> = {
  user: (raw) => isString(raw.text),
  assistant: (raw) => isString(raw.text),
  system: (raw) => isString(raw.text),
  thinking: (raw) => raw.text === undefined || isString(raw.text),
  tool: (raw) => isString(raw.title),
  result: (raw) => isString(raw.toolUseId) && isString(raw.text),
};

/** Stream URL of the conversation of a live agent. */
export function terminalUrl(agentId: string): string {
  return `/api/agents/${encodeURIComponent(agentId)}/terminal`;
}

/** Stream of the conversation of a history session (same protocol as the agent terminal). */
export function sessionTerminalUrl(account: string, sessionId: string): string {
  return `/api/sessions/${encodeURIComponent(account)}/${encodeURIComponent(sessionId)}/terminal`;
}

function validEntry(raw: unknown): raw is TerminalEntry {
  if (!raw || typeof raw !== 'object') return false;
  const entry = raw as RawEntry;
  if (typeof entry.id !== 'string') return false;
  const kind = entry.kind as TerminalEntry['kind'];
  return Object.prototype.hasOwnProperty.call(ENTRY_VALIDATORS, kind) && ENTRY_VALIDATORS[kind](entry);
}

/** Valid entries of an `append` (or of the `init` list); the rest is ignored. */
export function sanitizeEntries(raw: unknown): TerminalEntry[] {
  return Array.isArray(raw) ? raw.filter(validEntry) : [];
}

function parseJson(data: unknown): unknown {
  if (typeof data !== 'string') return undefined;
  try {
    return JSON.parse(data);
  } catch {
    return undefined;
  }
}

/** Data of the `init` event; null if it is not recognizable. */
export function parseInit(data: unknown): TerminalInit | null {
  const parsed = parseJson(data);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const init = parsed as RawEntry;
  return {
    agentId: typeof init.agentId === 'string' ? init.agentId : '',
    entries: sanitizeEntries(init.entries),
    truncated: init.truncated === true,
  };
}

/** Data of the `append` event. */
export function parseAppend(data: unknown): TerminalEntry[] {
  return sanitizeEntries(parseJson(data));
}
