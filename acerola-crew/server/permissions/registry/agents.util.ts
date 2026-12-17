// Which agent of the office a permission request belongs to (Claude Code by session, Codex by thread).
import { tr } from '../../../shared/i18n.module';
import type { AgentInfo } from '../../../shared/types.type';
import { present } from '../registry-parse.module';
import type { OfficeLike } from './types.type';

/** The agent a request is shown on, and the subagent type when it is shown on the main agent for a subagent. */
export interface AgentTarget {
  id: string;
  subagent?: string;
}

/** What identifies the agent of a request. */
export interface AgentLookup {
  sessionId: string;
  agentId?: string;
  agentType?: string;
  /** Codex account, only to break ties. */
  account?: string;
}

/** The main agent, with the subagent type when the request is from a subagent that Crew does not show. */
function mainTarget(main: AgentInfo, lookup: AgentLookup, isSubagent: boolean): AgentTarget {
  return isSubagent ? { id: main.id, subagent: lookup.agentType ?? tr('subagente') } : { id: main.id };
}

/** Claude Code agent of a request: the subagent's own agent when present, otherwise the session's main agent. */
export function resolveAgent(office: OfficeLike, lookup: AgentLookup): AgentTarget | undefined {
  const { sessionId, agentId } = lookup;
  if (agentId) {
    const subId = `${sessionId}:${agentId}`;
    const sub = office.get(subId);
    if (present(sub) && sub.provider !== 'codex') return { id: subId };
  }
  const main = office
    .list()
    .find((agent) => agent.kind === 'main' && agent.provider !== 'codex' && agent.sessionId === sessionId && agent.status !== 'offline');
  return main ? mainTarget(main, lookup, !!agentId) : undefined;
}

/**
 * Codex agent of a request: the one of the thread `agent_id ?? session_id` (the subagent has its own thread; the main one is
 * the root thread). The account only breaks ties (thread ids are UUIDs). A subagent that Crew does not show: the request goes
 * to the main one, with its type.
 */
export function resolveCodexAgent(office: OfficeLike, lookup: AgentLookup): AgentTarget | undefined {
  const findThread = (thread: string): AgentInfo | undefined => {
    const found = office.list().filter((agent) => agent.provider === 'codex' && agent.sessionId === thread && present(agent));
    return found.find((agent) => agent.account === lookup.account) ?? found[0];
  };
  const sub = lookup.agentId && lookup.agentId !== lookup.sessionId ? lookup.agentId : undefined;
  const own = sub ? findThread(sub) : undefined;
  if (own) return { id: own.id };
  const main = findThread(lookup.sessionId);
  return main ? mainTarget(main, lookup, !!sub) : undefined;
}
