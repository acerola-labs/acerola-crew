// Shapes shared by the shell tracker and its reports: a shell seen starting, a tracked job, its end and a reference to it.
import type { ShellOutcome } from '../../../shared/activity/activity.module';

/** Start of a Bash/Monitor seen in the transcript. */
export interface ShellStart {
  toolUseId: string;
  label: string;
  command?: string;
  /** run_in_background (Bash) or Monitor. */
  background: boolean;
  kind: 'shell' | 'monitor';
  /** Epoch ms of the tool_use. */
  at: number;
  /** timeout_ms of the Monitor (expiry). */
  timeoutMs?: number;
}

/** A shell job tracked for one session owner, from its launch until its end. */
export interface TrackedShell {
  owner: string;
  toolUseId: string;
  taskId?: string;
  label: string;
  command?: string;
  background: boolean;
  kind: 'shell' | 'monitor';
  /** Start shown (the real launch, when the tool_result of a background job arrives). */
  startedAt: number;
  /** When the tool_use was written (basis of the "before the current process" filter). */
  requestedAt: number;
  timeoutMs?: number;
  /** Foreground waiting for approval: it does not show and its clock does not run. */
  held?: boolean;
}

/** The end of a shell job: the job, its outcome, when it happened and an optional summary. */
export interface ShellFinish {
  job: TrackedShell;
  outcome: ShellOutcome;
  at: number;
  summary?: string;
}

/** Reference to a shell job by its tool_use id and/or its task id. */
export interface ShellRef {
  toolUseId?: string;
  taskId?: string;
}
