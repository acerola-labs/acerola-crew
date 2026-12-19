/** Statuses whose time is counted, in the order the bars stack (waiting for you first, next to the baseline). */
export const TIMED_STATUSES = ['waiting', 'working', 'idle', 'shell'] as const;
/** One of the statuses whose time is counted. */
export type TimedStatus = (typeof TIMED_STATUSES)[number];
/** Milliseconds of agent time in each status (two agents working for 1 h = 2 h). */
export type StatusMs = Record<TimedStatus, number>;

/** Names of the summed counters, in the order they are serialized. */
export const COUNT_KEYS = ['prompts', 'toolCalls', 'tasksDone', 'tokensIn', 'tokensOut', 'costUSD'] as const;
/** One of the summed counters. */
export type CountKey = (typeof COUNT_KEYS)[number];
/** Summed counters (tokens and cost come from the cumulative numbers of each agent). */
export type StatsCounts = Record<CountKey, number>;
