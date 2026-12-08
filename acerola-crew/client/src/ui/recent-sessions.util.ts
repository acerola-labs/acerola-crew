// Validation of the /api/sessions/recent response (and of snapshots kept in the browser): pure, no DOM.
import type { RecentSession } from '../../../shared/types.type';

/** The value when it is a non-blank string. */
function nonBlankString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

/** The value when it is a finite number. */
function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Optional fields of a session, copied only when present and valid. */
function optionalFields(record: Record<string, unknown>, open: boolean): Partial<RecentSession> {
  const fields: Partial<RecentSession> = {};
  const project = nonBlankString(record.project);
  const title = nonBlankString(record.title);
  const firstAt = finiteNumber(record.firstAt);
  const agentId = nonBlankString(record.agentId);
  // Absent means Claude Code (it never stores 'claude').
  if (record.provider === 'codex') fields.provider = 'codex';
  if (project) fields.project = project;
  if (title) fields.title = title;
  if (firstAt !== undefined) fields.firstAt = firstAt;
  if (open && agentId) fields.agentId = agentId;
  return fields;
}

/** One valid session from a raw item, or undefined when a required field is missing. */
function parseSession(item: unknown): RecentSession | undefined {
  if (!item || typeof item !== 'object') return undefined;
  const record = item as Record<string, unknown>;
  const account = nonBlankString(record.account);
  const sessionId = nonBlankString(record.sessionId);
  const lastAt = finiteNumber(record.lastAt);
  if (!account || !sessionId || lastAt === undefined) return undefined;
  const open = record.open === true;
  return {
    account,
    sessionId,
    projectDir: nonBlankString(record.projectDir) ?? '',
    lastAt,
    size: finiteNumber(record.size) ?? 0,
    open,
    ...optionalFields(record, open),
  };
}

/** Valid sessions from the /api/sessions/recent response (the rest is ignored), newest first. */
export function parseRecentSessions(raw: unknown): RecentSession[] {
  const list = raw && typeof raw === 'object' ? (raw as { sessions?: unknown }).sessions : undefined;
  if (!Array.isArray(list)) return [];
  const sessions: RecentSession[] = [];
  for (const item of list) {
    const session = parseSession(item);
    if (session) sessions.push(session);
  }
  return sessions.sort((first, second) => second.lastAt - first.lastAt);
}
