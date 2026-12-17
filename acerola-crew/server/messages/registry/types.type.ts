// Types of the message registry: its options, results and the entry it keeps for each message.
import type { describeMessage } from '../../../shared/messages.module';
import type { Activity, AgentInfo, OutboxMessage } from '../../../shared/types.type';
import type { Attachment, AttachmentStore } from '../../spawn/attachments.module';
import type { CodexQueueRunner } from '../codex.module';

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

/** The deadlines of the registry, in ms (the defaults come from limits.config). */
export interface Deadlines {
  presenceMs: number;
  queuedTimeoutMs: number;
  sentTimeoutMs: number;
  keepMs: number;
  demoDeliveryMs: number;
}

/** A message the registry keeps, with its delivery bookkeeping. */
export interface Entry {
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
