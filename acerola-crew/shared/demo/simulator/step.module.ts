// The life of one simulated agent: what it does on each tick according to its phase (idle, working, waiting for the user,
// delegating, waiting for a shell). Generators are consumed in a fixed order (simulator.golden.test.ts guards it).
import { describeMessage } from '../../messages.module';
import { describePrompt, describeTool, SPECIAL } from '../../activity/activity.module';
import { tr } from '../../i18n.module';
import { DONE_GRACE_MS, FOREGROUND_CHANCE, OFFLINE_GRACE_MS, REPLY_CHANCE, SHELL_CHANCE } from './config.data';
import { advanceTask, pickWith, pushNotice, randomMs, recordActivity, setStatus } from './core.util';
import { askPermission, leaveReply, resumeFromWaiting } from './permission.module';
import { endForeground, finishShell, startBackgroundShells, startForeground, waitForShells } from './shells.module';
import { spawnSub } from './spawn.module';
import { randomTool } from './tools.util';
import type { Phase, SimAgent, SimState } from './simulator.type';

/** Rolls below this ask for permission (or ask a question). */
const PERMISSION_ROLL_BELOW = 0.1;
/** Rolls below this (and above the permission ones) delegate to subagents. */
const DELEGATE_ROLL_BELOW = 0.2;

/** Codex: queued messages enter when the session goes idle (and it starts a turn soon after). */
function deliverInbox(state: SimState, agent: SimAgent, now: number): void {
  if (!agent.inbox?.length || agent.phase !== 'idle' || now < (agent.inboxAt ?? 0)) return;
  for (const text of agent.inbox.splice(0)) recordActivity(state, agent, now, describeMessage(text));
  agent.phaseUntil = Math.min(agent.phaseUntil, now + 1_500 / state.speed);
  agent.closeAt = Math.max(agent.closeAt, now + 30_000 / state.speed);
}

/** Ends the session when it is due (only when idle, like a user closing the terminal); true when it ended. */
function closeIfDue(state: SimState, agent: SimAgent, now: number): boolean {
  if (now < agent.closeAt || agent.phase !== 'idle') return false;
  agent.phase = 'leaving';
  setStatus(state, agent, 'offline', now);
  delete agent.info.canMessage;
  agent.removeAt = now + OFFLINE_GRACE_MS;
  pushNotice(state, now, {
    level: 'info',
    text: tr('🚪 {0} encerrou a sessão', [agent.info.name]),
    agentId: agent.info.id,
    roomId: agent.info.roomId,
  });
  return true;
}

/** Idle: when the pause ends, a new prompt starts a turn. */
function stepIdle(state: SimState, agent: SimAgent, now: number): void {
  if (now < agent.phaseUntil) return;
  const prompt = pickWith(agent.project.prompts, agent.rng);
  agent.info.title = prompt;
  // New prompt: the previous end-of-turn question was answered.
  delete agent.info.reply;
  agent.phase = 'working';
  agent.shelledThisTurn = false;
  agent.foregroundThisTurn = false;
  agent.actionsLeft = 5 + Math.floor(agent.rng() * 9);
  agent.nextActionAt = now + randomMs(state, 1_200, 2_500);
  setStatus(state, agent, 'working', now);
  recordActivity(state, agent, now, describePrompt(prompt));
  advanceTask(state, agent, 'in_progress');
}

/** Waiting for the user: the "hook" gives up waiting (on Codex, in seconds) and, later, the terminal answer resumes work. */
function stepWaiting(state: SimState, agent: SimAgent, now: number): void {
  if (agent.info.permission && now >= agent.info.permission.expiresAt) {
    delete agent.info.permission;
    state.dirty = true;
  }
  // Answered "in the terminal": the request disappears from the office.
  if (now >= agent.phaseUntil) resumeFromWaiting(state, agent, now);
}

/** Delegating: when no subagent is working anymore, the results are gathered and work resumes. */
function stepDelegating(state: SimState, agent: SimAgent, now: number): void {
  const pending = agent.children.filter((childId) => state.agents.get(childId)?.info.status === 'working');
  if (pending.length > 0) return;
  agent.phase = 'working';
  agent.children = [];
  recordActivity(state, agent, now, { kind: 'think', icon: '📥', text: tr('Juntando os resultados da equipe') });
  agent.nextActionAt = now + randomMs(state, 2_000, 4_000);
}

/** Waiting for shells: when one ends, the notification wakes the agent, which reads the result and works a bit more. */
function stepShell(state: SimState, agent: SimAgent, now: number): void {
  const due = [...agent.shellEnds].filter(([, end]) => end.at <= now).map(([id]) => id);
  if (!due.length) return;
  for (const id of due) finishShell(state, agent, id, now);
  agent.phase = 'working';
  agent.actionsLeft = 1 + Math.floor(agent.rng() * 3);
  agent.nextActionAt = now + randomMs(state, 2_000, 3_500);
  setStatus(state, agent, 'working', now);
}

/** A background shell ending mid-turn: the notification arrives and the agent keeps working. */
function collectFinishedShells(state: SimState, agent: SimAgent, now: number): void {
  for (const [id, end] of [...agent.shellEnds]) {
    if (end.at > now) continue;
    finishShell(state, agent, id, now);
    agent.actionsLeft = Math.max(agent.actionsLeft, 1);
    agent.nextActionAt = now + randomMs(state, 2_000, 3_500);
  }
}

/** The agent ran out of actions: waits for shells still running, leaves new ones, or ends the turn. */
function finishTurn(state: SimState, agent: SimAgent, now: number): void {
  // A background shell is still running (asked for before): go back to waiting for it.
  if (agent.shellEnds.size) return waitForShells(state, agent, now, false);
  if (!agent.shelledThisTurn && agent.rng() < SHELL_CHANCE) return startBackgroundShells(state, agent, now, false);
  agent.phase = 'idle';
  agent.phaseUntil = now + randomMs(state, 20_000, 75_000);
  advanceTask(state, agent, 'completed');
  // Only Claude Code has the end-of-turn box; Codex does not ask that way.
  if (agent.info.provider !== 'codex' && agent.rng() < REPLY_CHANCE) leaveReply(state, agent, now);
  recordActivity(state, agent, now, SPECIAL.turnDone(randomMs(state, 40_000, 240_000) * state.speed));
  setStatus(state, agent, 'idle', now);
  pushNotice(state, now, {
    level: 'success',
    text: tr('✅ {0} concluiu em {1}', [agent.info.name, agent.project.name]),
    agentId: agent.info.id,
    roomId: agent.info.roomId,
  });
}

/** Delegates to 2-4 subagents and waits for them. */
function delegate(state: SimState, agent: SimAgent, now: number): void {
  const count = 2 + Math.floor(agent.rng() * 3);
  recordActivity(
    state,
    agent,
    now,
    describeTool('Agent', { description: tr('{0} frentes em paralelo', [count]), subagent_type: 'general-purpose' }),
  );
  for (let i = 0; i < count; i++) spawnSub(state, agent, now);
  agent.phase = 'delegating';
}

/** One tool use at random. */
function useRandomTool(state: SimState, agent: SimAgent, now: number): void {
  recordActivity(state, agent, now, randomTool(agent));
  agent.nextActionAt = now + randomMs(state, 1_800, 5_500);
}

/** What the roll of an action can lead to, in the order they are checked. */
const ACTION_RULES: ReadonlyArray<{
  applies: (roll: number, agent: SimAgent) => boolean;
  run: (state: SimState, agent: SimAgent, now: number) => void;
}> = [
  { applies: (roll) => roll < PERMISSION_ROLL_BELOW, run: (state, agent, now) => askPermission(state, agent, now) },
  { applies: (roll, agent) => roll < DELEGATE_ROLL_BELOW && agent.children.length === 0, run: delegate },
  {
    applies: (roll, agent) => roll < DELEGATE_ROLL_BELOW + FOREGROUND_CHANCE && !agent.foregroundThisTurn && agent.actionsLeft > 0,
    run: startForeground,
  },
];

/** Working: when the next action is due, a foreground command ends, shells report back, the turn ends or an action happens. */
function stepWorking(state: SimState, agent: SimAgent, now: number): void {
  if (now < agent.nextActionAt) return;
  if (agent.foregroundUntil !== undefined) endForeground(state, agent);
  collectFinishedShells(state, agent, now);
  if (now < agent.nextActionAt) return;
  if (agent.actionsLeft <= 0) return finishTurn(state, agent, now);
  agent.actionsLeft--;
  const roll = agent.rng();
  const rule = ACTION_RULES.find((candidate) => candidate.applies(roll, agent));
  (rule ? rule.run : useRandomTool)(state, agent, now);
}

/** What each phase does on a tick. */
const PHASE_STEPS: Record<Phase, (state: SimState, agent: SimAgent, now: number) => void> = {
  idle: stepIdle,
  waiting: stepWaiting,
  delegating: stepDelegating,
  shell: stepShell,
  working: stepWorking,
  leaving: () => undefined,
};

/** A subagent: works until its time is up, then delivers; meanwhile uses tools at random. */
function stepSub(state: SimState, agent: SimAgent, now: number): void {
  if (agent.info.status !== 'working') return;
  if (now >= agent.phaseUntil) {
    recordActivity(state, agent, now, SPECIAL.turnDone(now - agent.info.startedAt));
    setStatus(state, agent, 'done', now);
    agent.removeAt = now + DONE_GRACE_MS;
    const parent = agent.info.parentId ? state.agents.get(agent.info.parentId) : undefined;
    const text = tr('📦 {0} entregou “{1}” para {2}', [agent.info.name, agent.info.title, parent?.info.name ?? tr('o agente')]);
    pushNotice(state, now, { level: 'success', text, agentId: agent.info.id, roomId: agent.info.roomId });
    return;
  }
  if (now >= agent.nextActionAt) {
    recordActivity(state, agent, now, randomTool(agent));
    agent.nextActionAt = now + randomMs(state, 1_500, 4_500);
  }
}

/** Advances one agent to `now`. */
export function stepAgent(state: SimState, agent: SimAgent, now: number): void {
  if (agent.removeAt !== undefined) return;
  if (agent.info.kind === 'sub') return stepSub(state, agent, now);
  deliverInbox(state, agent, now);
  if (closeIfDue(state, agent, now)) return;
  PHASE_STEPS[agent.phase](state, agent, now);
}
