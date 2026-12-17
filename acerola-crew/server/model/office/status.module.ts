// Status changes of an agent in the office model: what each transition does (start of a turn, waiting for a shell,
// waiting for you, end of a turn) to the bubble, the notices and the turn clock.
import { SPECIAL } from '../../../shared/activity/activity.module';
import { tr } from '../../../shared/i18n.module';
import type { Activity, AgentStatus } from '../../../shared/types.type';
import { addActivity, showWaitingBubble } from './activities.module';
import { isOpenQuestion } from './agent.util';
import { SHELL_NOTICE_DEDUPE_MS } from './limits.data';
import { shellSummary } from './shells.module';
import type { OfficeState } from './state.module';
import type { AgentRecord } from './types.type';

/** One status change, with everything the transition steps read. */
interface Transition {
  state: OfficeState;
  rec: AgentRecord;
  id: string;
  prev: AgentStatus;
  status: AgentStatus;
  reason: string | undefined;
  now: number;
  room: string;
}

/** Entering 'working' from rest (or with no turn started) starts the turn clock. */
function startTurn({ rec, prev, status, now }: Transition): void {
  if (status === 'working' && (prev === 'idle' || prev === 'shell' || rec.turnStart === undefined)) rec.turnStart = now;
}

/** The turn ended with shell(s) running: the bubble (fillShellActivity) and the notice talk about the wait, not about "done". */
function enterShellWait({ state, rec, id, prev, status, room }: Transition): void {
  if (status !== 'shell' || prev === 'shell') return;
  const info = rec.info;
  const { label } = shellSummary(state, rec);
  state.notice({
    kind: 'shell',
    key: id,
    level: 'info',
    text: tr('⏳ {0} está esperando o shell em {1}{2}', [info.name, room, label ? `: ${label}` : '']),
    roomId: info.roomId,
    dedupeMs: SHELL_NOTICE_DEDUPE_MS,
  });
}

/** Left the shell wait with nothing new in the transcript: go back to showing what was there before the synthesized bubble. */
function leaveShellWait({ rec, prev, status }: Transition): void {
  if (prev !== 'shell' || status === 'shell' || !rec.shellWait) return;
  const info = rec.info;
  if (info.activity?.id === rec.shellWait.id && rec.shellWait.prev) info.activity = rec.shellWait.prev;
  delete rec.shellWait;
}

/** Started waiting for you: the "Needs you" bubble (unless booting or a question is already shown) and the alert notice. */
function enterWaiting({ state, rec, id, prev, status, reason, now, room }: Transition): void {
  if (status !== 'waiting' || prev === 'waiting') return;
  const info = rec.info;
  if (!state.booting && !isOpenQuestion(info.activity)) showWaitingBubble(state, rec, { at: now, reason });
  state.notice({
    kind: 'wait',
    key: id,
    level: 'alert',
    text: tr('✋ {0} precisa de você em {1}: {2}', [info.name, room, reason]),
    roomId: info.roomId,
  });
}

/** Left the wait with nothing new in the transcript: go back to showing what it was doing. */
function leaveWaiting({ rec, prev, status }: Transition): void {
  if (prev !== 'waiting' || status === 'waiting' || !rec.synthWait) return;
  const info = rec.info;
  if (info.activity?.id === rec.synthWait.id && rec.synthWait.prev) info.activity = rec.synthWait.prev;
  delete rec.synthWait;
}

/** The turn ended: the "Done in X" bubble (unless booting, already done or interrupted) and the success notice. */
function finishTurn({ state, rec, id, prev, status, now, room }: Transition): void {
  if (prev !== 'working' || status !== 'idle') return;
  const info = rec.info;
  const cur = info.activity;
  const interrupted = cur?.kind === 'wait' && cur.text === SPECIAL.interrupted().text;
  if (!state.booting && cur?.kind !== 'done' && !interrupted) {
    const act: Activity = {
      id: `${id}#done:${state.nextSeq()}`,
      at: now,
      ...SPECIAL.turnDone(rec.turnStart ? now - rec.turnStart : undefined),
    };
    if (rec.turnStart) act.durationMs = now - rec.turnStart;
    addActivity(state, { id, activity: act, current: true });
    rec.synthDone = { id: act.id, at: now };
  }
  state.notice({ kind: 'done', key: id, level: 'success', text: tr('✅ {0} concluiu em {1}', [info.name, room]), roomId: info.roomId });
}

/** The steps of a status change, in the order they run. */
const TRANSITION_STEPS: ReadonlyArray<(transition: Transition) => void> = [
  startTurn,
  enterShellWait,
  leaveShellWait,
  enterWaiting,
  leaveWaiting,
  finishTurn,
];

/** Changes the status of an agent (and, for 'waiting', the reason), with the bubbles and notices of the transition. */
export function setStatus(state: OfficeState, id: string, status: AgentStatus, waitingFor?: string): void {
  const rec = state.agents.get(id);
  if (!rec) return;
  const info = rec.info;
  const prev = info.status;
  const reason = status === 'waiting' ? (waitingFor ?? tr('responder no terminal')) : undefined;
  if (prev === status && info.waitingFor === reason) return;
  const now = state.now();
  if (prev !== status) {
    info.status = status;
    info.statusSince = now;
  }
  if (reason) info.waitingFor = reason;
  else delete info.waitingFor;
  const transition: Transition = { state, rec, id, prev, status, reason, now, room: state.roomName(info.roomId) };
  for (const step of TRANSITION_STEPS) step(transition);
  state.markDirty();
}
