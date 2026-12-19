// Summary for the Claude Code mod (GET /api/mod/summary): how many agents there are and who is waiting for you.
import type { AgentInfo, ModSummary, OfficeSnapshot } from '../../../shared/types.type';
import { tr } from '../../../shared/i18n.module';

/** Nested subagents deeper than this do not exist in practice; the limit only prevents a loop on a broken parentId. */
const MAX_PARENT_HOPS = 16;

/** Whether the agent, or some ancestor of it, belongs to the session that asks (the mod does not count its own agents). */
function belongsToSession(agent: AgentInfo, byId: Map<string, AgentInfo>, own: { account?: string; session?: string }): boolean {
  if (!own.session || (own.account && agent.account !== own.account)) return false;
  let cur: AgentInfo | undefined = agent;
  for (let hops = 0; cur && hops <= MAX_PARENT_HOPS; hops++) {
    if (cur.sessionId === own.session) return true;
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return false;
}

/**
 * Summary for the Claude Code mod (GET /api/mod/summary, see ModSummary). `isReal` tells which agents are real: the demo
 * ones live only in the snapshot (not in the Office), so `office.has(id)` separates them without relying on the "demo:"
 * prefix. The session's own agents leave the count when `session` comes (and, if it comes, `account` must match too): the
 * main one has the session's current sessionId (it changes on /clear) and the subagents keep the one of the session that
 * spawned them; to be safe, a subagent also leaves when some ancestor (parentId) belongs to it.
 */
export function modSummary(
  snap: OfficeSnapshot,
  isReal: (id: string) => boolean,
  version: string,
  own: { account?: string; session?: string } = {},
): ModSummary {
  const byId = new Map(snap.agents.map((agent) => [agent.id, agent]));
  const rooms = new Map(snap.rooms.map((room) => [room.id, room.name]));
  const present = snap.agents.filter(
    (agent) => isReal(agent.id) && agent.status !== 'offline' && agent.status !== 'done' && !belongsToSession(agent, byId, own),
  );
  const waiting = present
    .filter((agent) => agent.status === 'waiting')
    .sort((first, second) => first.statusSince - second.statusSince || first.id.localeCompare(second.id))
    .map((agent) => ({
      id: agent.id,
      name: agent.name,
      room: rooms.get(agent.roomId) ?? agent.roomId,
      account: agent.account,
      waitingFor: agent.waitingFor ?? tr('responder no terminal'),
      since: agent.statusSince,
      answerable: !!agent.permission,
    }));
  return { version, agents: present.length, working: present.filter((agent) => agent.status === 'working').length, waiting };
}
