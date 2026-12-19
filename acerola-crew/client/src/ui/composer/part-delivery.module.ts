// Delivery of a composer message (ui/composer.component.ts): uploading the attachments, posting the message, remembering
// the state of each agent last send, and polling the server until the delivery is resolved (or the deadline passes).
import type { OutboxMessage, Provider } from '../../../../shared/types.type';
import type { OfficeStore } from '../../net/store/store.component';
import { isSettled, LOST_ERROR, OFFLINE_ERROR, POLL_LIMIT_MS, pollDelay, timeoutError, type SendState } from './model.module';
import { fileToBase64 } from '../spawn/spawn.component';

/** The part of the store the delivery uses. */
export type DeliveryStore = Pick<OfficeStore, 'uploadMessageAttachment' | 'sendMessage' | 'messageStatus'>;

/** The outcome of posting a message: the message as the server knows it, or the reason it was refused. */
export type PostResult = { message: OutboxMessage } | { error: string };

/**
 * Uploads the attachments, one at a time, then posts the message with their ids. One attachment that fails and
 * nothing is sent. An unreachable server gives the "offline" error.
 */
export async function postMessage(store: DeliveryStore, agentId: string, text: string, files: readonly File[]): Promise<PostResult> {
  try {
    const ids: string[] = [];
    for (const file of files) {
      const uploaded = await store.uploadMessageAttachment(file.name, file.type, await fileToBase64(file));
      if ('error' in uploaded) return { error: `${file.name}: ${uploaded.error}` };
      ids.push(uploaded.id);
    }
    return await store.sendMessage(agentId, text, ids);
  } catch {
    return { error: OFFLINE_ERROR };
  }
}

/** The last send of every agent (what the status line shows) and the polling of the ones still in flight. */
export class SendTracker {
  private readonly states = new Map<string, SendState>();
  /** The tool of each agent that got a message (the delivery and deadline texts change on Codex). */
  private readonly providers = new Map<string, Provider>();

  constructor(
    private readonly store: DeliveryStore,
    /** Called whenever the state of an agent changes. */
    private readonly changed: (agentId: string) => void,
  ) {}

  /** The last send of an agent, if any. */
  state(agentId: string): SendState | undefined {
    return this.states.get(agentId);
  }

  /** The tool the agent had when it got its last message. */
  providerOf(agentId: string): Provider | undefined {
    return this.providers.get(agentId);
  }

  /** Remembers the tool the agent had when it got a message. */
  rememberProvider(agentId: string, provider: Provider): void {
    this.providers.set(agentId, provider);
  }

  /** Records a new state for the agent and tells the owner. */
  set(agentId: string, state: SendState): void {
    this.states.set(agentId, state);
    this.changed(agentId);
  }

  /** Polls the delivery until it is resolved (or the deadline passes). It stops when another send takes the status line. */
  poll(agentId: string, id: string, since: number): void {
    const step = async () => {
      if (this.states.get(agentId)?.id !== id) return;
      const reply = await this.fetchStatus(id);
      const current = this.states.get(agentId);
      if (current?.id !== id) return;
      const now = Date.now();
      if (reply === null) return this.set(agentId, { phase: 'failed', id, error: LOST_ERROR, at: now });
      if (reply && (reply.status !== current.phase || reply.error !== current.error))
        this.set(agentId, { phase: reply.status, id, error: reply.error, at: now });
      if (reply && isSettled(reply.status)) return;
      const elapsed = now - since;
      if (elapsed >= POLL_LIMIT_MS)
        return this.set(agentId, { phase: 'failed', id, error: timeoutError(this.providers.get(agentId)), at: now });
      setTimeout(() => void step(), pollDelay(elapsed));
    };
    setTimeout(() => void step(), pollDelay(0));
  }

  /** The message status: null = the server no longer knows it; undefined = no connection right now (try again). */
  private async fetchStatus(id: string): Promise<OutboxMessage | null | undefined> {
    try {
      return await this.store.messageStatus(id);
    } catch {
      return undefined;
    }
  }
}
