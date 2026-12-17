// Validation of the request bodies of the message endpoints.
import { maskSecrets, truncate } from '../../../shared/activity/activity.module';
import { tr } from '../../../shared/i18n.module';
import type { SessionCommand } from '../../../shared/types.type';
import { ATTACHMENTS_PER_MESSAGE } from '../../spawn/attachments.module';
import { ACK_MAX, COMMANDS_MAX, COMMAND_DESCRIPTION_MAX, COMMAND_NAME_MAX, ERROR_MAX, ID_MAX, MAX_TEXT } from './limits.config';

/** Body validation error (becomes 400). */
export class InvalidRequest extends Error {}

type Rec = Record<string, unknown>;

/** The value as a plain object, or undefined. */
export function rec(value: unknown): Rec | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined;
}

/** The trimmed string when it is non-blank and at most `max` long; otherwise undefined. */
export function shortStr(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : undefined;
}

const COMMAND_NAME = /^[^\s\u0000-\u001f\u007f]+$/;
const COMMAND_SOURCES: ReadonlySet<string> = new Set(['builtin', 'plugin', 'user', 'mcp']);

function commandOf(item: unknown, names: Set<string>): SessionCommand | undefined {
  const record = rec(item);
  const name = typeof record?.name === 'string' ? record.name.replace(/^\//, '') : '';
  if (!record || !name || name.length > COMMAND_NAME_MAX || !COMMAND_NAME.test(name) || names.has(name)) return undefined;
  names.add(name);
  const description =
    typeof record.description === 'string'
      ? truncate(maskSecrets(record.description.slice(0, COMMAND_DESCRIPTION_MAX * 4)), COMMAND_DESCRIPTION_MAX)
      : '';
  const source =
    typeof record.source === 'string' && COMMAND_SOURCES.has(record.source) ? (record.source as SessionCommand['source']) : 'builtin';
  return { name, description, source };
}

/**
 * The list of slash commands the plugin sent (`commands` of POST /api/mod/inbox), in its order: an item outside the
 * format or repeated is left out, the description becomes a masked and cut single line and the list stops at COMMANDS_MAX.
 */
export function parseCommands(raw: unknown): SessionCommand[] {
  if (!Array.isArray(raw)) return [];
  const out: SessionCommand[] = [];
  const names = new Set<string>();
  for (const item of raw) {
    if (out.length >= COMMANDS_MAX) break;
    const command = commandOf(item, names);
    if (command) out.push(command);
  }
  return out;
}

function attachmentIds(record: Rec): string[] {
  const ids = record.attachments ?? [];
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !id || id.length > ID_MAX))
    throw new InvalidRequest(tr('anexos inválidos'));
  if (ids.length > ATTACHMENTS_PER_MESSAGE) throw new InvalidRequest(tr('no máximo {0} anexos por mensagem', [ATTACHMENTS_PER_MESSAGE]));
  return ids as string[];
}

/**
 * Body of POST /api/messages: `{agentId, text, attachments?}`. The text is not altered (nor trimmed) and may only be
 * empty with attachments (the ids from POST /api/messages/attachments).
 */
export function parseSend(raw: unknown): { agentId: string; text: string; attachments: string[] } {
  const record = rec(raw);
  const agentId = shortStr(record?.agentId, ID_MAX);
  if (!record || !agentId || typeof record.text !== 'string') throw new InvalidRequest('esperado {agentId, text, attachments?}');
  const ids = attachmentIds(record);
  if (!record.text.trim() && !ids.length) throw new InvalidRequest(tr('a mensagem está vazia'));
  if (record.text.length > MAX_TEXT) throw new InvalidRequest(tr('a mensagem passa de 20.000 caracteres'));
  return { agentId, text: record.text, attachments: ids };
}

/** One result of a confirmation. */
export interface AckResult {
  id: string;
  ok: boolean;
  error?: string;
}

/** Results of a confirmation ({results: [{id, ok, error?}]}): the valid ones, up to ACK_MAX. */
export function ackResults(raw: unknown): AckResult[] {
  const record = rec(raw);
  if (!record || !Array.isArray(record.results)) return [];
  const out: AckResult[] = [];
  for (const item of record.results.slice(0, ACK_MAX)) {
    const x = rec(item);
    const id = shortStr(x?.id, ID_MAX);
    if (!x || !id || typeof x.ok !== 'boolean') continue;
    out.push({ id, ok: x.ok, ...(typeof x.error === 'string' && x.error.trim() ? { error: truncate(x.error, ERROR_MAX) } : {}) });
  }
  return out;
}
