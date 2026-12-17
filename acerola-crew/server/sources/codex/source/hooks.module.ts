// Events of the Codex hooks in the source (source.ts; they arrive through its applyHookEvent, inside its try/catch): the
// account and the thread of each event, the presence that the hook gives the thread and the status edges it advances to the
// files. The edges (decide, reconcile, turnTo), the rollout read (pump) and the next cycle (schedule) belong to the source.
import { realpathSync } from 'node:fs';
import { basename, resolve, sep } from 'node:path';
import { parseRolloutName, samePath } from '../files.module';
import { isThreadId } from '../rollout/rollout.util';
import { str } from './hooks/fields.util';
import { HOOK_HANDLERS, type HookHost } from './hooks/handlers.module';
import { newTracker, type CodexAccount, type ThreadTracker } from './types.util';

export type { HookHost } from './hooks/handlers.module';

const HOOK_EVENTS = new Set([
  'SessionStart',
  'SessionEnd',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'PermissionRequest',
  'Stop',
  'SubagentStart',
  'SubagentStop',
  'PreCompact',
  'PostCompact',
  'Interrupt',
]);

/** What `touch` needs: the account, the thread, when, and what the hook says about its folder, parent and role. */
interface TouchRequest {
  acc: CodexAccount;
  threadId: string;
  now: number;
  cwd: string | undefined;
  parent?: string;
  agentType?: string;
}

/** What an event says about who it is for: the root thread, the target and the subagent (if it is a subagent event). */
interface HookTarget {
  event: string;
  root: string;
  agent: string | undefined;
  target: string;
  agentType: string | undefined;
}

/** A hook event with everything `applyToThreads` needs to give presence and apply it. */
interface HookRequest {
  acc: CodexAccount;
  hook: HookTarget;
  input: Record<string, unknown>;
  now: number;
}

/** The subagent thread an event is about: the `agent_id` of a subagent event, or the target when it differs from the root. */
function subagentOf({ event, agent, target, root }: HookTarget): string | undefined {
  if (event === 'SubagentStart' || event === 'SubagentStop') return agent && isThreadId(agent) ? agent : undefined;
  return target !== root ? target : undefined;
}

/** The transcript the event points to: the subagent's for its stop, the root's for a root event, none for other subagent events. */
function transcriptHintOf(event: string, subId: string | undefined, input: Record<string, unknown>): string | undefined {
  if (event === 'SubagentStop') return str(input.agent_transcript_path);
  return subId ? undefined : str(input.transcript_path);
}

/** Who the event is about, or undefined when it is not a hook event we handle (unknown event, no thread, guardian). */
function readHookTarget(input: Record<string, unknown>): HookTarget | undefined {
  const event = str(input.hook_event_name);
  if (!event || !HOOK_EVENTS.has(event)) return undefined;
  const root = str(input.session_id)?.toLowerCase();
  const agent = str(input.agent_id)?.toLowerCase();
  if (!isThreadId(root)) return undefined;
  const target = agent && isThreadId(agent) ? agent : root;
  const agentType = str(input.agent_type);
  if (agentType && /guardian/i.test(agentType)) return undefined;
  return { event, root, agent, target, agentType };
}

/** The path resolved, or as it came when it cannot be resolved. */
function normalizedPath(filePath: string): string {
  try {
    return resolve(filePath);
  } catch {
    return filePath;
  }
}

/** Whether the path is inside the account's folder (or its config folder). */
function insideAccount(normalized: string, candidate: CodexAccount): boolean {
  return normalized.startsWith(normalizedPath(candidate.dir) + sep) || normalized.startsWith(normalizedPath(candidate.configDir) + sep);
}

/** Records on the tracker what the hook says: when it was seen, its folder, its parent and its role. */
function markHookPresence(tracker: ThreadTracker, { now, cwd, parent, agentType }: TouchRequest): void {
  tracker.lastHookAt = now;
  delete tracker.missingSince;
  if (tracker.endedAt !== undefined && now > tracker.endedAt) delete tracker.endedAt;
  if (cwd) tracker.hookCwd ??= cwd;
  if (parent && !tracker.meta && tracker.kind === 'main') {
    tracker.kind = 'sub';
    tracker.parentThreadId = parent;
  }
  if (agentType) tracker.hookRole ??= agentType;
}

/** Applies the Codex hook events to the source: account, thread, presence and status. */
export class CodexHooks {
  constructor(private readonly src: HookHost) {}

  hookEvent(account: string | undefined, input: Record<string, unknown>): boolean {
    const hook = readHookTarget(input);
    if (!hook) return false;
    const acc = this.accountFor(account, input, hook.target);
    if (!acc) return false;
    const now = this.src.now();
    if (hook.event === 'SessionEnd') return this.endSession(acc, hook.root, now);
    return this.applyToThreads({ acc, hook, input, now });
  }

  /** SessionEnd: marks the root thread as ended and moves it to idle; false if the thread is not known. */
  private endSession(acc: CodexAccount, root: string, now: number): boolean {
    const endedThread = this.src.threads.get(`${acc.id}:${root}`);
    if (!endedThread) return false;
    endedThread.endedAt = now;
    delete endedThread.lastHookAt;
    this.src.turnTo(endedThread, false);
    this.src.reconcile(endedThread, now);
    this.src.schedule();
    return true;
  }

  /** Gives presence to the root thread and the subagent of the event, and applies what the event does to the thread. */
  private applyToThreads({ acc, hook, input, now }: HookRequest): boolean {
    const { event, root, agentType } = hook;
    const cwd = str(input.cwd);
    // Subagent: the child thread comes in agent_id (the parent, until we know it from session_meta, is the root).
    const subId = subagentOf(hook);
    const isSubEvent = hook.target !== root || event === 'SubagentStart' || event === 'SubagentStop';
    if (isSubEvent && !subId) return false;
    const rootT = this.touch({ acc, threadId: root, now, cwd });
    const thread = subId ? this.touch({ acc, threadId: subId, now, cwd, parent: root, agentType }) : rootT;
    this.hintTranscript(acc, subId ?? root, transcriptHintOf(event, subId, input));
    this.src.reconcile(rootT, now, 'hook');
    HOOK_HANDLERS[event]?.(this.src, { input, now, thread, rootT });
    if (thread !== rootT) this.src.reconcile(thread, now, 'hook');
    return true;
  }

  /** Tracker of the thread (created if needed), with the presence given by the hook. */
  touch(request: TouchRequest): ThreadTracker {
    const key = `${request.acc.id}:${request.threadId}`;
    let tracker = this.src.threads.get(key);
    if (!tracker) {
      tracker = newTracker(request.acc, request.threadId);
      this.src.threads.set(key, tracker);
    }
    markHookPresence(tracker, request);
    if (tracker.inOffice && !this.src.opts.office.has(tracker.key)) tracker.inOffice = false;
    this.src.pump(tracker, false);
    return tracker;
  }

  /** The hook's `transcript_path`, if it is a rollout inside the account's folder (in Docker it belongs to the host: it does not work). */
  hintTranscript(acc: CodexAccount, threadId: string, path: string | undefined): void {
    if (!path) return;
    const tracker = this.src.threads.get(`${acc.id}:${threadId}`);
    try {
      const real = realpathSync(path);
      const root = realpathSync(acc.dir);
      if (!real.startsWith(root + sep) || parseRolloutName(basename(real))?.threadId !== threadId) return;
      if (samePath(real, tracker?.tail?.path)) return;
      acc.index.hint(threadId, real);
      // Reverted thread: the hook already points to the new rollout; the open one is the abandoned one.
      if (tracker?.tail) this.src.load(tracker, real);
      else if (tracker) tracker.nextResolveAt = 0;
    } catch {
      // does not exist here (Docker) or has not been created yet
    }
  }

  /** The account named by the event: by id, by folder (absolute path) or, last, by the folder's name. */
  private accountByName(account: string): CodexAccount | undefined {
    const accounts = this.src.accs();
    const byId = accounts.find((candidate) => candidate.id === account);
    if (byId) return byId;
    const abs = normalizedPath(account);
    return accounts.find((candidate) => normalizedPath(candidate.dir) === abs || normalizedPath(candidate.configDir) === abs);
  }

  /** The account whose folder holds the `transcript_path` or the `agent_transcript_path` of the event. */
  private accountByTranscript(input: Record<string, unknown>): CodexAccount | undefined {
    for (const raw of [str(input.transcript_path), str(input.agent_transcript_path)]) {
      if (!raw) continue;
      const normalized = normalizedPath(raw);
      const byPath = this.src.accs().find((candidate) => insideAccount(normalized, candidate));
      if (byPath) return byPath;
    }
    return undefined;
  }

  /**
   * Account of an event: `account` (id or folder), otherwise the one of the `transcript_path`, otherwise the one that already
   * knows the thread; with a single account, that one.
   */
  accountFor(account: string | undefined, input: Record<string, unknown>, threadId: string): CodexAccount | undefined {
    const named = account ? this.accountByName(account) : undefined;
    if (named) return named;
    const byTranscript = this.accountByTranscript(input);
    if (byTranscript) return byTranscript;
    const known = this.src.accs().filter((candidate) => this.src.threads.has(`${candidate.id}:${threadId}`));
    if (known.length === 1) return known[0];
    if (account) {
      const byFolderName = this.src
        .accs()
        .find((candidate) => basename(candidate.dir) === basename(account) || basename(candidate.configDir) === basename(account));
      if (byFolderName) return byFolderName;
    }
    return this.src.accs().length === 1 ? this.src.accs()[0] : undefined;
  }
}
