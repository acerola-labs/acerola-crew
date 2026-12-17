// Following the agents of the snapshot: spawning their characters, updating them when the snapshot changes, deriving their mode
// (work, wait, idle, shell, deliver, leave) and the shell-wait bookkeeping.
import { partsKey } from '../../../../shared/appearance/appearance.module';
import type { ActivityKind, AgentInfo } from '../../../../shared/types.type';
import type { IconName } from '../../art/api.type';
import type { SpotDef } from '../layout/types.type';
import { MISSING_DEBOUNCE_MS } from '../constants.data';
import { modeFor, type Mode } from './behavior.module';
import { Character } from './character.module';
import { CHEER_MS, ENTER_MS, SULK_MS } from './sim-constants.data';
import { beginElevatorArrival, pickElevator } from './sim-placement.module';
import { interrupt, planDelegate } from './sim-plan.module';
import { countShells, latestShellDone, shellLabel, shellStage, shellWaitSince } from './shell.module';
import type { Sim } from './sim.module';

/** The icon (and how long it stays, ms) a character shows when an activity of this kind shows up. */
const ACTIVITY_REACTIONS: Partial<Record<ActivityKind, { icon: IconName; ms: number }>> = {
  done: { icon: 'check', ms: 2600 },
  error: { icon: 'sweat', ms: 2200 },
};
/** Modes in which a character in a gathering keeps its place when it switches between them. */
const GATHERING_COMPATIBLE: ReadonlySet<Mode> = new Set<Mode>(['idle', 'shell']);
/** Extra time (ms) a celebration lasts after the animation itself, and its share given to each pose. */
const CHEER_SLACK_MS = 200;
const CHEER_STRETCH_SHARE = 0.55;
const CHEER_RAISE_SHARE = 0.45;
/** Subagents that arrive together are spread over up to this many ms. */
const SUBAGENT_ARRIVAL_JITTER_MS = 600;

/** What defines the look of a character (changes when the character is edited). */
function lookSig(agent: AgentInfo): string {
  return `${agent.seed}|${agent.look}|${partsKey(agent.parts)}`;
}

/** Is the parent of the agent leaving or gone? */
function parentIsGone(sim: Sim, agent: AgentInfo): boolean {
  const parent = agent.parentId ? sim.chars.get(agent.parentId) : undefined;
  return !!parent && (parent.leaving || parent.gone);
}

/** Has the character been absent from the snapshots for long enough to count as missing? */
function isMissing(sim: Sim, character: Character): boolean {
  return character.missingSince !== null && sim.now - character.missingSince >= MISSING_DEBOUNCE_MS;
}

/** Is a finished subagent about to hand its result to a parent that is still around? */
function startsDelivering(character: Character, offline: boolean, parentGone: boolean): boolean {
  const agent = character.info;
  return agent.kind === 'sub' && agent.status === 'done' && !character.delivered && !offline && !parentGone;
}

/** The mode a character should be in, from its status, its parent and how long it has been missing from the snapshot. */
export function modeOf(sim: Sim, character: Character): Mode {
  const agent = character.info;
  if (character.leaving) return 'leave';
  const parentGone = parentIsGone(sim, agent);
  const offline = sim.away(character.id);
  if (startsDelivering(character, offline, parentGone)) return 'deliver';
  const mode = modeFor(offline ? 'offline' : agent.status, {
    kind: agent.kind,
    missing: isMissing(sim, character),
    parentGone,
    shells: agent.shells,
    now: sim.now,
  });
  return mode === 'deliver' && character.delivered ? 'leave' : mode;
}

/** Updates the start/count/label of the shell wait (on the snapshot and when the mode changes). */
export function refreshShell(sim: Sim, character: Character, now: number): void {
  if (character.mode !== 'shell') {
    character.shellSince = 0;
    character.shellCount = 0;
    character.shellStage = null;
    character.shellEnteredAt = 0;
    return;
  }
  const agent = character.info;
  if (!character.shellEnteredAt) character.shellEnteredAt = now;
  // server and browser clocks can differ a little: never "in the future"
  character.shellSince = Math.min(now, shellWaitSince(agent));
  character.shellCount = Math.max(1, countShells(agent.shells, agent.status !== 'shell'));
  const label = shellLabel(agent);
  if (label !== character.shellLabel) {
    character.shellLabel = label;
    character.shellTextKey = -1;
  }
  // visit: no time came from the world, so the gag does not escalate (no popcorn, spin, cobweb or nap)
  character.shellStage = sim.visit ? null : shellStage(now - character.shellSince);
}

/** Switches the character to a new mode and refreshes what depends on it. */
function enterMode(sim: Sim, character: Character, mode: Mode): void {
  const previous = character.mode;
  character.mode = mode;
  if (previous === 'idle' && mode !== 'idle') character.nextOutingAt = 0;
  if (character.icon === 'zzz') character.setIcon(null, 0, sim.now);
  refreshShell(sim, character, sim.now);
}

/** Does a running celebration/sulk survive this mode change? Leaving and delivering do not wait for it. */
function reactionSurvives(sim: Sim, character: Character, mode: Mode): boolean {
  return sim.now < character.reactUntil && mode !== 'leave' && mode !== 'deliver';
}

/** Recomputes the mode and interrupts the plan if it changed. */
export function refreshMode(sim: Sim, character: Character): void {
  if (character.leaving) return;
  const mode = modeOf(sim, character);
  const previous = character.mode;
  if (mode === previous) return;
  enterMode(sim, character, mode);
  if (character.gathering) {
    // in a gathering, idle <-> waiting for a shell changes nothing (it stays in the gathering)
    if (GATHERING_COMPATIBLE.has(mode) && GATHERING_COMPATIBLE.has(previous)) return;
    // work called in the middle of a gathering: tells the group before leaving
    sim.social.calledAway(character, previous, sim.now);
  }
  // celebration/sulk at the end of a shell in progress: it finishes (short, back to the desk) and the planner follows the
  // new mode; leaving does not wait
  if (reactionSurvives(sim, character, mode)) return;
  character.reactUntil = 0;
  interrupt(sim, character);
}

/** How a character reacts to the end of a shell: the icon and how long it shows, and how the reaction is staged at the desk. */
interface ShellReaction {
  icon: IconName;
  ms: number;
  stage: (character: Character, home: SpotDef, now: number) => void;
}

/** Stands up, stretches and raises a hand, then sits again. */
function celebrate(character: Character, home: SpotDef, now: number): void {
  character.reactUntil = now + CHEER_MS + 2 * ENTER_MS + CHEER_SLACK_MS;
  if (home.seated) character.queue.push({ t: 'exit' });
  character.queue.push(
    { t: 'act', pose: 'stretch', ms: CHEER_MS * CHEER_STRETCH_SHARE },
    { t: 'act', pose: 'raise_hand', ms: CHEER_MS * CHEER_RAISE_SHARE },
  );
  if (home.seated) character.queue.push({ t: 'enter', spot: home.id });
}

/** Head down, discouraged, without leaving the chair. */
function sulk(character: Character, home: SpotDef, now: number): void {
  character.reactUntil = now + SULK_MS;
  character.queue.push({ t: 'act', pose: home.seated ? 'sleep' : 'stand', ms: SULK_MS });
}

const SHELL_REACTIONS: Record<'success' | 'failure', ShellReaction> = {
  success: { icon: 'star', ms: CHEER_MS, stage: celebrate },
  failure: { icon: 'storm', ms: SULK_MS, stage: sulk },
};

/** Is the character at its desk with nothing going on, so a reaction can be staged there? */
function isFreeAtDesk(character: Character, home: SpotDef): boolean {
  return character.atSpot === home.id && !character.step && !character.queue.length && !character.gathering;
}

/**
 * A shell finished (Activity 'ShellDone'): success -> stands up and celebrates with confetti and a star; failure/killed ->
 * a little rain cloud ('storm') and drooping shoulders. Then follows the current status.
 */
function reactShellDone(sim: Sim, character: Character, succeeded: boolean, now: number): void {
  if (character.leaving || character.mode === 'leave' || character.mode === 'deliver') return;
  const reaction = SHELL_REACTIONS[succeeded ? 'success' : 'failure'];
  character.setIcon(reaction.icon, reaction.ms, now);
  if (succeeded) sim.pushEffect({ kind: 'confetti', charId: character.id, at: now });
  // only staged at the own desk and standing still; walking/on an outing only the icon (and the confetti) shows
  const home = sim.spots.get(character.homeSpot);
  if (home && isFreeAtDesk(character, home)) reaction.stage(character, home, now);
}

/** Rebuilds the appearance when the look of the agent changed; an art failure keeps the previous one. */
function refreshAppearance(sim: Sim, character: Character, agent: AgentInfo, previousLook: string): void {
  if (lookSig(agent) === previousLook) return;
  try {
    character.appearance = sim.art.appearanceFromSeed(agent.seed, { look: agent.look, sub: agent.kind === 'sub', parts: agent.parts });
  } catch {
    // art with a problem: keeps the appearance it already had
  }
}

/** The agent moved to another room: gives up the desk and replans. */
function followRoomChange(sim: Sim, character: Character, agent: AgentInfo): void {
  if (agent.roomId === character.roomId || character.leaving) return;
  if (character.homeSpot) sim.spots.release(character.homeSpot, character.id);
  character.homeSpot = null;
  character.roomId = agent.roomId;
  interrupt(sim, character);
}

/** A new activity of the agent: reaction icon, delegation scene and the coins for a finished request. */
function trackActivity(sim: Sim, character: Character, agent: AgentInfo, now: number): void {
  const activity = agent.activity;
  if (!activity || activity.id === character.lastActivityId) return;
  const firstSeen = character.lastActivityId === null;
  character.lastActivityId = activity.id;
  if (firstSeen) return;
  character.activityChangedAt = now;
  const reaction = ACTIVITY_REACTIONS[activity.kind];
  if (reaction) character.setIcon(reaction.icon, reaction.ms, now);
  if (activity.kind === 'delegate' && character.info.kind === 'main' && agent.status === 'working') planDelegate(sim, character, now);
  // request fulfilled: coins for the work
  if (activity.kind === 'done' && character.info.kind === 'main') sim.social.turnDone(character, now);
}

/** End of a shell: celebrates or sulks (once per notification). */
function trackShellDone(sim: Sim, character: Character, agent: AgentInfo, now: number): void {
  const done = latestShellDone(agent);
  if (!done || done.at <= character.shellDoneAt) return;
  character.shellDoneAt = done.at;
  reactShellDone(sim, character, !done.error, now);
}

/** Applies a new snapshot of an agent to its existing character. */
export function updateAgent(sim: Sim, character: Character, agent: AgentInfo, now: number): void {
  const previousStatus = character.info.status;
  const hadShells = !!character.info.shells?.length;
  const previousLook = lookSig(character.info);
  character.info = agent;
  refreshAppearance(sim, character, agent, previousLook);
  character.missingSince = null;
  followRoomChange(sim, character, agent);
  trackActivity(sim, character, agent, now);
  trackShellDone(sim, character, agent, now);
  // shells change without the status changing (e.g. a foreground command started/finished)
  if (previousStatus !== agent.status || hadShells || !!agent.shells?.length || character.mode === 'shell' || sim.away(character.id))
    refreshMode(sim, character);
  refreshShell(sim, character, now);
}

/** Creates the character of an agent; null when the art cannot dress it. After the first load it arrives by the elevator. */
export function spawn(sim: Sim, agent: AgentInfo, first: boolean, now: number): Character | null {
  let appearance;
  try {
    appearance = sim.art.appearanceFromSeed(agent.seed, { look: agent.look, sub: agent.kind === 'sub', parts: agent.parts });
  } catch {
    return null;
  }
  const character = new Character(agent, appearance);
  character.lastActivityId = agent.activity?.id ?? null;
  character.shellDoneAt = latestShellDone(agent)?.at ?? 0;
  sim.chars.set(agent.id, character);
  if (first) return character;
  // arrival by the elevator
  const elevator = pickElevator(sim, character);
  beginElevatorArrival(character, elevator, sim.spots.get(elevator.spotId)!, now);
  // subagents fired together do not come out of the elevator at the same instant
  if (agent.kind === 'sub') character.hiddenUntil += Math.floor(character.rng() * SUBAGENT_ARRIVAL_JITTER_MS);
  character.queue.push({ t: 'elevOut', elev: elevator.index, phase: 0 });
  return character;
}
