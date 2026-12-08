// Dismissing a character: the session stays open in Claude Code, but the agent leaves the office and the panels of this
// page until it does something new. This is only what YOU see: the server keeps counting the session, and what goes up to
// Crew World does not change (see shared/world/README.md).
// The dismissal is kept in prefs.dismissedAgents (localStorage) with the time of the click and expires by itself when the
// session records anything new (AgentInfo.lastEventAt gets past the dismissal time) or when it leaves the office.
import type { AgentInfo } from '../../../shared/types.type';

/** One dismissed main agent and when the user dismissed it. */
export interface Dismissal {
  /** AgentInfo.id of the dismissed main agent. */
  id: string;
  /** Epoch ms (server clock) of the click. */
  at: number;
}

/** Number of levels of subagents followed when expanding a dismissal (a sub of a sub of a sub of a main). */
const MAX_SUBAGENT_DEPTH = 4;

/**
 * The dismissals that still hold. A dismissal drops when its agent is no longer in the snapshot (session ended: nothing to
 * hide) or when it recorded something after the click: you went back to work on that session, so the character comes back to
 * the office by itself.
 */
export function activeDismissals(list: readonly Dismissal[], agents: readonly AgentInfo[]): Dismissal[] {
  if (!list.length) return [];
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  return list.filter((dismissal) => {
    const agent = byId.get(dismissal.id);
    return !!agent && agent.status !== 'offline' && agent.lastEventAt <= dismissal.at;
  });
}

/** Adds to `hidden` the agents whose parent is already in it; true when anything was added. */
function addChildrenOfHidden(hidden: Set<string>, agents: readonly AgentInfo[]): boolean {
  let grew = false;
  for (const agent of agents) {
    if (agent.parentId && hidden.has(agent.parentId) && !hidden.has(agent.id)) {
      hidden.add(agent.id);
      grew = true;
    }
  }
  return grew;
}

/** The dismissed main agent takes its subagents along (and theirs). */
export function expandDismissed(list: readonly Dismissal[], agents: readonly AgentInfo[]): Set<string> {
  const hidden = new Set(list.map((dismissal) => dismissal.id));
  if (!hidden.size) return hidden;
  // One pass per level of subagents; a pass that adds nothing means it is done.
  for (let level = 0; level < MAX_SUBAGENT_DEPTH; level++) {
    if (!addChildrenOfHidden(hidden, agents)) break;
  }
  return hidden;
}

/** Whether this agent can be dismissed: a main agent, in the office and not dismissed yet. */
export function canDismiss(agent: AgentInfo | undefined, dismissed: ReadonlySet<string>): boolean {
  return !!agent && agent.kind === 'main' && agent.status !== 'offline' && !dismissed.has(agent.id);
}
