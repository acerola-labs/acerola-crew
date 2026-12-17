// Turn lifecycle of the rollout (task_started/complete, turn_started/complete, turn_aborted) and the request_user_input
// questions that stay open inside a turn.
import { SPECIAL } from '../../../../../shared/activity/activity.module';
import { askSummary, firstLine } from '../state.module';
import { num, rec, str, type Rec } from '../util.util';
import { setCapped } from './dispatch.util';
import type { LineEmitter } from './emitter.module';

/**
 * End of the turn (or a new turn) with an open question: nobody waits for the answer anymore. The 'answered' goes out BEFORE
 * turnEnd/turnStart, so that whoever applies the signals in order ends on the turn's status.
 */
export function closeAsks(emitter: LineEmitter): void {
  if (!emitter.state.asking.size) return;
  emitter.state.asking.clear();
  emitter.out.signals.push({ type: 'answered' });
}

/** request_user_input called and still without output: the question stays open and the agent waits for you. */
export function ask(emitter: LineEmitter, callId: string, questions: unknown): void {
  const summary = askSummary(questions);
  setCapped(emitter.state.asking, callId, summary);
  emitter.out.signals.push({ type: 'asking', questions: summary });
}

/** The output of an open request_user_input: answered. false = it was not an open question. */
export function answer(emitter: LineEmitter, callId: string): boolean {
  const summary = emitter.state.asking.get(callId);
  if (summary === undefined) return false;
  emitter.state.asking.delete(callId);
  emitter.out.signals.push({ type: 'answered' });
  emitter.push(SPECIAL.answered(summary || undefined), { key: `${callId}:ans` });
  return true;
}

/** Closes the turn: nothing is pending or asked anymore. */
function endTurn(emitter: LineEmitter, aborted: boolean): void {
  emitter.state.turnOpen = false;
  emitter.state.pending.clear();
  closeAsks(emitter);
  emitter.out.signals.push({ type: 'turnEnd', aborted });
}

/** task_started / turn_started: a new turn opens. */
export function turnStart(emitter: LineEmitter): void {
  closeAsks(emitter);
  emitter.state.turnOpen = true;
  emitter.out.signals.push({ type: 'turnStart' });
}

/** task_complete / turn_complete: the "Done" activity (or the failure one, when the completion carries an error). */
export function turnComplete(emitter: LineEmitter, payload: Rec): void {
  endTurn(emitter, false);
  const durationMs = num(payload.duration_ms);
  const err = rec(payload.error);
  const turn = str(payload.turn_id) ?? emitter.autoKey();
  // With an error (e.g. usage limit), the completion carries the error: an item before it would wipe out the "Done" swap
  // synthesized in the Office (two "Done"), and after it, as current, would make completeSub synthesize another one.
  const desc = err ? SPECIAL.turnFailed(durationMs, firstLine(str(err.message) ?? '')) : SPECIAL.turnDone(durationMs);
  emitter.push(desc, { key: `${turn}:done`, durationMs });
}

/** turn_aborted: ends the turn and, unless Codex itself aborted it for another reason, shows the interruption. */
export function turnAborted(emitter: LineEmitter, payload: Rec): void {
  endTurn(emitter, true);
  // In a subagent (and a grandchild), "interrupted" is Codex aborting the child when the parent ends, not you.
  if (payload.reason !== 'interrupted' && payload.reason !== undefined) return;
  const turn = str(payload.turn_id) ?? emitter.autoKey();
  emitter.push(SPECIAL.interrupted(!emitter.state.meta?.parentThreadId), { key: `${turn}:int` });
}
