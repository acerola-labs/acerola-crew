// Subagents of the office model: joining under a parent agent, delivering, and coming back to work.
import { SPECIAL } from '../../../shared/activity/activity.module';
import { hash32 } from '../../../shared/hash.util';
import { nameFromType, uniqueName } from '../../../shared/names.module';
import { tr } from '../../../shared/i18n.module';
import type { Activity, AgentInfo } from '../../../shared/types.type';
import { addActivity } from './activities.module';
import { zeroStats } from './agent.util';
import { DONE_GRACE_MS } from './limits.data';
import type { OfficeState } from './state.module';
import type { AgentRecord, SubInput } from './types.type';

/** Name and look of a new subagent: from its type when it has one ("code-reviewer" → "Code Reviewer"), otherwise drawn. */
function subagentPerson(state: OfficeState, input: SubInput): Pick<AgentInfo, 'name' | 'look'> {
  const taken = state.takenNames();
  // With a type, the character is called by the type, and two of the same type at the same time become "Code Reviewer" and
  // "Code Reviewer 2". Without a type, the draw continues.
  const typed = input.subagentType ? nameFromType(input.subagentType) : null;
  return typed ? { name: uniqueName(typed.name, taken), look: typed.look } : state.deps.names.assign(input.id, taken);
}

/** The AgentInfo of a subagent that joins `parent` now. */
function createSubInfo(state: OfficeState, input: SubInput, parent: AgentRecord, now: number): AgentInfo {
  const person = subagentPerson(state, input);
  const info: AgentInfo = {
    id: input.id,
    kind: 'sub',
    parentId: input.parentId,
    roomId: parent.info.roomId,
    name: person.name,
    look: person.look,
    role: input.role,
    sessionId: input.sessionId,
    account: input.account ?? parent.info.account,
    status: input.idle ? 'idle' : 'working',
    recent: [],
    tasks: [],
    startedAt: input.startedAt,
    lastEventAt: input.startedAt,
    statusSince: now,
    stats: zeroStats(),
    seed: hash32(input.id),
  };
  const provider = input.provider ?? parent.info.provider;
  if (provider && provider !== 'claude') info.provider = provider;
  if (input.title) info.title = input.title;
  if (input.background) info.background = true;
  return info;
}

/** Registers a subagent under its parent; false when the parent is not in the office. A known subagent is reactivated. */
export function addSub(state: OfficeState, input: SubInput): boolean {
  const parent = state.agents.get(input.parentId);
  if (!parent) return false;
  if (state.agents.has(input.id)) {
    reactivateSub(state, input.id);
    return true;
  }
  const now = state.now();
  const info = createSubInfo(state, input, parent, now);
  state.agents.set(input.id, { info, history: [], turnStart: now });
  state.markDirty();
  return true;
}

/** The "Done in X" bubble of a subagent that delivered, unless one is already there (or the boot is on). */
function showDelivered(state: OfficeState, rec: AgentRecord, now: number): void {
  const info = rec.info;
  if (state.booting || info.activity?.kind === 'done') return;
  const activity: Activity = {
    id: `${info.id}#done:${state.nextSeq()}`,
    at: now,
    ...SPECIAL.turnDone(now - info.startedAt),
    durationMs: now - info.startedAt,
  };
  addActivity(state, { id: info.id, activity, current: true });
  rec.synthDone = { id: activity.id, at: now };
}

/** The notice that a subagent delivered its work to the parent. */
function noticeDelivered(state: OfficeState, info: AgentInfo): void {
  const parent = info.parentId ? state.agents.get(info.parentId)?.info : undefined;
  const what = info.title ? `“${info.title}”` : tr('o trabalho');
  state.notice({
    kind: 'deliver',
    key: info.id,
    level: 'success',
    text: tr('📦 {0} entregou {1} para {2}', [info.name, what, parent?.name ?? tr('o agente principal')]),
    roomId: info.roomId,
  });
}

/** The subagent delivered: it goes to 'done', leaves after the grace period and (unless `notify` is false) raises a notice. */
export function completeSub(state: OfficeState, id: string, opts: { notify?: boolean } = {}): void {
  const rec = state.agents.get(id);
  if (!rec || rec.info.kind !== 'sub' || rec.info.status === 'done' || rec.info.status === 'offline') return;
  const now = state.now();
  const info = rec.info;
  info.status = 'done';
  info.statusSince = now;
  delete info.shells;
  rec.removeAt = now + DONE_GRACE_MS;
  showDelivered(state, rec, now);
  if (opts.notify !== false) noticeDelivered(state, info);
  state.markDirty();
}

/** A finished subagent started writing again (e.g. got a new message): back to work. */
export function reactivateSub(state: OfficeState, id: string): void {
  const rec = state.agents.get(id);
  if (!rec || rec.info.kind !== 'sub' || rec.info.status !== 'done') return;
  const parent = rec.info.parentId ? state.agents.get(rec.info.parentId) : undefined;
  if (!parent || parent.info.status === 'offline') return;
  rec.info.status = 'working';
  rec.info.statusSince = state.now();
  delete rec.removeAt;
  delete rec.synthDone;
  state.markDirty();
}

/** The subagent already delivered (or went offline with its session). */
export function isSubDone(state: OfficeState, id: string): boolean {
  const status = state.agents.get(id)?.info.status;
  return status === 'done' || status === 'offline';
}
