// What each parsed rollout line does to a Codex thread (source.module.ts): the signals of the line (turn edges, questions,
// usage, spawn titles) change the tracker, and the activities go to the office or wait in the backlog.
import type { CodexLineResult, CodexSignal, RolloutMeta } from '../rollout/rollout.util';
import { BACKLOG_MAX, QUESTION_WAIT, SPAWN_TITLES_MAX } from './limits.data';
import type { CodexOfficeSync } from './sync.module';
import type { ThreadTracker } from './types.util';
import type { CodexUsage } from './usage.module';

/** What the signal handlers use from the source. */
export interface SignalDeps {
  sync: CodexOfficeSync;
  usage: CodexUsage;
  /** Title of each child from the parent's spawn_agent, until the child shows up. */
  spawnTitles: Map<string, string>;
  /** Applies the session_meta to the tracker (kind, parent). */
  setMeta: (thread: ThreadTracker, meta: RolloutMeta) => void;
}

/** One signal with the thread it belongs to, the line's time and whether the line is live. */
interface SignalContext<S extends CodexSignal> {
  thread: ThreadTracker;
  signal: S;
  timestamp: number;
  live: boolean;
}

/** Handler of each signal type; the compiler reports a signal that has none. */
type SignalHandlers = { [K in CodexSignal['type']]: (context: SignalContext<Extract<CodexSignal, { type: K }>>) => void };

/** Applies the parsed rollout lines to the Codex threads. */
export class CodexLineApplier {
  private readonly handlers: SignalHandlers = {
    meta: ({ thread, signal }) => this.deps.setMeta(thread, signal.meta),
    usage: ({ thread, signal }) => this.deps.usage.pushUsage(thread.acc, signal.usage, signal.plan),
    turnStart: ({ thread, timestamp, live }) => {
      this.deps.sync.decide({ thread, status: 'working', timestamp, waitingFor: undefined, live });
      if (live) this.deps.sync.turnTo(thread, true);
    },
    turnEnd: ({ thread, timestamp, live }) => {
      this.deps.sync.decide({ thread, status: 'idle', timestamp, waitingFor: undefined, live });
      if (live) this.deps.sync.turnTo(thread, false);
    },
    progress: (context) => this.onProgress(context.thread, context.timestamp, context.live),
    asking: ({ thread, timestamp, live }) => {
      // Does not replace an approval wait (PermissionRequest hook) that is already in effect.
      if (thread.status !== 'waiting' || thread.waitingFor === QUESTION_WAIT) this.deps.sync.decideQuestion(thread, timestamp, live);
    },
    answered: ({ thread, timestamp, live }) => {
      // Only the question's wait ends with the answer (the approval wait continues until the command moves), and only when no other
      // question is left open (the parser emits one 'answered' per answered question).
      if (thread.status === 'waiting' && thread.waitingFor === QUESTION_WAIT && !thread.state.asking.size)
        this.deps.sync.decide({ thread, status: 'working', timestamp, waitingFor: undefined, live });
    },
    spawn: ({ thread, signal }) => this.rememberSpawnTitle(thread, signal),
    github: () => {},
  };

  constructor(private readonly deps: SignalDeps) {}

  /** Applies a line result: live, it goes straight to the office; on the initial load it stays in the backlog. */
  apply(thread: ThreadTracker, lineResult: CodexLineResult, live: boolean): void {
    // Live subagent: the rollout's own "Done" reaches the office before the end of the turn that delivers it. completeSub
    // synthesizes a "Done" when the current activity is not a completion; after it, the rollout's own would be duplicated.
    const doneFirst =
      live && thread.inOffice && thread.kind === 'sub' && lineResult.activities.some((item) => item.activity.kind === 'done');
    if (doneFirst) this.deps.sync.toOffice(thread, lineResult, true);
    for (const signal of lineResult.signals) this.applySignal({ thread, signal, timestamp: lineResult.at, live });
    this.noteRevival(thread, lineResult, live);
    if (doneFirst) return;
    if (!live || !thread.inOffice) {
      this.keepInBacklog(thread, lineResult);
      return;
    }
    this.deps.sync.toOffice(thread, lineResult, true);
  }

  private applySignal(context: SignalContext<CodexSignal>): void {
    const handler = this.handlers[context.signal.type] as (context: SignalContext<CodexSignal>) => void;
    handler(context);
  }

  /** Something moved: the approval wait ends; with a question still open, it waits for the answer again. */
  private onProgress(thread: ThreadTracker, timestamp: number, live: boolean): void {
    if (thread.status !== 'waiting' || thread.waitingFor === QUESTION_WAIT) return;
    if (thread.state.asking.size) this.deps.sync.decideQuestion(thread, timestamp, live);
    else this.deps.sync.decide({ thread, status: 'working', timestamp, waitingFor: undefined, live });
  }

  /** Child title: applies when it enters the office (without its id there is no way to match it). */
  private rememberSpawnTitle(thread: ThreadTracker, signal: Extract<CodexSignal, { type: 'spawn' }>): void {
    if (!signal.childThreadId) return;
    const titles = this.deps.spawnTitles;
    const key = `${thread.acc.id}:${signal.childThreadId.toLowerCase()}`;
    titles.delete(key);
    titles.set(key, signal.title);
    if (titles.size > SPAWN_TITLES_MAX) titles.delete(titles.keys().next().value as string);
  }

  /**
   * An open turn that the inactivity cutoff (or a Stop) marked as idle and that moved again: noted here and decided at the end
   * of the read (reviveIfOpen), once the rest of the turn read together has been applied.
   */
  private noteRevival(thread: ThreadTracker, lineResult: CodexLineResult, live: boolean): void {
    if (
      live &&
      thread.status === 'idle' &&
      thread.state.turnOpen === true &&
      (lineResult.activities.length || lineResult.signals.some((signal) => signal.type === 'progress'))
    ) {
      thread.reviveAt = lineResult.at;
    }
  }

  /** Keeps what the office will show once the agent enters (activities and GitHub events), up to BACKLOG_MAX results. */
  private keepInBacklog(thread: ThreadTracker, lineResult: CodexLineResult): void {
    if (!lineResult.activities.length && !lineResult.signals.some((signal) => signal.type === 'github')) return;
    thread.backlog.push(lineResult);
    if (thread.backlog.length > BACKLOG_MAX) thread.backlog.splice(0, thread.backlog.length - BACKLOG_MAX);
  }
}
