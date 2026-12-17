// What the Codex source tells the office about each thread (source.module.ts): entering, leaving, the status edges, the
// parallel channel's turn notice, the transcript summary and the backlog read before the agent entered.
import type { AgentStatus } from '../../../../shared/types.type';
import { errMsg, log } from '../../../log.module';
import type { Office, TranscriptSummary } from '../../../model/office.module';
import type { CodexLineResult } from '../rollout/rollout.util';
import { tr } from '../../../../shared/i18n.module';
import type { ThreadNameIndex } from '../history.module';
import { MAIN_ROLE, QUESTION_WAIT, SUB_ROLE, WORKING_QUIET_MS } from './limits.data';
import type { CodexPresence } from './presence.module';
import type { CodexShells } from './shells.module';
import type { CodexThreadTree } from './tree.module';
import type { CodexSourceOptions, ThreadTracker } from './types.util';

/** What the office sync reads from the source. */
export interface SyncDeps {
  opts: CodexSourceOptions;
  threads: Map<string, ThreadTracker>;
  now: () => number;
  tree: CodexThreadTree;
  presence: CodexPresence;
  shells: CodexShells;
  /** Title of each child from the parent's spawn_agent, until the child shows up. */
  spawnTitles: Map<string, string>;
  /** Thread names (session_index.jsonl): the main agent's title, as in the history. */
  threadNames: ThreadNameIndex;
}

/** Why a thread is present in a cycle: its lock, a recent rollout or a hook event. */
export type PresenceVia = 'lock' | 'recent' | 'hook';

/** Role shown for a subagent: the role Codex gave it with the first letter in upper case. */
function roleOf(raw: string | undefined): string {
  if (!raw) return SUB_ROLE;
  const trimmed = raw.trim();
  return trimmed ? `${trimmed[0].toUpperCase()}${trimmed.slice(1)}` : SUB_ROLE;
}

/** Takes the state of each Codex thread to the office: who is in, their status, summary and history. */
export class CodexOfficeSync {
  constructor(private readonly deps: SyncDeps) {}

  private get office(): Office {
    return this.deps.opts.office;
  }

  /** Should the thread be in the office now? It enters, leaves or changes room as needed. */
  reconcile(thread: ThreadTracker, now: number, via?: PresenceVia): void {
    const want = this.deps.presence.wanted(thread, now, via);
    if (!want) {
      if (thread.inOffice) this.leave(thread);
      return;
    }
    if (!thread.inOffice) this.enter(thread, now);
  }

  private enter(thread: ThreadTracker, now: number): void {
    const entered = thread.kind === 'main' ? this.enterMain(thread, now) : this.enterSub(thread, now);
    if (!entered) return;
    this.flushBacklog(thread);
    this.applySummary(thread);
  }

  /** Adds the main agent; false when the office did not take it. */
  private enterMain(thread: ThreadTracker, now: number): boolean {
    const cwd = this.deps.tree.cwdOf(thread)!;
    this.office.addMain({
      id: thread.key,
      provider: 'codex',
      account: thread.acc.id,
      sessionId: thread.threadId,
      cwd,
      role: MAIN_ROLE,
      startedAt: thread.meta?.startedAt ?? thread.state.firstAt ?? now,
      status: thread.status,
      waitingFor: thread.waitingFor,
    });
    thread.inOffice = this.office.has(thread.key);
    if (!thread.inOffice) return false;
    // Reopened within the grace period: the status may have changed while it was away (and a live shell may exist).
    this.statusToOffice(thread);
    return true;
  }

  /** Adds the subagent under its parent; false when the office did not take it. */
  private enterSub(thread: ThreadTracker, now: number): boolean {
    const added = this.office.addSub({
      id: thread.key,
      parentId: this.deps.tree.parentKey(thread)!,
      sessionId: thread.threadId,
      role: roleOf(thread.meta?.agentRole ?? thread.hookRole),
      // The task the parent gave in spawn_agent; without it, the child's own first text.
      title: this.deps.spawnTitles.get(thread.key) ?? thread.state.title,
      background: false,
      startedAt: thread.meta?.startedAt ?? thread.state.firstAt ?? now,
    });
    if (!added) return false;
    thread.inOffice = true;
    thread.subDone = false;
    delete thread.hookSpawned;
    // addSub starts as 'working': an approval request seen before it entered already counts.
    if (thread.status === 'waiting') this.office.setStatus(thread.key, 'waiting', thread.waitingFor);
    return true;
  }

  /** Leaves the office: the main agent closes; the subagent delivers (if it has not delivered yet). The turn counts as closed. */
  leave(thread: ThreadTracker): void {
    if (!thread.inOffice) return;
    if (thread.kind === 'sub') {
      if (!thread.subDone) this.office.completeSub(thread.key);
      thread.subDone = true;
    } else this.office.closeMain(thread.key);
    thread.inOffice = false;
    this.turnTo(thread, false);
  }

  /** Notifies onTurn that the thread's turn opened or closed (the same value in a row is not sent again). */
  turnTo(thread: ThreadTracker, open: boolean): void {
    const onTurn = this.deps.opts.onTurn;
    if (thread.turnSent === open || !onTurn) return;
    thread.turnSent = open;
    // The id as Codex writes it (the one in session_meta): the parallel channel compares it with the app-server's without normalizing.
    // Locks, file names and hooks arrive here in lowercase.
    const own = thread.meta?.threadId;
    const threadId = own && own.toLowerCase() === thread.threadId ? own : thread.threadId;
    try {
      onTurn(thread.acc.id, threadId, open);
    } catch (err) {
      log.warnOnce(`codex-turn:${errMsg(err)}`, tr('Codex: o aviso de turno ao canal paralelo falhou ({0}).', [errMsg(err)]));
    }
  }

  /**
   * Takes the tracker's status to the office (the subagent delivers when it becomes idle and goes back to working when it
   * resumes). An idle main agent with a live background shell goes straight to 'shell' (never 'idle' and then 'shell', which
   * would show "completed"); the shells go before the status (the notice uses their label) and the wait bubble after.
   */
  statusToOffice(thread: ThreadTracker): void {
    if (!thread.inOffice) return;
    if (thread.kind === 'main') {
      const shell = this.deps.shells.publishShells(thread.key);
      this.office.setStatus(thread.key, thread.status === 'idle' && shell ? 'shell' : thread.status, thread.waitingFor);
      this.office.fillShellActivity(thread.key);
      return;
    }
    if (thread.kind !== 'sub') return;
    if (thread.status === 'idle') {
      if (!thread.subDone) this.office.completeSub(thread.key);
      thread.subDone = true;
      return;
    }
    if (thread.subDone) {
      this.office.reactivateSub(thread.key);
      thread.subDone = this.office.isSubDone(thread.key);
    }
    if (!thread.subDone) this.office.setStatus(thread.key, thread.status, thread.waitingFor);
  }

  /** Reapplies the shells of a tree (and the main agent's status, which depends on them). */
  refreshShells(root: string): void {
    const main = this.deps.threads.get(root);
    if (main?.kind === 'main' && main.inOffice) this.statusToOffice(main);
    else this.deps.shells.publishShells(root);
  }

  /**
   * Changes the status on an edge (turn start/end, hook): information older than the last decision does not count.
   * `live` = applies to the office now (the initial load only stores; the status enters together with the agent).
   */
  decide(change: StatusChange): void {
    const { thread, status, timestamp, waitingFor, live } = change;
    if (timestamp < thread.statusAt) return;
    thread.statusAt = timestamp;
    thread.status = status;
    if (waitingFor) thread.waitingFor = waitingFor;
    else delete thread.waitingFor;
    if (live) this.statusToOffice(thread);
  }

  /** Shorthand of `decide` for the moments the status becomes 'waiting' for the answer to a question. */
  decideQuestion(thread: ThreadTracker, timestamp: number, live: boolean): void {
    this.decide({ thread, status: 'waiting', timestamp, waitingFor: QUESTION_WAIT, live });
  }

  /**
   * 'working' with no news for a long time (turn dead in a crash): becomes 'idle'. Only without a held lock: with it the
   * process is alive and the open turn continues (a long command can go for hours without writing anything).
   */
  quietCheck(thread: ThreadTracker, now: number): void {
    if (thread.status !== 'working' || this.deps.presence.lockHeld(thread)) return;
    const last = Math.max(thread.lastWriteAt ?? 0, thread.lastHookAt ?? 0, thread.statusAt);
    if (now - last > WORKING_QUIET_MS) this.decide({ thread, status: 'idle', timestamp: now, waitingFor: undefined, live: true });
  }

  applySummary(thread: ThreadTracker): void {
    if (!thread.inOffice) return;
    const state = thread.state;
    const summary: TranscriptSummary = { tasks: state.tasks, stats: { ...state.stats } };
    // As in the history: the name given to the thread (/rename) counts for more than the first instruction. Only the main agent has a title in the Office.
    const title = (thread.kind === 'main' ? this.deps.threadNames.nameOf(thread.acc.dir, thread.threadId) : undefined) ?? state.title;
    if (title) summary.title = title;
    if (state.model) summary.model = state.model;
    const branch = state.gitBranch ?? thread.meta?.gitBranch;
    if (branch) summary.gitBranch = branch;
    if (state.firstAt !== undefined) summary.firstAt = state.firstAt;
    if (state.lastAt !== undefined) summary.lastAt = state.lastAt;
    this.office.applyTranscript(thread.key, summary);
  }

  /** Sends the activities (and GitHub events) of a line result to the office; `live` = it also animates the room. */
  toOffice(thread: ThreadTracker, lineResult: CodexLineResult, live: boolean): void {
    for (const item of lineResult.activities)
      this.office.addActivity(thread.key, item.activity, item.current, { feed: live, replace: item.replace });
    for (const sig of lineResult.signals) {
      // Only what arrives live animates the room; the initial load goes to the history.
      if (sig.type === 'github') this.office.githubEvent(thread.key, sig.event, { key: sig.key, at: lineResult.at, live });
    }
  }

  /** Sends to the office what was read before the agent entered (as history, without a feed). */
  flushBacklog(thread: ThreadTracker): void {
    const backlog = thread.backlog;
    thread.backlog = [];
    for (const lineResult of backlog) this.toOffice(thread, lineResult, false);
  }
}

/** A status edge: which thread, the new status, when it was decided and whether it applies to the office now. */
export interface StatusChange {
  thread: ThreadTracker;
  status: AgentStatus;
  timestamp: number;
  waitingFor: string | undefined;
  live: boolean;
}
