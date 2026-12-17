// Background commands of each Codex thread tree (source.ts): what each rollout line starts or ends (the detector is
// shells.ts), the release without 'ShellDone' (new turn, closed thread, SHELL_EXPIRE_MS after the end of the turn) and the
// publication to the office. The ShellTracker of each tree belongs to the source, which passes them here.
import { shellsByOwner, ShellTracker, type ShellFinish } from '../../shells.module';
import type { CodexLineResult } from '../rollout/rollout.util';
import { scanShellLine } from '../shells.util';
import type { CodexThreadTree } from './tree.module';
import type { CodexSourceOptions, ThreadTracker } from './types.util';

/**
 * Wait for the shell after the end of the turn: Codex almost never records the end of a process that outlived the turn
 * (and the end does not wake the agent), so the wait lasts this long, counted from the end of the owner's turn.
 */
export const SHELL_EXPIRE_MS = 30 * 60_000;

/** Background shells of each Codex thread tree: starts and ends them from the rollout and publishes them to the office. */
export class CodexShells {
  // quality-allow: positional constructor, called with these five arguments by codex/source/source.module.ts (outside this change)
  constructor(
    private readonly shellTrees: Map<string, ShellTracker>,
    private readonly threads: Map<string, ThreadTracker>,
    private readonly opts: Pick<CodexSourceOptions, 'office'>,
    private readonly now: () => number,
    private readonly tree: CodexThreadTree,
  ) {}

  /** Tree of the processes of a thread: its main one (session_meta.session_id), otherwise the parent, otherwise itself. */
  treeKey(thread: ThreadTracker): string {
    if (thread.kind !== 'sub') return thread.key;
    return this.tree.rootKey(thread) ?? (thread.parentThreadId ? `${thread.acc.id}:${thread.parentThreadId}` : thread.key);
  }

  /**
   * Shells of a rollout line (before its signals: the end of the turn already finds the process). The task_started
   * ends the wait for the processes of the thread itself. Returns the finishes, or undefined if nothing changed.
   */
  trackShells(thread: ThreadTracker, line: string, result: CodexLineResult): ShellFinish[] | undefined {
    if (thread.kind === 'internal') return undefined;
    const root = this.treeKey(thread);
    const dropped = result.signals.some((signal) => signal.type === 'turnStart') && this.dropShells(thread.key, root, result.at);
    const events = scanShellLine(thread.shellScan, line, { historyStart: thread.state.meta?.historyStart });
    if (!events.length) return dropped ? [] : undefined;
    let tree = this.shellTrees.get(root);
    if (!tree) this.shellTrees.set(root, (tree = new ShellTracker()));
    const fins: ShellFinish[] = [];
    // By the call_id of the start (unique), never by the session ("proc:7" repeats between threads and comes back after the
    // process dies): the id of a task already closed would make the ShellTracker discard the new process.
    for (const event of events) {
      if (event.type === 'start') {
        tree.start(thread.key, {
          toolUseId: event.callId,
          label: event.label,
          ...(event.command ? { command: event.command } : {}),
          background: true,
          kind: 'shell',
          at: result.at,
        });
        tree.result(event.callId, { error: false, at: result.at });
        continue;
      }
      const fin = tree.notify({ toolUseId: event.callId, status: event.status, summary: event.summary, at: result.at });
      if (fin) fins.push(fin);
    }
    return fins;
  }

  /** Drops, without ShellDone, the processes of an owner (new turn or closed thread). */
  dropShells(owner: string, root: string, timestamp: number): boolean {
    const tree = this.shellTrees.get(root);
    if (!tree) return false;
    let changed = false;
    for (const job of tree.list()) {
      if (job.owner !== owner) continue;
      tree.stop(job.taskId ?? job.toolUseId, timestamp);
      changed = true;
    }
    return changed;
  }

  /** Drops, without ShellDone, the processes whose owner ended the turn more than SHELL_EXPIRE_MS ago. */
  expireShells(tree: ShellTracker, now: number): void {
    for (const job of tree.list()) {
      const owner = this.threads.get(job.owner);
      if (owner && owner.status !== 'idle') continue; // turn still open: the process can end at any moment
      if (now - Math.max(job.startedAt, owner?.statusAt ?? 0) > SHELL_EXPIRE_MS) tree.stop(job.taskId ?? job.toolUseId, now);
    }
  }

  /**
   * Publishes the shells of a tree: each active subagent shows its own; those of whoever delivered or left keep running
   * and pass to the main one. Returns whether the main one has any.
   */
  publishShells(root: string): boolean {
    const tree = this.shellTrees.get(root);
    if (!tree) return false;
    this.expireShells(tree, this.now());
    const office = this.opts.office;
    const byOwner = shellsByOwner(office, root, tree.list());
    office.setShells(root, byOwner.get(root) ?? []);
    for (const thread of this.threads.values())
      if (thread.kind === 'sub' && thread.inOffice && this.treeKey(thread) === root)
        office.setShells(thread.key, byOwner.get(thread.key) ?? []);
    return byOwner.has(root);
  }
}
