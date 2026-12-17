// Shell scenarios of the world debug API: shells running, ageing the wait and finishing with success/failure.
import type { Activity, AgentInfo, AgentStatus, ShellJob } from '../../../../shared/types.type';
import { SPECIAL, type ShellOutcome } from '../../../../shared/activity/activity.module';
import { now, reapply } from './context.util';
import type { DebugContext, FinishShellOptions, ShellJobInput, SpawnShellOptions, WorldDebug } from './debug.type';
import { oldestShell } from '../sim/shell.module';

const MS_PER_MINUTE = 60_000;
const MS_PER_SECOND = 1000;
const DEFAULT_SHELL_LABEL = 'Rodar a suíte de testes';
/** How many recent activities an agent keeps. */
const RECENT_LIMIT = 30;
/** Each extra shell of a spawned session started this many minutes after the previous one. */
const SPAWN_SHELL_STAGGER_MIN = 0.5;
/** Statuses that a shell change never overrides. */
const FIXED_STATUSES: readonly AgentStatus[] = ['waiting', 'offline', 'done'];
/** Agent fields a patch on a real agent may carry. */
const PATCHABLE_FIELDS = ['status', 'statusSince', 'shells', 'activity'] as const;

/** Turns debug inputs into shell jobs (ids and start times filled in). */
export function makeJobs(ctx: DebugContext, jobs: readonly ShellJobInput[]): ShellJob[] {
  return jobs.map((job) => ({
    id: job.id ?? `bdbg${(++ctx.seq).toString(36)}`,
    label: job.label ?? DEFAULT_SHELL_LABEL,
    command: job.command ?? 'npm test',
    startedAt: job.startedAt ?? now() - (job.ageMinutes ?? 0) * MS_PER_MINUTE - (job.ageSeconds ?? 0) * MS_PER_SECOND,
    background: job.background ?? true,
    kind: job.kind ?? 'shell',
  }));
}

/** Status consistent with the shells: background -> 'shell'; only foreground -> 'working'. */
function statusFor(current: AgentStatus, shells: readonly ShellJob[]): AgentStatus {
  if (FIXED_STATUSES.includes(current)) return current;
  if (shells.some((job) => job.background)) return 'shell';
  if (shells.length) return 'working';
  return current === 'shell' ? 'idle' : current;
}

/** Edits a simulated session's agent in place (as a fresh copy). Returns whether it was found. */
function editInjected(ctx: DebugContext, id: string, edit: (agent: AgentInfo) => void): boolean {
  const index = ctx.sim.injected.agents.findIndex((agent) => agent.id === id);
  if (index < 0) return false;
  const copy: AgentInfo = { ...ctx.sim.injected.agents[index] };
  edit(copy);
  ctx.sim.injected.agents[index] = copy;
  return true;
}

/** Edits a real agent through an overlay patch (kept until reset()). Returns whether it was found. */
function editReal(ctx: DebugContext, id: string, edit: (agent: AgentInfo) => void): boolean {
  const character = ctx.sim.chars.get(id);
  if (!character) return false;
  const copy: AgentInfo = { ...character.info };
  edit(copy);
  const patch: Partial<AgentInfo> = { ...ctx.sim.agentPatches.get(id) };
  for (const field of PATCHABLE_FIELDS) if (copy[field] !== character.info[field]) Object.assign(patch, { [field]: copy[field] });
  ctx.sim.agentPatches.set(id, patch);
  return true;
}

/**
 * Edits an agent the way a new snapshot would (altered copy): simulated sessions directly;
 * real agents by overlay (sim.agentPatches) until reset().
 */
function editAgent(ctx: DebugContext, id: string, edit: (agent: AgentInfo) => void): boolean {
  return editInjected(ctx, id, edit) || editReal(ctx, id, edit);
}

/** Gives an agent these shells and the status that goes with them. */
function applyShells(agent: AgentInfo, shells: ShellJob[]): void {
  const status = statusFor(agent.status, shells);
  if (status !== agent.status) agent.statusSince = now();
  agent.status = status;
  agent.shells = shells;
  // like the server: the 'shell' status counts from the start of the wait
  const oldest = oldestShell(shells, false);
  if (status === 'shell' && oldest) agent.statusSince = Math.min(agent.statusSince, oldest.startedAt);
}

/** Makes a freshly spawned session start out waiting on shells, as the spawn options ask. */
export function applySpawnShells(ctx: DebugContext, main: AgentInfo, spec: SpawnShellOptions): void {
  const total = Math.max(1, Math.floor(spec.count ?? 1));
  const inputs: ShellJobInput[] = [];
  for (let i = 0; i < total; i++) {
    inputs.push({
      label: i === 0 ? spec.label : `${spec.label ?? DEFAULT_SHELL_LABEL} (${i + 1})`,
      command: spec.command,
      // the others started after the first
      ageMinutes: Math.max(0, (spec.ageMinutes ?? 0) - i * SPAWN_SHELL_STAGGER_MIN),
      background: spec.background ?? true,
      kind: spec.kind,
    });
  }
  applyShells(main, makeJobs(ctx, inputs));
  main.activity = { id: `dbg-act-${++ctx.seq}`, kind: 'run', icon: '💻', text: 'Rodando em segundo plano', tool: 'Bash', at: now() };
}

/** The ShellDone activity the server would record when these shells end. */
function shellDoneActivity(
  ctx: DebugContext,
  ended: readonly ShellJob[],
  result: 'completed' | 'failed' | 'killed',
  endedAt: number,
): Activity {
  const duration = ended[0] ? endedAt - ended[0].startedAt : undefined;
  // same texts as the server ("Shell terminou: <label> (<duration>)", "Shell falhou: ...")
  const outcomes: Record<typeof result, ShellOutcome> = { completed: 'ok', killed: 'killed', failed: 'failed' };
  const detail = ended.map((job) => job.command ?? job.label).join(' | ') || undefined;
  const activity: Activity = {
    id: `dbg-act-${++ctx.seq}`,
    at: endedAt,
    ...SPECIAL.shellDone(ended[0]?.label, outcomes[result], duration, detail),
  };
  if (result === 'completed' && duration !== undefined) activity.durationMs = duration;
  return activity;
}

/** Status after some shells ended: still-running background -> 'shell', foreground -> 'working', none -> `then`. */
function statusAfterFinish(remaining: readonly ShellJob[], then: AgentStatus | undefined): AgentStatus {
  if (remaining.some((job) => job.background)) return 'shell';
  if (remaining.length) return 'working';
  return then ?? 'working';
}

/** Ends the oldest shell (or all) of an agent and records the ShellDone activity. */
function finishAgentShells(ctx: DebugContext, agent: AgentInfo, result: 'completed' | 'failed' | 'killed', opts: FinishShellOptions): void {
  const shells = [...(agent.shells ?? [])].sort((first, second) => first.startedAt - second.startedAt);
  const ended = opts.all ? shells : shells.slice(0, 1);
  const remaining = opts.all ? [] : shells.slice(1);
  const endedAt = now();
  const activity = shellDoneActivity(ctx, ended, result, endedAt);
  agent.activity = activity;
  agent.recent = [...(agent.recent ?? []), activity].slice(-RECENT_LIMIT);
  agent.shells = remaining;
  const next = statusAfterFinish(remaining, opts.then);
  if (next !== agent.status) {
    agent.status = next;
    agent.statusSince = endedAt;
  }
}

/** Ages the shells of one agent by `durationMs` (and the wait itself, when the agent is in 'shell'). */
function ageAgentShells(agent: AgentInfo, durationMs: number): void {
  if (!agent.shells?.length) return;
  agent.shells = agent.shells.map((job) => ({ ...job, startedAt: job.startedAt - durationMs }));
  if (agent.status === 'shell') agent.statusSince -= durationMs;
}

/** The shell-related methods of the debug API. */
export function createShellDebug(ctx: DebugContext): Pick<WorldDebug, 'setShells' | 'ageShells' | 'finishShell'> {
  return {
    setShells: (id, jobs) => {
      if (editAgent(ctx, id, (agent) => applyShells(agent, makeJobs(ctx, jobs)))) reapply(ctx);
    },

    ageShells: (minutes, agentId) => {
      const durationMs = minutes * MS_PER_MINUTE;
      if (!Number.isFinite(durationMs) || !durationMs) return;
      const ids = agentId ? [agentId] : [...ctx.sim.injected.agents.map((agent) => agent.id), ...ctx.sim.agentPatches.keys()];
      for (const id of ids) editAgent(ctx, id, (agent) => ageAgentShells(agent, durationMs));
      reapply(ctx);
    },

    finishShell: (id, result = 'completed', opts = {}) => {
      if (editAgent(ctx, id, (agent) => finishAgentShells(ctx, agent, result, opts))) reapply(ctx);
    },
  };
}
