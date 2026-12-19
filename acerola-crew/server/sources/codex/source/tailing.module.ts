// Reading the rollout of each Codex thread (source.module.ts): finding the file, opening it (start + tail scanned backwards),
// following it as it grows, the status the lines leave behind and the start of a large file, read in the background.
import { tr } from '../../../../shared/i18n.module';
import type { AgentStatus } from '../../../../shared/types.type';
import { errMsg, log } from '../../../log.module';
import type { Office } from '../../../model/office.module';
import { reportShellDone } from '../../shells.module';
import { FileTail } from '../../tail.module';
import { readRolloutHead, samePath } from '../files.module';
import { scanBackward } from '../reader.module';
import { createCodexState, parseRolloutLine, type RolloutMeta } from '../rollout/rollout.util';
import { createShellScan } from '../shells.util';
import { LEGACY_WORKING_MS, PREFIX_HISTORY, QUESTION_WAIT, WORKING_QUIET_MS } from './limits.data';
import type { CodexPresence } from './presence.module';
import { boundaryAfter, lastLineAt, scanPrefix } from './scan.util';
import type { CodexLineApplier } from './signals.module';
import type { CodexShells } from './shells.module';
import type { CodexOfficeSync } from './sync.module';
import type { CodexSourceOptions, ThreadTracker } from './types.util';
import type { CodexWatchers } from './watch.module';

/** What the rollout reader uses from the source. */
export interface TailingDeps {
  opts: CodexSourceOptions;
  threads: Map<string, ThreadTracker>;
  now: () => number;
  /** Minimum bytes read from the end of a rollout when it opens. */
  tailBytes: number;
  sync: CodexOfficeSync;
  applier: CodexLineApplier;
  shells: CodexShells;
  watchers: CodexWatchers;
  presence: CodexPresence;
  isStopped: () => boolean;
  /** Opens a rollout (the source's entry point, which tests observe); it ends in this class's `load`. */
  load: (thread: ThreadTracker, path: string) => void;
}

/** The earlier of two optional times (undefined only when both are). */
function earliest(current: number | undefined, other: number | undefined): number | undefined {
  if (other === undefined) return current;
  return current === undefined || other < current ? other : current;
}

/** How many reads of one rollout a single `pump` does at most. */
const MAX_READS_PER_PUMP = 4;

/** Finds, opens and follows the rollout of each Codex thread, and keeps the tracker's state in line with what it reads. */
export class CodexTailing {
  private prefixChain: Promise<void> = Promise.resolve();

  constructor(private readonly deps: TailingDeps) {}

  private get office(): Office {
    return this.deps.opts.office;
  }

  /** Waits for the reads of the rollouts' starts (tests). */
  idle(): Promise<void> {
    return this.prefixChain;
  }

  /**
   * One rollout line: shells, signals and activities; live, the end of a process becomes 'ShellDone' on its owner (or on the
   * main agent, if the owner has already delivered or left).
   */
  private take(thread: ThreadTracker, line: string, live: boolean): void {
    const lineResult = parseRolloutLine(thread.state, line, { idPrefix: thread.key, now: this.deps.now() });
    const fins = this.deps.shells.trackShells(thread, line, lineResult);
    this.deps.applier.apply(thread, lineResult, live);
    if (!live || !fins) return;
    const root = this.deps.shells.treeKey(thread);
    for (const fin of fins) reportShellDone(this.office, root, fin, true);
    this.deps.sync.refreshShells(root);
  }

  /** Finds the rollout (no rush: at most every 3 s per thread) and reads what is new. */
  pump(thread: ThreadTracker, boot: boolean): void {
    if (this.findRollout(thread, boot)) return;
    if (!thread.tail) return;
    for (let i = 0; i < MAX_READS_PER_PUMP; i++) if (!this.readStep(thread)) break;
  }

  /** Looks for the thread's rollout when it is time; true when it opened a new file (the read is done by the load). */
  private findRollout(thread: ThreadTracker, boot: boolean): boolean {
    const now = this.deps.now();
    if (now < thread.nextResolveAt) return false;
    thread.nextResolveAt = now + (boot ? 0 : 3_000);
    const path = thread.acc.index.find(thread.threadId);
    if (path && !samePath(path, thread.tail?.path)) {
      this.deps.load(thread, path);
      return true;
    }
    if (!path && !thread.tail && thread.acc.index.isCompressedOnly(thread.threadId)) {
      log.warnOnce('codex-zst', tr('Codex: há conversas compactadas (.jsonl.zst) que o Crew ainda não lê; elas ficam sem detalhes.'));
    }
    return false;
  }

  /** One read of the tail; true when there is more to read right away. */
  private readStep(thread: ThreadTracker): boolean {
    const tail = thread.tail!;
    let readResult;
    try {
      readResult = tail.read();
    } catch (err) {
      log.warnOnce(`codex-read:${thread.key}`, tr('Codex: rollout de {0} ilegível ({1}).', [thread.key, errMsg(err)]));
      return false;
    }
    if (readResult.missing) {
      // Deleted or moved (archived, compacted): look for it again.
      this.deps.watchers.unwatch(thread);
      delete thread.tail;
      delete thread.rolloutPath;
      thread.nextResolveAt = 0;
      return false;
    }
    // New write = the file grew past what was already seen (the mtime does not follow writes on Windows).
    if (tail.size > (thread.sizeSeen ?? 0)) {
      thread.sizeSeen = tail.size;
      thread.lastWriteAt = Math.max(thread.lastWriteAt ?? 0, this.deps.now());
    }
    if (readResult.reset) {
      // Rewritten at the same path (e.g. codex migrate-rollouts): re-read as history.
      this.deps.load(thread, tail.path);
      return false;
    }
    for (const line of readResult.lines) this.take(thread, line, true);
    this.reviveIfOpen(thread);
    if (readResult.lines.length) this.deps.sync.applySummary(thread);
    return readResult.more;
  }

  /**
   * Opens the rollout: the start (session_meta, title) and, from the end backwards, at least `tailBytes` and up to the turn
   * boundary (the open turn may be several MB from the end; a fixed window would show 'idle' in the middle of the work). The
   * tail continues from where the scan stopped: the last line still without `\n` is left for it, which delivers it once it
   * completes. The start before the scan is read in the background (numbers, title and the long timeline).
   */
  load(thread: ThreadTracker, path: string): void {
    this.deps.watchers.unwatch(thread);
    const head = readRolloutHead(path);
    if (head.meta) this.setMeta(thread, head.meta);
    const tail = new FileTail(path);
    tail.seekEnd(); // pins the file (inode) and its size before the scan
    const scan = scanBackward(path, {
      size: tail.size,
      isBoundary: boundaryAfter(this.deps.tailBytes),
      maxBytes: this.deps.opts.scanMaxBytes,
    });
    tail.offset = scan.end;
    thread.tail = tail;
    thread.rolloutPath = path;
    thread.sizeSeen = tail.size;
    thread.state = createCodexState(head.meta);
    thread.shellScan = createShellScan();
    if (head.title) thread.state.title = head.title;
    thread.backlog = [];
    for (const line of scan.lines) this.take(thread, line, false);
    thread.lastWriteAt = lastLineAt(scan.lines) ?? thread.state.lastAt;
    this.afterLoad(thread, path);
    if (scan.start > 0) this.queuePrefix(thread, path, scan.start, scan.hitBoundary);
  }

  /** The thread after its rollout was read: status, turn state, what goes to the office and the file watcher. */
  private afterLoad(thread: ThreadTracker, path: string): void {
    this.settleStatus(thread);
    // The turn state on open: the parallel channel releases the thread that subscribed at boot and whose turn has already closed.
    this.deps.sync.turnTo(thread, thread.state.turnOpen === true);
    if (thread.inOffice) {
      this.deps.sync.flushBacklog(thread);
      this.deps.sync.statusToOffice(thread);
    }
    this.deps.sync.applySummary(thread);
    this.deps.watchers.watchFile(thread, path);
  }

  /** Applies the session_meta: an internal thread stays out; one with a parent is a subagent (and leaves if it entered as a main). */
  setMeta(thread: ThreadTracker, meta: RolloutMeta): void {
    thread.meta = meta;
    if (meta.internal) thread.kind = 'internal';
    else if (meta.parentThreadId) {
      if (thread.kind === 'main' && thread.inOffice) {
        // It showed up as an open session (no rollout yet) and is a subagent: it leaves and comes back as a subagent.
        this.office.closeMain(thread.key);
        thread.inOffice = false;
      }
      thread.kind = 'sub';
      thread.parentThreadId = meta.parentThreadId;
    }
  }

  /** Status the rollout state says: an open turn (or a recent write, in old legacy without turn events) is 'working'. */
  private statusFromState(thread: ThreadTracker): AgentStatus {
    const state = thread.state;
    if (state.turnOpen !== undefined) return state.turnOpen ? 'working' : 'idle';
    return state.lastAt !== undefined && this.deps.now() - state.lastAt < LEGACY_WORKING_MS ? 'working' : 'idle';
  }

  /**
   * Status after reading the rollout: an open turn (or, in old legacy without turn events, a recent write) is 'working';
   * without a held lock, an open turn with no write for WORKING_QUIET_MS is taken as dead. A newer status coming from a hook wins.
   */
  private settleStatus(thread: ThreadTracker): void {
    const timestamp = thread.state.lastAt ?? 0;
    if (timestamp < thread.statusAt) return;
    let status = this.statusFromState(thread);
    const quietFor = this.deps.now() - Math.max(thread.lastWriteAt ?? 0, timestamp);
    if (status === 'working' && !this.deps.presence.lockHeld(thread) && quietFor > WORKING_QUIET_MS) status = 'idle';
    // Open turn with a request_user_input without output: waiting for your answer.
    const asking = status === 'working' && thread.state.asking.size > 0;
    thread.status = asking ? 'waiting' : status;
    thread.statusAt = timestamp;
    if (asking) thread.waitingFor = QUESTION_WAIT;
    else delete thread.waitingFor;
  }

  /**
   * End of a read: a turn that moved again while the tracker was idle and is still open leaves 'idle' (working, or waiting
   * for the answer if a question is open). The final reply and the task_complete read together after a Stop close the turn
   * before that: the agent does not come back because of one line (nor delivers twice).
   */
  private reviveIfOpen(thread: ThreadTracker): void {
    const timestamp = thread.reviveAt;
    if (timestamp === undefined) return;
    delete thread.reviveAt;
    if (thread.status !== 'idle' || thread.state.turnOpen !== true) return;
    if (thread.state.asking.size) this.deps.sync.decideQuestion(thread, timestamp, true);
    else this.deps.sync.decide({ thread, status: 'working', timestamp, waitingFor: undefined, live: true });
  }

  /**
   * Start of a large rollout (the bytes before the scan, not overlapping it): numbers, title and the long timeline. The status
   * only comes out here when the scan hit the ceiling without finding the turn boundary (`hitBoundary` false): since no boundary
   * came after, the turn ends as the start left it. A boundary read live in the meantime wins.
   */
  private queuePrefix(thread: ThreadTracker, path: string, end: number, hitBoundary: boolean): void {
    const state = thread.state;
    this.prefixChain = this.prefixChain
      .then(async () => {
        if (this.deps.isStopped()) return;
        const prefix = await scanPrefix({ path, end, idPrefix: thread.key, keep: PREFIX_HISTORY, now: this.deps.now() });
        if (this.deps.threads.get(thread.key) !== thread || thread.state !== state) return;
        this.mergePrefix(thread, prefix.state, hitBoundary);
        this.deps.sync.applySummary(thread);
        if (thread.inOffice) this.office.mergeHistory(thread.key, prefix.activities);
      })
      .catch((err) => log.warnOnce(`codex-prefix:${path}`, tr('Codex: não foi possível ler o início de um rollout ({0}).', [errMsg(err)])));
  }

  /** Adds what the start of the file says (numbers, title, model, tasks, first time and, if needed, the turn state). */
  private mergePrefix(thread: ThreadTracker, from: ThreadTracker['state'], hitBoundary: boolean): void {
    const state = thread.state;
    state.stats.toolCalls += from.stats.toolCalls;
    state.stats.subagents += from.stats.subagents;
    state.title ??= from.title;
    state.model ??= from.model;
    if (!state.tasks.length && from.tasks.length) state.tasks = from.tasks;
    state.firstAt = earliest(state.firstAt, from.firstAt);
    if (!hitBoundary && state.turnOpen === undefined && from.turnOpen !== undefined) this.adoptTurnState(thread, from.turnOpen);
  }

  /** The turn state the start of the file left: the status follows it, and the parallel channel and the office are told. */
  private adoptTurnState(thread: ThreadTracker, turnOpen: boolean): void {
    thread.state.turnOpen = turnOpen;
    this.settleStatus(thread);
    this.deps.sync.turnTo(thread, turnOpen);
    this.deps.sync.statusToOffice(thread);
  }
}
