// The office snapshot of the demo simulator: rooms (with their GitHub effects), agents (cloned so nobody mutates the
// simulation by accident) and the accounts with their fake usage.
import type { AccountInfo, AccountUsage, AgentInfo, OfficeSnapshot } from '../../types.type';
import { isCodexUsageStale, sessionsOf } from './core.util';
import type { SimState } from './simulator.type';

/** A copy of the public info of an agent, with every nested list and object copied too. */
function cloneAgent(info: AgentInfo): AgentInfo {
  const copy: AgentInfo = {
    ...info,
    recent: info.recent.slice(),
    tasks: info.tasks.map((task) => ({ ...task })),
    stats: { ...info.stats },
    activity: info.activity ? { ...info.activity } : undefined,
  };
  if (info.shells) copy.shells = info.shells.map((job) => ({ ...job }));
  if (info.reply) copy.reply = { ...info.reply, options: info.reply.options.map((option) => ({ ...option })) };
  if (info.permission) copy.permission = clonePermission(info.permission);
  return copy;
}

/** A copy of a permission request, with its suggestions, questions and decisions copied too. */
function clonePermission(permission: NonNullable<AgentInfo['permission']>): NonNullable<AgentInfo['permission']> {
  const copy = {
    ...permission,
    suggestions: permission.suggestions?.map((suggestion) => ({ ...suggestion, rules: suggestion.rules.slice() })),
  };
  if (permission.questions)
    copy.questions = permission.questions.map((question) => ({ ...question, options: question.options.map((option) => ({ ...option })) }));
  if (permission.decisions) copy.decisions = permission.decisions.slice();
  return copy;
}

/**
 * The Codex account: usage comes "from the Codex files", read at the last activity of one of its sessions (with no session
 * running, the numbers age); "out of quota" = no windows, never 0%.
 */
function codexAccountInfo(state: SimState, now: number): AccountInfo {
  const account = state.codexAccount;
  const counters = state.usage.get(account.id)!;
  const fetchedAt = state.codexFetchedAt;
  const usage: AccountUsage = state.codexReadNoQuota
    ? { source: 'codex', noQuota: true, fetchedAt }
    : {
        fiveHour: { utilization: Math.round(counters.five), resetsAt: counters.fiveReset },
        sevenDay: { utilization: Math.round(counters.week), resetsAt: counters.weekReset },
        source: 'codex',
        fetchedAt,
      };
  return { ...account, sessions: sessionsOf(state, account.id), usage, usageStatus: isCodexUsageStale(now, fetchedAt) ? 'stale' : 'ok' };
}

/** A Claude Code account with its fake usage (read from the statusline). */
function claudeAccountInfo(state: SimState, account: SimState['accounts'][number], now: number): AccountInfo {
  const counters = state.usage.get(account.id)!;
  return {
    ...account,
    sessions: sessionsOf(state, account.id),
    usage: {
      fiveHour: { utilization: Math.round(counters.five), resetsAt: counters.fiveReset },
      sevenDay: { utilization: Math.round(counters.week), resetsAt: counters.weekReset },
      source: 'statusline' as const,
      fetchedAt: now,
    },
    usageStatus: 'ok' as const,
  };
}

/** The whole office as it is at `now`. */
export function buildSnapshot(state: SimState, now: number): OfficeSnapshot {
  return {
    rev: state.rev,
    serverTime: now,
    rooms: [...state.rooms.values()].map((room) => {
      const effect = state.effects.get(room.id, now);
      return effect ? { ...room, effect: { ...effect } } : { ...room };
    }),
    agents: [...state.agents.values()].map((agent) => cloneAgent(agent.info)),
    accounts: [...state.accounts.map((account) => claudeAccountInfo(state, account, now)), codexAccountInfo(state, now)],
    meta: { demo: true, sources: [], startedAt: state.startedAt, version: 'demo' },
  };
}
