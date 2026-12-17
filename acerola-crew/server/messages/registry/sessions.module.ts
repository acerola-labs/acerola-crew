// The sessions that ask for the inbox: when each was last seen, its slash commands and which agent it belongs to.
import type { AgentInfo, SessionCommand } from '../../../shared/types.type';
import { present } from './entry.util';
import type { OfficeLike } from './types.type';

/** Presence and slash commands of the plugin sessions of the main Claude Code agents. */
export class SessionDirectory {
  /** Last time each main agent's session asked for the inbox. */
  private seen = new Map<string, number>();
  /** Slash commands each main agent's session sent (disappear with its presence). */
  private commands = new Map<string, { session: string; list: SessionCommand[] }>();

  constructor(private readonly office: OfficeLike) {}

  /** Agents whose session asked for the inbox and has not expired yet. */
  seenIds(): string[] {
    return [...this.seen.keys()];
  }

  seenAt(agentId: string): number | undefined {
    return this.seen.get(agentId);
  }

  markSeen(agentId: string, now: number): void {
    this.seen.set(agentId, now);
  }

  /** Stores the slash command list a session sent. */
  setCommands(agentId: string, session: string, list: SessionCommand[]): void {
    this.commands.set(agentId, { session, list });
  }

  /** Whether the agent's stored command list is from this session. */
  hasCommandsOf(agentId: string, session: string): boolean {
    return this.commands.get(agentId)?.session === session;
  }

  /** Slash commands of the agent's session, in the order Claude Code lists them; without a list (or from another conversation): []. */
  commandsOf(agentId: string): SessionCommand[] {
    const agent = this.office.get(agentId);
    const known = this.commands.get(agentId);
    return known && present(agent) && agent.sessionId === known.session ? known.list.map((command) => ({ ...command })) : [];
  }

  /** The main Claude Code agent of this session (the plugin is Claude Code's: Codex and OpenCode do not receive through here). */
  agentOf(session: string, account: string | undefined): AgentInfo | undefined {
    return this.office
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

  /** Forgets the sessions whose presence expired (or whose agent left): the snapshot goes back to saying messages cannot be sent. */
  expire(now: number, presenceMs: number): void {
    for (const [agentId, seenAt] of this.seen) {
      if (now - seenAt < presenceMs && present(this.office.get(agentId))) continue;
      this.seen.delete(agentId);
      this.commands.delete(agentId);
      this.office.markDirty();
    }
  }
}
