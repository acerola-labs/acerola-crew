// The tracker of the shells of one session: it follows each Bash/Monitor from the tool_use to its end.
import type { TrackedShell, ShellFinish, ShellRef, ShellStart } from './shell.type';
import { isLongRunningCommand, SHELL_LONG_RUNNING_MS } from './long-running.util';
import { isTerminalStatus, notificationOutcome } from './outcome.util';

/** Jobs older than this are discarded (the process has certainly died or the notification was lost). */
export const SHELL_MAX_AGE_MS = 24 * 3_600_000;
/** "idle" record + background shell with no notification for less than this = status 'shell' (old CLIs). */
export const SHELL_FALLBACK_MAX_AGE_MS = 12 * 3_600_000;
/** Monitor: expires by itself after timeout_ms (default 5 min, cap 1 h) + this grace. */
const MONITOR_DEFAULT_TIMEOUT_MS = 300_000;
const MONITOR_MAX_TIMEOUT_MS = 3_600_000;
const EXPIRY_GRACE_MS = 60_000;
/** Tolerance between the transcript clock and the process start in the record. */
const PROCESS_START_SLACK_MS = 2_000;
/** Ended ids are kept (so as not to revive a job when re-reading the transcript or merging the start of the file). */
const MAX_ENDED = 2_000;
/** A repeated notification (queue -> message) up to this time after the end is still "of the same ending". */
const RECENT_END_MS = 120_000;

/** Tracks the shells of one session and reports their ends; every change goes through its methods. */
export class ShellTracker {
  private jobs = new Map<string, TrackedShell>();
  private taskToTool = new Map<string, string>();
  /** tool_use id / task id already ended -> when. */
  private ended = new Map<string, number>();
  /** Launches whose tool_use is not in the window read (matched when merging the start of the file). */
  private orphanLaunches = new Map<string, { taskId?: string; at: number }>();
  /** Ids of shells whose end was already reported (notification/TaskStop) -> when. */
  private reported = new Map<string, number>();

  get size(): number {
    return this.jobs.size;
  }

  /** Bash/Monitor called. Ignores what already ended (re-reading the transcript). */
  start(owner: string, shell: ShellStart): void {
    if (this.jobs.has(shell.toolUseId) || this.ended.has(shell.toolUseId)) return;
    const job: TrackedShell = {
      owner,
      toolUseId: shell.toolUseId,
      label: shell.label,
      background: shell.background,
      kind: shell.kind,
      startedAt: shell.at,
      requestedAt: shell.at,
    };
    if (shell.command) job.command = shell.command;
    if (shell.timeoutMs !== undefined) job.timeoutMs = shell.timeoutMs;
    this.jobs.set(shell.toolUseId, job);
    const orphan = this.orphanLaunches.get(shell.toolUseId);
    if (orphan) {
      this.orphanLaunches.delete(shell.toolUseId);
      this.launch(job, orphan.taskId, orphan.at);
    }
  }

  /**
   * tool_result of Bash/Monitor. With a background task id (or if it was already in the background), the job
   * now waits for the notification; otherwise (foreground ended, error, refusal) it leaves the list.
   */
  result(toolUseId: string, opts: { taskId?: string; error: boolean; at: number }): void {
    const job = this.jobs.get(toolUseId);
    if (!job) {
      if (opts.taskId && !opts.error && !this.ended.has(toolUseId)) {
        this.orphanLaunches.set(toolUseId, { taskId: opts.taskId, at: opts.at });
        if (this.orphanLaunches.size > 256) this.orphanLaunches.delete(this.orphanLaunches.keys().next().value as string);
      }
      return;
    }
    if (opts.error || (!job.background && !opts.taskId)) {
      this.remove(job, opts.at);
      return;
    }
    this.launch(job, opts.taskId, opts.at);
  }

  private launch(job: TrackedShell, taskId: string | undefined, timestamp: number): void {
    if (taskId && this.ended.has(taskId)) {
      this.remove(job, timestamp);
      return;
    }
    // Requested in the background: it really starts at the launch (after a possible approval). Sent to the
    // background in the middle of execution (foreground): keeps counting from the beginning.
    if (job.background) job.startedAt = Math.max(job.startedAt, timestamp);
    job.background = true;
    delete job.held;
    if (taskId) {
      job.taskId = taskId;
      this.taskToTool.set(taskId, job.toolUseId);
    }
  }

  private find(ref: ShellRef): TrackedShell | undefined {
    if (ref.toolUseId) {
      const found = this.jobs.get(ref.toolUseId);
      if (found) return found;
    }
    if (ref.taskId) {
      const tool = this.taskToTool.get(ref.taskId);
      if (tool) return this.jobs.get(tool);
    }
    return undefined;
  }

  private markEnded(id: string | undefined, timestamp: number): void {
    if (!id) return;
    this.ended.delete(id);
    this.ended.set(id, timestamp);
    if (this.ended.size > MAX_ENDED) this.ended.delete(this.ended.keys().next().value as string);
  }

  private remove(job: TrackedShell, timestamp: number): void {
    this.jobs.delete(job.toolUseId);
    if (job.taskId) this.taskToTool.delete(job.taskId);
    this.markEnded(job.toolUseId, timestamp);
    this.markEnded(job.taskId, timestamp);
  }

  /** <task-notification>: returns the end (only once) of a known job. */
  notify(ref: ShellRef & { status?: string; summary?: string; at: number }): ShellFinish | undefined {
    const job = this.find(ref);
    if (!job) {
      // Unknown (subagent, or the tool_use was before the window read): remember it so it is not revived.
      if (isTerminalStatus(ref.status)) {
        this.markEnded(ref.toolUseId, ref.at);
        this.markEnded(ref.taskId, ref.at);
      }
      return undefined;
    }
    const outcome = notificationOutcome(job.kind, ref.status, ref.summary);
    if (!outcome) return undefined;
    this.remove(job, ref.at);
    this.markReported(job, ref.at);
    const fin: ShellFinish = { job, outcome, at: ref.at };
    if (ref.summary) fin.summary = ref.summary;
    return fin;
  }

  private markReported(job: TrackedShell, timestamp: number): void {
    for (const id of [job.toolUseId, job.taskId]) {
      if (!id) continue;
      this.reported.set(id, timestamp);
      if (this.reported.size > 256) this.reported.delete(this.reported.keys().next().value as string);
    }
  }

  /** TaskStop/KillShell/KillBash accepted. */
  stop(taskId: string, timestamp: number): ShellFinish | undefined {
    const job = this.find({ taskId, toolUseId: taskId });
    if (!job) {
      this.markEnded(taskId, timestamp);
      return undefined;
    }
    this.remove(job, timestamp);
    this.markReported(job, timestamp);
    return { job, outcome: 'killed', at: timestamp };
  }

  /** End of turn or interruption: no foreground command keeps running. */
  endForeground(owner: string | undefined, timestamp: number): void {
    for (const job of [...this.jobs.values()])
      if (!job.background && (owner === undefined || job.owner === owner)) this.remove(job, timestamp);
  }

  /**
   * The session waits for approval (record 'waiting'): foreground commands have not started yet —
   * they leave the list and their clock restarts when the wait ends.
   */
  holdForeground(waiting: boolean, now: number): void {
    for (const job of this.jobs.values()) {
      if (job.background) continue;
      if (waiting) {
        job.held = true;
        job.startedAt = Math.max(job.startedAt, now);
      } else delete job.held;
    }
  }

  /**
   * Has the end of this shell been reported a moment ago (e.g. the queue warned and now the same notification is
   * delivered to the agent)? Only applies to tracked shells (not to subagents).
   */
  reportedRecently(ref: ShellRef, timestamp: number): boolean {
    for (const id of [ref.toolUseId, ref.taskId]) {
      const reportedAt = id ? this.reported.get(id) : undefined;
      if (reportedAt !== undefined && Math.abs(timestamp - reportedAt) <= RECENT_END_MS) return true;
    }
    return false;
  }

  /**
   * Discards what cannot be running: more than 24 h old, older than the current Claude Code process
   * (shells die with it — e.g. a resumed session) and monitors past their own timeout.
   */
  prune(now: number, processStart?: number): boolean {
    let changed = false;
    for (const job of [...this.jobs.values()]) {
      let drop = now - job.requestedAt > SHELL_MAX_AGE_MS;
      if (processStart !== undefined && job.requestedAt < processStart - PROCESS_START_SLACK_MS) drop = true;
      if (job.kind === 'monitor') {
        const limit = Math.min(job.timeoutMs ?? MONITOR_DEFAULT_TIMEOUT_MS, MONITOR_MAX_TIMEOUT_MS);
        if (now - job.startedAt > limit + EXPIRY_GRACE_MS) drop = true;
      }
      if (drop) {
        this.remove(job, now);
        changed = true;
      }
    }
    return changed;
  }

  /** Is there a background Bash running (started less than `maxAgeMs` ago)? Monitors do not count (as in Claude Code). */
  hasBackgroundShell(now: number, maxAgeMs = SHELL_FALLBACK_MAX_AGE_MS): boolean {
    for (const job of this.jobs.values()) if (job.background && job.kind === 'shell' && now - job.startedAt < maxAgeMs) return true;
    return false;
  }

  /** Is there a background Bash the agent may be waiting for (neither long-running, nor too old)? */
  awaitsBackgroundShell(now: number): boolean {
    for (const job of this.jobs.values()) {
      if (job.background && job.kind === 'shell' && now - job.startedAt < SHELL_LONG_RUNNING_MS && !isLongRunningCommand(job.command))
        return true;
    }
    return false;
  }

  /**
   * The record (version that writes "shell") says that no background shell is running: what is left here
   * lost the notification. Discards the background Bash (monitors are not part of this Claude Code count).
   */
  dropBackgroundShells(now: number): boolean {
    let changed = false;
    for (const job of [...this.jobs.values()]) {
      if (!job.background || job.kind !== 'shell') continue;
      this.remove(job, now);
      changed = true;
    }
    return changed;
  }

  /** Visible jobs (without the foreground ones awaiting approval), from oldest to newest. */
  list(): TrackedShell[] {
    return [...this.jobs.values()]
      .filter((shellJob) => !shellJob.held)
      .sort((first, second) => first.startedAt - second.startedAt || first.toolUseId.localeCompare(second.toolUseId));
  }

  /**
   * Background jobs that were left open at the start of the file (read after the end window): they join,
   * unless the window has already shown their end.
   */
  merge(jobs: readonly TrackedShell[]): boolean {
    let changed = false;
    for (const saved of jobs) {
      if (
        !saved.background ||
        this.jobs.has(saved.toolUseId) ||
        this.ended.has(saved.toolUseId) ||
        (saved.taskId && this.ended.has(saved.taskId))
      )
        continue;
      const job: TrackedShell = { ...saved };
      this.jobs.set(job.toolUseId, job);
      const orphan = this.orphanLaunches.get(job.toolUseId);
      if (orphan) {
        this.orphanLaunches.delete(job.toolUseId);
        this.launch(job, orphan.taskId, orphan.at);
      } else if (job.taskId) this.taskToTool.set(job.taskId, job.toolUseId);
      changed = true;
    }
    return changed;
  }

  /** Background jobs still open (to merge the start of the file). */
  openBackground(): TrackedShell[] {
    return [...this.jobs.values()].filter((entry) => entry.background).map((entry) => ({ ...entry }));
  }
}
