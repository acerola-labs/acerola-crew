// Agents waiting for a shell: who counts as waiting, for which commands and since when. Pure functions (no DOM), tested in
// ui/model.module.test.ts.
import type { AgentInfo, AgentStatus, OfficeSnapshot, ShellJob } from '../../../shared/types.type';
import { byArrival, isPresent } from './agent-status.module';

/** A foreground command only counts as "waiting for the shell" after this time (the same threshold as the world). */
export const FOREGROUND_WAIT_MS = 10_000;
/** In the drawer, foreground commands only show after this time (quick commands do not make the list flicker). */
export const FOREGROUND_SHOW_MS = 2_000;

/** What an agent is waiting for. */
export interface ShellWait {
  /** Commands the agent is waiting for, from the oldest to the most recent. */
  jobs: ShellJob[];
  /** Command that drives the time and the phase of the wait (the oldest shell); missing if the server does not know the commands yet. */
  main?: ShellJob;
  /** Since when it waits (epoch ms). */
  since: number;
  /** true = stopped on a long foreground command (status 'working'); false = ended the turn (status 'shell'). */
  foreground: boolean;
}

type WaitingAgent = Pick<AgentInfo, 'status' | 'shells' | 'statusSince'>;

/** Order of the commands: oldest first, then by id. */
const byStart = (first: ShellJob, second: ShellJob) => first.startedAt - second.startedAt || first.id.localeCompare(second.id);

/** The commands an agent in a given status is waiting for (statuses missing here never wait on a shell). */
const WAITED_JOBS: Partial<Record<AgentStatus, (shells: readonly ShellJob[], now: number) => ShellJob[]>> = {
  shell: (shells) => shells.slice().sort(byStart),
  working: (shells, now) => shells.filter((job) => !job.background && now - job.startedAt >= FOREGROUND_WAIT_MS).sort(byStart),
};

/**
 * Is the agent waiting for some shell to finish? It holds for the 'shell' status (ended the turn with background shells)
 * and for 'working' stopped on a foreground command for more than FOREGROUND_WAIT_MS. Returns null otherwise.
 * The time is the oldest shell's (Bash); monitors only count when there is no shell.
 */
export function shellWait(agent: WaitingAgent, now: number): ShellWait | null {
  const waitedJobs = WAITED_JOBS[agent.status];
  if (!waitedJobs) return null;
  const jobs = waitedJobs(agent.shells ?? [], now);
  if (agent.status === 'working' && jobs.length === 0) return null;
  const main = jobs.find((job) => job.kind === 'shell') ?? jobs[0];
  return { jobs, main, since: Math.min(main?.startedAt ?? agent.statusSince, now), foreground: agent.status === 'working' };
}

/** The children of `parent` that were not visited yet; marks them as visited. */
function takeUnseenChildren(parent: string, agents: readonly AgentInfo[], seen: Set<string>): AgentInfo[] {
  const taken: AgentInfo[] = [];
  for (const agent of agents) {
    if (agent.parentId !== parent || seen.has(agent.id)) continue;
    seen.add(agent.id);
    taken.push(agent);
  }
  return taken;
}

/** Background shells fired by the subagents (and their subagents) of an agent. */
function descendantShells(id: string, agents: readonly AgentInfo[]): ShellJob[] {
  const found: ShellJob[] = [];
  const seen = new Set([id]);
  const queue = [id];
  while (queue.length) {
    for (const child of takeUnseenChildren(queue.shift()!, agents, seen)) {
      queue.push(child.id);
      found.push(...(child.shells ?? []).filter((job) => job.background));
    }
  }
  return found;
}

/**
 * Like `shellWait`, looking at the whole office: an agent in 'shell' with no known shells of its own may be waiting for a
 * command that one of its subagents left running in the background (the server does the same in the bubble).
 */
export function shellWaitIn(agent: AgentInfo, agents: readonly AgentInfo[], now: number): ShellWait | null {
  if (agent.status === 'shell' && !agent.shells?.length) {
    const inherited = descendantShells(agent.id, agents);
    if (inherited.length) return shellWait({ status: agent.status, statusSince: agent.statusSince, shells: inherited }, now);
  }
  return shellWait(agent, now);
}

/** Status shown in the interface: whoever is stopped waiting for a long command appears as "Esperando o shell". */
export function displayStatus(agent: WaitingAgent, now: number): AgentStatus {
  return shellWait(agent, now) ? 'shell' : agent.status;
}

/** Commands listed in the drawer ("Shells rodando"): all, except the freshly started foreground ones. */
export function visibleShells(agent: Pick<AgentInfo, 'shells'>, now: number): ShellJob[] {
  return (agent.shells ?? [])
    .filter((job) => job.background || job.kind === 'monitor' || now - job.startedAt >= FOREGROUND_SHOW_MS)
    .sort(byStart);
}

/** Agents waiting for shells, from who has waited longest to the most recent (the "shells" button). */
export function shellWaitingAgents(agents: readonly AgentInfo[], now: number): AgentInfo[] {
  return agents
    .filter((agent) => isPresent(agent))
    .map((agent) => ({ agent, wait: shellWaitIn(agent, agents, now) }))
    .filter((entry): entry is { agent: AgentInfo; wait: ShellWait } => !!entry.wait)
    .sort((first, second) => first.wait.since - second.wait.since || byArrival(first.agent, second.agent))
    .map((entry) => entry.agent);
}

/** Is any shell running? (The interface then updates the stopwatch every second.) */
export function hasRunningShells(snap: Pick<OfficeSnapshot, 'agents'> | null): boolean {
  return !!snap?.agents.some((agent) => isPresent(agent) && (agent.status === 'shell' || (agent.shells?.length ?? 0) > 0));
}
