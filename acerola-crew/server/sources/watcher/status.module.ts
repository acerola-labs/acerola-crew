// Status of an open Claude Code session: the registry's (or the transcript's, in old versions), corrected by the background
// shells, and the shells that are published to each agent.
import type { AgentStatus } from '../../../shared/types.type';
import type { Office } from '../../model/office.module';
import { compareVersions, registryStatus, SHELL_STATUS_VERSION, type RegistryEntry } from '../registry.module';
import { SHELL_FALLBACK_MAX_AGE_MS, SHELL_MAX_AGE_MS, shellsByOwner } from '../shells.module';
import type { SessionTracker } from './tracker.type';
import { statusFromTranscript } from './transcript.util';

/**
 * Registry "idle" (of a version that writes "shell") for this long = no background shell running;
 * the margin covers the completion notification still on its way to the transcript.
 */
const IDLE_CLEARS_SHELLS_MS = 30_000;

/** Works out the status of the sessions and publishes their shells. */
export class SessionStatus {
  /** Lowest Claude Code version seen writing "shell" in the registry (starts at the known one). */
  private shellStatusVersion = SHELL_STATUS_VERSION;

  constructor(
    private readonly office: Office,
    private readonly now: () => number,
  ) {}

  /** The status of the session: the registry's (or the transcript's, in old versions), corrected by the background shells. */
  statusOf(tracker: SessionTracker, entry: RegistryEntry): AgentStatus {
    const now = this.now();
    const entryStatus = registryStatus(entry);
    // Shells die with the process: what started before it (resumed session) is not running.
    tracker.shells.prune(now, entry.startedAt);
    tracker.shells.holdForeground(entryStatus.status === 'waiting', now);
    this.publishShells(tracker);
    const status = entryStatus.status ?? statusFromTranscript(tracker.state, now);
    const writesShell = this.writesShellStatus(entry);
    const withShells =
      entry.status === 'idle' && writesShell ? this.settleIdleShells(tracker, status, now) : this.guessShellWait(tracker, status, now);
    return this.dropStaleShellWait(tracker, withShells, now);
  }

  /**
   * Publishes the shells of each agent in the session. A background shell of a subagent that already left
   * keeps running: it shows up on the main agent (its registry counts those shells too).
   */
  publishShells(tracker: SessionTracker): void {
    const byOwner = shellsByOwner(this.office, tracker.key, tracker.shells.list());
    this.office.setShells(tracker.key, byOwner.get(tracker.key) ?? []);
    for (const sub of tracker.subs.values()) this.office.setShells(sub.id, byOwner.get(sub.id) ?? []);
  }

  /** Does this session's version write "shell" in the registry? (learns from the sessions that already did) */
  private writesShellStatus(entry: RegistryEntry): boolean {
    if (!entry.version) return false;
    if (entry.status === 'shell' && compareVersions(entry.version, this.shellStatusVersion) < 0) this.shellStatusVersion = entry.version;
    return compareVersions(entry.version, this.shellStatusVersion) >= 0;
  }

  /** This version writes "shell": "idle" guarantees there is no background Bash (what is left lost its completion). */
  private settleIdleShells(tracker: SessionTracker, status: AgentStatus, now: number): AgentStatus {
    tracker.idleSince ??= now;
    if (now - tracker.idleSince >= IDLE_CLEARS_SHELLS_MS && tracker.shells.dropBackgroundShells(now)) this.publishShells(tracker);
    return status;
  }

  /** Old CLIs do not write "shell": idle with a background Bash without notification = waiting for the shell. */
  private guessShellWait(tracker: SessionTracker, status: AgentStatus, now: number): AgentStatus {
    delete tracker.idleSince;
    return status === 'idle' && tracker.shells.hasBackgroundShell(now, SHELL_FALLBACK_MAX_AGE_MS) ? 'shell' : status;
  }

  /** A "shell" status whose shells are too old and no longer awaited goes back to idle. */
  private dropStaleShellWait(tracker: SessionTracker, status: AgentStatus, now: number): AgentStatus {
    const stale =
      status === 'shell' && tracker.shells.hasBackgroundShell(now, SHELL_MAX_AGE_MS) && !tracker.shells.awaitsBackgroundShell(now);
    return stale ? 'idle' : status;
  }
}
