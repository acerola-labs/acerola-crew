// Deadlines of the stored messages: cleanup of resolved ones, agents that left, demo delivery and timeouts.
import type { MessageBook } from './book.module';
import { isFinal, present } from './entry.util';
import {
  DEMO_DELIVERY_MS,
  ERR_CODEX_NOT_CONFIRMED,
  ERR_CODEX_NOT_FETCHED,
  ERR_CODEX_SLOW,
  ERR_GONE,
  ERR_NOT_CONFIRMED,
  ERR_NOT_FETCHED,
  ERR_SESSION_CHANGED,
  KEEP_MS,
  PRESENCE_MS,
  QUEUED_TIMEOUT_MS,
  SENT_TIMEOUT_MS,
} from './limits.config';
import type { Deadlines, Entry, MessageRegistryOptions } from './types.type';

/** What the deadline checks need: the messages, the options, the deadlines and the current time. */
export interface DeadlineContext {
  book: MessageBook;
  opts: MessageRegistryOptions;
  deadlines: Deadlines;
  now: number;
}

/** The deadlines the options asked for, or the defaults. */
export function resolveDeadlines(opts: MessageRegistryOptions): Deadlines {
  return {
    presenceMs: opts.presenceMs ?? PRESENCE_MS,
    queuedTimeoutMs: opts.queuedTimeoutMs ?? QUEUED_TIMEOUT_MS,
    sentTimeoutMs: opts.sentTimeoutMs ?? SENT_TIMEOUT_MS,
    keepMs: opts.keepMs ?? KEEP_MS,
    demoDeliveryMs: opts.demoDeliveryMs ?? DEMO_DELIVERY_MS,
  };
}

function expireDemo(context: DeadlineContext, entry: Entry): void {
  const { book, opts, deadlines, now } = context;
  if (!present(opts.demoAgent?.(entry.msg.agentId))) return book.fail(entry, now, ERR_GONE);
  if (now - entry.msg.createdAt < deadlines.demoDeliveryMs) return;
  if (opts.demoDeliver?.(entry.msg.agentId, entry.text)) book.finish(entry, 'delivered', now);
  else book.fail(entry, now, ERR_GONE);
}

function queuedTimeoutReason(entry: Entry, opts: MessageRegistryOptions): string {
  if (!entry.codex) return ERR_NOT_FETCHED;
  return opts.codex?.run ? ERR_CODEX_SLOW : ERR_CODEX_NOT_FETCHED;
}

function expireQueued(context: DeadlineContext, entry: Entry, sessionId: string): void {
  const { book, opts, deadlines, now } = context;
  if (sessionId !== entry.target) return book.fail(entry, now, ERR_SESSION_CHANGED);
  if (now - entry.msg.createdAt >= deadlines.queuedTimeoutMs) book.fail(entry, now, queuedTimeoutReason(entry, opts));
}

function expireSent(context: DeadlineContext, entry: Entry): void {
  const { book, deadlines, now } = context;
  if (now - (entry.sentAt ?? now) < deadlines.sentTimeoutMs) return;
  book.fail(entry, now, entry.codex ? ERR_CODEX_NOT_CONFIRMED : ERR_NOT_CONFIRMED);
  entry.late = true;
}

function expireLive(context: DeadlineContext, entry: Entry): void {
  const agent = context.opts.office.get(entry.msg.agentId);
  if (!present(agent)) return context.book.fail(entry, context.now, ERR_GONE);
  if (entry.msg.status === 'queued') return expireQueued(context, entry, agent.sessionId);
  if (entry.msg.status === 'sent') expireSent(context, entry);
}

/** Applies every deadline to the stored messages: drops old resolved ones and fails the ones that ran out of time. */
export function expireMessages(context: DeadlineContext): void {
  const { book, deadlines, now } = context;
  for (const [id, entry] of book.messages) {
    if (isFinal(entry)) {
      if (now - entry.msg.updatedAt >= deadlines.keepMs) book.messages.delete(id);
    } else if (entry.demo) expireDemo(context, entry);
    else expireLive(context, entry);
  }
}
