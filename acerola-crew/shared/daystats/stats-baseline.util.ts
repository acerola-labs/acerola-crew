import type { AgentInfo } from '../types.type';
import { JUMP_LIMITS, JUMP_WINDOW_MS } from './stats-limits.config';
import { finiteNonNegative } from './stats-numbers.util';

/** The cumulative numbers of an agent that the tracker turns into usage deltas. */
export interface Baseline {
  toolCalls: number;
  tokensIn: number;
  tokensOut: number;
  costUSD: number;
}

/** A baseline with every number at zero (an agent that starts counting from scratch). */
export const ZERO_BASELINE: Baseline = { toolCalls: 0, tokensIn: 0, tokensOut: 0, costUSD: 0 };

/** The cumulative numbers the agent reports right now. */
export function baselineOf(agent: AgentInfo): Baseline {
  const stats = agent.stats;
  return {
    toolCalls: finiteNonNegative(stats.toolCalls),
    tokensIn: finiteNonNegative(stats.tokensIn),
    tokensOut: finiteNonNegative(stats.tokensOut),
    costUSD: finiteNonNegative(stats.costUSD),
  };
}

/** The highest value of each number. */
export function maxBaseline(left: Baseline, right: Baseline): Baseline {
  return {
    toolCalls: Math.max(left.toolCalls, right.toolCalls),
    tokensIn: Math.max(left.tokensIn, right.tokensIn),
    tokensOut: Math.max(left.tokensOut, right.tokensOut),
    costUSD: Math.max(left.costUSD, right.costUSD),
  };
}

/** Whether the numbers show no usage yet (a brand-new session). The cost is not considered. */
export function hasNoUsage(baseline: Baseline): boolean {
  return baseline.toolCalls === 0 && baseline.tokensIn === 0 && baseline.tokensOut === 0;
}

/** How much each number grew over the high-water mark (never negative). */
export function growthOver(current: Baseline, highWater: Baseline): Baseline {
  return {
    toolCalls: Math.max(0, current.toolCalls - highWater.toolCalls),
    tokensIn: Math.max(0, current.tokensIn - highWater.tokensIn),
    tokensOut: Math.max(0, current.tokensOut - highWater.tokensOut),
    costUSD: Math.max(0, current.costUSD - highWater.costUSD),
  };
}

/** Whether the growth exceeds what is plausible in so short a time (a re-read, not new usage). */
export function isImpossibleJump(growth: Baseline, sinceLastSampleMs: number): boolean {
  const beyondLimits =
    growth.toolCalls > JUMP_LIMITS.toolCalls ||
    growth.tokensIn > JUMP_LIMITS.tokensIn ||
    growth.tokensOut > JUMP_LIMITS.tokensOut ||
    growth.costUSD > JUMP_LIMITS.costUSD;
  return sinceLastSampleMs <= JUMP_WINDOW_MS && beyondLimits;
}

/** Number of tasks of the agent that are completed. */
export function completedTasks(agent: AgentInfo): number {
  return agent.tasks.reduce((count, task) => count + (task.status === 'completed' ? 1 : 0), 0);
}
