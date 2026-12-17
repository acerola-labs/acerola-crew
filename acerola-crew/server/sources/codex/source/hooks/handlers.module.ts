// What each Codex hook event does to its thread: the status it moves it to, the activity of a tool call and the wait of a
// permission request. The identification of the event (account, thread, presence) is in hooks.module.ts.
import { codexApprovalReason } from '../../../../../shared/activity/activity.module';
import type { Activity } from '../../../../../shared/types.type';
import { networkTarget } from '../../../../permissions/codex.util';
import { codexAgentPath, describeCodexTool } from '../../rollout/rollout.util';
import type { StatusChange } from '../sync.module';
import type { CodexAccount, CodexSourceOptions, ThreadTracker } from '../types.util';
import { rec, str } from './fields.util';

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
  decide(change: StatusChange): void;
}

/** What a hook handler works on: the event input, the time, the thread the event is about and the root thread of its session. */
export interface HookContext {
  input: Record<string, unknown>;
  now: number;
  thread: ThreadTracker;
  rootT: ThreadTracker;
}

/** A handler for one hook event, after the thread and the presence were set. */
export type HookHandler = (host: HookHost, context: HookContext) => void;

/** A handler that moves the thread to `status` (nothing is awaited from the user). */
const moveTo =
  (status: 'working' | 'idle'): HookHandler =>
  (host, { thread, now }) =>
    host.decide({ thread, status, timestamp: now, waitingFor: undefined, live: true });

/** The tool call of a PreToolUse: the thread works, and the call becomes an activity of the agent in the office. */
const onPreToolUse: HookHandler = (host, context) => {
  const { input, now, thread, rootT } = context;
  moveTo('working')(host, context);
  if (thread !== rootT) host.reconcile(thread, now, 'hook');
  const toolName = str(input.tool_name) ?? 'ferramenta';
  const toolInput = rec(input.tool_input) ?? {};
  // Caller (the destination of send_message): the root thread is "/root"; the subagent, its path from session_meta.
  const { desc, tool } = describeCodexTool(toolName, toolInput, undefined, {
    agentPath: thread === rootT ? '/root' : codexAgentPath(thread.meta),
  });
  const id = str(input.tool_use_id);
  const act: Activity = { id: `${thread.key}#${id ?? `hook${now.toString(36)}`}`, at: now, ...desc, tool };
  if (thread.inOffice) host.opts.office.addActivity(thread.key, act, true);
};

/** A permission request: the thread waits for the user, with the reason for the tool asked. */
const onPermissionRequest: HookHandler = (host, { input, now, thread }) => {
  const toolName = str(input.tool_name) ?? 'ferramenta';
  host.decide({
    thread,
    status: 'waiting',
    timestamp: now,
    waitingFor: codexApprovalReason(toolName, !!networkTarget(rec(input.tool_input) ?? {})),
    live: true,
  });
};

/** What each hook event does to the thread (SessionStart only gives presence, so it has no handler). */
export const HOOK_HANDLERS: Record<string, HookHandler> = {
  SubagentStart: (host, context) => {
    context.thread.hookSpawned = true;
    moveTo('working')(host, context);
  },
  SubagentStop: moveTo('idle'),
  UserPromptSubmit: moveTo('working'),
  PostToolUse: moveTo('working'),
  PreCompact: moveTo('working'),
  PostCompact: moveTo('working'),
  PreToolUse: onPreToolUse,
  PermissionRequest: onPermissionRequest,
  Stop: moveTo('idle'),
  Interrupt: moveTo('idle'),
};
