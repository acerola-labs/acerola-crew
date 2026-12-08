// Links between the Codex threads (source.ts): the parent of each subagent in the office (the direct one or the root of the
// tree), the depth and the project of each thread. No state of its own: it reads the threads and the office from the source.
import type { CodexSourceOptions, ThreadTracker } from './source-types.util';

/** Works out the parent, depth, root and project of each Codex thread, from the trackers and the office. */
export class CodexThreadTree {
  constructor(
    private readonly threads: Map<string, ThreadTracker>,
    private readonly opts: Pick<CodexSourceOptions, 'office'>,
  ) {}

  /**
   * Parent of the subagent in the office: the direct parent while it is there and has not delivered, or while it can still
   * enter (the sub waits for it); otherwise (a grandchild whose parent has already finished or left) the root of the tree, if
   * it is there. With neither of them, the direct parent (the sub waits).
   */
  parentKey(thread: ThreadTracker): string | undefined {
    if (!thread.parentThreadId) return undefined;
    const direct = `${thread.acc.id}:${thread.parentThreadId}`;
    if (this.activeInOffice(direct) || !this.parentDone(direct)) return direct;
    const root = this.rootKey(thread);
    return root && root !== direct && this.opts.office.has(root) ? root : direct;
  }

  /**
   * The direct parent has already delivered or left: no tracker (closed), delivered or ended in the office, or read and idle
   * outside it (it finished before entering). A parent that is present and can still enter (working, or with the rollout not
   * read yet) does not count as finished.
   */
  parentDone(key: string): boolean {
    const parent = this.threads.get(key);
    if (!parent) return true;
    if (this.opts.office.has(key)) return this.opts.office.isSubDone(key);
    return parent.subDone || (parent.meta !== undefined && parent.status === 'idle');
  }

  /** Ancestors of the subagent among the known threads (1 = child of the root, 2 = grandchild); the parent comes before the grandchild. */
  depthOf(thread: ThreadTracker): number {
    let depth = 0;
    for (let current: ThreadTracker | undefined = thread; current?.parentThreadId && depth < 8; depth++) {
      current = this.threads.get(`${current.acc.id}:${current.parentThreadId}`);
    }
    return depth;
  }

  /** Root of the tree: session_meta.session_id (the root thread), from the subagent itself or from its parent. */
  rootKey(thread: ThreadTracker): string | undefined {
    const parent = thread.parentThreadId ? this.threads.get(`${thread.acc.id}:${thread.parentThreadId}`) : undefined;
    const root = thread.meta?.sessionId ?? parent?.meta?.sessionId;
    return root ? `${thread.acc.id}:${root.toLowerCase()}` : undefined;
  }

  /** In the office and still active (neither finished nor ended). */
  activeInOffice(key: string): boolean {
    return this.opts.office.has(key) && !this.opts.office.isSubDone(key);
  }

  /** Known project of the thread (session_meta or hook). */
  cwdOf(thread: ThreadTracker): string | undefined {
    return thread.meta?.cwd ?? thread.hookCwd;
  }
}
