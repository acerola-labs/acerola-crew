// Pure helpers of the messages plugin: the bodies it sends to Crew and the parsing of what Crew answers.
import { MAX_COMMANDS, MAX_DESCRIPTION, MAX_REASON } from './mensagens.config.ts';

/** A message as POST /api/mod/inbox delivers it (shared/types.ts, InboxMessage). */
export interface InboxMessage {
  id: string;
  /** The text as it was typed; empty when the server sent something that is not text. */
  text: string;
}

/** The result of one message, as POST /api/mod/inbox/ack receives it. */
export interface AckResult {
  id: string;
  ok: boolean;
  error?: string;
}

/** A slash command as `$.command.run` receives it: the name without the slash and what came after it. */
export interface SlashCommand {
  command: string;
  args: string;
}

/** A slash command of the session, as it goes in `commands` in the body of POST /api/mod/inbox (shared/types.ts, SessionCommand). */
export interface CommandRow {
  name: string;
  description: string;
  source: string;
}

/** Source reported for a command that does not say where it comes from. */
const DEFAULT_COMMAND_SOURCE = 'builtin';

/** The value as a plain object, or undefined for anything else (arrays included). */
function asObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/** Body of POST /api/mod/inbox: the account only when it is known; the command list only when there is something to send. */
export function inboxBody(session: string, account: string | undefined, commands?: readonly CommandRow[]): string {
  return JSON.stringify({ session, ...(account ? { account } : {}), ...(commands ? { commands } : {}) });
}

/** One entry of `$.command.list()` as the row that is sent; an entry without a name is dropped. */
function commandRow(item: unknown): CommandRow | undefined {
  const command = item && typeof item === 'object' ? (item as Record<string, unknown>) : undefined;
  if (!command || typeof command.name !== 'string' || !command.name) return undefined;
  const description = typeof command.description === 'string' ? command.description.slice(0, MAX_DESCRIPTION) : '';
  return { name: command.name, description, source: typeof command.source === 'string' ? command.source : DEFAULT_COMMAND_SOURCE };
}

/** What goes for each command of `$.command.list()`: name, trimmed description and source. An item without a name is left out. */
export function commandRows(list: unknown): CommandRow[] {
  if (!Array.isArray(list)) return [];
  const rows: CommandRow[] = [];
  for (const item of list) {
    if (rows.length >= MAX_COMMANDS) break;
    const row = commandRow(item);
    if (row) rows.push(row);
  }
  return rows;
}

/** Does the answer of POST /api/mod/inbox ask for the command list (`needCommands: true`)? Outside the format = no. */
export function wantsCommands(text: string): boolean {
  try {
    const json: unknown = JSON.parse(text);
    return !!json && typeof json === 'object' && (json as Record<string, unknown>).needCommands === true;
  } catch {
    return false;
  }
}

/** Body of POST /api/mod/inbox/ack. */
export function ackBody(session: string, results: readonly AckResult[]): string {
  return JSON.stringify({ session, results });
}

/** One entry of the answer's `messages`; an entry without an id is dropped, one without text gets an empty text. */
function parseInboxMessage(item: unknown): InboxMessage | undefined {
  const message = asObject(item);
  if (!message || typeof message.id !== 'string' || !message.id) return undefined;
  return { id: message.id, text: typeof message.text === 'string' ? message.text : '' };
}

/**
 * Reads the answer of POST /api/mod/inbox; outside the format = undefined (it counts as "offline"). An item without
 * an id is left out (there is no way to confirm it); with an id and no text, it goes in with an empty text, to be
 * confirmed as a failure instead of the server waiting 30 s.
 */
export function parseInbox(text: string): InboxMessage[] | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  const list = asObject(json)?.messages;
  if (!Array.isArray(list)) return undefined;
  return list.map(parseInboxMessage).filter((message): message is InboxMessage => message !== undefined);
}

/**
 * A message that is a slash command (`/compact`, `/model opus`): the slash is the first character and the name goes up to
 * the first space or line break; the rest, trimmed, is the arguments. Just the slash, or the slash followed by a space,
 * is not a command. Claude Code refuses any text that starts with `/` in `$.prompt.submit`: `$.command.run` is what
 * says whether the name exists.
 */
export function parseCommand(text: string): SlashCommand | undefined {
  const match = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text);
  if (!match) return undefined;
  return { command: match[1] ?? '', args: (match[2] ?? '').trim() };
}

/** The message of a failure: a string as it is, an exception's `message`, or empty. */
function messageOf(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  return raw && typeof (raw as { message?: unknown }).message === 'string' ? (raw as { message: string }).message : '';
}

/** The reason of a failure on a single line, with limited size: the text of a `{drop}` or the message of an exception. */
export function reasonText(raw: unknown, fallback: string): string {
  const line = messageOf(raw)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!line) return fallback;
  return line.length > MAX_REASON ? `${line.slice(0, MAX_REASON - 1)}…` : line;
}
