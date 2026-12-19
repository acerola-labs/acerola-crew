// Protocol types of messages sent through the office to an agent and of the slash commands of a session. Pure code: no Node
// or DOM APIs.

/**
 * State of a message sent by the page to an agent (GET /api/messages/:id):
 * queued = waiting for the session to fetch it; sent = the session fetched it and is delivering; delivered = entered the
 * session (or its queue, if the agent was busy); failed = did not enter (`error` says why).
 */
export type OutboxStatus = 'queued' | 'sent' | 'delivered' | 'failed';

/** A message in the outbox of the office. */
export interface OutboxMessage {
  id: string;
  /** AgentInfo.id of the recipient (always a main agent). */
  agentId: string;
  status: OutboxStatus;
  error?: string;
  createdAt: number;
  /** Last status change. */
  updatedAt: number;
}

/** Message delivered to the crew-mensagens plugin (POST /api/mod/inbox). */
export interface InboxMessage {
  id: string;
  /** The text as it was typed: the plugin sends it to the session as if you had typed it. */
  text: string;
}

/**
 * A slash command a Claude Code session has (the crew-mensagens plugin sends the list along with the inbox query; the page
 * fetches it at GET /api/messages/commands/:agentId for the message box menu).
 */
export interface SessionCommand {
  /** The name, without the slash. */
  name: string;
  /** One line, masked and cut; empty when the command has no description. */
  description: string;
  /** Where it comes from: Claude Code, a plugin, a user or project file, or an MCP server. */
  source: 'builtin' | 'plugin' | 'user' | 'mcp';
}
