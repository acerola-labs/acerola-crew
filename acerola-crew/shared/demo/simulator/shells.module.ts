// Shell jobs of the demo agents: commands left running in the background (the agent ends the turn waiting for them) and long
// commands in the foreground (the agent stays still waiting for the result). Generators are consumed in a fixed order.
import type { ShellJob } from '../../types.type';
import { describePrompt, describeShellJob, describeTool, SPECIAL } from '../../activity/activity.module';
import { tr } from '../../i18n.module';
import { BACKGROUND_JOBS, FOREGROUND_JOBS, SHELL_FAIL_CHANCE, type DemoJob } from './config.data';
import { advanceTask, byStart, pickWith, pushNotice, randomMs, recordActivity, setShells, setStatus } from './core.util';
import type { SimAgent, SimState } from './simulator.type';

const TWO_SHELLS_CHANCE = 0.25;
/** Gap between consecutive tool_use blocks of the same batch. */
const BATCH_GAP_MS = 1_200;

/** What starting one background shell needs. */
interface BackgroundShell {
  now: number;
  /** When the job started (earlier for the second job of a batch). */
  startedAt: number;
  /** The jobs not used yet in this batch (one is removed from here). */
  specs: DemoJob[];
}

/** Starts one background shell: the job, when it will end and how, and the activity of launching it. */
function startOneBackgroundShell(state: SimState, agent: SimAgent, { now, startedAt, specs }: BackgroundShell): ShellJob {
  const spec = specs.splice(Math.floor(agent.rng() * specs.length), 1)[0];
  const description = describeShellJob('Bash', spec);
  const id = `b${Math.floor(state.rng() * 2 ** 40).toString(36)}`;
  const job: ShellJob = { id, label: description.label, startedAt, background: true, kind: 'shell' };
  if (description.command) job.command = description.command;
  agent.shellEnds.set(id, { at: now + randomMs(state, 40_000, 150_000), outcome: agent.rng() < SHELL_FAIL_CHANCE ? 'failed' : 'ok' });
  recordActivity(state, agent, now, describeTool('Bash', { ...spec, run_in_background: true }));
  return job;
}

/**
 * Leaves 1 (or 2) commands running in the background and ends the turn waiting for them ('shell' status). `warm` = the
 * opening of the office: the shell has been running for a while and there is no notice.
 */
export function startBackgroundShells(state: SimState, agent: SimAgent, now: number, warm: boolean): void {
  const count = agent.rng() < TWO_SHELLS_CHANCE ? 2 : 1;
  const specs = BACKGROUND_JOBS.slice();
  const jobs: ShellJob[] = [];
  if (warm) {
    agent.info.title = pickWith(agent.project.prompts, agent.rng);
    recordActivity(state, agent, now, describePrompt(agent.info.title));
  }
  const base = warm ? now - randomMs(state, 20_000, 150_000) : now;
  for (let i = 0; i < count; i++) {
    // One tool_use after the other: the first is the oldest (it gives the waiting time).
    jobs.push(startOneBackgroundShell(state, agent, { now, startedAt: base - (count - 1 - i) * BATCH_GAP_MS, specs }));
  }
  agent.info.shells = [...(agent.info.shells ?? []), ...jobs].sort(byStart);
  agent.shelledThisTurn = true;
  if (!warm) advanceTask(state, agent, 'completed');
  waitForShells(state, agent, now, !warm);
}

/** End of turn with shell(s) running in the background: the agent stays at the desk waiting. */
export function waitForShells(state: SimState, agent: SimAgent, now: number, notify: boolean): void {
  const jobs = (agent.info.shells ?? []).filter((job) => job.background);
  const [main] = jobs;
  agent.phase = 'shell';
  setStatus(state, agent, 'shell', now);
  recordActivity(state, agent, now, SPECIAL.waitingShell(main?.label, jobs.length, main?.command));
  if (!notify || !main) return;
  const text = tr('⏳ {0} está esperando o shell em {1}: {2}', [agent.info.name, agent.project.name, main.label]);
  pushNotice(state, now, { level: 'info', text, agentId: agent.info.id, roomId: agent.info.roomId });
}

/** A background shell ended: 'ShellDone' activity (the world celebrates or mourns) and notice. */
export function finishShell(state: SimState, agent: SimAgent, id: string, now: number): void {
  const end = agent.shellEnds.get(id);
  agent.shellEnds.delete(id);
  const job = agent.info.shells?.find((candidate) => candidate.id === id);
  setShells(
    state,
    agent,
    (agent.info.shells ?? []).filter((candidate) => candidate.id !== id),
  );
  if (!job || !end) return;
  recordActivity(state, agent, now, SPECIAL.shellDone(job.label, end.outcome, now - job.startedAt, job.command));
  const target = { agentId: agent.info.id, roomId: agent.info.roomId };
  if (end.outcome === 'ok')
    pushNotice(state, now, {
      level: 'success',
      text: tr('✅ {0}: shell terminou em {1} — {2}', [agent.info.name, agent.project.name, job.label]),
      ...target,
    });
  else
    pushNotice(state, now, {
      level: 'warn',
      text: tr('❌ {0}: shell falhou em {1} — {2}', [agent.info.name, agent.project.name, job.label]),
      ...target,
    });
}

/** A long command in the foreground: the agent stays still waiting for the result (the status stays 'working'). */
export function startForeground(state: SimState, agent: SimAgent, now: number): void {
  const spec = pickWith(FOREGROUND_JOBS, agent.rng);
  const description = describeShellJob('Bash', spec);
  const job: ShellJob = {
    id: `toolu_demo_${state.tag}_${++state.seq}`,
    label: description.label,
    startedAt: now,
    background: false,
    kind: 'shell',
  };
  if (description.command) job.command = description.command;
  setShells(state, agent, [...(agent.info.shells ?? []), job]);
  agent.foregroundThisTurn = true;
  agent.foregroundUntil = now + randomMs(state, 15_000, 40_000);
  agent.nextActionAt = agent.foregroundUntil;
  recordActivity(state, agent, now, describeTool('Bash', spec));
}

/** The foreground command returned its result. */
export function endForeground(state: SimState, agent: SimAgent): void {
  agent.foregroundUntil = undefined;
  setShells(
    state,
    agent,
    (agent.info.shells ?? []).filter((job) => job.background),
  );
}
