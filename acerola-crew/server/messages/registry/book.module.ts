// The messages the registry keeps and how one moves between statuses (queued, sent, delivered, failed).
import type { OutboxMessage } from '../../../shared/types.type';
import type { AckResult } from './parse.util';
import type { Entry, OfficeLike } from './types.type';

/** Owner of the stored messages: counts them and changes their status. */
export class MessageBook {
  readonly messages = new Map<string, Entry>();

  constructor(private readonly office: OfficeLike) {}

  /** Messages of the agent that are not resolved yet. */
  openCount(agentId: string): number {
    let open = 0;
    for (const existing of this.messages.values()) {
      if (existing.msg.agentId === agentId && existing.msg.status !== 'delivered' && existing.msg.status !== 'failed') open++;
    }
    return open;
  }

  /** Agents of Codex messages that are being delivered right now. */
  busyCodexAgents(): Set<string> {
    const busy = new Set<string>();
    for (const entry of this.messages.values()) if (entry.codex && entry.msg.status === 'sent') busy.add(entry.msg.agentId);
    return busy;
  }

  setStatus(entry: Entry, status: OutboxMessage['status'], now: number): void {
    entry.msg.status = status;
    entry.msg.updatedAt = now;
  }

  /** Resolves the message: the text is no longer needed. */
  finish(entry: Entry, status: 'delivered' | 'failed', now: number): void {
    this.setStatus(entry, status, now);
    delete entry.late;
    if (status === 'delivered') {
      delete entry.msg.error;
      // The demo one goes to the fictional agent (Office.deliverDemoMessage).
      if (!entry.demo)
        this.office.addActivity(entry.msg.agentId, { id: `${entry.msg.agentId}#msg:${entry.msg.id}`, at: now, ...entry.activity }, false);
    }
    entry.text = '';
  }

  fail(entry: Entry, now: number, error: string): void {
    entry.msg.error = error;
    this.finish(entry, 'failed', now);
  }

  /** Applies a confirmation: delivered when ok, failed with its error (or `fallbackError`) otherwise. */
  settle(entry: Entry, result: AckResult, context: { fallbackError: string; now: number }): void {
    const { fallbackError, now } = context;
    if (result.ok) this.finish(entry, 'delivered', now);
    else this.fail(entry, now, result.error ?? fallbackError);
  }
}
