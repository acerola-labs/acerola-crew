// Reconciling a snapshot of the office with the world: rooms appear/disappear, characters are created, updated or marked as
// missing, and the first load places everybody.
import type { AgentInfo, OfficeSnapshot, RoomInfo } from '../../../../shared/types.type';
import type { Character } from './character.module';
import type { RoomState } from './room-state.module';
import { modeOf, refreshShell, spawn, updateAgent } from './sim-agent.module';
import { relayout } from './sim-layout.module';
import { placeInitial } from './sim-placement.module';
import { createRoom, refreshRoomInfo } from './sim-rooms.module';
import type { AccountLabel } from './sim.type';
import type { Sim } from './sim.module';
import { applyVisitLight } from './sim-visit.module';

/** The snapshot with the debug injections (extra rooms/agents) and the agent patches (forced fields) applied. */
function withDebugOverlays(sim: Sim, input: OfficeSnapshot): OfficeSnapshot {
  const injected = sim.injected;
  let snap =
    injected.rooms.length || injected.agents.length
      ? { ...input, rooms: [...input.rooms, ...injected.rooms], agents: [...input.agents, ...injected.agents] }
      : input;
  if (sim.agentPatches.size) {
    const patches = sim.agentPatches;
    snap = { ...snap, agents: snap.agents.map((agent) => (patches.has(agent.id) ? { ...agent, ...patches.get(agent.id) } : agent)) };
  }
  return snap;
}

/** Rooms whose agents are all dismissed (nobody left in sight in them): they go away too. */
function syncDismissedRooms(sim: Sim, snap: OfficeSnapshot): void {
  sim.dismissedRooms = new Set();
  if (!sim.dismissed.size) return;
  const empty = new Set<string>();
  const busy = new Set<string>();
  for (const agent of snap.agents) {
    if (sim.dismissed.has(agent.id)) empty.add(agent.roomId);
    else if (agent.status !== 'offline' && agent.status !== 'done') busy.add(agent.roomId);
  }
  for (const id of empty) if (!busy.has(id)) sim.dismissedRooms.add(id);
}

/** The name tag data of every account of the snapshot (the Codex gets a hollow chip and the seal). */
function labelsOf(accounts: OfficeSnapshot['accounts']): Map<string, AccountLabel> {
  return new Map(
    accounts.map((account) => [
      account.id,
      {
        short: account.short,
        color: account.color,
        name: account.name,
        ...(account.provider && account.provider !== 'claude' ? { provider: account.provider } : {}),
      },
    ]),
  );
}

/** An existing room received new info: a changed name or seed refreshes its cache; a returning room is rebuilt if dismantling. */
function refreshListedRoom(room: RoomState, info: RoomInfo, now: number): void {
  if (room.info.name !== info.name || room.info.seed !== info.seed) room.version++;
  room.info = info;
  if (room.listed) return;
  room.listed = true;
  room.readyToDismantleAt = 0;
  if (room.phase === 'dismantling') room.rebuild(now);
}

/** Creates the new rooms, refreshes the existing ones and marks the vanished ones as unlisted. */
function syncRooms(sim: Sim, rooms: RoomInfo[], first: boolean, now: number): void {
  let layoutDirty = false;
  const listed = new Set<string>();
  // in order of arrival (server slot): on the initial load the rooms take slots 0, 1, 2... in that order
  for (const info of [...rooms].sort((first, second) => first.slot - second.slot)) {
    if (sim.hiddenRooms.has(info.id) || sim.dismissedRooms.has(info.id)) continue;
    listed.add(info.id);
    const room = sim.rooms.get(info.id);
    if (!room) {
      createRoom(sim, info, first, now);
      layoutDirty = true;
    } else refreshListedRoom(room, info, now);
  }
  for (const room of sim.rooms.values()) {
    if (!listed.has(room.id) && room.listed) {
      room.listed = false;
      room.unlistedAt = now;
    }
  }
  if (layoutDirty) relayout(sim);
}

/** Can a character that does not exist yet arrive for this agent? */
function mayArrive(sim: Sim, agent: AgentInfo): boolean {
  if (agent.status === 'offline' || sim.away(agent.id) || sim.hiddenRooms.has(agent.roomId) || sim.dismissedRooms.has(agent.roomId))
    return false;
  // a subagent never seen working that already finished does not come in
  if (agent.status === 'done') return false;
  // nor does one whose parent is leaving
  const parent = agent.kind === 'sub' && agent.parentId ? sim.chars.get(agent.parentId) : undefined;
  return !(parent && (parent.leaving || parent.gone));
}

/** Updates the characters of known agents, creates those of new ones and marks the absent as missing. Returns the new ones. */
function syncAgents(sim: Sim, agents: AgentInfo[], first: boolean, now: number): Character[] {
  const seen = new Set<string>();
  const fresh: Character[] = [];
  for (const agent of agents) {
    seen.add(agent.id);
    const existing = sim.chars.get(agent.id);
    if (existing) {
      updateAgent(sim, existing, agent, now);
      sim.social.syncAgent(existing, agent, now, true);
      continue;
    }
    if (!mayArrive(sim, agent)) continue;
    const created = spawn(sim, agent, first, now);
    if (!created) continue;
    fresh.push(created);
    // arrived at the office: wallet with the starting balance (tasks already done are paid silently)
    sim.social.syncAgent(created, agent, now, false);
  }
  for (const character of sim.chars.values()) {
    if (!seen.has(character.id) && !character.leaving && character.missingSince === null) character.missingSince = now;
  }
  return fresh;
}

/** Gives the new characters their mode and, on the first load, places everybody (workers and waiters first, idle ones later). */
function settleNewcomers(sim: Sim, fresh: Character[], first: boolean, now: number): void {
  // modes after all exist, so subagents find their parent
  for (const character of fresh) {
    character.mode = modeOf(sim, character);
    refreshShell(sim, character, now);
  }
  if (!first) return;
  // whoever works/waits sits first; the idle ones afterwards (so no room is left empty)
  const seated = new Set<string>();
  const order = [...fresh].sort((first, second) => Number(first.mode === 'idle') - Number(second.mode === 'idle'));
  for (const character of order) placeInitial(sim, character, now, seated);
}

/** Reconciles the world with a snapshot of the office. */
export function applySnapshot(sim: Sim, input: OfficeSnapshot, now: number): void {
  const snap = withDebugOverlays(sim, input);
  sim.lastSnapshot = input;
  sim.now = now;
  syncDismissedRooms(sim, snap);
  const first = !sim.initialized;
  sim.initialized = true;
  sim.accounts = labelsOf(snap.accounts);
  syncRooms(sim, snap.rooms, first, now);
  sim.roomFx.sync(snap.rooms, input.serverTime, now);
  settleNewcomers(sim, syncAgents(sim, snap.agents, first, now), first, now);
  refreshRoomInfo(sim);
  // visit: on entry the lights already match the building (a dark one enters dark, without the light going out)
  if (sim.visit) applyVisitLight(sim, now, first);
}
