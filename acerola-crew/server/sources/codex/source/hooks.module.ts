// Events of the Codex hooks in the source (source.ts; they arrive through its applyHookEvent, inside its try/catch): the
// account and the thread of each event, the presence that the hook gives the thread and the status edges it advances to the
// files. The edges (decide, reconcile, turnTo), the rollout read (pump) and the next cycle (schedule) belong to the source.
import { realpathSync } from 'node:fs';
import { basename, resolve, sep } from 'node:path';
import { codexApprovalReason } from '../../../../shared/activity/activity.module';
import type { Activity, AgentStatus } from '../../../../shared/types.type';
import { networkTarget } from '../../../permissions/codex.util';
import { parseRolloutName, samePath } from '../files.module';
import { codexAgentPath, describeCodexTool, isThreadId } from '../rollout/rollout.util';
import { newTracker, type CodexAccount, type CodexSourceOptions, type ThreadTracker } from './types.util';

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

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function rec(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/** The part of the Codex source that the hook handlers use: the accounts (read at the time of the call), the threads and the state machine. */
export interface HookHost {
  readonly opts: Pick<CodexSourceOptions, 'office'>;
  readonly threads: Map<string, ThreadTracker>;
  now(): number;
  accs(): CodexAccount[];
  schedule(): void;
  pump(tracker: ThreadTracker, boot: boolean): void;
  load(tracker: ThreadTracker, path: string): void;
  turnTo(tracker: ThreadTracker, open: boolean): void;
  reconcile(tracker: ThreadTracker, now: number, via?: 'lock' | 'recent' | 'hook'): void;
  decide(tracker: ThreadTracker, status: AgentStatus, at: number, waitingFor: string | undefined, live: boolean): void;
}

/** Applies the Codex hook events to the source: account, thread, presence and status. */
export class CodexHooks {
  constructor(private readonly src: HookHost) {}

  hookEvent(account: string | undefined, input: Record<string, unknown>): boolean {
    const event = str(input.hook_event_name);
    if (!event || !HOOK_EVENTS.has(event)) return false;
    const root = str(input.session_id)?.toLowerCase();
    const agent = str(input.agent_id)?.toLowerCase();
    if (!isThreadId(root)) return false;
    const target = agent && isThreadId(agent) ? agent : root;
    const agentType = str(input.agent_type);
    if (agentType && /guardian/i.test(agentType)) return false;
    const acc = this.accountFor(account, input, target);
    if (!acc) return false;
    const now = this.src.now();
    const cwd = str(input.cwd);
    const office = this.src.opts.office;

    if (event === 'SessionEnd') {
      const endedThread = this.src.threads.get(`${acc.id}:${root}`);
      if (!endedThread) return false;
      endedThread.endedAt = now;
      delete endedThread.lastHookAt;
      this.src.turnTo(endedThread, false);
      this.src.reconcile(endedThread, now);
      this.src.schedule();
      return true;
    }

    // Subagent: the child thread comes in agent_id (the parent, until we know it from session_meta, is the root).
    const isSubEvent = target !== root || event === 'SubagentStart' || event === 'SubagentStop';
    const subId =
      event === 'SubagentStart' || event === 'SubagentStop'
        ? agent && isThreadId(agent)
          ? agent
          : undefined
        : target !== root
          ? target
          : undefined;
    if (isSubEvent && !subId) return false;
    const rootT = this.touch(acc, root, now, cwd);
    const thread = subId ? this.touch(acc, subId, now, cwd, root, agentType) : rootT;
    this.hintTranscript(
      acc,
      subId ?? root,
      event === 'SubagentStop' ? str(input.agent_transcript_path) : subId ? undefined : str(input.transcript_path),
    );
    this.src.reconcile(rootT, now, 'hook');

    switch (event) {
      case 'SubagentStart':
        thread.hookSpawned = true;
        this.src.decide(thread, 'working', now, undefined, true);
        break;
      case 'SubagentStop':
        this.src.decide(thread, 'idle', now, undefined, true);
        break;
      case 'UserPromptSubmit':
      case 'PostToolUse':
      case 'PreCompact':
      case 'PostCompact':
        this.src.decide(thread, 'working', now, undefined, true);
        break;
      case 'PreToolUse': {
        this.src.decide(thread, 'working', now, undefined, true);
        if (thread !== rootT) this.src.reconcile(thread, now, 'hook');
        const toolName = str(input.tool_name) ?? 'ferramenta';
        const toolInput = rec(input.tool_input) ?? {};
        // Caller (the destination of send_message): the root thread is "/root"; the subagent, its path from session_meta.
        const { desc, tool } = describeCodexTool(toolName, toolInput, undefined, {
          agentPath: thread === rootT ? '/root' : codexAgentPath(thread.meta),
        });
        const id = str(input.tool_use_id);
        const act: Activity = { id: `${thread.key}#${id ?? `hook${now.toString(36)}`}`, at: now, ...desc, tool };
        if (thread.inOffice) office.addActivity(thread.key, act, true);
        break;
      }
      case 'PermissionRequest': {
        const toolName = str(input.tool_name) ?? 'ferramenta';
        this.src.decide(thread, 'waiting', now, codexApprovalReason(toolName, !!networkTarget(rec(input.tool_input) ?? {})), true);
        break;
      }
      case 'Stop':
      case 'Interrupt':
        this.src.decide(thread, 'idle', now, undefined, true);
        break;
      default:
        break;
    }
    if (thread !== rootT) this.src.reconcile(thread, now, 'hook');
    return true;
  }

  /** Tracker of the thread (created if needed), with the presence given by the hook. */
  touch(acc: CodexAccount, threadId: string, now: number, cwd: string | undefined, parent?: string, agentType?: string): ThreadTracker {
    const key = `${acc.id}:${threadId}`;
    let tracker = this.src.threads.get(key);
    if (!tracker) {
      tracker = newTracker(acc, threadId);
      this.src.threads.set(key, tracker);
    }
    tracker.lastHookAt = now;
    delete tracker.missingSince;
    if (tracker.endedAt !== undefined && now > tracker.endedAt) delete tracker.endedAt;
    if (cwd) tracker.hookCwd ??= cwd;
    if (parent && !tracker.meta && tracker.kind === 'main') {
      tracker.kind = 'sub';
      tracker.parentThreadId = parent;
    }
    if (agentType) tracker.hookRole ??= agentType;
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

  /**
   * Account of an event: `account` (id or folder), otherwise the one of the `transcript_path`, otherwise the one that already
   * knows the thread; with a single account, that one.
   */
  accountFor(account: string | undefined, input: Record<string, unknown>, threadId: string): CodexAccount | undefined {
    const norm = (filePath: string) => {
      try {
        return resolve(filePath);
      } catch {
        return filePath;
      }
    };
    if (account) {
      const byId = this.src.accs().find((candidate) => candidate.id === account);
      if (byId) return byId;
      const abs = norm(account);
      const byDir = this.src.accs().find((candidate) => norm(candidate.dir) === abs || norm(candidate.configDir) === abs);
      if (byDir) return byDir;
    }
    for (const raw of [str(input.transcript_path), str(input.agent_transcript_path)]) {
      if (!raw) continue;
      const normalized = norm(raw);
      const byPath = this.src
        .accs()
        .find((candidate) => normalized.startsWith(norm(candidate.dir) + sep) || normalized.startsWith(norm(candidate.configDir) + sep));
      if (byPath) return byPath;
    }
    const known = this.src.accs().filter((candidate) => this.src.threads.has(`${candidate.id}:${threadId}`));
    if (known.length === 1) return known[0];
    if (account) {
      const byName = this.src
        .accs()
        .find((candidate) => basename(candidate.dir) === basename(account) || basename(candidate.configDir) === basename(account));
      if (byName) return byName;
    }
    return this.src.accs().length === 1 ? this.src.accs()[0] : undefined;
  }
}
