// Session scenarios of the world debug API: simulated sessions arriving/leaving, status changes,
// rooms closing and a summary of the world state.
import type { Activity, AgentInfo, AgentStatus, RoomInfo } from '../../../shared/types.type';
import { hash32 } from '../../../shared/hash.util';
import { now, reapply } from './debug-context.util';
import { applySpawnShells } from './debug-shells.module';
import type { DebugContext, SpawnOptions, WorldDebug } from './debug.type';
import type { Character } from './sim/character.module';
import type { RoomState } from './sim/room-state.module';

const NAMES = ['Lia', 'Otávio', 'Bruna', 'Caio', 'Iara', 'Rui', 'Nina', 'Davi', 'Tais', 'Ivo'];
const MS_PER_MINUTE = 60_000;
/** Decimal places kept (as a power of ten) when rounding light and wait minutes in the state summary. */
const SUMMARY_ROUNDING = 100;
const MINUTES_ROUNDING = 10;
const DEFAULT_WAITING_FOR = 'aprovar uma permissão';

/** What the activity of a simulated agent looks like for a status ('run' when the status is not listed). */
const STATUS_ACTIVITY: Partial<Record<AgentStatus, Pick<Activity, 'kind' | 'icon' | 'text'>>> = {
  idle: { kind: 'done', icon: '✅', text: 'Concluiu' },
  done: { kind: 'done', icon: '✅', text: 'Concluiu' },
  waiting: { kind: 'wait', icon: '✋', text: 'Precisa de você' },
};
const RUNNING_ACTIVITY: Pick<Activity, 'kind' | 'icon' | 'text'> = { kind: 'run', icon: '💻', text: 'Rodando testes' };

/** Lowest room slot that no real or injected room uses. */
function freeSlot(ctx: DebugContext): number {
  const used = new Set<number>([...ctx.sim.rooms.values()].map((room) => room.slot));
  for (const room of ctx.sim.injected.rooms) used.add(room.slot);
  let slot = 0;
  while (used.has(slot)) slot++;
  return slot;
}

/** Builds a simulated agent with sensible defaults, overridden by `base`. */
function makeAgent(
  ctx: DebugContext,
  base: Partial<AgentInfo> & Pick<AgentInfo, 'id' | 'name' | 'roomId' | 'kind' | 'account' | 'sessionId'>,
): AgentInfo {
  const createdAt = now();
  return {
    look: ctx.seq % 2 ? 'f' : 'm',
    role: base.kind === 'main' ? 'Agente principal' : 'Explore',
    status: 'working',
    recent: [],
    tasks:
      base.kind === 'main'
        ? [
            { id: '1', title: 'Testar o mundo', status: 'in_progress' },
            { id: '2', title: 'Revisar', status: 'pending' },
          ]
        : [],
    startedAt: createdAt,
    lastEventAt: createdAt,
    statusSince: createdAt,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    seed: hash32(base.id),
    activity: { id: `dbg-act-${++ctx.seq}`, kind: 'edit', icon: '✏️', text: 'Editando world.ts', at: createdAt },
    ...base,
  };
}

/** The room of a project (real or injected), creating an injected one when it does not exist. */
function roomForProject(ctx: DebugContext, project: string): RoomInfo {
  const existing =
    [...ctx.sim.rooms.values()].map((room) => room.info).find((info) => info.name === project) ??
    ctx.sim.injected.rooms.find((info) => info.name === project);
  if (existing) return existing;
  const id = `/debug/${project}`;
  const created: RoomInfo = { id, name: project, path: id, slot: freeSlot(ctx), seed: hash32(id), createdAt: now() };
  ctx.sim.injected.rooms.push(created);
  return created;
}

/** Account id for a simulated session: the requested one or one picked round-robin from the known accounts. */
function accountFor(ctx: DebugContext, requested: string | undefined, sessionNumber: number): string {
  return requested ?? [...ctx.sim.accounts.keys()][sessionNumber % Math.max(1, ctx.sim.accounts.size)] ?? '.claude';
}

/** Adds working subagents to a simulated session. */
function spawnSubagents(ctx: DebugContext, main: AgentInfo, count: number): void {
  for (let i = 0; i < count; i++) {
    const subNumber = ++ctx.seq;
    ctx.sim.injected.agents.push(
      makeAgent(ctx, {
        id: `${main.sessionId}:sub${subNumber}`,
        kind: 'sub',
        parentId: main.id,
        name: NAMES[subNumber % NAMES.length],
        roomId: main.roomId,
        account: main.account,
        sessionId: main.sessionId,
        title: 'Investigar o bug',
      }),
    );
  }
}

/** Opens a simulated session (new room if needed). Returns the main agent's id. */
function spawnSession(ctx: DebugContext, opts: SpawnOptions): string {
  const project = opts.project ?? `projeto-teste-${ctx.seq + 1}`;
  const room = roomForProject(ctx, project);
  const sessionNumber = ++ctx.seq;
  const main = makeAgent(ctx, {
    id: `dbg:${sessionNumber}`,
    kind: 'main',
    name: opts.name ?? NAMES[sessionNumber % NAMES.length],
    roomId: room.id,
    account: accountFor(ctx, opts.account, sessionNumber),
    sessionId: `dbg-sess-${sessionNumber}`,
    status: opts.status ?? 'working',
    title: `Sessão de teste ${sessionNumber}`,
  });
  if (opts.shell) applySpawnShells(ctx, main, opts.shell);
  ctx.sim.injected.agents.push(main);
  spawnSubagents(ctx, main, opts.subs ?? 0);
  reapply(ctx);
  return main.id;
}

/** Changes the status of a simulated agent (as a fresh copy, like a real snapshot) and re-applies. */
function setStatus(ctx: DebugContext, id: string, status: AgentStatus, waitingFor: string | undefined): void {
  const index = ctx.sim.injected.agents.findIndex((agent) => agent.id === id);
  if (index < 0) return;
  // fresh copy (like a real snapshot), so the world notices the change
  const agent: AgentInfo = { ...ctx.sim.injected.agents[index] };
  ctx.sim.injected.agents[index] = agent;
  agent.status = status;
  agent.statusSince = now();
  agent.waitingFor = status === 'waiting' ? (waitingFor ?? DEFAULT_WAITING_FOR) : undefined;
  agent.activity = { id: `dbg-act-${++ctx.seq}`, ...(STATUS_ACTIVITY[status] ?? RUNNING_ACTIVITY), at: now() };
  reapply(ctx);
}

/** Ends a simulated session: the agent, its subagents and, if it was the room's last one, the room. */
function endSession(ctx: DebugContext, id: string): void {
  const main = ctx.sim.injected.agents.find((agent) => agent.id === id);
  ctx.sim.injected.agents = ctx.sim.injected.agents.filter((agent) => agent.id !== id && agent.parentId !== id);
  if (main && !ctx.sim.injected.agents.some((agent) => agent.roomId === main.roomId)) {
    ctx.sim.injected.rooms = ctx.sim.injected.rooms.filter((room) => room.id !== main.roomId);
  }
  reapply(ctx);
}

/** Summary of a room for the state dump. */
function describeRoom(ctx: DebugContext, room: RoomState): unknown {
  return {
    id: room.id,
    name: room.info.name,
    slot: room.slot,
    phase: room.phase,
    listed: room.listed,
    lightOn: room.lightOn,
    light: Math.round(room.light(now()) * SUMMARY_ROUNDING) / SUMMARY_ROUNDING,
    occupants: ctx.sim.occupants(room),
  };
}

/** Shell-wait summary of a character, or null when it is not waiting on a shell. */
function describeShell(character: Character): unknown {
  if (character.mode !== 'shell') return null;
  return {
    stage: character.shellStage,
    count: character.shellCount,
    label: character.shellLabel,
    ageMin: Math.round(((now() - character.shellSince) / MS_PER_MINUTE) * MINUTES_ROUNDING) / MINUTES_ROUNDING,
  };
}

/** Summary of a character for the state dump. */
function describeCharacter(character: Character): unknown {
  return {
    id: character.id,
    name: character.info.name,
    kind: character.info.kind,
    status: character.info.status,
    mode: character.mode,
    step: character.step?.t ?? null,
    queue: character.queue.map((step) => step.t),
    tile: [character.tx, character.ty],
    room: character.roomId,
    spot: character.atSpot,
    leaving: character.leaving,
    pose: character.pose,
    held: character.held,
    dir: character.dir,
    icon: character.icon,
    shell: describeShell(character),
  };
}

/** The session-related methods of the debug API. */
export function createSessionDebug(
  ctx: DebugContext,
): Pick<WorldDebug, 'state' | 'spawnSession' | 'setStatus' | 'endSession' | 'closeSession' | 'closeRoom' | 'reset'> {
  return {
    state: () => ({
      cols: ctx.sim.building.cols,
      camera: { x: Math.round(ctx.camera.x), y: Math.round(ctx.camera.y), zoom: ctx.camera.zoom },
      rooms: [...ctx.sim.rooms.values()].map((room) => describeRoom(ctx, room)),
      chars: [...ctx.sim.chars.values()].map(describeCharacter),
    }),

    spawnSession: (opts = {}) => spawnSession(ctx, opts),

    setStatus: (id, status, waitingFor) => setStatus(ctx, id, status, waitingFor),

    endSession: (id) => endSession(ctx, id),

    closeSession: (id) => {
      ctx.sim.forcedOffline.add(id);
      for (const character of ctx.sim.chars.values()) if (character.info.parentId === id) ctx.sim.forcedOffline.add(character.id);
      reapply(ctx);
    },

    closeRoom: (roomId) => {
      for (const character of ctx.sim.chars.values()) if (character.roomId === roomId) ctx.sim.forcedOffline.add(character.id);
      ctx.sim.hiddenRooms.add(roomId);
      reapply(ctx);
    },

    reset: () => {
      ctx.sim.agentPatches.clear();
      ctx.sim.forcedOffline.clear();
      ctx.sim.hiddenRooms.clear();
      ctx.sim.injected.agents = [];
      ctx.sim.injected.rooms = [];
      reapply(ctx);
    },
  };
}
