// The project character of the office model (the editor): choosing the name and look of a main agent and saving them for its
// room, going back to the draw, and the rules that keep two agents from sharing a name.
import { nameKey } from '../../../shared/appearance/appearance.module';
import { hash32 } from '../../../shared/hash.util';
import { tr } from '../../../shared/i18n.module';
import type { AgentInfo } from '../../../shared/types.type';
import type { StoredCharacter } from '../names.module';
import type { OfficeState } from './state.module';
import type { AgentRecord, CharacterInput, CharacterResult } from './types.type';

/** Real and present main agent (not a subagent, not demo, not leaving). */
function editable(state: OfficeState, id: string): AgentRecord | undefined {
  const rec = state.agents.get(id);
  return rec && rec.info.kind === 'main' && rec.removeAt === undefined ? rec : undefined;
}

/** Conflict with an agent of the office that already has the name. */
function conflictWithAgent(state: OfficeState, check: { id: string; leaving?: boolean }, key: string): string | undefined {
  for (const record of state.agents.values()) {
    if (record.info.id === check.id || (record.removeAt !== undefined && !check.leaving) || nameKey(record.info.name) !== key) continue;
    return tr('{0} já está no escritório em {1}', [record.info.name, state.roomName(record.info.roomId)]);
  }
  return undefined;
}

/** Conflict with a demo agent or with the character reserved for another room. */
function conflictWithOthers(state: OfficeState, roomId: string, key: string): string | undefined {
  for (const agent of state.demoSnap?.agents ?? []) {
    if (nameKey(agent.name) === key) return tr('{0} já está no escritório em {1}', [agent.name, state.roomName(agent.roomId)]);
  }
  for (const [reservedName, reservedRoom] of state.deps.names.reservedNames(roomId)) {
    if (nameKey(reservedName) === key) return tr('{0} já é o personagem de {1}', [reservedName, state.roomName(reservedRoom)]);
  }
  return undefined;
}

/**
 * Why `name` cannot be the character of `id` in room `roomId` (undefined = it can). Whoever is leaving only counts with
 * `leaving`: on arrival it is usually the same session reopened; in the editor, it is someone who may come back with that name.
 */
export function nameConflict(
  state: OfficeState,
  check: { name: string; id: string; roomId: string; leaving?: boolean },
): string | undefined {
  const key = nameKey(check.name);
  return conflictWithAgent(state, check, key) ?? conflictWithOthers(state, check.roomId, key);
}

/**
 * Character chosen for the room, if its name is free; whoever receives it becomes the owner. Whoever is leaving does not
 * count: it is usually the same session reopened (new pid) within the grace period. A session that is not the owner and
 * already has a saved name keeps its own: after a restart, arrival order does not swap identities nor change a session's
 * character in the middle of it.
 */
export function roomCharacter(state: OfficeState, arrival: { roomId: string; id: string; sessionId: string }): StoredCharacter | undefined {
  const { roomId, id, sessionId } = arrival;
  const stored = state.deps.names.character(roomId);
  if (!stored) return undefined;
  if (stored.owner !== undefined && stored.owner !== sessionId && state.deps.names.get(sessionId)) return undefined;
  if (nameConflict(state, { name: stored.name, id, roomId })) return undefined;
  state.deps.names.claimCharacter(roomId, sessionId);
  return stored;
}

/**
 * Another main agent of the room that had the character keeps the current name, now saved as its session's one: after a restart,
 * each session gets back who it was, and not the character this one saved.
 */
function releaseOtherCharacters(state: OfficeState, info: AgentInfo): void {
  for (const record of state.agents.values()) {
    const other = record.info;
    if (other.id === info.id || other.kind !== 'main' || other.roomId !== info.roomId || !other.custom) continue;
    state.deps.names.remember(other.sessionId, { name: other.name, look: other.look }, { seed: other.seed, parts: other.parts });
    delete other.custom;
  }
}

/** Saves the character for the room and for the session, and applies it to the agent. */
function saveCharacter(state: OfficeState, info: AgentInfo, input: CharacterInput): void {
  const parts = Object.keys(input.parts).length ? { ...input.parts } : undefined;
  releaseOtherCharacters(state, info);
  state.deps.names.setCharacter(info.roomId, {
    name: input.name,
    look: info.look,
    seed: input.seed,
    ...(parts ? { parts } : {}),
    owner: info.sessionId,
  });
  // The character is also kept in the session: if another agent of the room saves later, this one does not lose its look.
  state.deps.names.remember(info.sessionId, { name: input.name, look: info.look }, { seed: input.seed, parts });
  info.name = input.name;
  info.seed = input.seed;
  if (parts) info.parts = parts;
  else delete info.parts;
  info.custom = true;
}

/** Picks the name and look of the main agent `id` and saves them as the character of its room. */
export function setCharacter(state: OfficeState, id: string, input: CharacterInput): CharacterResult {
  const rec = editable(state, id);
  if (!rec) return { result: 'not-found' };
  const info = rec.info;
  // Who is leaving counts here: when reopened within the grace period, it comes back with its name.
  const conflict = nameConflict(state, { name: input.name, id, roomId: info.roomId, leaving: true });
  if (conflict) return { result: 'conflict', message: conflict };
  const before = info.name;
  saveCharacter(state, info, input);
  const room = state.roomName(info.roomId);
  const text =
    before === input.name
      ? tr('✏️ {0} mudou de visual em {1}', [input.name, room])
      : tr('✏️ {0} agora é {1} em {2}', [before, input.name, room]);
  state.notice({ kind: 'character', key: id, level: 'info', text, roomId: info.roomId, dedupeMs: 0 });
  state.markDirty();
  return { result: 'ok' };
}

/**
 * "Back to the draw": the agent returns to the session's name and to the id's seed; the room only loses the character if
 * it belongs to this session (what another session of the room saved later stays with it).
 */
export function resetCharacter(state: OfficeState, id: string): 'ok' | 'not-found' {
  const rec = editable(state, id);
  if (!rec) return 'not-found';
  const info = rec.info;
  const owner = state.deps.names.character(info.roomId)?.owner;
  if (owner === undefined || owner === info.sessionId) state.deps.names.clearCharacter(info.roomId);
  if (info.custom) {
    // The saved character also stayed in the session: forget it, so the draw works again.
    state.deps.names.forget(info.sessionId);
    const person = state.deps.names.assign(info.sessionId, state.takenNames(id));
    info.name = person.name;
    info.look = person.look;
    info.seed = hash32(id);
    state.deps.names.setAppearance(info.sessionId, { seed: info.seed });
    delete info.parts;
    delete info.custom;
  }
  state.markDirty();
  return 'ok';
}
