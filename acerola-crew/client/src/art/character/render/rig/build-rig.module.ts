// Builds the rig of a character frame: starts from a resting body and lets the pose adjust it, then applies the generic rule for
// held items. Each pose lives in its own file, grouped by theme; this table is the only place that connects a pose to its code.
import type { CharacterFrameRequest, HeldItem, Pose } from '../../../api.type';
import type { HeadView } from '../../hair/hair.data';
import { frameInLoop, isSeated } from '../poses.module';
import { drink, playPingPong, raiseHand, stretch, talk } from './actions.module';
import { dozeOff, operateMachine, reading, typing, waitForShell } from './desk.module';
import { holdItem } from './held-arms.module';
import { idle, walkCycle } from './locomotion.module';
import { cheer, groom, laugh, playVideoGame, rockPaperScissors, sulk } from './social.module';
import { restingRig, type Rig } from './rig.module';

export type { ArmPath, EyeState, MouthState, Point, Rig } from './rig.module';
export { handOf } from './rig.module';

/**
 * Adjusts a resting rig for one pose. `frame` is already inside the animation loop; `requested` is the item the request asked
 * for (a pose may swap it, which is why the rig keeps its own `held`).
 */
type PoseRigger = (rig: Rig, frame: number, requested: HeldItem) => void;

const POSE_RIGGERS: Readonly<Record<Pose, PoseRigger>> = {
  stand: idle,
  sit: idle,
  walk: (rig, frame) => walkCycle(rig, frame, false),
  run: (rig, frame) => walkCycle(rig, frame, true),
  type: typing,
  sleep: dozeOff,
  use: operateMachine,
  read: reading,
  wait: waitForShell,
  raise_hand: raiseHand,
  talk,
  stretch,
  play: playPingPong,
  drink,
  cheer,
  laugh,
  game: playVideoGame,
  rps: rockPaperScissors,
  groom,
  sulk,
};

/** The rig of the frame a request asks for, seen in the given direction. */
export function buildRig(request: CharacterFrameRequest, view: HeadView): Rig {
  const { pose } = request;
  const requested = request.held ?? 'none';
  const rig = restingRig(view, isSeated(pose, request.seated), requested);
  POSE_RIGGERS[pose](rig, frameInLoop(pose, request.frame), requested);
  holdItem(rig, pose);
  return rig;
}
