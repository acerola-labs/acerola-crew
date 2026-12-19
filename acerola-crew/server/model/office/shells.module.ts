// Background shells in the office model: the jobs an agent is waiting for, the "Waiting for the shell" bubble and the
// activity and notice of a shell that finished.
import { SHELL_WAIT_TOOL, SPECIAL, type ShellOutcome } from '../../../shared/activity/activity.module';
import { tr } from '../../../shared/i18n.module';
import type { Activity, ShellJob } from '../../../shared/types.type';
import { addActivity } from './activities.module';
import { byStart } from './agent.util';
import type { OfficeState } from './state.module';
import type { AgentRecord, ShellDoneInput } from './types.type';

/** What the office needs to record that a shell finished. */
export interface ShellDoneRequest {
  id: string;
  job: ShellDoneInput;
  outcome: ShellOutcome;
  endedAt: number;
  /** false = re-reading the past (history only, no notice). */
  live?: boolean;
  summary?: string;
}

/** Shells the agent is waiting for (empty list = none; the field disappears from the snapshot). */
export function setShells(state: OfficeState, id: string, jobs: readonly ShellJob[]): void {
  const rec = state.agents.get(id);
  if (!rec) return;
  const info = rec.info;
  if (info.status === 'offline' || (info.kind === 'sub' && info.status === 'done')) jobs = [];
  const next = jobs.length ? jobs.map((j) => ({ ...j })).sort(byStart) : undefined;
  if (JSON.stringify(info.shells) === JSON.stringify(next)) return;
  if (next) info.shells = next;
  else delete info.shells;
  state.markDirty();
}

/** Label of the oldest shell (Bash before Monitor), how many there are, and the detail (command). */
export function shellSummary(state: OfficeState, rec: AgentRecord): { label?: string; count: number; detail?: string } {
  let jobs = rec.info.shells ?? [];
  if (!jobs.length) {
    // No own shells known: some subagent may have started the command.
    jobs = state
      .descendants(rec.info.id)
      .flatMap((record) => record.info.shells ?? [])
      .filter((j) => j.background)
      .sort(byStart);
  }
  const shells = jobs.filter((j) => j.kind === 'shell' && j.background);
  const main = shells[0] ?? jobs.find((j) => j.kind === 'shell') ?? jobs[0];
  if (!main) return { count: 0 };
  // "Waiting for 2 shells": counts the background Bash (monitors only if there are none).
  const out: { label?: string; count: number; detail?: string } = { label: main.label, count: shells.length || jobs.length };
  if (main.command) out.detail = main.command;
  return out;
}

/** Whether the bubble must change: it is not already this text, and does not cover something that happened during the wait. */
function needsShellBubble(bubble: { cur: Activity | undefined; mine: boolean; text: string }, statusSince: number): boolean {
  const { cur, mine, text } = bubble;
  if (mine && cur?.text === text) return false;
  return !(cur && !mine && cur.kind !== 'done' && cur.at > statusSince);
}

/**
 * Status 'shell': the bubble shows "Waiting for the shell: <label>" — never the "Done in …" of the end of the turn.
 * It only covers what was left behind (end of turn, activities before the wait, the bubble itself with another
 * label); what happens during the wait (e.g. the end of one of the shells) keeps showing.
 * The first bubble of each wait goes to the feed; the updates do not.
 */
export function fillShellActivity(state: OfficeState, id: string): void {
  const rec = state.agents.get(id);
  if (!rec || rec.info.status !== 'shell') return;
  const info = rec.info;
  const { label, count, detail } = shellSummary(state, rec);
  const desc = SPECIAL.waitingShell(label, count, detail);
  const cur = info.activity;
  const mine = cur?.tool === SHELL_WAIT_TOOL;
  if (!needsShellBubble({ cur, mine, text: desc.text }, info.statusSince)) return;
  const act: Activity = { id: `${id}#shell-wait:${state.nextSeq()}`, at: Math.max(state.now(), info.statusSince), ...desc };
  const first = !rec.shellWait;
  const prev = mine ? rec.shellWait?.prev : cur;
  addActivity(state, { id, activity: act, current: true, filler: !first || state.booting });
  rec.shellWait = prev ? { id: act.id, prev } : { id: act.id };
}

/**
 * A background shell finished: a 'ShellDone' activity (the world celebrates; `error` = failed/killed) and a success or
 * failure notice. `live: false` = re-reading the past (history only, no notice).
 */
export function shellDone(state: OfficeState, request: ShellDoneRequest): void {
  const { id, job, outcome } = request;
  const rec = state.agents.get(id);
  if (!rec) return;
  const info = rec.info;
  const live = request.live !== false;
  const durationMs = Math.max(0, request.endedAt - job.startedAt);
  const act: Activity = {
    id: `${id}#shell-done:${job.id}`,
    at: request.endedAt,
    ...SPECIAL.shellDone(job.label, outcome, durationMs, request.summary ?? job.command),
  };
  if (outcome === 'ok') act.durationMs = durationMs;
  addActivity(state, { id, activity: act, current: true, feed: live });
  if (!live || outcome === 'killed') return;
  const room = state.roomName(info.roomId);
  const succeeded = outcome === 'ok';
  const text = succeeded
    ? tr('✅ {0}: shell terminou em {1} — {2}', [info.name, room, job.label])
    : tr('❌ {0}: shell falhou em {1} — {2}', [info.name, room, job.label]);
  state.notice({
    kind: 'shellDone',
    key: id,
    level: succeeded ? 'success' : 'warn',
    text,
    roomId: info.roomId,
    dedupeKey: `${id}|shellDone|${job.id}`,
  });
}
