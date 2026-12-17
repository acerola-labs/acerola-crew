// How the status and the summary of a <task-notification> say that a shell ended: ok, failed or killed.
import type { ShellOutcome } from '../../../shared/activity/activity.module';

const OK_STATUS = /^(completed?|success|succeeded|done|finished|exited)$/i;
const FAILED = /^(failed|failure|error|errored|timeout|timed[_ -]?out)$/i;
const KILLED = /^(killed|stopped|cancell?ed|aborted|interrupted|terminated)$/i;
const KILLED_SUMMARY = /\b(killed|stopped|interrupted|cancell?ed)\b/i;
const FAILED_SUMMARY = /\bfailed\b/i;

/** True when the notification has no status or one that says the shell ended (ok, failed or killed). */
export function isTerminalStatus(status: string | undefined): boolean {
  return !status || OK_STATUS.test(status) || FAILED.test(status) || KILLED.test(status);
}

/** True when the exit code of the summary is present and not zero. */
const isFailedExit = (exit: string | undefined): boolean => exit !== undefined && exit !== '0';

/** Outcome a status word says (undefined = a status that does not end the shell). */
function statusOutcome(status: string, exit: string | undefined): ShellOutcome | undefined {
  if (OK_STATUS.test(status)) return isFailedExit(exit) ? 'failed' : 'ok';
  if (FAILED.test(status)) return 'failed';
  return KILLED.test(status) ? 'killed' : undefined;
}

/** Outcome of a notification with no status: what the summary says, else the exit code. */
function summaryOutcome(summary: string | undefined, exit: string | undefined): ShellOutcome {
  if (summary && KILLED_SUMMARY.test(summary)) return 'killed';
  if (summary && FAILED_SUMMARY.test(summary)) return 'failed';
  return isFailedExit(exit) ? 'failed' : 'ok';
}

/**
 * Outcome of a notification: undefined = not terminal (e.g. an event of a Monitor). Without a status,
 * a shell (Bash) sends only one notification — the one at the end; a Monitor sends one per event.
 */
export function notificationOutcome(
  kind: 'shell' | 'monitor',
  status: string | undefined,
  summary: string | undefined,
): ShellOutcome | undefined {
  const trimmed = status?.trim();
  const exit = summary ? /exit code (-?\d+)/i.exec(summary)?.[1] : undefined;
  if (trimmed) return statusOutcome(trimmed, exit);
  return kind === 'monitor' ? undefined : summaryOutcome(summary, exit);
}
