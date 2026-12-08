// How the demo simulator opens rooms, main sessions and subagents. The order in which each generator is consumed is part of
// the contract: the same seed must always give the same office (simulator.golden.test.ts guards it).
import type { AgentInfo, RoomInfo, TaskItem } from '../types.type';
import { hash32, mulberry32 } from '../hash.util';
import { tr } from '../i18n.module';
import { pickName } from '../names.module';
import {
  CODEX_MODELS,
  CODEX_PARALLEL_SHARE,
  CODEX_SHARE,
  CODEX_SUB_ROLES,
  MODELS,
  ROOT,
  SLOT_COOLDOWN_MS,
  SUB_TASKS,
  SUB_TYPES,
} from './simulator-config.data';
import { pickWith, pushNotice, randomMs, recordActivity, usedNames } from './simulator-core.util';
import { PROJECTS } from './simulator-projects.data';
import type { DemoProject, SimAgent, SimState } from './simulator.type';

/** Chance of reusing an existing room (2 sessions on the same project). */
const REUSE_ROOM_CHANCE = 0.35;
/** Chance of a main session being the Claude Code account C (the rest go to D). */
const FIRST_ACCOUNT_CHANCE = 0.6;
const BRANCHES = ['main', 'develop', 'feat/checkout', 'fix/webhooks'];
const SUBAGENT_BACKGROUND_CHANCE = 0.3;

/** Gets the room of a project, opening it (with a notice) when it does not exist yet. */
export function ensureRoom(state: SimState, project: DemoProject, now: number): RoomInfo {
  const id = `${state.prefix}${ROOT}/${project.name}`;
  const existing = state.rooms.get(id);
  if (existing) return existing;
  const used = new Set([...state.rooms.values()].map((room) => room.slot));
  let slot = 0;
  while (used.has(slot) || now - (state.slotFreedAt.get(slot) ?? -Infinity) < SLOT_COOLDOWN_MS) slot++;
  const room: RoomInfo = { id, name: project.name, path: `${ROOT}/${project.name}`, slot, seed: hash32(id), createdAt: now };
  state.rooms.set(id, room);
  pushNotice(state, now, { level: 'info', text: tr('🏗️ Nova sala: {0}', [project.name]), roomId: id });
  state.dirty = true;
  return room;
}

/** Draws the project of a new session: usually one without a room yet, sometimes one that already has a room. */
function drawProject(state: SimState): DemoProject {
  const activeRooms = new Set([...state.rooms.values()].map((room) => room.name));
  const reuse = activeRooms.size > 0 && state.rng() < REUSE_ROOM_CHANCE;
  const candidates = PROJECTS.filter((project) => (reuse ? activeRooms.has(project.name) : !activeRooms.has(project.name)));
  return pickWith(candidates.length ? candidates : PROJECTS, state.rng);
}

/** The ids and the tool of a new main session. */
interface SessionIdentity {
  sessionId: string;
  id: string;
  codex: boolean;
  /** The opening Codex session that shares the room of the first one. */
  hosted: boolean;
}

/** Draws the ids of a new main session and whether it is a Codex one. */
function drawIdentity(state: SimState, warm: boolean, hosted: boolean): SessionIdentity {
  const sequence = ++state.seq;
  const sessionId = `${state.prefix}sess-${state.tag}-${sequence}-${Math.floor(state.rng() * 1e9).toString(36)}`;
  const id = `${state.prefix || 'demo:'}${state.tag}-${sequence}`;
  // Codex: in the opening only the 2nd one; afterwards ~30% of the new sessions (by the hash of the id, without spending the draw).
  const codex = hosted || (!warm && hash32(`codex:${sessionId}`) % 100 < CODEX_SHARE);
  return { sessionId, id, codex, hosted };
}

/** What the construction of a main session works from. */
interface MainDraft {
  now: number;
  warm: boolean;
  order: number;
  project: DemoProject;
  room: RoomInfo;
  identity: SessionIdentity;
}

/** The numbered pending tasks of a new main session. */
function drawTasks(project: DemoProject, rng: () => number): TaskItem[] {
  return project.tasks.slice(0, 3 + Math.floor(rng() * 2)).map((title, i) => ({ id: String(i + 1), title, status: 'pending' }));
}

/** The public info of a new main session. */
function buildMainInfo(state: SimState, draft: MainDraft, rng: () => number): AgentInfo {
  const { now, project, room, identity } = draft;
  const { sessionId, id, codex } = identity;
  const person = pickName(sessionId, usedNames(state));
  const tasks = drawTasks(project, rng);
  const claudeAccount = state.rng() < FIRST_ACCOUNT_CHANCE ? state.accounts[0].id : state.accounts[1].id;
  return {
    id,
    kind: 'main',
    roomId: room.id,
    name: person.name,
    look: person.look,
    role: tr('Agente principal'),
    title: pickWith(project.prompts, rng),
    sessionId,
    account: codex ? state.codexAccount.id : claudeAccount,
    status: 'idle',
    recent: [],
    tasks,
    model: pickWith(codex ? CODEX_MODELS : MODELS, rng),
    gitBranch: pickWith(BRANCHES, rng),
    // Codex: the approval policy (approval_policy) in place of the Claude Code permission mode.
    permissionMode: codex ? 'on-request' : 'default',
    startedAt: now,
    lastEventAt: now,
    statusSince: now,
    // Codex does not record cost: only tokens.
    stats: codex
      ? { toolCalls: 0, tokensIn: 0, tokensOut: 0, linesAdded: 0, linesRemoved: 0, subagents: 0 }
      : { toolCalls: 0, tokensIn: 0, tokensOut: 0, costUSD: 0, linesAdded: 0, linesRemoved: 0, subagents: 0 },
    seed: hash32(id),
    // Fake session "with the messages plugin" (on Codex, "with the courier"): messages can be sent through the office (receiveMessage).
    canMessage: true,
  };
}

/** The simulated agent of a new main session (the state machine starts idle). */
function buildMainAgent(state: SimState, draft: MainDraft): SimAgent {
  const { now, warm, project, identity } = draft;
  const rng = mulberry32(hash32(identity.sessionId));
  const info = buildMainInfo(state, draft, rng);
  if (identity.codex) info.provider = 'codex';
  // Opening: the 1st Claude Code agent was already compacted twice, so the drawer shows the line (without spending the draw).
  if (!identity.codex && warm && draft.order === 0) info.stats.compactions = 2;
  const agent: SimAgent = {
    info,
    project,
    rng,
    phase: 'idle',
    phaseUntil: now + (warm ? randomMs(state, 0, 8_000) : randomMs(state, 2_000, 5_000)),
    nextActionAt: now,
    actionsLeft: 0,
    children: [],
    closeAt: now + randomMs(state, 150_000, 420_000),
    taskCursor: 0,
    shellEnds: new Map(),
    shelledThisTurn: false,
    foregroundThisTurn: false,
  };
  // Codex in the TUI linked to the daemon (parallel channel): the opening session always (the 'parallel' request shows up
  // at once); the others by the hash of the id, without spending the draw.
  if (identity.codex && (identity.hosted || hash32(`tui:${identity.sessionId}`) % 100 < CODEX_PARALLEL_SHARE)) agent.parallel = true;
  return agent;
}

/** Opens a new main session. `warm` = the opening of the office (no arrival notice). */
export function spawnSession(state: SimState, now: number, warm: boolean): void {
  const order = state.mainsSpawned++;
  const drawn = drawProject(state);
  // Opening: the 2nd session is the Codex one and joins the room of the 1st (Claude Code and Codex sharing the room). The
  // room draw happens all the same (the sequence of the other sessions does not change); only the result is swapped.
  const host = warm && order === 1 ? [...state.agents.values()].find((agent) => agent.info.kind === 'main') : undefined;
  const project = host ? host.project : drawn;
  const room = ensureRoom(state, project, now);
  const identity = drawIdentity(state, warm, host !== undefined);
  const agent = buildMainAgent(state, { now, warm, order, project, room, identity });
  state.agents.set(identity.id, agent);
  if (!warm) {
    const account = state.accounts.find((candidate) => candidate.id === agent.info.account);
    const text = tr('👋 {0} chegou em {1}{2}', [agent.info.name, project.name, account ? ` (${account.name})` : '']);
    pushNotice(state, now, { level: 'info', text, agentId: identity.id, roomId: room.id });
  }
  state.dirty = true;
}

/** What the construction of a subagent info works from. */
interface SubDraft {
  id: string;
  now: number;
  description: string;
  rng: () => number;
}

/** The public info of a new subagent of `parent` (its name avoids the names already in use). */
function buildSubInfo(state: SimState, parent: SimAgent, { id, now, description, rng }: SubDraft): AgentInfo {
  const person = pickName(id, usedNames(state));
  return {
    id,
    kind: 'sub',
    parentId: parent.info.id,
    roomId: parent.info.roomId,
    name: person.name,
    look: person.look,
    role: pickWith(parent.info.provider === 'codex' ? CODEX_SUB_ROLES : SUB_TYPES, rng),
    title: description,
    sessionId: parent.info.sessionId,
    account: parent.info.account,
    status: 'working',
    recent: [],
    tasks: [],
    model: parent.info.model,
    gitBranch: parent.info.gitBranch,
    startedAt: now,
    lastEventAt: now,
    statusSince: now,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    seed: hash32(id),
    background: rng() < SUBAGENT_BACKGROUND_CHANCE,
  };
}

/** Spawns a subagent of a main agent (it works for a while, then delivers). */
export function spawnSub(state: SimState, parent: SimAgent, now: number): void {
  const sequence = ++state.seq;
  const agentId = `a${Math.floor(state.rng() * 1e12).toString(16)}`;
  const id = `${parent.info.sessionId}:${agentId}`;
  const rng = mulberry32(hash32(id));
  const description = pickWith(SUB_TASKS, rng);
  const info = buildSubInfo(state, parent, { id, now, description, rng });
  if (parent.info.provider === 'codex') info.provider = 'codex';
  const sub: SimAgent = {
    info,
    project: parent.project,
    rng,
    phase: 'working',
    phaseUntil: now + randomMs(state, 18_000, 55_000),
    nextActionAt: now + randomMs(state, 1_500, 3_000),
    actionsLeft: 99,
    children: [],
    closeAt: Infinity,
    taskCursor: sequence,
    shellEnds: new Map(),
    shelledThisTurn: true,
    foregroundThisTurn: true,
  };
  state.agents.set(id, sub);
  parent.children.push(id);
  parent.info.stats.subagents++;
  recordActivity(state, sub, now, { kind: 'prompt', icon: '📨', text: tr('Nova tarefa: “{0}”', [description]), detail: description });
  state.dirty = true;
}
