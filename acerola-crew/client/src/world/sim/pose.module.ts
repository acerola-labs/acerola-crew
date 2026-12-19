// The resting pose of a character with nothing queued: typing at the desk, asking for attention, sitting, napping, or the
// escalating shell-wait gag.
import type { SpotDef } from '../layout/types.type';
import type { Mode } from './behavior.module';
import type { Character } from './character.module';
import { shellStage, spinDir, spinPhase, yawnPhase, type ShellStage } from './shell.module';
import type { Sim } from './sim.module';

/** What a shell-wait pose needs: the character, its spot, the clock and how long it has been waiting. */
interface ShellPoseInput {
  character: Character;
  spot: SpotDef;
  now: number;
  age: number;
}

/** How long (ms) the yawn emoji stays on screen. */
const YAWN_EMOJI_MS = 1300;

/** Popcorn: arms crossed with the bucket. */
function popcornPose({ character }: ShellPoseInput): void {
  character.setPose('wait', 'popcorn');
}

/** Restless: a full spin on the chair (directions in quick sequence), arms crossed. */
function restlessPose({ character, spot, age }: ShellPoseInput): void {
  character.dir = spinDir(spinPhase(age, character.info.seed), spot.dir);
  character.setPose('wait');
}

/** Cobweb: waiting with arms crossed, with the occasional yawn (the head droops and a yawning emoji escapes). */
function cobwebPose({ character, now, age }: ShellPoseInput): void {
  if (yawnPhase(age, character.info.seed) < 0) {
    character.setPose('wait');
    return;
  }
  if (now > character.chatUntil) {
    character.chatEmoji = '🥱';
    character.chatUntil = now + YAWN_EMOJI_MS;
  }
  character.setPose('sleep');
}

/** Nap: sound asleep. */
function napPose({ character }: ShellPoseInput): void {
  character.setPose('sleep');
}

/** Pose of each stage of the shell-wait escalation. */
const SHELL_STAGE_POSES: Record<ShellStage, (input: ShellPoseInput) => void> = {
  popcorn: popcornPose,
  restless: restlessPose,
  cobweb: cobwebPose,
  nap: napPose,
};

/**
 * Pose of the shell wait seated at the desk, by the escalation (sim/shell.ts): popcorn, arms crossed with chair spins,
 * yawns under the cobweb and, finally, the nap. No allocation (runs per frame).
 */
function shellPose(sim: Sim, character: Character, spot: SpotDef, now: number): void {
  // visit: arms crossed looking at the terminal, always (the escalation depends on a time that did not come from the world)
  if (sim.visit) {
    character.setPose('wait');
    return;
  }
  const age = now - character.shellSince;
  SHELL_STAGE_POSES[character.shellStage ?? shellStage(age)]({ character, spot, now, age });
}

/** Without a spot (full room): works standing up with the laptop. */
function poseWithoutSpot(character: Character): void {
  if (character.mode === 'wait') character.setPose('raise_hand');
  else if (character.mode === 'work' && character.standTile) character.setPose('read', 'laptop');
  else character.setPose('stand');
}

/** At a standing work point. */
function poseAtStandSpot(character: Character, spot: SpotDef): void {
  character.dir = spot.dir;
  if (character.mode === 'work') character.setPose('read', 'laptop');
  else if (character.mode === 'wait') character.setPose('raise_hand');
  else character.setPose('stand');
}

/** Working at the home desk: types (on the laptop when there is no desk: stool, nook). */
function typePose(_sim: Sim, character: Character, spot: SpotDef): void {
  const laptop = spot.kind === 'stool' || spot.kind === 'nook';
  character.setPose('type', laptop ? 'laptop' : 'none');
}

/** Waiting for the user at the home desk: raises a hand. */
function raiseHandPose(_sim: Sim, character: Character): void {
  character.setPose('raise_hand');
}

/** Pose at the home desk, by mode. */
const HOME_DESK_POSES: Partial<Record<Mode, (sim: Sim, character: Character, spot: SpotDef, now: number) => void>> = {
  work: typePose,
  wait: raiseHandPose,
  shell: shellPose,
};

/** Seated: at the home desk by mode; elsewhere sitting (or napping when idle for a long time). */
function poseSeated(sim: Sim, character: Character, spot: SpotDef, now: number): void {
  character.dir = spot.dir;
  const deskPose = character.atSpot === character.homeSpot ? HOME_DESK_POSES[character.mode] : undefined;
  if (deskPose) deskPose(sim, character, spot, now);
  else if (character.mode === 'idle' && sim.longIdle(character, now)) character.setPose('sleep');
  else character.setPose('sit');
}

/** Resting pose when there are no steps (at the desk: typing, asking for attention, sitting or napping). */
export function restPose(sim: Sim, character: Character, now: number): void {
  const spot = character.atSpot ? sim.spots.get(character.atSpot) : undefined;
  if (!spot) poseWithoutSpot(character);
  else if (spot.kind === 'stand') poseAtStandSpot(character, spot);
  else if (!spot.seated) character.setPose('stand');
  else poseSeated(sim, character, spot, now);
}
