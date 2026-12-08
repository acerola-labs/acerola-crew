// Presentation of an agent's status and role: the label of each status, the fallback activity line, who is still present
// and the two orders the lists use (arrival and urgency). Pure functions (no DOM), tested in ui/model.module.test.ts.
import type { AgentInfo, AgentStatus } from '../../../shared/types.type';
import { tr } from '../../../shared/i18n.module';

/** Label of each status. */
export const STATUS_LABEL: Record<AgentStatus, string> = {
  working: tr('Trabalhando'),
  waiting: tr('Precisa de você'),
  shell: tr('Esperando o shell'),
  idle: tr('Ocioso'),
  done: tr('Concluído'),
  offline: tr('Saindo'),
};

/** Urgency order (lower = more urgent), used to highlight who needs attention. */
const STATUS_URGENCY: Record<AgentStatus, number> = { waiting: 0, shell: 1, working: 2, idle: 3, done: 4, offline: 5 };

/** The label of a status. */
export function statusLabel(status: AgentStatus): string {
  return STATUS_LABEL[status];
}

type ActivityFallback = (agent: Pick<AgentInfo, 'waitingFor'>) => string;

/** Activity line of an agent that has none yet, per status. */
const ACTIVITY_FALLBACK: Record<AgentStatus, ActivityFallback> = {
  working: () => tr('Trabalhando…'),
  waiting: (agent) => (agent.waitingFor ? tr('Precisa de você: {0}', [agent.waitingFor]) : tr('Precisa de você')),
  shell: () => tr('Esperando o shell terminar'),
  done: () => tr('Concluiu a tarefa'),
  offline: () => tr('Saindo do escritório'),
  idle: () => tr('Aguardando instruções'),
};

/** Text of the activity line when the agent has none yet (e.g. a session just opened, without a request). */
export function activityFallback(agent: Pick<AgentInfo, 'status' | 'waitingFor'>): string {
  return ACTIVITY_FALLBACK[agent.status](agent);
}

/** Role badge: "Agente principal" or the subagent type ("Explore", "Plan"...). */
export function roleLabel(agent: Pick<AgentInfo, 'kind' | 'role'>): string {
  if (agent.kind === 'main') return agent.role || tr('Agente principal');
  return agent.role || tr('Subagente');
}

/** Is the agent still "present" (not leaving)? */
export function isPresent(agent: Pick<AgentInfo, 'status'>): boolean {
  return agent.status !== 'offline';
}

/** Order by arrival: who started first, then by id. */
export function byArrival(first: AgentInfo, second: AgentInfo): number {
  return first.startedAt - second.startedAt || first.id.localeCompare(second.id);
}

/** Sorts by urgency, then by arrival (for the subagent lists in the drawer). */
export function sortByUrgency(agents: readonly AgentInfo[]): AgentInfo[] {
  return agents.slice().sort((first, second) => STATUS_URGENCY[first.status] - STATUS_URGENCY[second.status] || byArrival(first, second));
}

/** Agents waiting for the user, from who has waited longest to the most recent. */
export function waitingAgents(agents: readonly AgentInfo[]): AgentInfo[] {
  return agents.filter((agent) => agent.status === 'waiting').sort((first, second) => first.statusSince - second.statusSince);
}
