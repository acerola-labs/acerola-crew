// Messages through the office: the queue of what the page sends to the agents.
//
// The page posts to POST /api/messages; the crew-mensagens plugin (mod/crew-mensagens, one round every 2 s
// in each open session) fetches the session's own in POST /api/mod/inbox, delivers each one as if the user had
// typed it and confirms in POST /api/mod/inbox/ack. The registry:
// - marks the PRESENCE of each session that asks for the inbox (AgentInfo.canMessage, via Office);
// - keeps each agent's messages in order and tracks their status (queued → sent → delivered/failed);
// - fails the ones nobody fetched, the ones the session did not confirm, those of an agent that left and those of a conversation
//   that has changed (/clear, /resume): each message is only valid for the session it was sent to;
// - puts the "Message via Crew" activity on the agent when the session confirms delivery;
// - simulates delivery for the demo agents (nothing goes to a real session).
// The text goes to the session exactly as typed (it is the user's own) and never appears in page responses or in the
// log; only the feed activity carries the beginning of it, masked and cut.
//
// Codex agents have no plugin: their messages go through the Codex deliverer (`codex queue`, messages/codex.ts),
// never through the inbox. In Node mode the server itself runs the command (`codex.run` option); in Docker, the
// host helper (npm run codex:bridge) fetches from POST /api/codex/bridge/poll and confirms in
// POST /api/codex/bridge/ack. Same states, deadlines and limits; canMessage = there is a deliverer (the binary in Node mode or
// the helper seen within PRESENCE_MS). `delivered` = entered the session's queue (it goes in when it becomes idle).
import { randomBytes } from 'node:crypto';
import { maskSecrets, truncate } from '../../shared/activity/activity.module';
import { describeMessage, MESSAGE_MAX, panelCommandReason, slashCommandOf } from '../../shared/messages.module';
import type { Activity, AgentInfo, InboxMessage, OutboxMessage, SessionCommand } from '../../shared/types.type';
import { errMsg, log } from '../log.module';
import { ATTACHMENTS_PER_MESSAGE, messageWithAttachments, type Attachment, type AttachmentStore } from '../spawn/attachments.module';
import type { CodexQueueResult, CodexQueueRunner } from './codex.module';
import { tr } from '../../shared/i18n.module';

/** A session that asked for the inbox within this time receives messages (canMessage). */
export const PRESENCE_MS = 10_000;
/** A queued message the session did not fetch within this time: fails. */
export const QUEUED_TIMEOUT_MS = 60_000;
/** A fetched message the session did not confirm within this time: fails. */
export const SENT_TIMEOUT_MS = 30_000;
/** A resolved message (delivered or not) is kept this long for GET /api/messages/:id and then disappears. */
export const KEEP_MS = 10 * 60_000;
/** Simulated delivery of a message to a demo agent. */
export const DEMO_DELIVERY_MS = 1_000;
/** Maximum length of a message text, in characters. */
export const MAX_TEXT = MESSAGE_MAX;
/** Messages not yet resolved per agent (the next one gets 429). */
export const MAX_OPEN = 5;
/** Messages delivered to the plugin per round. */
export const INBOX_BATCH = 5;
/** Slash commands kept per session, and the size of the name and description of each one. */
export const COMMANDS_MAX = 500;
/** Maximum length of a slash command name. */
export const COMMAND_NAME_MAX = 100;
/** Maximum length of a slash command description. */
export const COMMAND_DESCRIPTION_MAX = 200;

/** Failure reason: the session never fetched the message. */
export const ERR_NOT_FETCHED = tr('a sessão não buscou a mensagem: o plugin crew-mensagens está instalado e a sessão aberta?');
/** Failure reason: the session fetched the message but did not confirm delivery. */
export const ERR_NOT_CONFIRMED = tr('a sessão não confirmou a entrega');
/** Failure reason: the agent left the office. */
export const ERR_GONE = tr('o agente saiu do escritório');
/** Failure reason: the session refused the message. */
export const ERR_REFUSED = tr('a sessão não aceitou a mensagem');
/** Failure reason: the agent's conversation changed before delivery. */
export const ERR_SESSION_CHANGED = tr('a conversa do agente mudou (/clear ou /resume) antes da entrega');
/** Failure reason: there is no way to deliver to Codex right now. */
export const ERR_CODEX_UNAVAILABLE = tr(
  'não há como entregar ao Codex agora: rode o Crew fora do Docker com o `codex` no PATH (ou CREW_CODEX_BIN) ou, no Docker, deixe o npm run codex:bridge rodando no Mac',
);
/** Failure reason: the Codex helper never fetched the message. */
export const ERR_CODEX_NOT_FETCHED = tr('o auxiliar do Codex não buscou a mensagem: o npm run codex:bridge está rodando no Mac?');
/** Failure reason: Codex took too long with the earlier messages to this agent. */
export const ERR_CODEX_SLOW = tr('o Codex demorou demais com as mensagens anteriores a este agente');
/** Failure reason: the Codex helper did not confirm delivery. */
export const ERR_CODEX_NOT_CONFIRMED = tr('o auxiliar do Codex não confirmou a entrega');
/** Failure reason: the agent's Codex account folder is unknown. */
export const ERR_CODEX_HOME = tr('a pasta da conta do Codex deste agente é desconhecida');
/** Failure reason: `codex queue` refused the message. */
export const ERR_CODEX_REFUSED = tr('o codex queue não aceitou a mensagem');

const ERROR_MAX = 300;
const ID_MAX = 300;
const ACK_MAX = 50;

/** What the registry uses from the Office (minimal interface: makes testing easier). */
export interface OfficeLike {
  get(id: string): AgentInfo | undefined;
  list(): AgentInfo[];
  markDirty(): void;
  addActivity(id: string, activity: Activity, current: boolean): void;
}

/** Codex deliverer (`codex queue`). */
export interface CodexDeliveryOptions {
  /** Node mode: runs `codex queue` from here (absent in Docker or without the binary: only the host helper delivers). */
  run?: CodexQueueRunner;
  /** CODEX_HOME folder (host path: AccountInfo.configDir) of a Codex account. */
  homeOf: (account: string) => string | undefined;
}

/**
 * Attachments of a message: the page sends each file first (POST /api/messages/attachments, which stores them in `store`)
 * and the message carries the ids. `write` writes the files on the session's computer and returns the paths, in order (the
 * server in Node mode, the host helper in Docker): the message only goes to the session with them at the end of the text.
 */
export interface AttachmentDeliveryOptions {
  store: AttachmentStore;
  write: (id: string, files: readonly Attachment[]) => Promise<string[] | { error: string }>;
}

/** Options for the message registry: the office, demo and Codex hooks, clock and deadlines. */
export interface MessageRegistryOptions {
  office: OfficeLike;
  /** Demo agent (Office.demoAgent): these only exist in the snapshot. */
  demoAgent?: (id: string) => AgentInfo | undefined;
  /** Simulated delivery to a demo agent (Office.deliverDemoMessage); false = it already left. */
  demoDeliver?: (agentId: string, text: string) => boolean;
  /** Messages to Codex agents; absent = they do not receive. */
  codex?: CodexDeliveryOptions;
  /** Message attachments (images and files pasted or dragged into the box); absent = messages without attachments. */
  attachments?: AttachmentDeliveryOptions;
  now?: () => number;
  /** Interval of the internal clock (start). */
  tickMs?: number;
  presenceMs?: number;
  queuedTimeoutMs?: number;
  sentTimeoutMs?: number;
  keepMs?: number;
  demoDeliveryMs?: number;
}

/** Outcome of sending a message: the created message, or an error telling why it was not accepted. */
export type SendResult = { message: OutboxMessage } | { error: 'not-found' | 'too-many' } | { error: 'unavailable'; reason: string };

/** Message delivered to the Codex helper on the host (POST /api/codex/bridge/poll): it runs `codex queue` with it. */
export interface CodexBridgeMessage {
  id: string;
  account: string;
  /** The account's CODEX_HOME, on the host. */
  codexHome: string;
  thread: string;
  /** The text as typed. */
  text: string;
}

/** Body validation error (becomes 400). */
export class InvalidRequest extends Error {}

interface Entry {
  msg: OutboxMessage;
  /** The text as typed; emptied when the message is resolved. */
  text: string;
  /** Feed activity when delivery is confirmed (the beginning of the text, masked and cut). */
  activity: ReturnType<typeof describeMessage>;
  /** The agent's session when the message was sent: only it receives (conversation change = failure). */
  target: string;
  /** Session that fetched the message (sent): only it confirms delivery. */
  session?: string;
  sentAt?: number;
  /** Message to a demo agent: never goes through the inbox. */
  demo?: boolean;
  /** Message to a Codex agent: goes through the Codex deliverer ('node' = the server ran it; 'bridge' = the helper). */
  codex?: true;
  via?: 'node' | 'bridge';
  /** Failed for lack of confirmation: a late confirmation still fixes the status. */
  late?: boolean;
  /** The attachments are still being written on the computer: the message waits in the queue, not going out to the session. */
  preparing?: boolean;
}

type Rec = Record<string, unknown>;

function rec(value: unknown): Rec | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined;
}

function shortStr(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : undefined;
}

/** An agent that is still in the office (has not left or finished). */
function present(agent: AgentInfo | undefined): agent is AgentInfo {
  return !!agent && agent.status !== 'offline' && agent.status !== 'done';
}

const isFinal = (entry: Entry) => entry.msg.status === 'delivered' || entry.msg.status === 'failed';

/**
 * Why the agent does not receive messages now (undefined = it receives). `reachable`: the session has the plugin connected (or,
 * for Codex, there is a deliverer).
 */
function unavailableReason(agent: AgentInfo, reachable: boolean): string | undefined {
  if (agent.kind !== 'main') return tr('subagentes não recebem mensagens: mande para o agente principal');
  if (!present(agent)) return tr('o agente já saiu do escritório');
  if (!reachable)
    return agent.provider === 'codex'
      ? ERR_CODEX_UNAVAILABLE
      : tr('a sessão não está com o plugin crew-mensagens conectado (npm run mod:install)');
  return undefined;
}

const COMMAND_NAME = /^[^\s\u0000-\u001f\u007f]+$/;
const COMMAND_SOURCES: ReadonlySet<string> = new Set(['builtin', 'plugin', 'user', 'mcp']);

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
    const record = rec(item);
    const name = typeof record?.name === 'string' ? record.name.replace(/^\//, '') : '';
    if (!record || !name || name.length > COMMAND_NAME_MAX || !COMMAND_NAME.test(name) || names.has(name)) continue;
    names.add(name);
    const description =
      typeof record.description === 'string'
        ? truncate(maskSecrets(record.description.slice(0, COMMAND_DESCRIPTION_MAX * 4)), COMMAND_DESCRIPTION_MAX)
        : '';
    const source =
      typeof record.source === 'string' && COMMAND_SOURCES.has(record.source) ? (record.source as SessionCommand['source']) : 'builtin';
    out.push({ name, description, source });
  }
  return out;
}

/**
 * Body of POST /api/messages: `{agentId, text, attachments?}`. The text is not altered (nor trimmed) and may only be
 * empty with attachments (the ids from POST /api/messages/attachments).
 */
export function parseSend(raw: unknown): { agentId: string; text: string; attachments: string[] } {
  const record = rec(raw);
  const agentId = shortStr(record?.agentId, ID_MAX);
  if (!record || !agentId || typeof record.text !== 'string') throw new InvalidRequest('esperado {agentId, text, attachments?}');
  const ids = record.attachments ?? [];
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !id || id.length > ID_MAX))
    throw new InvalidRequest(tr('anexos inválidos'));
  if (ids.length > ATTACHMENTS_PER_MESSAGE) throw new InvalidRequest(tr('no máximo {0} anexos por mensagem', [ATTACHMENTS_PER_MESSAGE]));
  if (!record.text.trim() && !ids.length) throw new InvalidRequest(tr('a mensagem está vazia'));
  if (record.text.length > MAX_TEXT) throw new InvalidRequest(tr('a mensagem passa de 20.000 caracteres'));
  return { agentId, text: record.text, attachments: ids as string[] };
}

/** Results of a confirmation ({results: [{id, ok, error?}]}): the valid ones, up to ACK_MAX. */
function ackResults(raw: unknown): Array<{ id: string; ok: boolean; error?: string }> {
  const record = rec(raw);
  if (!record || !Array.isArray(record.results)) return [];
  const out: Array<{ id: string; ok: boolean; error?: string }> = [];
  for (const item of record.results.slice(0, ACK_MAX)) {
    const x = rec(item);
    const id = shortStr(x?.id, ID_MAX);
    if (!x || !id || typeof x.ok !== 'boolean') continue;
    out.push({ id, ok: x.ok, ...(typeof x.error === 'string' && x.error.trim() ? { error: truncate(x.error, ERROR_MAX) } : {}) });
  }
  return out;
}

/** Queue of the messages the page sends to agents, tracking their delivery status until they resolve. */
export class MessageRegistry {
  private messages = new Map<string, Entry>();
  /** Last time each main agent's session asked for the inbox. */
  private seen = new Map<string, number>();
  /** Slash commands each main agent's session sent (disappear with its presence). */
  private commands = new Map<string, { session: string; list: SessionCommand[] }>();
  /** Last time the Codex helper on the host fetched messages. */
  private bridgeAt?: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private seq = 0;
  private readonly now: () => number;
  private readonly presenceMs: number;
  private readonly queuedTimeoutMs: number;
  private readonly sentTimeoutMs: number;
  private readonly keepMs: number;
  private readonly demoDeliveryMs: number;

  constructor(private readonly opts: MessageRegistryOptions) {
    this.now = opts.now ?? Date.now;
    this.presenceMs = opts.presenceMs ?? PRESENCE_MS;
    this.queuedTimeoutMs = opts.queuedTimeoutMs ?? QUEUED_TIMEOUT_MS;
    this.sentTimeoutMs = opts.sentTimeoutMs ?? SENT_TIMEOUT_MS;
    this.keepMs = opts.keepMs ?? KEEP_MS;
    this.demoDeliveryMs = opts.demoDeliveryMs ?? DEMO_DELIVERY_MS;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      try {
        this.tick();
      } catch (err) {
        log.warnOnce(`messages-tick:${errMsg(err)}`, tr('Mensagens: falha no relógio ({0}).', [errMsg(err)]));
      }
    }, this.opts.tickMs ?? 500);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Stored messages (including already resolved ones, until they disappear). */
  get size(): number {
    return this.messages.size;
  }

  /**
   * Present main agents that receive messages now: Claude Code ones whose session asked for the inbox recently
   * and Codex ones, if there is a deliverer. This is what the Office puts in the snapshot.
   */
  reachable(): Set<string> {
    const out = new Set<string>();
    for (const id of this.seen.keys()) if (this.canMessage(id)) out.add(id);
    if (this.codexAvailable())
      for (const agent of this.opts.office.list())
        if (agent.provider === 'codex' && agent.kind === 'main' && present(agent)) out.add(agent.id);
    return out;
  }

  canMessage(agentId: string): boolean {
    const agent = this.opts.office.get(agentId);
    if (agent?.provider === 'codex') return this.codexAvailable() && present(agent) && agent.kind === 'main';
    const lastSeen = this.seen.get(agentId);
    if (lastSeen === undefined || this.now() - lastSeen >= this.presenceMs) return false;
    return present(agent) && agent.kind === 'main';
  }

  /** There is a way to deliver to Codex: the binary in Node mode or the host helper seen recently. */
  codexAvailable(): boolean {
    const codex = this.opts.codex;
    return !!codex && (!!codex.run || this.bridgeRecent());
  }

  /**
   * Message from the page. `{error}`: unknown agent (not-found), one that does not receive messages (unavailable, with
   * the reason: subagent, left/finished, session without the plugin, Codex without a deliverer or a slash command that would open a
   * panel in the session's terminal) or with too many messages waiting (too-many). Invalid body: throws InvalidRequest.
   */
  send(raw: unknown): SendResult {
    const { agentId, text, attachments } = parseSend(raw);
    const real = this.opts.office.get(agentId);
    const demo = real ? undefined : this.opts.demoAgent?.(agentId);
    const agent = real ?? demo;
    if (!agent) return { error: 'not-found' };
    const reason = unavailableReason(agent, real ? this.canMessage(agentId) : demo!.canMessage === true);
    if (reason) return { error: 'unavailable', reason };
    // Claude Code panel command: it would open a menu in the session's terminal, far from whoever sent it (the text stays in the
    // box). In Codex there are no slash commands here: the text goes as a normal message.
    const panel = agent.provider === 'codex' ? undefined : panelCommandReason(text, this.commandSource(agentId, text));
    if (panel) return { error: 'unavailable', reason: panel };
    let open = 0;
    for (const existing of this.messages.values()) if (existing.msg.agentId === agentId && !isFinal(existing)) open++;
    if (open >= MAX_OPEN) return { error: 'too-many' };
    // The attachments leave the store only now, with the message accepted (each one serves a single message).
    let files: Attachment[] = [];
    if (attachments.length) {
      const delivery = this.opts.attachments;
      if (!delivery) return { error: 'unavailable', reason: tr('anexos desligados') };
      const taken = delivery.store.take(attachments);
      if ('error' in taken) return { error: 'unavailable', reason: taken.error };
      files = taken;
    }

    const now = this.now();
    const id = `m-${now.toString(36)}-${++this.seq}-${randomBytes(9).toString('base64url')}`;
    const entry: Entry = {
      msg: { id, agentId, status: 'queued', createdAt: now, updatedAt: now },
      text,
      activity: describeMessage(text),
      target: agent.sessionId,
    };
    if (demo) entry.demo = true;
    else if (real?.provider === 'codex') entry.codex = true;
    this.messages.set(id, entry);
    const out = { ...entry.msg };
    if (files.length) this.attach(entry, files);
    else if (entry.codex) this.pumpCodex();
    return { message: out };
  }

  /** Status of a message (without the text), or undefined. */
  get(id: string): OutboxMessage | undefined {
    const entry = this.messages.get(id);
    return entry ? { ...entry.msg } : undefined;
  }

  /**
   * Plugin round: marks the session's presence and delivers the next messages of its agent (marking them
   * `sent`). With `commands`, stores the session's slash command list. Session without a known main agent:
   * no messages. Invalid body: throws InvalidRequest.
   */
  inbox(raw: unknown): InboxMessage[] {
    const body = rec(raw);
    const session = shortStr(body?.session, ID_MAX);
    if (!body || !session) throw new InvalidRequest('esperado {session, account?, commands?}');
    const agent = this.sessionAgent(session, shortStr(body.account, ID_MAX));
    if (!agent) return [];
    if (Array.isArray(body.commands)) this.commands.set(agent.id, { session, list: parseCommands(body.commands) });

    const now = this.now();
    const was = this.canMessage(agent.id);
    this.seen.set(agent.id, now);
    // Only a presence change touches the snapshot (the round repeats every 2 s).
    if (!was) this.opts.office.markDirty();

    const out: InboxMessage[] = [];
    for (const entry of this.messages.values()) {
      if (out.length >= INBOX_BATCH) break;
      if (
        entry.demo ||
        entry.codex ||
        entry.preparing ||
        entry.msg.agentId !== agent.id ||
        entry.msg.status !== 'queued' ||
        entry.target !== session
      )
        continue;
      this.setStatus(entry, 'sent', now);
      entry.session = session;
      entry.sentAt = now;
      out.push({ id: entry.msg.id, text: entry.text });
    }
    return out;
  }

  /**
   * This round's session has not sent the slash command list yet (or Crew restarted and lost it): the
   * inbox response asks for the list (`needCommands`). Unknown session or invalid body: false.
   */
  lacksCommands(raw: unknown): boolean {
    const body = rec(raw);
    const session = shortStr(body?.session, ID_MAX);
    if (!body || !session) return false;
    const agent = this.sessionAgent(session, shortStr(body.account, ID_MAX));
    return !!agent && this.commands.get(agent.id)?.session !== session;
  }

  /** Slash commands of the agent's session, in the order Claude Code lists them; without a list (or from another conversation): []. */
  commandsOf(agentId: string): SessionCommand[] {
    const agent = this.opts.office.get(agentId);
    const known = this.commands.get(agentId);
    return known && present(agent) && agent.sessionId === known.session ? known.list.map((command) => ({ ...command })) : [];
  }

  /**
   * The project folder of a present main agent (its room), to list the files that can be cited with
   * `@`. Unknown agent, subagent, one that already left or without a known folder: undefined.
   */
  projectOf(agentId: string): string | undefined {
    const agent = this.opts.office.get(agentId);
    return present(agent) && agent.kind === 'main' && agent.roomId.startsWith('/') ? agent.roomId : undefined;
  }

  /**
   * Plugin confirmation: `sent` → `delivered` (ok) or `failed` (with the reason). Only valid from the session that fetched the
   * message; unknown ids or ones in another status are ignored. A late confirmation (the message had already
   * failed for lack of it) still fixes the status: the plugin is the one who knows whether the text went in.
   */
  ack(raw: unknown): void {
    const body = rec(raw);
    const session = shortStr(body?.session, ID_MAX);
    if (!body || !session || !Array.isArray(body.results)) throw new InvalidRequest('esperado {session, results: [{id, ok, error?}]}');
    const now = this.now();
    for (const x of ackResults(body)) {
      const entry = this.messages.get(x.id);
      if (!entry || entry.demo || entry.codex || entry.session !== session) continue;
      if (entry.msg.status !== 'sent' && !(entry.msg.status === 'failed' && entry.late)) continue;
      if (x.ok) this.finish(entry, 'delivered', now);
      else this.fail(entry, now, x.error ?? ERR_REFUSED);
    }
  }

  /**
   * Round of the Codex helper on the host: marks its presence and delivers the next messages to Codex agents
   * (marking them `sent`), in each agent's order (none for an agent that still has another being delivered). In Node mode
   * the server delivers: nothing goes out through here (no double delivery).
   */
  codexPoll(raw: unknown): CodexBridgeMessage[] {
    if (!rec(raw)) throw new InvalidRequest(tr('esperado um objeto JSON ({})'));
    const codex = this.opts.codex;
    if (!codex) return [];
    const now = this.now();
    const was = this.codexAvailable();
    this.bridgeAt = now;
    if (!was) this.opts.office.markDirty();
    if (codex.run) return [];

    const busy = new Set<string>();
    for (const entry of this.messages.values()) if (entry.codex && entry.msg.status === 'sent') busy.add(entry.msg.agentId);
    const out: CodexBridgeMessage[] = [];
    for (const entry of this.messages.values()) {
      if (out.length >= INBOX_BATCH) break;
      if (!entry.codex || entry.preparing || entry.msg.status !== 'queued' || busy.has(entry.msg.agentId)) continue;
      busy.add(entry.msg.agentId);
      const target = this.codexTarget(entry, now);
      if (!target) continue;
      this.setStatus(entry, 'sent', now);
      entry.sentAt = now;
      entry.via = 'bridge';
      out.push({ id: entry.msg.id, account: target.account, codexHome: target.codexHome, thread: target.thread, text: entry.text });
    }
    return out;
  }

  /**
   * Confirmation from the Codex helper: `sent` → `delivered` (`codex queue` accepted) or `failed` (with the reason). Only
   * valid for the messages it fetched; a late one still fixes the status, as with the plugin. Invalid body: throws.
   */
  codexAck(raw: unknown): void {
    const body = rec(raw);
    if (!body || !Array.isArray(body.results)) throw new InvalidRequest('esperado {results: [{id, ok, error?}]}');
    const now = this.now();
    this.bridgeAt = now;
    for (const x of ackResults(body)) {
      const entry = this.messages.get(x.id);
      if (!entry || !entry.codex || entry.via !== 'bridge') continue;
      if (entry.msg.status !== 'sent' && !(entry.msg.status === 'failed' && entry.late)) continue;
      if (x.ok) this.finish(entry, 'delivered', now);
      else this.fail(entry, now, x.error ?? ERR_CODEX_REFUSED);
    }
  }

  /** Clock: deadlines, agent that left, demo simulated delivery, expired presence and cleanup of resolved ones. */
  tick(): void {
    const now = this.now();
    for (const [id, entry] of this.messages) {
      if (isFinal(entry)) {
        if (now - entry.msg.updatedAt >= this.keepMs) this.messages.delete(id);
        continue;
      }
      if (entry.demo) {
        if (!present(this.opts.demoAgent?.(entry.msg.agentId))) this.fail(entry, now, ERR_GONE);
        else if (now - entry.msg.createdAt >= this.demoDeliveryMs) {
          if (this.opts.demoDeliver?.(entry.msg.agentId, entry.text)) this.finish(entry, 'delivered', now);
          else this.fail(entry, now, ERR_GONE);
        }
        continue;
      }
      const agent = this.opts.office.get(entry.msg.agentId);
      if (!present(agent)) this.fail(entry, now, ERR_GONE);
      else if (entry.msg.status === 'queued' && agent.sessionId !== entry.target) this.fail(entry, now, ERR_SESSION_CHANGED);
      else if (entry.msg.status === 'queued' && now - entry.msg.createdAt >= this.queuedTimeoutMs) {
        this.fail(entry, now, !entry.codex ? ERR_NOT_FETCHED : this.opts.codex?.run ? ERR_CODEX_SLOW : ERR_CODEX_NOT_FETCHED);
      } else if (entry.msg.status === 'sent' && now - (entry.sentAt ?? now) >= this.sentTimeoutMs) {
        this.fail(entry, now, entry.codex ? ERR_CODEX_NOT_CONFIRMED : ERR_NOT_CONFIRMED);
        entry.late = true;
      }
    }
    // Expired presence (or of one that left): the snapshot goes back to saying messages cannot be sent.
    for (const [agentId, seenAt] of this.seen) {
      if (now - seenAt < this.presenceMs && present(this.opts.office.get(agentId))) continue;
      this.seen.delete(agentId);
      this.commands.delete(agentId);
      this.opts.office.markDirty();
    }
    if (this.bridgeAt !== undefined && now - this.bridgeAt >= this.presenceMs) {
      this.bridgeAt = undefined;
      // Without the binary in Node mode, Codex agents stop receiving.
      if (!this.opts.codex?.run) this.opts.office.markDirty();
    }
    this.pumpCodex();
  }

  // ---------------------------------------------------------------- internals

  /** The main Claude Code agent of this session (the plugin is Claude Code's: Codex and OpenCode do not receive through here). */
  private sessionAgent(session: string, account: string | undefined): AgentInfo | undefined {
    return this.opts.office
      .list()
      .find(
        (agent) =>
          agent.kind === 'main' &&
          (agent.provider ?? 'claude') === 'claude' &&
          agent.sessionId === session &&
          (!account || agent.account === account) &&
          present(agent),
      );
  }

  /**
   * Writes the message's attachments on the session's computer and puts the paths at the end of the text; until then it stays in the queue
   * not going out. If it could not write: the message fails, with the reason. The demo one has no session: attachments are discarded.
   */
  private attach(entry: Entry, files: readonly Attachment[]): void {
    const delivery = this.opts.attachments;
    const bytes = files.reduce((total, file) => total + file.data.length, 0);
    if (!delivery || entry.demo) return void delivery?.store.release(bytes);
    entry.preparing = true;
    delivery
      .write(entry.msg.id, files)
      .catch((err: unknown) => ({ error: errMsg(err) }))
      .then((result) => {
        delivery.store.release(bytes);
        delete entry.preparing;
        // While writing, the message may have failed (the agent left, the queue deadline passed).
        if (isFinal(entry)) return;
        if ('error' in result)
          return this.fail(entry, this.now(), tr('não deu para gravar os anexos: {0}', [truncate(result.error, ERROR_MAX)]));
        entry.text = messageWithAttachments(entry.text, result);
        if (entry.codex) this.pumpCodex();
      });
  }

  /** Where the slash command of `text` comes from in the agent's session; without its list (or without the command in it), undefined. */
  private commandSource(agentId: string, text: string): SessionCommand['source'] | undefined {
    const name = slashCommandOf(text)?.command;
    return name ? this.commandsOf(agentId).find((command) => command.name === name)?.source : undefined;
  }

  private bridgeRecent(): boolean {
    return this.bridgeAt !== undefined && this.now() - this.bridgeAt < this.presenceMs;
  }

  /** Thread and account folder of a message to Codex; without them, the message fails (and returns undefined). */
  private codexTarget(entry: Entry, now: number): { account: string; codexHome: string; thread: string } | undefined {
    const agent = this.opts.office.get(entry.msg.agentId);
    if (!present(agent)) return void this.fail(entry, now, ERR_GONE);
    if (agent.sessionId !== entry.target) return void this.fail(entry, now, ERR_SESSION_CHANGED);
    const codexHome = this.opts.codex?.homeOf(agent.account);
    if (!codexHome) return void this.fail(entry, now, ERR_CODEX_HOME);
    return { account: agent.account, codexHome, thread: agent.sessionId };
  }

  /**
   * Node mode: runs `codex queue` for the next message of each Codex agent (one at a time per agent, in order;
   * the next goes out when the previous finishes).
   */
  private pumpCodex(): void {
    const run = this.opts.codex?.run;
    if (!run) return;
    const busy = new Set<string>();
    for (const entry of this.messages.values()) if (entry.codex && entry.msg.status === 'sent') busy.add(entry.msg.agentId);
    const now = this.now();
    for (const entry of this.messages.values()) {
      if (!entry.codex || entry.preparing || entry.msg.status !== 'queued' || busy.has(entry.msg.agentId)) continue;
      busy.add(entry.msg.agentId);
      const target = this.codexTarget(entry, now);
      if (!target) continue;
      this.setStatus(entry, 'sent', now);
      entry.sentAt = now;
      entry.via = 'node';
      run({ codexHome: target.codexHome, thread: target.thread, text: entry.text }).then(
        (result) => this.codexDone(entry, result),
        (err: unknown) => this.codexDone(entry, { ok: false, error: errMsg(err) }),
      );
    }
  }

  /** End of a `codex queue` run from here. */
  private codexDone(entry: Entry, result: CodexQueueResult): void {
    if (this.messages.get(entry.msg.id) !== entry) return;
    if (entry.msg.status !== 'sent' && !(entry.msg.status === 'failed' && entry.late)) return;
    const now = this.now();
    if (result.ok) this.finish(entry, 'delivered', now);
    else this.fail(entry, now, truncate(result.error, ERROR_MAX) || ERR_CODEX_REFUSED);
    this.pumpCodex();
  }

  private setStatus(entry: Entry, status: OutboxMessage['status'], now: number): void {
    entry.msg.status = status;
    entry.msg.updatedAt = now;
  }

  /** Resolves the message: the text is no longer needed. */
  private finish(entry: Entry, status: 'delivered' | 'failed', now: number): void {
    this.setStatus(entry, status, now);
    delete entry.late;
    if (status === 'delivered') {
      delete entry.msg.error;
      // The demo one goes to the fictional agent (Office.deliverDemoMessage).
      if (!entry.demo)
        this.opts.office.addActivity(
          entry.msg.agentId,
          { id: `${entry.msg.agentId}#msg:${entry.msg.id}`, at: now, ...entry.activity },
          false,
        );
    }
    entry.text = '';
  }

  private fail(entry: Entry, now: number, error: string): void {
    entry.msg.error = error;
    this.finish(entry, 'failed', now);
  }
}
