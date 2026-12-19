// What the office shows of the shells: the jobs of each agent, and the activity when a background shell ends.
import { tr } from '../../../shared/i18n.module';
import type { ShellJob } from '../../../shared/types.type';
import type { Office, ShellDoneInput } from '../../model/office.module';
import type { ShellFinish, TrackedShell } from './shell.type';

/** Published ShellJob (without the internal fields). */
export function toShellJob(tracked: TrackedShell): ShellJob {
  const job: ShellJob = {
    id: tracked.taskId ?? tracked.toolUseId,
    label: tracked.label,
    startedAt: tracked.startedAt,
    background: tracked.background,
    kind: tracked.kind,
  };
  if (tracked.command) job.command = tracked.command;
  return job;
}

/** What the shells of a session use from the office (Office). */
export type ShellOffice = Pick<Office, 'has' | 'isSubDone' | 'shellDone'>;

/** The owner subagent left or delivered (the main `main` never: what belongs to it stays with it). */
function ownerGone(office: Pick<ShellOffice, 'has' | 'isSubDone'>, main: string, owner: string): boolean {
  return owner !== main && (!office.has(owner) || office.isSubDone(owner));
}

/**
 * Shells shown in each agent of a session (Claude Code) or tree (Codex), by the main `main`: each job stays with its
 * owner while it is in the office and active; the job of a subagent that left or delivered keeps running and passes to the
 * main, if it is in the background (the foreground one died with it).
 */
export function shellsByOwner(
  office: Pick<ShellOffice, 'has' | 'isSubDone'>,
  main: string,
  jobs: readonly TrackedShell[],
): Map<string, ShellJob[]> {
  const byOwner = new Map<string, ShellJob[]>();
  for (const job of jobs) {
    let owner = job.owner;
    if (ownerGone(office, main, owner)) {
      if (!job.background) continue;
      owner = main;
    }
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), toShellJob(job)]);
  }
  return byOwner;
}

/**
 * A background shell ended: 'ShellDone' activity on the owner (or on the main `main`, if the owner left or
 * delivered), with the detail "Exit code N — command" (otherwise the notification summary). `live: false` = re-read.
 */
export function reportShellDone(office: ShellOffice, main: string, fin: ShellFinish, live: boolean): void {
  const job = fin.job;
  if (job.kind !== 'shell' || !job.background) return;
  const owner = ownerGone(office, main, job.owner) ? main : job.owner;
  const exit = fin.summary ? /exit code (-?\d+)/i.exec(fin.summary)?.[1] : undefined;
  const detail =
    [exit !== undefined ? tr('Código de saída {0}', [exit]) : undefined, job.command].filter(Boolean).join(' — ') || fin.summary;
  const input: ShellDoneInput = { id: job.taskId ?? job.toolUseId, label: job.label, startedAt: job.startedAt };
  if (job.command) input.command = job.command;
  office.shellDone(owner, input, fin.outcome, fin.at, detail ? { live, summary: detail } : { live });
}
