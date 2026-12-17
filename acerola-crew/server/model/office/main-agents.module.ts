// Main agents of the office model (one per session): arriving in a room, moving to another folder, switching session and
// leaving.
import { SPECIAL } from '../../../shared/activity/activity.module';
import { hash32 } from '../../../shared/hash.util';
import { tr } from '../../../shared/i18n.module';
import type { AgentInfo } from '../../../shared/types.type';
import type { SessionLook, StoredCharacter } from '../names.module';
import { normalizeCwd } from '../rooms.module';
import { addActivity } from './activities.module';
import { zeroStats } from './agent.util';
import { roomCharacter } from './character.module';
import { OFFLINE_GRACE_MS } from './limits.data';
import { setStatus } from './status.module';
import type { OfficeState } from './state.module';
import type { MainInput } from './types.type';

/** Who the new main agent is: the room's chosen character, otherwise the session's name and look (drawn or saved). */
function personOf(state: OfficeState, input: MainInput, chosen: StoredCharacter | undefined): Pick<AgentInfo, 'name' | 'look'> {
  // The same session resumed in another process (e.g. "Take over here") keeps the name, even with the old process
  // still leaving the office.
  return chosen ?? state.deps.names.assign(input.sessionId, state.takenNames(undefined, input.sessionId));
}

/** Gives the new agent its seed and parts: from the chosen character, from what the session saved, or a fresh seed saved now. */
function applyAppearance(state: OfficeState, info: AgentInfo, chosen: StoredCharacter | undefined, saved: SessionLook | undefined): void {
  if (chosen) {
    info.custom = true;
    if (chosen.parts) info.parts = { ...chosen.parts };
  } else if (saved) {
    if (saved.parts) info.parts = { ...saved.parts };
  } else {
    state.deps.names.setAppearance(info.sessionId, { seed: info.seed });
  }
}

/** The AgentInfo of a main agent that arrives now in `roomId`. */
function createMainInfo(state: OfficeState, input: MainInput, roomId: string, now: number): AgentInfo {
  const chosen = roomCharacter(state, { roomId, id: input.id, sessionId: input.sessionId });
  const person = personOf(state, input, chosen);
  // The appearance also belongs to the session (not the process): reopened with --resume, the conversation comes back with the same look.
  const saved = chosen ? undefined : state.deps.names.appearance(input.sessionId);
  const info: AgentInfo = {
    id: input.id,
    kind: 'main',
    roomId,
    name: person.name,
    look: person.look,
    role: input.role,
    sessionId: input.sessionId,
    account: input.account,
    status: input.status,
    recent: [],
    tasks: [],
    startedAt: input.startedAt,
    lastEventAt: input.startedAt,
    statusSince: now,
    stats: zeroStats(),
    seed: chosen?.seed ?? saved?.seed ?? hash32(input.id),
  };
  if (input.provider && input.provider !== 'claude') info.provider = input.provider;
  applyAppearance(state, info, chosen, saved);
  if (input.status === 'waiting') info.waitingFor = input.waitingFor ?? tr('responder no terminal');
  return info;
}

/** Registers a main agent (a session) in its room; a session that came back during the grace period just takes its status. */
export function addMain(state: OfficeState, input: MainInput): void {
  const now = state.now();
  const existing = state.agents.get(input.id);
  if (existing) {
    // Session that came back during the grace period.
    delete existing.removeAt;
    setStatus(state, input.id, input.status, input.waitingFor);
    return;
  }
  const roomId = normalizeCwd(input.cwd);
  state.ensureRoom(roomId, now);
  const info = createMainInfo(state, input, roomId, now);
  state.agents.set(input.id, { info, history: [], ...(input.status === 'working' ? { turnStart: now } : {}) });
  const acc = state.deps.accountName(input.account);
  state.notice({
    kind: 'arrive',
    key: input.id,
    level: 'info',
    text: tr('👋 {0} chegou em {1}{2}', [info.name, state.roomName(roomId), acc ? ` (${acc})` : '']),
    roomId,
  });
  state.markDirty();
}

/** The agent and all the subagents below it. */
function familyOf(state: OfficeState, id: string): Set<string> {
  const family = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const record of state.agents.values()) {
      if (record.info.parentId && family.has(record.info.parentId) && !family.has(record.info.id)) {
        family.add(record.info.id);
        grew = true;
      }
    }
  }
  return family;
}

/**
 * The session changed folder (went into a worktree, for example): the main agent and its subagents go to the room of
 * the new cwd, and the old room goes away if it was left empty.
 */
export function moveMain(state: OfficeState, id: string, cwd: string): void {
  const rec = state.agents.get(id);
  if (!rec || rec.info.kind !== 'main') return;
  const roomId = normalizeCwd(cwd);
  if (roomId === rec.info.roomId) return;
  state.ensureRoom(roomId, state.now());
  for (const member of familyOf(state, id)) {
    const record = state.agents.get(member);
    if (record) record.info.roomId = roomId;
  }
  state.dropEmptyRooms();
  state.notice({
    kind: 'arrive',
    key: id,
    level: 'info',
    text: tr('🚚 {0} foi para {1}', [rec.info.name, state.roomName(roomId)]),
    roomId,
  });
  state.markDirty();
}

/** Same process, new session (/clear, /resume): the character stays, tasks and numbers reset. */
export function switchSession(state: OfficeState, id: string, sessionId: string): void {
  const rec = state.agents.get(id);
  if (!rec || rec.info.sessionId === sessionId) return;
  const info = rec.info;
  // Project character: the chosen name does not become the drawn name of the new session, and the new session becomes its owner
  // (if another agent of the room saved last, the owner is that one and it stays as it is).
  if (info.custom) {
    const owner = state.deps.names.character(info.roomId)?.owner;
    if (owner === undefined || owner === info.sessionId) state.deps.names.claimCharacter(info.roomId, sessionId);
  } else {
    state.deps.names.remember(sessionId, { name: info.name, look: info.look }, { seed: info.seed, parts: info.parts });
  }
  info.sessionId = sessionId;
  info.tasks = [];
  info.stats = zeroStats();
  delete info.title;
  addActivity(state, { id, activity: { id: `${id}#clear:${state.nextSeq()}`, at: state.now(), ...SPECIAL.cleared() }, current: true });
  state.markDirty();
}

/** The session ended: the agent goes offline and leaves after the grace period, with the subagents still present. */
export function closeMain(state: OfficeState, id: string): void {
  const rec = state.agents.get(id);
  if (!rec || rec.info.status === 'offline') return;
  const now = state.now();
  const info = rec.info;
  info.status = 'offline';
  info.statusSince = now;
  delete info.waitingFor;
  // The shells die with the session.
  delete info.shells;
  delete rec.shellWait;
  rec.removeAt = now + OFFLINE_GRACE_MS;
  // Subagents still present leave with it.
  for (const sub of state.descendants(id)) {
    delete sub.info.shells;
    if (sub.info.status !== 'done') {
      sub.info.status = 'done';
      sub.info.statusSince = now;
    }
    sub.removeAt = Math.min(sub.removeAt ?? Infinity, rec.removeAt);
  }
  state.notice({ kind: 'leave', key: id, level: 'info', text: tr('🚪 {0} encerrou a sessão', [info.name]), roomId: info.roomId });
  state.markDirty();
}
