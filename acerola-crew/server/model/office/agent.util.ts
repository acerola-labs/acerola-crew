// Small pure helpers on agents of the office model.
import type { Activity, AgentInfo, AgentStats, ShellJob } from '../../../shared/types.type';
import { SPECIAL } from '../../../shared/activity/activity.module';

/** A question still without an answer (its bubble already says the agent is waiting for you). */
export function isOpenQuestion(activity: Activity | undefined): boolean {
  return activity?.kind === 'ask' && activity.text !== SPECIAL.answered().text;
}

/** Counters of a new agent: all zero. */
export function zeroStats(): AgentStats {
  return { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 };
}

/** A copy of the agent that shares nothing mutable with the original (so a snapshot cannot be changed by later edits). */
export function cloneAgent(agent: AgentInfo): AgentInfo {
  const copy: AgentInfo = {
    ...agent,
    recent: agent.recent.slice(),
    tasks: agent.tasks.map((task) => ({ ...task })),
    stats: { ...agent.stats },
  };
  if (agent.shells) copy.shells = agent.shells.map((j) => ({ ...j }));
  if (agent.parts) copy.parts = { ...agent.parts };
  return copy;
}

/** Order of the shells: the oldest first, ties broken by id. */
export const byStart = (first: ShellJob, second: ShellJob) => first.startedAt - second.startedAt || first.id.localeCompare(second.id);
