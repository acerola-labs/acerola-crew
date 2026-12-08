// The message box backend: the same five operations either against the real server or against the ?mock=1 simulator.
import type { AgentInfo, OfficeSnapshot, OutboxMessage, SessionCommand } from '../../../shared/types.type';
import { DEMO_COMMANDS, DEMO_FILES } from '../../../shared/demo/composer.data';
import { rankFiles } from '../../../shared/messages.module';
import {
  fetchMessageStatus,
  fetchProjectFiles,
  fetchSessionCommands,
  postAttachment,
  postMessage,
  type AttachmentUpload,
} from './store-api.module';
import type { MockOffice } from './store-mock.module';

/** What the message box asks of the office, wherever the answers come from. */
export interface MessageBackend {
  /**
   * Sends a message to an agent (POST /api/messages): the created message (status `queued`) or the server's error
   * (agent that takes no messages, full queue, access that is not local...). Without a server connection: throws.
   */
  send(agentId: string, text: string, attachments: readonly string[]): Promise<{ message: OutboxMessage } | { error: string }>;
  /**
   * Slash commands of the agent's session (GET /api/messages/commands/:id), for the message box menu. Empty = the session
   * has not sent the list yet (or the agent is not Claude Code). Without a connection: throws.
   */
  commands(agentId: string): Promise<SessionCommand[]>;
  /**
   * Uploads an attachment for the next message (POST /api/messages/attachments): `data` is the file in base64. Returns
   * the id the message carries, or the reason for the refusal. Without a connection: throws.
   */
  upload(upload: AttachmentUpload): Promise<{ id: string } | { error: string }>;
  /** Files of the agent's project matching `query` (GET /api/messages/files/:id), to mention with `@`. Without a connection: throws. */
  files(agentId: string, query: string): Promise<string[]>;
  /** Status of a message (GET /api/messages/:id). null = the server does not know it (404). Without a connection: throws. */
  status(id: string): Promise<OutboxMessage | null>;
}

/** The backend that talks to the real server. */
export const serverMessages: MessageBackend = {
  send: (agentId, text, attachments) => postMessage({ agentId, text, attachments }),
  commands: fetchSessionCommands,
  upload: postAttachment,
  files: fetchProjectFiles,
  status: fetchMessageStatus,
};

/** What the mock backend needs from the store. */
export interface MockMessageHost {
  office: MockOffice;
  agent(id: string): AgentInfo | undefined;
  applySnapshot(snapshot: OfficeSnapshot): void;
}

/**
 * The backend for ?mock=1: delivery is fictitious (the simulator puts the activity on the agent), there is no session
 * (a fictitious command list from shared/demo/composer.ts for Claude Code agents), no project (a fictitious file list) and
 * attachments never leave the page.
 */
export function createMockMessages(host: MockMessageHost): MessageBackend {
  return {
    send: async (agentId, text) => host.office.send(host.agent(agentId), text, (snapshot) => host.applySnapshot(snapshot)),
    commands: async (agentId) => (host.agent(agentId)?.provider === 'codex' ? [] : DEMO_COMMANDS.map((command) => ({ ...command }))),
    upload: async () => ({ id: `mock-anexo-${host.office.nextSequence()}` }),
    files: async (_agentId, query) => rankFiles(DEMO_FILES, query),
    status: async (id) => host.office.status(id),
  };
}
