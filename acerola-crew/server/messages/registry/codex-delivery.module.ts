// Delivery of messages to Codex agents: from the server (`codex queue` in Node mode) or through the helper on the host (Docker).
import { truncate } from '../../../shared/activity/activity.module';
import { tr } from '../../../shared/i18n.module';
import { errMsg } from '../../log.module';
import type { CodexQueueResult } from '../codex.module';
import type { MessageBook } from './book.module';
import { awaitsConfirmation, present } from './entry.util';
import { ERROR_MAX, ERR_CODEX_HOME, ERR_CODEX_REFUSED, ERR_GONE, ERR_SESSION_CHANGED, INBOX_BATCH } from './limits.config';
import { ackResults, InvalidRequest, rec } from './parse.util';
import type { CodexBridgeMessage, Entry, MessageRegistryOptions } from './types.type';

/** What the collaborators of {@link CodexDelivery} are. */
export interface CodexDeliveryDeps {
  opts: MessageRegistryOptions;
  book: MessageBook;
  now: () => number;
  presenceMs: number;
}

interface CodexTarget {
  account: string;
  codexHome: string;
  thread: string;
}

/** A queued Codex message that can go out now (its agent has none being delivered). */
function isClaimable(entry: Entry, busy: Set<string>): boolean {
  return !!entry.codex && !entry.preparing && entry.msg.status === 'queued' && !busy.has(entry.msg.agentId);
}

/** Delivers messages to Codex agents and tracks the presence of the host helper. */
export class CodexDelivery {
  /** Last time the Codex helper on the host fetched messages. */
  private bridgeAt?: number;

  constructor(private readonly deps: CodexDeliveryDeps) {}

  /** There is a way to deliver to Codex: the binary in Node mode or the host helper seen recently. */
  available(): boolean {
    const codex = this.deps.opts.codex;
    return !!codex && (!!codex.run || this.bridgeRecent());
  }

  private bridgeRecent(): boolean {
    return this.bridgeAt !== undefined && this.deps.now() - this.bridgeAt < this.deps.presenceMs;
  }

  /** Forgets a helper that was not seen for too long (without the binary in Node mode, Codex agents stop receiving). */
  expireBridge(now: number): void {
    if (this.bridgeAt === undefined || now - this.bridgeAt < this.deps.presenceMs) return;
    this.bridgeAt = undefined;
    if (!this.deps.opts.codex?.run) this.deps.opts.office.markDirty();
  }

  /**
   * Round of the Codex helper on the host: marks its presence and delivers the next messages to Codex agents
   * (marking them `sent`), in each agent's order (none for an agent that still has another being delivered). In Node mode
   * the server delivers: nothing goes out through here (no double delivery).
   */
  poll(raw: unknown): CodexBridgeMessage[] {
    if (!rec(raw)) throw new InvalidRequest(tr('esperado um objeto JSON ({})'));
    const codex = this.deps.opts.codex;
    if (!codex) return [];
    const now = this.deps.now();
    const was = this.available();
    this.bridgeAt = now;
    if (!was) this.deps.opts.office.markDirty();
    if (codex.run) return [];
    return this.claimForBridge(now);
  }

  private claimForBridge(now: number): CodexBridgeMessage[] {
    const { book } = this.deps;
    const busy = book.busyCodexAgents();
    const out: CodexBridgeMessage[] = [];
    for (const entry of book.messages.values()) {
      if (out.length >= INBOX_BATCH) break;
      if (!isClaimable(entry, busy)) continue;
      busy.add(entry.msg.agentId);
      const target = this.targetOf(entry, now);
      if (!target) continue;
      this.markSent(entry, now, 'bridge');
      out.push({ id: entry.msg.id, account: target.account, codexHome: target.codexHome, thread: target.thread, text: entry.text });
    }
    return out;
  }

  /**
   * Confirmation from the Codex helper: `sent` → `delivered` (`codex queue` accepted) or `failed` (with the reason). Only
   * valid for the messages it fetched; a late one still fixes the status, as with the plugin. Invalid body: throws.
   */
  ack(raw: unknown): void {
    const body = rec(raw);
    if (!body || !Array.isArray(body.results)) throw new InvalidRequest('esperado {results: [{id, ok, error?}]}');
    const now = this.deps.now();
    this.bridgeAt = now;
    for (const result of ackResults(body)) {
      const entry = this.deps.book.messages.get(result.id);
      if (!entry || !entry.codex || entry.via !== 'bridge' || !awaitsConfirmation(entry)) continue;
      this.deps.book.settle(entry, result, { fallbackError: ERR_CODEX_REFUSED, now });
    }
  }

  /**
   * Node mode: runs `codex queue` for the next message of each Codex agent (one at a time per agent, in order;
   * the next goes out when the previous finishes).
   */
  pump(): void {
    const { book } = this.deps;
    const run = this.deps.opts.codex?.run;
    if (!run) return;
    const busy = book.busyCodexAgents();
    const now = this.deps.now();
    for (const entry of book.messages.values()) {
      if (!isClaimable(entry, busy)) continue;
      busy.add(entry.msg.agentId);
      const target = this.targetOf(entry, now);
      if (!target) continue;
      this.markSent(entry, now, 'node');
      run({ codexHome: target.codexHome, thread: target.thread, text: entry.text }).then(
        (result) => this.done(entry, result),
        (err: unknown) => this.done(entry, { ok: false, error: errMsg(err) }),
      );
    }
  }

  private markSent(entry: Entry, now: number, via: 'node' | 'bridge'): void {
    this.deps.book.setStatus(entry, 'sent', now);
    entry.sentAt = now;
    entry.via = via;
  }

  /** Thread and account folder of a message to Codex; without them, the message fails (and returns undefined). */
  private targetOf(entry: Entry, now: number): CodexTarget | undefined {
    const { book, opts } = this.deps;
    const agent = opts.office.get(entry.msg.agentId);
    if (!present(agent)) return void book.fail(entry, now, ERR_GONE);
    if (agent.sessionId !== entry.target) return void book.fail(entry, now, ERR_SESSION_CHANGED);
    const codexHome = opts.codex?.homeOf(agent.account);
    if (!codexHome) return void book.fail(entry, now, ERR_CODEX_HOME);
    return { account: agent.account, codexHome, thread: agent.sessionId };
  }

  /** End of a `codex queue` run from here. */
  private done(entry: Entry, result: CodexQueueResult): void {
    const { book } = this.deps;
    if (book.messages.get(entry.msg.id) !== entry || !awaitsConfirmation(entry)) return;
    const now = this.deps.now();
    if (result.ok) book.finish(entry, 'delivered', now);
    else book.fail(entry, now, truncate(result.error, ERROR_MAX) || ERR_CODEX_REFUSED);
    this.pump();
  }
}
