// UI presentation model: grouping rooms -> agents -> subagents, filters, counters and labels. Pure functions (no DOM), tested
// in ui/model.module.test.ts. The pieces live in their own modules and are re-exported here, so every caller keeps importing
// from this file; what stays here is the office counters and two small helpers.
import type { AccountInfo, OfficeSnapshot } from '../../../shared/types.type';
import { isPresent } from './agent-status.module';
import { shellWaitIn } from './shell-wait.module';
import { tr } from '../../../shared/i18n.module';

export { activityFallback, isPresent, roleLabel, sortByUrgency, STATUS_LABEL, statusLabel, waitingAgents } from './agent-status.module';
export {
  accountsOf,
  groupRooms,
  matchesQuery,
  subagentsOf,
  subLevels,
  type AgentFilter,
  type AgentNode,
  type RoomGroup,
} from './room-grouping.module';
export {
  shellKindLabel,
  shellBoxText,
  shellDoneKind,
  shellLine,
  shellStage,
  SHELL_STAGES,
  type ShellLine,
  type ShellStage,
  type ShellStageInfo,
} from './shell-text.module';
export {
  displayStatus,
  FOREGROUND_SHOW_MS,
  FOREGROUND_WAIT_MS,
  hasRunningShells,
  shellWait,
  shellWaitIn,
  shellWaitingAgents,
  visibleShells,
  type ShellWait,
} from './shell-wait.module';
export { aggregateTasks, taskProgress, type TaskProgress } from './task-progress.util';

/** The numbers shown in the top bar. */
export interface Counters {
  rooms: number;
  /** Agents present (main + subagents, except the ones leaving). */
  agents: number;
  /** Agents processing a request (not counting whoever is stopped waiting for a long command). */
  working: number;
  /** Active subagents (neither done nor leaving). */
  subagents: number;
  waiting: number;
  /** Shells some agent is waiting for (background and long foreground commands). */
  shells: number;
}

/** `now` (server clock) decides when a foreground command already counts as waiting. */
export function computeCounters(snap: Pick<OfficeSnapshot, 'rooms' | 'agents'> | null, now = Date.now()): Counters {
  const counters: Counters = { rooms: 0, agents: 0, working: 0, subagents: 0, waiting: 0, shells: 0 };
  if (!snap) return counters;
  counters.rooms = snap.rooms.length;
  for (const agent of snap.agents) {
    if (!isPresent(agent)) continue;
    counters.agents++;
    const wait = shellWaitIn(agent, snap.agents, now);
    if (wait) counters.shells += Math.max(1, wait.jobs.length);
    else if (agent.status === 'working') counters.working++;
    if (agent.status === 'waiting') counters.waiting++;
    if (agent.kind === 'sub' && agent.status !== 'done') counters.subagents++;
  }
  return counters;
}

/** The shell shortcuts for the empty state text: ["c", "d"] gives "atalhos c ou d". */
export function shortcutHint(accounts: readonly Pick<AccountInfo, 'short'>[]): string {
  const keys = accounts.map((account) => account.short.toLowerCase()).filter((short) => /^[a-z0-9]{1,3}$/.test(short));
  if (keys.length === 0) return '';
  if (keys.length === 1) return tr('atalho {0}', [keys[0]]);
  return tr('atalhos {0} ou {1}', [keys.slice(0, -1).join(', '), keys[keys.length - 1]]);
}

/**
 * Merges the long history (server) with the recent activities, without duplicates, from the oldest to the most recent.
 * `until` (the instant of the replay) drops what happened after it: when going back, the drawer does not keep the future.
 */
export function mergeHistory<T extends { id: string; at: number }>(
  history: readonly T[],
  recent: readonly T[],
  limit = 200,
  until?: number,
): T[] {
  const seen = new Map<string, T>();
  const keep = (entry: T) => until === undefined || entry.at <= until;
  for (const entry of history) if (keep(entry)) seen.set(entry.id, entry);
  for (const entry of recent) if (keep(entry)) seen.set(entry.id, entry);
  return [...seen.values()].sort((first, second) => first.at - second.at).slice(-limit);
}
