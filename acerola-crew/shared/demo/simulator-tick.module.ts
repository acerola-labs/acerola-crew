// The clock of the demo simulator: what happens on each tick (new sessions, every agent's step, fake GitHub events,
// clean-up) and what is handed back to the caller.
import { describeGitHubEvent } from '../github.module';
import { demoGitHubEvent } from './github.util';
import { pushNotice, pickWith, randomMs, recordActivity } from './simulator-core.util';
import { spawnSession } from './simulator-spawn.module';
import { stepAgent } from './simulator-step.module';
import type { DemoTickResult, SimState } from './simulator.type';

const GITHUB_EVENT_MIN_MS = 35_000;
const GITHUB_EVENT_SPREAD_MS = 45_000;
/** Chance that a room with an alarm gets the fix (the next event happens in it). */
const ALARMED_ROOM_CHANCE = 0.6;

/** A fake GitHub event (PR, CI, release) on a working or idle main agent: activity, notice and room party/alarm. */
function gitHubEvent(state: SimState, now: number): void {
  const mains = [...state.agents.values()].filter((agent) => agent.info.kind === 'main' && (agent.phase === 'working' || agent.phase === 'idle'));
  if (!mains.length) return;
  const alarmed = mains.filter((agent) => state.effects.get(agent.info.roomId, now)?.kind === 'alarm');
  const pool = alarmed.length && state.ghRng() < ALARMED_ROOM_CHANCE ? alarmed : mains;
  const agent = pickWith(pool, state.ghRng);
  const alarm = state.effects.get(agent.info.roomId, now)?.kind === 'alarm';
  const event = demoGitHubEvent(state.ghRng, { branch: agent.info.gitBranch, alarm, pr: state.prSeq });
  if (event.kind === 'pr_opened') state.prSeq++;
  const description = describeGitHubEvent(event, agent.info.name, agent.project.name);
  recordActivity(state, agent, now, description.activity);
  pushNotice(state, now, { level: description.level, text: description.notice, agentId: agent.info.id, roomId: agent.info.roomId });
  if (state.effects.apply(agent.info.roomId, event, now, agent.info.id)) state.dirty = true;
}

/** Removes the agents whose time is up and the rooms nobody is in anymore (the room slot gets a cool-down). */
function collectGarbage(state: SimState, now: number): void {
  for (const [id, agent] of state.agents) {
    if (agent.removeAt !== undefined && now >= agent.removeAt) {
      state.agents.delete(id);
      state.dirty = true;
    }
  }
  const occupied = new Set([...state.agents.values()].map((agent) => agent.info.roomId));
  for (const [id, room] of state.rooms) {
    if (!occupied.has(id)) {
      state.rooms.delete(id);
      state.slotFreedAt.set(room.slot, now);
      state.dirty = true;
    }
  }
}

/** Opens a new main session when it is time and there are fewer open than the target. */
function maybeSpawn(state: SimState, now: number): void {
  if (now < state.nextSpawnAt) return;
  const open = [...state.agents.values()].filter((agent) => agent.info.kind === 'main' && agent.phase !== 'leaving').length;
  if (open < state.target) spawnSession(state, now, false);
  state.nextSpawnAt = now + randomMs(state, 25_000, 70_000);
}

/** Advances the simulation to `now` and hands back what changed (the feed and the notices are emptied). */
export function advance(state: SimState, now: number): DemoTickResult {
  maybeSpawn(state, now);
  for (const agent of [...state.agents.values()]) stepAgent(state, agent, now);
  if (now >= state.nextGitHubAt) {
    state.nextGitHubAt = now + (GITHUB_EVENT_MIN_MS + state.ghRng() * GITHUB_EVENT_SPREAD_MS) / state.speed;
    gitHubEvent(state, now);
  }
  if (state.effects.prune(now)) state.dirty = true;
  collectGarbage(state, now);
  const changed = state.dirty;
  if (changed) state.rev++;
  state.dirty = false;
  const { pendingFeed: feed, pendingNotices: notices } = state;
  state.pendingFeed = [];
  state.pendingNotices = [];
  return { changed, feed, notices };
}
