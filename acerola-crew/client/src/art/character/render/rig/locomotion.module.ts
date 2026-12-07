// Poses on the move or standing still: idle (stand, sit), walk and run.
import { armPath, SHOULDER, type Rig } from './rig.module';

/** Standing or sitting still: the head sinks 1px on the second frame, as if breathing. */
export function idle(rig: Rig, frame: number): void {
  if (frame === 1) rig.headDy = 1;
}

/**
 * Walking and running share one four-frame cycle. Running swings legs and arms wider and, in profile, leans the body forward.
 * Frames 1 and 3 are the "passing" frames, when the body is 1px higher.
 */
export function walkCycle(rig: Rig, frame: number, running: boolean): void {
  if (frame === 1 || frame === 3) rig.bodyDy -= 1;
  if (rig.view === 'side') strideInProfile(rig, frame, running);
  else strideFromFrontOrBack(rig, frame, running);
}

/** In profile the legs swing forward and back (one lifts off the ground on its way, frames 1 and 3) and the arms swing against them. */
function strideInProfile(rig: Rig, frame: number, running: boolean): void {
  const reach = running ? 2 : 1;
  const stride = [reach + 2, 0, -(reach + 2), 0][frame];
  rig.legRight = { dx: -stride, dy: frame === 3 ? -2 : 0 };
  rig.legLeft = { dx: stride, dy: frame === 1 ? -2 : 0 };
  const swing = [-2 - (running ? 1 : 0), 0, 2 + (running ? 1 : 0), 0][frame];
  const handY = running ? 21 : 22;
  rig.armRight = armPath(SHOULDER.near, [10 + swing, handY]);
  rig.armLeft = armPath(SHOULDER.far, [12 - swing, handY]);
  if (running) rig.leanX = -1;
}

/** From the front or back the legs only rise and fall; the arms swing up and down against them. */
function strideFromFrontOrBack(rig: Rig, frame: number, running: boolean): void {
  const lift = running ? 2 : 1;
  rig.legLeft.dy = [1, 0, 0, -lift][frame];
  rig.legRight.dy = [0, -lift, 1, 0][frame];
  const armSwing = [-1, 0, 1, 0][frame] * (running ? 2 : 1);
  const spread = running ? 1 : 0;
  rig.armLeft = armPath(SHOULDER.left, [6 - spread, 22 + armSwing]);
  rig.armRight = armPath(SHOULDER.right, [16 + spread, 22 - armSwing]);
}
