// Poses of a person at work: typing, dozing, operating a machine, reading, and waiting for a shell to finish.
import type { HeldItem } from '../../../api.type';
import { armPath, SHOULDER, type Rig } from './rig.module';

/** Typing at a desk (usually seen from the back): the hands alternate, one rising while the other falls. */
export function typing(rig: Rig, frame: number): void {
  const leftUp = frame % 2 === 0;
  if (rig.view === 'up') {
    rig.armLeft = armPath([7, 19], [5, 21], [6, 18 + (leftUp ? -1 : 0)]);
    rig.armRight = armPath([15, 19], [17, 21], [16, 18 + (leftUp ? 0 : -1)]);
  } else if (rig.view === 'down') {
    rig.armLeft = armPath(SHOULDER.left, [6, 21], [8, 22 + (leftUp ? 0 : 1)]);
    rig.armRight = armPath(SHOULDER.right, [16, 21], [14, 22 + (leftUp ? 1 : 0)]);
  } else {
    rig.armRight = armPath(SHOULDER.near, [9, 21], [6, 21 + (leftUp ? 0 : -1)]);
    rig.armLeft = armPath(SHOULDER.far, [11, 21], [7, 21 + (leftUp ? -1 : 0)]);
  }
}

/** Dozing off at the desk: eyes closed and the head dropping lower on the second frame. */
export function dozeOff(rig: Rig, frame: number): void {
  rig.headDy = frame === 0 ? 2 : 3;
  rig.eyes = 'closed';
  if (rig.view === 'down') {
    rig.armLeft = armPath(SHOULDER.left, [7, 21], [9, 22]);
    rig.armRight = armPath(SHOULDER.right, [15, 21], [13, 22]);
  }
}

/** Operating a machine (printer, coffee maker): the right arm reaches out in front, pressing a little on the second frame. */
export function operateMachine(rig: Rig, frame: number): void {
  const press = frame === 1 ? 1 : 0;
  if (rig.view === 'up') rig.armRight = armPath(SHOULDER.right, [17, 15], [16, 12 - press]);
  else if (rig.view === 'down') rig.armRight = armPath(SHOULDER.right, [16, 21], [14, 23 + press]);
  else rig.armRight = armPath(SHOULDER.near, [8, 20], [5 - press, 20]);
}

/** Reading: with nothing in hand the character reads a book; the generic held-item rule puts both hands on it. */
export function reading(rig: Rig, frame: number, requested: HeldItem): void {
  rig.held = requested === 'none' ? 'book' : requested;
  if (frame === 1) rig.headDy = 1;
}

/**
 * Waiting for a shell to finish: seated and leaning back 1px (up when seen from the front, because the backrest is to the
 * north; down from the back, because it is to the south; backward in profile).
 * - With popcorn: the bucket on the lap or hugged, the hand alternating between the bucket (frame 0) and the mouth (1). From
 *   the back the bucket rests beside the hip, outside the backrest, to stay readable.
 * - With no item: arms crossed, fingers tapping on the arm, foot tapping, a bored look.
 * - With any other item: like 'sit' holding it (the generic held-item rule places the arms).
 */
export function waitForShell(rig: Rig, frame: number, requested: HeldItem): void {
  if (rig.view === 'down') rig.bodyDy -= 1;
  else if (rig.view === 'up') rig.bodyDy += 1;
  else rig.leanX = 1;
  const eating = frame === 1;
  if (requested === 'popcorn') {
    waitWithPopcorn(rig, eating);
    return;
  }
  if (requested !== 'none') return;
  // Arms crossed, tapping the fingers (on the second frame the top hand rises 1px) and the foot.
  const lifted = frame === 1;
  rig.eyes = 'half';
  rig.toeTap = lifted;
  const tap = lifted ? -1 : 0;
  if (rig.view === 'down') {
    rig.crossedArms = { fingersUp: lifted };
  } else if (rig.view === 'up') {
    // From the back only the elbows stick out; the fingertips tap on the left arm.
    rig.armLeft = armPath(SHOULDER.left, [4, 20], [6, 22]);
    rig.armRight = armPath(SHOULDER.right, [18, 20], [16, 22]);
    rig.fingerTapAt = [3, 19 + tap];
  } else {
    rig.armLeft = armPath(SHOULDER.far, [12, 21], [9, 21]);
    rig.armRight = armPath(SHOULDER.near, [10, 21], [7, 20 + tap]);
  }
}

/** The popcorn variant of `wait`: where the bucket sits and how the hand goes to the mouth, for each direction. */
function waitWithPopcorn(rig: Rig, eating: boolean): void {
  rig.heldBehind = false;
  if (rig.view === 'down') {
    // Bucket hugged against the chin: the desk back (the monitor's rear) hides the sprite from y~26 down, so kernels, rim and
    // the three stripes all have to fit above that. The hand goes from the side of the bucket (chewing, mouth open) to the
    // mouth (covering it, with a kernel between the fingers).
    rig.heldAt = [9, 17];
    rig.armLeft = armPath(SHOULDER.left, [6, 21], [9, 21]);
    rig.armRight = eating ? armPath(SHOULDER.right, [17, 19], [11, 15]) : armPath(SHOULDER.right, [16, 20], [15, 20]);
    rig.mouth = eating ? 'none' : 'open';
    if (eating) rig.kernelAt = [11, 14];
  } else if (rig.view === 'up') {
    // From the back: bucket beside the left hip; the left arm dips into it and carries to the mouth (the hand disappears
    // behind the head, the elbow sticks out).
    rig.heldAt = [0, 18];
    rig.armRight = armPath(SHOULDER.right, [16, 22]);
    rig.armLeft = eating ? armPath(SHOULDER.left, [3, 16], [6, 13]) : armPath(SHOULDER.left, [4, 20], [3, 18]);
  } else {
    // Profile (facing left): bucket on the lap, in front of the belly.
    rig.heldAt = [3, 18];
    rig.armLeft = armPath(SHOULDER.far, [12, 21], [8, 22]);
    rig.armRight = eating ? armPath(SHOULDER.near, [9, 21], [5, 16]) : armPath(SHOULDER.near, [10, 21], [6, 19]);
    rig.mouth = eating ? 'none' : 'open';
    if (eating) rig.kernelAt = [5, 15];
  }
}
