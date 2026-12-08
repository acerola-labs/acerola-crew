// The per-frame loop of the simulation: animation clocks, the current step, planning when the queue is empty, and the
// once-a-second housekeeping.
import { MISSING_DEBOUNCE_MS } from '../constants.data';
import type { Character } from './character.module';
import { shellStage } from './shell.module';
import { refreshMode } from './sim-agent.module';
import { RETHINK_MS } from './sim-constants.data';
import { relayout } from './sim-layout.module';
import { clearPlan, think } from './sim-plan.module';
import { restPose } from './sim-pose.module';
import { refreshRoomInfo, updateRooms } from './sim-rooms.module';
import { runStep } from './sim-step.module';
import { applyVisitLight, runVisitor } from './sim-visit.module';
import type { Sim } from './sim.module';

/** How often (ms) the low-frequency checks run. */
const HOUSEKEEPING_MS = 1000;
/** The sleeping icon never expires by itself: it is dropped when the character wakes up. */
const FOREVER_MS = 1e12;

/** Advances animation clocks and expires icons. */
function animate(sim: Sim, character: Character, delta: number, now: number): void {
  character.animT += delta * 1000;
  character.updateLane(delta);
  if (character.icon && now >= character.iconUntil) character.icon = null;
  // "zzz" only while sleeping: whoever stands up (a gathering called, a party in the room, an outing) woke up, and the icon
  // does not go along. The nap at the desk of someone idle for a long time does not change the mode, so nobody else
  // would clear it.
  if (character.icon === 'zzz' && character.pose !== 'sleep') character.icon = null;
  if (character.mode === 'shell' && character.shellSince && !sim.visit) character.shellStage = shellStage(now - character.shellSince);
}

/** Applies a pending replan (asked while a step that could not be interrupted was running). */
function applyReplan(sim: Sim, character: Character): void {
  if (!character.replan) return;
  character.replan = false;
  clearPlan(sim, character);
}

/** Runs one frame of the current step; true when there was a step to run. */
function runCurrentStep(sim: Sim, character: Character, delta: number, now: number): boolean {
  if (!character.step) {
    applyReplan(sim, character);
    character.step = character.queue.shift() ?? null;
    character.stepT = 0;
    character.stepStarted = false;
  }
  if (!character.step) return false;
  const done = runStep(sim, character, character.step, { delta, now });
  character.stepT += delta * 1000;
  if (done) {
    character.step = null;
    applyReplan(sim, character);
  }
  return true;
}

/** One frame of one character. */
function runCharacter(sim: Sim, character: Character, delta: number, now: number): void {
  animate(sim, character, delta, now);
  if (runCurrentStep(sim, character, delta, now)) return;
  // empty queue: decides the next plan or rests
  if (now >= character.thinkAt && !think(sim, character, now)) character.thinkAt = now + RETHINK_MS;
  if (!character.step && !character.queue.length) restPose(sim, character, now);
}

/** Does the character's mode need a fresh look even without a new snapshot? */
function needsModeRefresh(character: Character): boolean {
  if (character.leaving) return false;
  // a foreground command passed the 10 s mark (or the wait ended): the mode changes without a new snapshot
  return (
    character.info.kind === 'sub' || character.mode === 'shell' || (character.info.status === 'working' && !!character.info.shells?.length)
  );
}

/** Shows the sleeping icon on whoever has been idle long enough to nap at the desk. */
function showNapIcon(sim: Sim, character: Character, now: number): void {
  const napping =
    character.mode === 'idle' && sim.longIdle(character, now) && character.atSpot === character.homeSpot && character.pose === 'sleep';
  if (napping && character.icon !== 'zzz') character.setIcon('zzz', FOREVER_MS, now);
}

/** Low-frequency checks (parent leaving, rooms with no owner, shrinking the building). */
function housekeeping(sim: Sim, now: number): void {
  for (const character of sim.chars.values()) {
    if (needsModeRefresh(character)) refreshMode(sim, character);
    showNapIcon(sim, character, now);
  }
  if (sim.shrinkPending) relayout(sim);
  sim.social.housekeeping(now);
  for (const [id, until] of sim.machineUntil) if (until < now) sim.machineUntil.delete(id);
  refreshRoomInfo(sim);
  if (sim.visit) applyVisitLight(sim, now);
}

/** Runs a frame of every character (refreshing the mode of the ones that just became missing) and of the visitor. */
function runCharacters(sim: Sim, delta: number, now: number): void {
  for (const character of sim.chars.values()) {
    if (character.missingSince !== null && !character.leaving && now - character.missingSince >= MISSING_DEBOUNCE_MS)
      refreshMode(sim, character);
    runCharacter(sim, character, delta, now);
  }
  if (sim.visitor) runVisitor(sim, sim.visitor, delta, now);
}

/** Drops the characters that left the world, giving back their spots. */
function removeGone(sim: Sim): void {
  for (const [id, character] of sim.chars) {
    if (character.gone) {
      sim.spots.releaseAll(id);
      sim.chars.delete(id);
    }
  }
}

/** Advances the whole simulation by one frame. */
export function updateSim(sim: Sim, delta: number, now: number): void {
  sim.now = now;
  for (const elevator of sim.elevators) elevator.update(delta, now);
  updateRooms(sim, now);
  sim.social.update(now);
  if (sim.roomFx.active.size) sim.roomFx.update(sim, now);
  runCharacters(sim, delta, now);
  removeGone(sim);
  if (now >= sim.nextHousekeeping) {
    sim.nextHousekeeping = now + HOUSEKEEPING_MS;
    housekeeping(sim, now);
  }
}
