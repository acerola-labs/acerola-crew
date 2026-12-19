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
//
// The pieces live in `registry/`; this file keeps the registry itself and re-exports what others import.
import { randomBytes } from 'node:crypto';
import { describeMessage, panelCommandReason, slashCommandOf } from '../../shared/messages.module';
import type { AgentInfo, InboxMessage, OutboxMessage, SessionCommand } from '../../shared/types.type';
import { tr } from '../../shared/i18n.module';
import { errMsg, log } from '../log.module';
import { MessageBook } from './registry/book.module';
import { SessionDirectory } from './registry/sessions.module';
import { prepareAttachments, takeAttachments } from './registry/attachments.module';
import { CodexDelivery } from './registry/codex-delivery.module';
import { expireMessages, resolveDeadlines } from './registry/deadlines.module';
import { awaitsConfirmation, present, unavailableReason } from './registry/entry.util';
import { ERR_REFUSED, ID_MAX, INBOX_BATCH, MAX_OPEN } from './registry/limits.config';
import { ackResults, InvalidRequest, parseCommands, parseSend, rec, shortStr } from './registry/parse.util';
import type { CodexBridgeMessage, Deadlines, Entry, MessageRegistryOptions, OfficeLike, SendResult } from './registry/types.type';

export * from './registry/limits.config';
export { InvalidRequest, parseCommands, parseSend } from './registry/parse.util';
export type {
  AttachmentDeliveryOptions,
  CodexBridgeMessage,
  CodexDeliveryOptions,
  MessageRegistryOptions,
  OfficeLike,
  SendResult,
} from './registry/types.type';

/** The party a message is addressed to. */
interface Addressee {
  agentId: string;
  /** The agent found (real or demo). */
  agent: AgentInfo;
  /** The real agent, when it is not a demo one. */
  real: AgentInfo | undefined;
  text: string;
}

/** Queue of the messages the page sends to agents, tracking their delivery status until they resolve. */
export class MessageRegistry {
  private readonly book: MessageBook;
  private readonly codex: CodexDelivery;
  private readonly sessions: SessionDirectory;
  private timer: ReturnType<typeof setInterval> | null = null;
  private seq = 0;
  private readonly now: () => number;
  private readonly deadlines: Deadlines;

  constructor(private readonly opts: MessageRegistryOptions) {
    this.now = opts.now ?? Date.now;
    this.deadlines = resolveDeadlines(opts);
    this.book = new MessageBook(opts.office);
    this.sessions = new SessionDirectory(opts.office);
    this.codex = new CodexDelivery({ opts, book: this.book, now: this.now, presenceMs: this.deadlines.presenceMs });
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
    return this.book.messages.size;
  }

  /**
   * Present main agents that receive messages now: Claude Code ones whose session asked for the inbox recently
   * and Codex ones, if there is a deliverer. This is what the Office puts in the snapshot.
   */
  reachable(): Set<string> {
    const out = new Set<string>();
    for (const id of this.sessions.seenIds()) if (this.canMessage(id)) out.add(id);
    if (this.codexAvailable())
      for (const agent of this.opts.office.list())
        if (agent.provider === 'codex' && agent.kind === 'main' && present(agent)) out.add(agent.id);
    return out;
  }

  canMessage(agentId: string): boolean {
    const agent = this.opts.office.get(agentId);
    if (agent?.provider === 'codex') return this.codexAvailable() && present(agent) && agent.kind === 'main';
    const lastSeen = this.sessions.seenAt(agentId);
    if (lastSeen === undefined || this.now() - lastSeen >= this.deadlines.presenceMs) return false;
    return present(agent) && agent.kind === 'main';
  }

  /** There is a way to deliver to Codex: the binary in Node mode or the host helper seen recently. */
  codexAvailable(): boolean {
    return this.codex.available();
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
    const refusal = this.refusalFor({ agentId, agent, real, text });
    if (refusal) return refusal;
    // The attachments leave the store only now, with the message accepted (each one serves a single message).
    const files = takeAttachments(this.opts, attachments);
    if (!Array.isArray(files)) return files;

    const entry = this.createEntry({ agentId, agent, real, text }, !!demo);
    this.book.messages.set(entry.msg.id, entry);
    const out = { ...entry.msg };
    if (files.length) prepareAttachments({ opts: this.opts, book: this.book, codex: this.codex, now: this.now }, entry, files);
    else if (entry.codex) this.codex.pump();
    return { message: out };
  }

  /** Why the message cannot be accepted now (undefined = it can). */
  private refusalFor(target: Addressee): SendResult | undefined {
    const { agentId, agent, real, text } = target;
    const reason = unavailableReason(agent, real ? this.canMessage(agentId) : agent.canMessage === true);
    if (reason) return { error: 'unavailable', reason };
    // Claude Code panel command: it would open a menu in the session's terminal, far from whoever sent it (the text stays in the
    // box). In Codex there are no slash commands here: the text goes as a normal message.
    const panel = agent.provider === 'codex' ? undefined : panelCommandReason(text, this.commandSource(agentId, text));
    if (panel) return { error: 'unavailable', reason: panel };
    return this.book.openCount(agentId) >= MAX_OPEN ? { error: 'too-many' } : undefined;
  }

  private createEntry(target: Addressee, demo: boolean): Entry {
    const { agentId, agent, real, text } = target;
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
    return entry;
  }

  /** Status of a message (without the text), or undefined. */
  get(id: string): OutboxMessage | undefined {
    const entry = this.book.messages.get(id);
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
    const agent = this.sessions.agentOf(session, shortStr(body.account, ID_MAX));
    if (!agent) return [];
    if (Array.isArray(body.commands)) this.sessions.setCommands(agent.id, session, parseCommands(body.commands));

    const now = this.now();
    const was = this.canMessage(agent.id);
    this.sessions.markSeen(agent.id, now);
    // Only a presence change touches the snapshot (the round repeats every 2 s).
    if (!was) this.opts.office.markDirty();
    return this.claimForSession(agent.id, session, now);
  }

  /** Marks as `sent` the next queued messages of the agent that this session may fetch, and returns them. */
  private claimForSession(agentId: string, session: string, now: number): InboxMessage[] {
    const out: InboxMessage[] = [];
    for (const entry of this.book.messages.values()) {
      if (out.length >= INBOX_BATCH) break;
      const fetchable =
        !entry.demo &&
        !entry.codex &&
        !entry.preparing &&
        entry.msg.agentId === agentId &&
        entry.msg.status === 'queued' &&
        entry.target === session;
      if (!fetchable) continue;
      this.book.setStatus(entry, 'sent', now);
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
    const agent = this.sessions.agentOf(session, shortStr(body.account, ID_MAX));
    return !!agent && !this.sessions.hasCommandsOf(agent.id, session);
  }

  /** Slash commands of the agent's session, in the order Claude Code lists them; without a list (or from another conversation): []. */
  commandsOf(agentId: string): SessionCommand[] {
    return this.sessions.commandsOf(agentId);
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
    for (const result of ackResults(body)) {
      const entry = this.book.messages.get(result.id);
      if (!entry || entry.demo || entry.codex || entry.session !== session || !awaitsConfirmation(entry)) continue;
      this.book.settle(entry, result, { fallbackError: ERR_REFUSED, now });
    }
  }

  /**
   * Round of the Codex helper on the host: marks its presence and delivers the next messages to Codex agents
   * (marking them `sent`), in each agent's order (none for an agent that still has another being delivered). In Node mode
   * the server delivers: nothing goes out through here (no double delivery).
   */
  codexPoll(raw: unknown): CodexBridgeMessage[] {
    return this.codex.poll(raw);
  }

  /**
   * Confirmation from the Codex helper: `sent` → `delivered` (`codex queue` accepted) or `failed` (with the reason). Only
   * valid for the messages it fetched; a late one still fixes the status, as with the plugin. Invalid body: throws.
   */
  codexAck(raw: unknown): void {
    this.codex.ack(raw);
  }

  /** Clock: deadlines, agent that left, demo simulated delivery, expired presence and cleanup of resolved ones. */
  tick(): void {
    const now = this.now();
    expireMessages({ book: this.book, opts: this.opts, deadlines: this.deadlines, now });
    this.sessions.expire(now, this.deadlines.presenceMs);
    this.codex.expireBridge(now);
    this.codex.pump();
  }

  /** Where the slash command of `text` comes from in the agent's session; without its list (or without the command in it), undefined. */
  private commandSource(agentId: string, text: string): SessionCommand['source'] | undefined {
    const name = slashCommandOf(text)?.command;
    return name ? this.commandsOf(agentId).find((command) => command.name === name)?.source : undefined;
  }
}
