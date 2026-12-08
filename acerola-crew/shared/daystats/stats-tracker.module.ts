import type { AgentInfo, AgentStatus } from '../types.type';
import type { StatsBook } from './stats-book.module';
import {
  baselineOf,
  completedTasks,
  growthOver,
  hasNoUsage,
  isImpossibleJump,
  maxBaseline,
  ZERO_BASELINE,
  type Baseline,
} from './stats-baseline.util';
import type { AccountMeta, AgentRef, StatsView, TrackerOptions, WaitRecord } from './stats-day-data.type';
import { BOOT_SETTLE_MS, KEEP_GONE_MS, MAX_GAP_MS, MIN_WAIT_MS, SETTLE_MS, WAIT_JOIN_MS } from './stats-limits.config';
import { isTimedStatus, mergeIntervals, type Interval } from './stats-numbers.util';
import { pathBasename } from './stats-path.util';

/** Prompts remembered per agent, so a prompt that stays in the recent list is counted only once. */
const MAX_REMEMBERED_PROMPTS = 64;

/** What the tracker remembers about one agent between samples. */
interface Track {
  sessionId: string;
  status: AgentStatus;
  lastAt: number;
  seenAt: number;
  /** Highest value ever seen of each cumulative number (only what goes beyond it is new usage). */
  highWater: Baseline;
  costKnown: boolean;
  /** Counts from zero (an agent born after the start of the observation). */
  fresh: boolean;
  tasksDone: number;
  settleUntil: number;
  /** Prompts already counted (ids of the activities). */
  prompts: string[];
  wait?: WaitRecord;
}

/** Everything one agent's pass through a sample needs besides the agent's own track. */
interface AgentSample {
  agent: AgentInfo;
  ref: AgentRef;
  now: number;
  /** Time since the previous sample (0 for an agent seen for the first time). */
  elapsedMs: number;
  /** Where the intervals spent waiting are collected, to merge them into the wall-clock time. */
  waiting: Interval[];
}

/** A stretch of time an agent spent in one status. */
interface StatusSpan {
  status: AgentStatus;
  from: number;
  end: number;
}

/** Names of rooms and accounts the references of one sample are built from. */
interface Directory {
  roomNames: Map<string, string>;
  accounts: Map<string, AccountMeta>;
}

function directoryOf(view: StatsView): Directory {
  return {
    roomNames: new Map(view.rooms.map((room) => [room.id, room.name])),
    accounts: new Map(view.accounts.map((account) => [account.id, { name: account.name, short: account.short, color: account.color }])),
  };
}

function refOf(agent: AgentInfo, directory: Directory): AgentRef {
  const ref: AgentRef = {
    key: agent.kind === 'main' ? `m:${agent.sessionId}` : `s:${agent.id}`,
    room: agent.roomId,
    roomName: directory.roomNames.get(agent.roomId) ?? pathBasename(agent.roomId),
    account: agent.account,
  };
  const meta = directory.accounts.get(agent.account);
  if (meta) ref.accountMeta = meta;
  return ref;
}

/**
 * Integrates the time of each agent by status and adds up the counts (deltas of the cumulative numbers of
 * `AgentInfo.stats`, prompts and completed tasks), recording everything in a StatsBook. Call observe() about every 1 s.
 */
export class StatsTracker {
  private readonly tracks = new Map<string, Track>();
  private lastSample: number | undefined;
  readonly startedAt: number;

  constructor(
    readonly book: StatsBook,
    options: TrackerOptions,
  ) {
    this.startedAt = options.startedAt;
  }

  /** Agents followed (including those that left a moment ago). For tests. */
  get size(): number {
    return this.tracks.size;
  }

  /** Takes one sample of the office: integrates time, counts usage and merges the waits into wall-clock time. */
  observe(view: StatsView, now: number): void {
    const sinceLastSample = this.lastSample === undefined ? Infinity : now - this.lastSample;
    this.lastSample = now;
    const directory = directoryOf(view);
    const waiting: Interval[] = [];
    const present = new Set<string>();
    for (const agent of view.agents) {
      present.add(agent.id);
      this.observeAgent({ agent, ref: refOf(agent, directory), now, elapsedMs: sinceLastSample, waiting });
    }
    this.forgetMissing(present, now);
    for (const [from, end] of mergeIntervals(waiting)) this.book.addWaitWall(from, end);
  }

  private observeAgent(sample: AgentSample): void {
    const { agent, ref, now } = sample;
    let track = this.tracks.get(agent.id);
    let counted = sample;
    if (!track) {
      track = this.begin(agent, now);
      this.tracks.set(agent.id, track);
      // First time: whatever came in the numbers is suspected of being a re-read (the jump limit applies).
      counted = { ...sample, elapsedMs: 0 };
      // Already counts as present (a quick subagent may finish before the next sample).
      if (isTimedStatus(agent.status) || track.fresh) this.book.markPresent(ref, now);
    } else {
      this.integrate(track, sample);
    }
    track.seenAt = now;
    track.status = agent.status;
    this.countPrompts(track, sample);
    this.countDeltas(track, counted);
  }

  /** An agent that vanished (grace period over, record rewritten...) keeps its place for a while, in case it returns. */
  private forgetMissing(present: ReadonlySet<string>, now: number): void {
    for (const [id, track] of this.tracks) {
      if (present.has(id)) continue;
      // If it comes back soon it goes on from where it stopped (even the wait stays the same); the baseline is kept longer.
      if (now - track.seenAt > MAX_GAP_MS) this.closeWait(track);
      if (now - track.seenAt > KEEP_GONE_MS) this.tracks.delete(id);
    }
  }

  private begin(agent: AgentInfo, now: number): Track {
    const current = baselineOf(agent);
    // A subagent born after the start, or a new session (no numbers yet): counts from zero.
    const fresh = agent.startedAt >= this.startedAt && (agent.kind === 'sub' || hasNoUsage(current));
    return {
      sessionId: agent.sessionId,
      status: agent.status,
      lastAt: now,
      seenAt: now,
      highWater: fresh ? { ...ZERO_BASELINE } : current,
      costKnown: fresh || agent.stats.costUSD !== undefined,
      fresh,
      tasksDone: fresh ? 0 : completedTasks(agent),
      settleUntil: fresh ? 0 : now + Math.max(SETTLE_MS, this.startedAt + BOOT_SETTLE_MS - now),
      prompts: [],
    };
  }

  private integrate(track: Track, sample: AgentSample): void {
    const { agent, now } = sample;
    const from = track.lastAt;
    track.lastAt = now;
    if (now <= from) return;
    if (now - from > MAX_GAP_MS) {
      // Long pause (server stopped, computer asleep): the interval does not count and the wait starts over.
      this.closeWait(track);
      return;
    }
    const split = agent.statusSince > from && agent.statusSince < now ? agent.statusSince : undefined;
    if (split !== undefined && track.status !== agent.status) {
      this.segment(track, sample, { status: track.status, from, end: split });
      this.segment(track, sample, { status: agent.status, from: split, end: now });
    } else {
      this.segment(track, sample, { status: agent.status, from, end: now });
    }
  }

  private segment(track: Track, sample: AgentSample, span: StatusSpan): void {
    const { status, from, end } = span;
    if (end <= from) return;
    if (!isTimedStatus(status)) {
      this.closeWait(track);
      return;
    }
    this.book.addTime(sample.ref, status, from, end);
    if (status !== 'waiting') {
      this.closeWait(track);
      return;
    }
    sample.waiting.push([from, end]);
    this.extendOrOpenWait(track, sample.agent, from, end);
  }

  /** The agent waited during [from, end): continue the wait it is in, resume one from before a restart, or open a new one. */
  private extendOrOpenWait(track: Track, agent: AgentInfo, from: number, end: number): void {
    if (track.wait && from - track.wait.end <= WAIT_JOIN_MS) {
      track.wait.end = end;
      this.book.touchWait(track.wait);
      return;
    }
    this.closeWait(track);
    // A wait that was already open before a server restart: it goes on as the same one.
    const previous = this.book.findOpenWait(agent.id, from - MAX_GAP_MS);
    if (previous) {
      previous.end = end;
      this.book.touchWait(previous);
      track.wait = previous;
      return;
    }
    const record: WaitRecord = {
      agentId: agent.id,
      agentName: agent.name,
      roomId: agent.roomId,
      account: agent.account,
      start: from,
      end,
      open: true,
    };
    if (agent.waitingFor) record.reason = agent.waitingFor;
    this.book.addWait(record);
    track.wait = record;
  }

  private closeWait(track: Track): void {
    const wait = track.wait;
    if (!wait) return;
    track.wait = undefined;
    delete wait.open;
    if (wait.end - wait.start < MIN_WAIT_MS) this.book.removeWait(wait);
    else this.book.touchWait(wait);
  }

  private countPrompts(track: Track, sample: AgentSample): void {
    for (const activity of sample.agent.recent) {
      if (activity.kind !== 'prompt' || activity.at < this.startedAt || track.prompts.includes(activity.id)) continue;
      track.prompts.push(activity.id);
      if (track.prompts.length > MAX_REMEMBERED_PROMPTS) track.prompts.shift();
      this.book.addCount(sample.ref, 'prompts', 1, Math.min(activity.at, sample.now));
    }
  }

  /** Starts a new baseline when the agent's transcript changed: /clear (new, empty) or /resume (old, with numbers). */
  private restartSession(track: Track, sample: AgentSample): void {
    const { agent, now } = sample;
    const current = baselineOf(agent);
    track.sessionId = agent.sessionId;
    track.fresh = hasNoUsage(current);
    track.highWater = track.fresh ? { ...ZERO_BASELINE } : current;
    track.costKnown = track.fresh || agent.stats.costUSD !== undefined;
    track.tasksDone = track.fresh ? 0 : completedTasks(agent);
    track.settleUntil = track.fresh ? 0 : now + SETTLE_MS;
    track.prompts = [];
  }

  private countDeltas(track: Track, sample: AgentSample): void {
    const { agent, now } = sample;
    if (agent.sessionId !== track.sessionId) {
      this.restartSession(track, sample);
      return;
    }
    const current = baselineOf(agent);
    const done = completedTasks(agent);
    if (agent.stats.costUSD !== undefined && !track.costKnown) {
      // The cost showed up just now: in an old agent it is the total of the session so far, not new spending.
      track.costKnown = true;
      if (!track.fresh) track.highWater.costUSD = Math.max(track.highWater.costUSD, current.costUSD);
    }
    if (now < track.settleUntil) {
      track.highWater = maxBaseline(track.highWater, current);
      track.tasksDone = done;
      return;
    }
    const growth = growthOver(current, track.highWater);
    track.highWater = maxBaseline(track.highWater, current);
    if (isImpossibleJump(growth, sample.elapsedMs)) {
      track.tasksDone = done;
      return;
    }
    this.recordGrowth(sample, growth);
    // Tasks: the list is replaced from time to time (TodoWrite), so only what goes up is counted.
    if (done > track.tasksDone) this.book.addCount(sample.ref, 'tasksDone', done - track.tasksDone, now);
    track.tasksDone = done;
  }

  private recordGrowth(sample: AgentSample, growth: Baseline): void {
    const { ref, now } = sample;
    this.book.addCount(ref, 'toolCalls', growth.toolCalls, now);
    this.book.addCount(ref, 'tokensIn', growth.tokensIn, now);
    this.book.addCount(ref, 'tokensOut', growth.tokensOut, now);
    this.book.addCount(ref, 'costUSD', growth.costUSD, now);
  }
}
