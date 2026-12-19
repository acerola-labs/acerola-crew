// The per-cycle decisions about a subagent that is already in the office: resume, idle or conclude it.
import type { Office } from '../../../model/office.module';
import { concludedByIdle, isTeammate } from '../../subagents.module';
import { isSubFinished } from '../finished.module';
import { addBounded } from '../transcript.util';
import type { PumpInput } from './types.type';

/** A concluded subagent that wrote again (resumed still within the grace period) goes back to work. */
export function reactivateIfResumed(office: Office, { tracker, sub, fresh, now }: PumpInput): void {
  const since = office.get(sub.id)?.statusSince ?? now;
  const stopped = sub.meta?.finished || (isTeammate(sub.meta) && sub.state.shutdown) || isSubFinished(tracker, sub.file, sub.meta);
  if (fresh > 0 && now - since > 3_000 && !stopped) {
    // Wrote again after concluding (resumed still within the grace period).
    addBounded(tracker.resumed, sub.agentId);
    office.reactivateSub(sub.id);
  }
}

/** Team member: finished the turn = idle at the desk, waiting for the next message. */
function settleTeammate(office: Office, { tracker, sub, fresh, now }: PumpInput, quiet: () => boolean): void {
  const status = office.get(sub.id)?.status;
  if (fresh > 0 && status === 'idle') {
    office.setStatus(sub.id, 'working');
  } else if (status === 'working' && quiet()) {
    office.setStatus(sub.id, 'idle');
    tracker.shells.endForeground(sub.id, now);
  }
}

/** A live subagent: a team member idles at its desk between turns; any other is concluded when finished or quiet. */
export function settle(office: Office, input: PumpInput): void {
  const { tracker, sub, now } = input;
  const finished = isSubFinished(tracker, sub.file, sub.meta) || (isTeammate(sub.meta) && sub.state.shutdown === true);
  const quiet = () =>
    concludedByIdle({ now, lastWriteAt: sub.tail.mtimeMs, ended: sub.state.ended, pendingTool: sub.state.pendingTools.size > 0 });
  if (!finished && isTeammate(sub.meta)) return settleTeammate(office, input, quiet);
  if (finished || quiet()) {
    tracker.resumed.delete(sub.agentId);
    office.completeSub(sub.id);
    // Concluded: nothing of it runs in the foreground (what is in the background goes to the main agent).
    tracker.shells.endForeground(sub.id, now);
  }
}
