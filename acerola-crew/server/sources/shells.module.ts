// Shells that the agents of a session are waiting for: background Bash (run_in_background, or
// sent to the background in the middle of execution), foreground Bash still without a result, and Monitor.
//
// One tracker per session (main + subagents): the completion notification of a shell launched by a
// subagent may arrive in the transcript of the main agent, and vice versa. Jobs are indexed by the
// tool_use id; the id of the background task ("bo0ov3q3l") arrives in the tool_result.
//
// Completion: <task-notification> (queue-operation 'enqueue', user message or attachment) matching task-id
// or tool-use-id; TaskStop/KillShell/KillBash with the id; end of turn/interruption (only the foreground ones);
// /clear or session ended (tracker discarded); age.
export { SHELL_MAX_AGE_MS, SHELL_FALLBACK_MAX_AGE_MS, ShellTracker } from './shells/tracker.module';
export { isLongRunningCommand, SHELL_LONG_RUNNING_MS } from './shells/long-running.util';
export { notificationOutcome } from './shells/outcome.util';
export { reportShellDone, shellsByOwner, toShellJob, type ShellOffice } from './shells/report.util';
export type { ShellFinish, ShellRef, ShellStart, TrackedShell } from './shells/shell.type';
