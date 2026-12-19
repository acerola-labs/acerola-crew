// The clock and the snapshot of the office model: the periodic tick (demo, agents past their grace period, room effects) and
// the commit that builds the snapshot the hub sends to the pages.
import { hash32 } from '../../../shared/hash.util';
import type { AgentInfo, OfficeSnapshot, PermissionRequestInfo, PtyInfo, PtyStatus, RoomInfo } from '../../../shared/types.type';
import { applyPermission } from '../../permissions/registry.module';
import { cloneAgent } from './agent.util';
import { SNAPSHOT_RECENT } from './limits.data';
import type { OfficeState } from './state.module';
import type { CommitResult } from './types.type';

/** Advances the demo; true when anything in it changed. */
function tickDemo(state: OfficeState, now: number): boolean {
  if (!state.demo) return false;
  const result = state.demo.tick(now);
  if (result.changed) {
    state.demoSnap = state.demo.snapshot(now);
    state.recomputeRoomNames();
    state.dirty = true;
  }
  if (result.feed.length) state.pushFeed(result.feed);
  state.pendingNotices.push(...result.notices);
  return result.changed || result.feed.length > 0 || result.notices.length > 0;
}

/** Removes the agents that already served their grace period; true when someone left. */
function removeExpired(state: OfficeState, now: number): boolean {
  let removed = false;
  for (const [id, rec] of state.agents) {
    if (rec.removeAt !== undefined && now >= rec.removeAt) {
      state.agents.delete(id);
      removed = true;
    }
  }
  return removed;
}

/** Advances the demo and removes those who already served the grace period. Call about every 250 ms. */
export function tick(state: OfficeState): void {
  const now = state.now();
  if (tickDemo(state, now)) state.markDirty();
  const removed = removeExpired(state, now);
  // party over / alarm expired: the snapshot goes out without the effect
  if (state.effects.prune(now)) state.markDirty();
  if (removed) {
    state.dropEmptyRooms();
    state.markDirty();
  }
}

/** The rooms of the snapshot (real and demo), in slot order, with the party or alarm of each one. */
function buildRooms(state: OfficeState, now: number): RoomInfo[] {
  const entries = new Map(state.rooms);
  for (const demoRoom of state.demoSnap?.rooms ?? []) entries.set(demoRoom.id, { path: demoRoom.path, createdAt: demoRoom.createdAt });
  state.slots.sync(entries.keys(), now);
  const rooms: RoomInfo[] = [...entries]
    .map(([id, room]) => ({
      id,
      name: state.roomName(id),
      path: room.path,
      slot: state.slots.slotOf(id) ?? 0,
      seed: hash32(id),
      createdAt: room.createdAt,
    }))
    .sort((first, second) => first.slot - second.slot);
  // party/alarm (GitHub events): from the real rooms or from the demo
  for (const room of rooms) {
    const effect = state.effects.get(room.id, now) ?? state.demoSnap?.rooms.find((demoRoom) => demoRoom.id === room.id)?.effect;
    if (effect) room.effect = { ...effect };
  }
  return rooms;
}

/** The real agents of the snapshot: copies with their pending permission and whether the message registry sees them. */
function buildRealAgents(
  state: OfficeState,
  perms: ReadonlyMap<string, PermissionRequestInfo> | undefined,
  reach: ReadonlySet<string> | undefined,
): AgentInfo[] {
  const real = [...state.agents.values()].map((record) => applyPermission(cloneAgent(record.info), perms?.get(record.info.id)));
  // Messages through the office: main agents present whose session has the plugin connected. In the demo the simulator decides;
  // with the feature turned off, nobody receives.
  for (const agent of real)
    if (reach?.has(agent.id) && agent.kind === 'main' && agent.status !== 'offline' && agent.status !== 'done') agent.canMessage = true;
  return real;
}

/** The demo agents of the snapshot; with the messages feature turned off, none can receive. */
function buildDemoAgents(state: OfficeState, reach: ReadonlySet<string> | undefined): AgentInfo[] {
  return (state.demoSnap?.agents ?? []).map((agent) => {
    if (reach || !agent.canMessage) return agent;
    const { canMessage: _off, ...rest } = agent;
    return rest;
  });
}

/** Open sessions of each account (the main agents that are not offline). */
function countSessions(real: AgentInfo[]): Map<string, number> {
  const sessions = new Map<string, number>();
  for (const agent of real)
    if (agent.kind === 'main' && agent.status !== 'offline') sessions.set(agent.account, (sessions.get(agent.account) ?? 0) + 1);
  return sessions;
}

/** The snapshot carries only the last activities of each agent; the long timeline comes from GET /api/agents/:id. */
const trimRecent = (agent: AgentInfo): AgentInfo =>
  agent.recent.length > SNAPSHOT_RECENT ? { ...agent, recent: agent.recent.slice(-SNAPSHOT_RECENT) } : agent;

/** The `meta` of the snapshot: what the page needs to know about the server and its features. */
function buildMeta(state: OfficeState, ptys: { status: PtyStatus; list: PtyInfo[] } | undefined): OfficeSnapshot['meta'] {
  const deps = state.deps;
  return {
    demo: state.demo !== null,
    sources: deps.sources(),
    startedAt: deps.startedAt,
    version: deps.version,
    build: deps.build?.(),
    terminal: deps.terminal === true,
    messages: deps.messages !== undefined,
    ...(deps.files ? { files: true } : {}),
    ...(ptys ? { pty: ptys.status } : {}),
  };
}

/** Builds the snapshot of the office as it is now. */
function build(state: OfficeState): OfficeSnapshot {
  const now = state.now();
  const rooms = buildRooms(state, now);
  const perms = state.deps.permissions?.();
  const reach = state.deps.messages?.();
  const real = buildRealAgents(state, perms, reach);
  const demoAgents = buildDemoAgents(state, reach);
  const sessions = countSessions(real);
  const ptys = state.deps.ptys?.();
  return {
    rev: state.rev,
    serverTime: now,
    rooms,
    agents: [...real, ...demoAgents].map(trimRecent),
    accounts: [...state.deps.accounts(sessions), ...(state.demoSnap?.accounts ?? [])],
    ...(ptys ? { ptys: ptys.list } : {}),
    ...(state.deps.engines ? { engines: state.deps.engines() } : {}),
    meta: buildMeta(state, ptys),
  };
}

/** Closes a revision: returns the snapshot (new, if anything changed), the feed and the pending notices. */
export function commit(state: OfficeState): CommitResult {
  const feed = state.pendingFeed;
  const notices = state.pendingNotices;
  state.pendingFeed = [];
  state.pendingNotices = [];
  if (!state.dirty && state.last) return { snapshot: state.last, changed: false, feed, notices };
  state.rev++;
  state.dirty = false;
  state.last = build(state);
  return { snapshot: state.last, changed: true, feed, notices };
}
