// Shared building blocks of the demo simulator: seeded draws, statuses, notices, shell lists, tasks and the recording of an
// agent activity (with its fake statistics). Every function consumes the generators in a fixed order: the order decides the
// output, and simulator.golden.test.ts guards it.
import type { Activity, AgentInfo, Notice, ShellJob } from '../../types.type';
import { SHELL_DONE_TOOL, SHELL_WAIT_TOOL, type ActivityDescription } from '../../activity/activity.module';
import { GITHUB_TOOL } from '../../github.module';
import { MESSAGE_TOOL } from '../../messages.module';
import { CODEX_STALE_MS, HOUR, MINUTE } from './config.data';
import type { SimAgent, SimState } from './simulator.type';

/** An activity description, optionally with the tool marker and the error flag. */
export type AgentActivity = ActivityDescription & { tool?: string; error?: boolean };

/** A random span between `min` and `max` ms, scaled by the simulation speed. */
export function randomMs(state: SimState, min: number, max: number): number {
  return (min + state.rng() * (max - min)) / state.speed;
}

/** One item of the list, drawn with the given generator. */
export function pickWith<T>(items: readonly T[], rng: () => number): T {
  return items[Math.floor(rng() * items.length)];
}

/** The names already taken by the agents of the office. */
export function usedNames(state: SimState): Set<string> {
  return new Set([...state.agents.values()].map((agent) => agent.info.name));
}

/** Changes the status of an agent (and marks the simulation dirty) when it is different. */
export function setStatus(state: SimState, agent: SimAgent, status: AgentInfo['status'], now: number): void {
  if (agent.info.status === status) return;
  agent.info.status = status;
  agent.info.statusSince = now;
  state.dirty = true;
}

/** A notice to be delivered with the next tick. */
export interface NoticeInput {
  level: Notice['level'];
  text: string;
  agentId?: string;
  roomId?: string;
}

/** Queues a notice for the next tick. */
export function pushNotice(state: SimState, now: number, input: NoticeInput): void {
  const notice: Notice = { id: `${state.prefix}${state.tag}-n${++state.seq}`, level: input.level, text: input.text, at: now };
  if (input.agentId) notice.agentId = input.agentId;
  if (input.roomId) notice.roomId = input.roomId;
  state.pendingNotices.push(notice);
}

/** Orders shell jobs by start time, then by id. */
export const byStart = (first: ShellJob, second: ShellJob): number =>
  first.startedAt - second.startedAt || first.id.localeCompare(second.id);

/** Replaces the shell jobs of an agent (none = the field is removed). */
export function setShells(state: SimState, agent: SimAgent, jobs: ShellJob[]): void {
  if (jobs.length) agent.info.shells = jobs.sort(byStart);
  else delete agent.info.shells;
  state.dirty = true;
}

/** Moves the task list along: the next pending one starts, or the current one is completed. */
export function advanceTask(state: SimState, agent: SimAgent, status: 'in_progress' | 'completed'): void {
  const { tasks } = agent.info;
  if (!tasks.length) return;
  if (status === 'in_progress') {
    const next = tasks.find((task) => task.status === 'pending');
    if (next && !tasks.some((task) => task.status === 'in_progress')) next.status = 'in_progress';
  } else {
    const current = tasks.find((task) => task.status === 'in_progress');
    if (current) current.status = 'completed';
  }
  state.dirty = true;
}

/** Codex out of quota right now: always (option) or in a window of a few minutes that repeats. */
export function codexNoQuota(state: SimState, now: number): boolean {
  if (now >= state.noQuotaUntil) {
    state.noQuotaFrom = now + ((12 + state.codexRng() * 8) * MINUTE) / state.speed;
    state.noQuotaUntil = state.noQuotaFrom + ((2 + state.codexRng() * 2) * MINUTE) / state.speed;
  }
  return state.codexNoQuotaAlways || now >= state.noQuotaFrom;
}

/** How many main, online sessions an account has. */
export function sessionsOf(state: SimState, accountId: string): number {
  return [...state.agents.values()].filter(
    (agent) => agent.info.kind === 'main' && agent.info.account === accountId && agent.info.status !== 'offline',
  ).length;
}

/** True when Codex usage read at `fetchedAt` is already stale at `now`. */
export function isCodexUsageStale(now: number, fetchedAt: number): boolean {
  return now - fetchedAt > CODEX_STALE_MS;
}

const NON_TOOL_KINDS = new Set<string>(['prompt', 'done', 'wait', 'think']);
const SYNTHETIC_TOOLS = new Set<string>([SHELL_DONE_TOOL, SHELL_WAIT_TOOL, GITHUB_TOOL, MESSAGE_TOOL]);

/** Whether an activity counts as a tool call in the agent statistics. */
function countsAsToolCall(description: AgentActivity): boolean {
  const synthetic = description.tool !== undefined && SYNTHETIC_TOOLS.has(description.tool);
  return !synthetic && !NON_TOOL_KINDS.has(description.kind);
}

/** Moves the fake usage of the agent account along (resetting the five-hour window when it expired). */
function bumpUsage(state: SimState, agent: SimAgent, now: number): void {
  const usage = state.usage.get(agent.info.account);
  if (!usage) return;
  if (now > usage.fiveReset) Object.assign(usage, { five: 0, fiveReset: now + 5 * HOUR });
  usage.five = Math.min(100, usage.five + 0.01 + agent.rng() * 0.02);
  usage.week = Math.min(100, usage.week + 0.001 + agent.rng() * 0.002);
}

/** Adds the fake tokens, cost and edited lines of one activity to the agent statistics. */
function addStats(agent: SimAgent, description: AgentActivity): void {
  const { stats } = agent.info;
  stats.tokensIn += Math.floor(2_000 + agent.rng() * 12_000);
  stats.tokensOut += Math.floor(80 + agent.rng() * 900);
  if (stats.costUSD !== undefined) stats.costUSD = +(stats.costUSD + agent.rng() * 0.04).toFixed(4);
  if (description.kind === 'edit' || description.kind === 'write') {
    stats.linesAdded = (stats.linesAdded ?? 0) + Math.floor(agent.rng() * 40);
    stats.linesRemoved = (stats.linesRemoved ?? 0) + Math.floor(agent.rng() * 15);
  }
}

/** Queues the feed item of an activity. */
function pushFeedItem(state: SimState, agent: SimAgent, activity: Activity): void {
  const room = state.rooms.get(agent.info.roomId);
  state.pendingFeed.push({
    id: activity.id,
    agentId: agent.info.id,
    roomId: agent.info.roomId,
    agentName: agent.info.name,
    roomName: room?.name ?? '',
    account: agent.info.account,
    activity,
  });
}

/** Records an activity of an agent: the activity itself, the statistics, the usage and the feed item. */
export function recordActivity(state: SimState, agent: SimAgent, now: number, description: AgentActivity): void {
  const activity: Activity = { id: `${state.prefix}${state.tag}-a${++state.seq}`, at: now, ...description };
  agent.info.activity = activity;
  agent.info.recent = [...agent.info.recent, activity].slice(-30);
  agent.info.lastEventAt = now;
  if (countsAsToolCall(description)) agent.info.stats.toolCalls++;
  // Codex: each activity of one of its sessions renews the usage read (it is when the files gain rate_limits).
  if (agent.info.provider === 'codex') {
    state.codexFetchedAt = now;
    state.codexReadNoQuota = codexNoQuota(state, now);
  }
  bumpUsage(state, agent, now);
  addStats(agent, description);
  pushFeedItem(state, agent, activity);
  state.dirty = true;
}
