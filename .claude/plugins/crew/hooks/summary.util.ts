// Pure parsing of GET /api/mod/summary, the answer Crew gives about who is waiting for the user.
import { tr } from './i18n';

/** Who needs you, as GET /api/mod/summary returns it (without demo agents and without this session). */
export interface WaitingAgent {
  id: string;
  name: string;
  room: string;
  account: string;
  waitingFor: string;
  since?: number;
  /** There is a permission request that can be answered from the office. */
  answerable: boolean;
}

/** The office summary: version, agent counts and who is waiting. */
export interface Summary {
  version: string;
  agents: number;
  working: number;
  waiting: WaitingAgent[];
}

/** Result of one question to Crew: an answer, offline, or an old version without the mod route. */
export type Asked = { kind: 'ok'; summary: Summary } | { kind: 'offline' } | { kind: 'outdated' };

/** Text on a single line (names and rooms come from the server; a line break would break the status line). */
function oneLine(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
}

/** A non-blank string squeezed onto one line, or undefined. */
function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? oneLine(value) : undefined;
}

/** A non-negative finite number rounded down, or 0. */
function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

/** The value as a plain object, or undefined for anything else (arrays included). */
function asObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/** One entry of the `waiting` list; an entry without a name is dropped. */
function parseWaitingAgent(item: unknown): WaitingAgent | undefined {
  const entry = asObject(item);
  const name = entry && str(entry.name);
  if (!entry || !name) return undefined;
  const agent: WaitingAgent = {
    id: str(entry.id) ?? name,
    name,
    room: str(entry.room) ?? '?',
    account: str(entry.account) ?? '',
    waitingFor: str(entry.waitingFor) ?? tr('responder no terminal'),
    answerable: entry.answerable === true,
  };
  if (typeof entry.since === 'number' && Number.isFinite(entry.since)) agent.since = entry.since;
  return agent;
}

/** Reads the answer of GET /api/mod/summary; anything outside the format = undefined (it counts as "offline"). */
export function parseSummary(text: string): Summary | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  const root = asObject(json);
  if (!root || !Array.isArray(root.waiting)) return undefined;
  const waiting = root.waiting.map(parseWaitingAgent).filter((agent): agent is WaitingAgent => agent !== undefined);
  return { version: str(root.version) ?? '?', agents: count(root.agents), working: count(root.working), waiting };
}
