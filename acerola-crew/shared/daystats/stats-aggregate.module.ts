import type { HourBucket, StatsPart, WaitRecord } from './stats-day-data.type';
import { addCountsTo, addMsTo, roundMs, zeroCounts, zeroMs } from './stats-numbers.util';
import type { StatsTotals } from './stats-protocol.type';

/** Running totals of a day, a room or an account while a query adds the hours up. */
export interface Aggregate extends StatsTotals {
  agents: Set<string>;
}

/** The sums of a whole day: the day itself, then each room and each account. */
export interface DayAggregation {
  total: Aggregate;
  waitWallMs: number;
  rooms: Map<string, Aggregate>;
  accounts: Map<string, Aggregate>;
}

const SESSION_PREFIX = 'm:';
const SUBAGENT_PREFIX = 's:';
const COST_DECIMALS_FACTOR = 10_000;

/** Empty running totals. */
export function newAggregate(): Aggregate {
  return { ms: zeroMs(), counts: zeroCounts(), sessions: 0, subagents: 0, waits: 0, longestWaitMs: 0, agents: new Set() };
}

/** The aggregate of `key` in `map`, created empty when missing. */
export function aggregateOf(map: Map<string, Aggregate>, key: string): Aggregate {
  let aggregate = map.get(key);
  if (!aggregate) map.set(key, (aggregate = newAggregate()));
  return aggregate;
}

/** Turns running totals into the numbers the response carries (agents counted by kind, floats rounded). */
export function finishAggregate(aggregate: Aggregate): StatsTotals {
  let sessions = 0;
  let subagents = 0;
  for (const key of aggregate.agents) {
    if (key.startsWith(SESSION_PREFIX)) sessions++;
    else if (key.startsWith(SUBAGENT_PREFIX)) subagents++;
  }
  const counts = { ...aggregate.counts, costUSD: Math.round(aggregate.counts.costUSD * COST_DECIMALS_FACTOR) / COST_DECIMALS_FACTOR };
  return {
    ms: roundMs(aggregate.ms),
    counts,
    sessions,
    subagents,
    waits: aggregate.waits,
    longestWaitMs: Math.round(aggregate.longestWaitMs),
  };
}

function addPartsTo(target: Map<string, Aggregate>, parts: Map<string, StatsPart>): void {
  for (const [id, part] of parts) {
    const aggregate = aggregateOf(target, id);
    addMsTo(aggregate.ms, part.ms);
    addCountsTo(aggregate.counts, part.counts);
  }
}

function addAgentsTo(aggregation: DayAggregation, bucket: HourBucket): void {
  for (const [key, [room, account]] of bucket.agents) {
    aggregation.total.agents.add(key);
    aggregateOf(aggregation.rooms, room).agents.add(key);
    aggregateOf(aggregation.accounts, account).agents.add(key);
  }
}

/** Adds up the time, counters and presence of the hour buckets, for the day and for each room and account. */
export function aggregateHours(hours: Iterable<HourBucket>): DayAggregation {
  const aggregation: DayAggregation = { total: newAggregate(), waitWallMs: 0, rooms: new Map(), accounts: new Map() };
  for (const bucket of hours) {
    addMsTo(aggregation.total.ms, bucket.ms);
    addCountsTo(aggregation.total.counts, bucket.counts);
    aggregation.waitWallMs += bucket.waitWallMs;
    addPartsTo(aggregation.rooms, bucket.rooms);
    addPartsTo(aggregation.accounts, bucket.accounts);
    addAgentsTo(aggregation, bucket);
  }
  return aggregation;
}

/** Counts each wait in the day, its room and its account, and keeps the longest one of each. */
export function addWaitsTo(aggregation: DayAggregation, waits: readonly WaitRecord[]): void {
  for (const wait of waits) {
    const waitMs = wait.end - wait.start;
    const targets = [aggregation.total, aggregateOf(aggregation.rooms, wait.roomId), aggregateOf(aggregation.accounts, wait.account)];
    for (const aggregate of targets) {
      aggregate.waits++;
      if (waitMs > aggregate.longestWaitMs) aggregate.longestWaitMs = waitMs;
    }
  }
}
