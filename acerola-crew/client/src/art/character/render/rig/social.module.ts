// Poses of the lounge and the office banter: cheering, laughing, video games, rock-paper-scissors, grooming and sulking.
import type { HeldItem } from '../../../api.type';
import { HAND_GESTURES } from '../held-items.data';
import { armPath, SHOULDER, type ArmPath, type Rig } from './rig.module';

/**
 * Cheering: both arms up in a V with closed fists and the mouth open. On frame 1 the character jumps (the whole body rises
 * 2px; seated, just a bounce) with joyful eyes. In profile the far arm passes behind the head and shows above it.
 */
export function cheer(rig: Rig, frame: number): void {
  const jump = frame === 1;
  rig.mouth = 'open';
  if (jump) {
    rig.eyes = 'happy';
    if (rig.seated) {
      rig.bodyDy -= 1;
    } else {
      rig.bodyDy -= 2;
      rig.legLeft = { dx: 0, dy: -2 };
      rig.legRight = { dx: 0, dy: -2 };
    }
  }
  // The fists go above the top of the head. Seated with their back to the camera (a sofa facing the TV), only the head and
  // the hands rise above the backrest.
  if (rig.view === 'side') {
    rig.armRight = jump ? armPath(SHOULDER.near, [5, 13], [3, 3]) : armPath(SHOULDER.near, [6, 13], [4, 4]);
    rig.armLeft = jump ? armPath(SHOULDER.far, [17, 12], [18, 2]) : armPath(SHOULDER.far, [16, 12], [17, 3]);
    return;
  }
  rig.armLeft = jump ? armPath(SHOULDER.left, [3, 12], [2, 3]) : armPath(SHOULDER.left, [4, 12], [3, 4]);
  rig.armRight = jump ? armPath(SHOULDER.right, [19, 12], [20, 3]) : armPath(SHOULDER.right, [18, 12], [19, 4]);
}

/**
 * Laughing out loud: eyes closed in an arch, a wide mouth, one hand on the belly and the body shaking 1px; on frame 1 the
 * other hand slaps the thigh and, in profile, the body folds forward.
 */
export function laugh(rig: Rig, frame: number): void {
  rig.eyes = 'happy';
  rig.mouth = frame === 0 ? 'wide' : 'open';
  if (frame === 0) rig.bodyDy -= 1;
  if (rig.view === 'side') {
    rig.leanX = frame === 0 ? 1 : -1;
    rig.armRight = armPath(SHOULDER.near, [10, 21], [7, 22]);
    rig.armLeft = frame === 0 ? armPath(SHOULDER.far, [12, 22]) : armPath(SHOULDER.far, [11, 21], [9, 23]);
    return;
  }
  if (rig.view === 'up') {
    // From the back: elbows out (the hands are on the belly, hidden by the body).
    rig.armLeft = armPath(SHOULDER.left, [4, 21], [7, 22]);
    rig.armRight = armPath(SHOULDER.right, [18, 21], [15, 22]);
    return;
  }
  rig.armRight = armPath(SHOULDER.right, [17, 21], [14, 22]);
  rig.armLeft = frame === 0 ? armPath(SHOULDER.left, [6, 22]) : armPath(SHOULDER.left, [5, 21], [4, 23]);
}

/**
 * Playing a video game: a controller in both hands in front of the chest, the thumbs alternating (one hand rises 1px each
 * frame). In profile the body leans toward the screen; from the back only the elbows show, moving, because the controller is
 * hidden by the body.
 */
export function playVideoGame(rig: Rig, frame: number): void {
  rig.held = 'controller';
  rig.bothHands = true;
  const leftThumb = frame === 0 ? 0 : 1;
  const rightThumb = 1 - leftThumb;
  if (rig.view === 'down') {
    rig.heldAt = [9, 20];
    rig.armLeft = armPath(SHOULDER.left, [6, 20], [8, 20 + leftThumb]);
    rig.armRight = armPath(SHOULDER.right, [16, 20], [15, 20 + rightThumb]);
    return;
  }
  if (rig.view === 'side') {
    rig.leanX = -1;
    rig.heldAt = [4, 19];
    rig.armLeft = armPath(SHOULDER.far, [11, 21], [7, 20 + leftThumb]);
    rig.armRight = armPath(SHOULDER.near, [10, 21], [6, 20 + rightThumb]);
    return;
  }
  rig.held = 'none';
  rig.bothHands = false;
  rig.armLeft = armPath(SHOULDER.left, [4, 20], [7, 21 + leftThumb]);
  rig.armRight = armPath(SHOULDER.right, [18, 20], [15, 21 + rightThumb]);
}

/**
 * Rock-paper-scissors. Without a gesture: the fist rises (frame 0, shouting) and falls (frame 1) with the count. With a gesture:
 * the arm reaches out to the opponent showing the hand: forward in profile, in front of the chest from the front, and out to
 * the side from the back (to stay readable).
 */
export function rockPaperScissors(rig: Rig, frame: number, requested: HeldItem): void {
  const reveal = HAND_GESTURES.has(requested);
  rig.held = reveal ? requested : 'rock';
  rig.heldBehind = false;
  if (!reveal) {
    countdown(rig, frame === 0);
    return;
  }
  const bob = frame === 1 ? -1 : 0;
  if (rig.view === 'side') {
    rig.armRight = armPath(SHOULDER.near, [7, 19], [4, 19 + bob]);
    rig.armLeft = armPath(SHOULDER.far, [12, 22]);
  } else if (rig.view === 'down') {
    rig.armRight = armPath(SHOULDER.right, [16, 20], [13, 20 + bob]);
    rig.armLeft = armPath(SHOULDER.left, [6, 22]);
  } else {
    rig.armRight = armPath(SHOULDER.right, [19, 18], [21, 17 + bob]);
    rig.armLeft = armPath(SHOULDER.left, [6, 22]);
  }
}

/** The "one, two, three" of rock-paper-scissors: the fist up and the mouth open, then down. */
function countdown(rig: Rig, fistUp: boolean): void {
  if (rig.view !== 'up') rig.mouth = fistUp ? 'open' : 'none';
  if (rig.view === 'side') {
    rig.armRight = fistUp ? armPath(SHOULDER.near, [6, 16], [3, 12]) : armPath(SHOULDER.near, [6, 18], [3, 16]);
    rig.armLeft = armPath(SHOULDER.far, [12, 22]);
  } else if (rig.view === 'down') {
    rig.armRight = fistUp ? armPath(SHOULDER.right, [18, 15], [18, 11]) : armPath(SHOULDER.right, [18, 18], [18, 15]);
    rig.armLeft = armPath(SHOULDER.left, [5, 21], [6, 22]);
  } else {
    rig.armRight = fistUp ? armPath(SHOULDER.right, [19, 15], [20, 11]) : armPath(SHOULDER.right, [19, 18], [20, 15]);
    rig.armLeft = armPath(SHOULDER.left, [6, 22]);
  }
}

/**
 * Grooming in front of the mirror: one hand near the face or hair, going back and forth. From the back (the normal view, facing
 * the mirror) the elbow is raised out and the hand shows at the side of the head; from the front the hand passes lipstick or
 * a comb at the height of the mouth or hair.
 */
export function groom(rig: Rig, frame: number, requested: HeldItem): void {
  rig.heldBehind = false;
  const comb = requested === 'comb';
  const first = frame === 0;
  if (rig.view === 'up') {
    rig.armRight = first ? armPath(SHOULDER.right, [20, 15], [18, 11]) : armPath(SHOULDER.right, [20, 14], [17, 9]);
  } else if (rig.view === 'side') {
    rig.armRight = groomingArmInProfile(comb, first);
  } else {
    rig.armRight = groomingArmFromFront(comb, first);
    if (!comb) rig.mouth = 'none';
  }
}

/** The grooming arm in profile: up by the hair with a comb, near the mouth with a lipstick. */
function groomingArmInProfile(comb: boolean, first: boolean): ArmPath {
  if (comb) return first ? armPath(SHOULDER.near, [8, 15], [9, 9]) : armPath(SHOULDER.near, [8, 14], [11, 8]);
  return first ? armPath(SHOULDER.near, [9, 17], [6, 15]) : armPath(SHOULDER.near, [9, 16], [6, 14]);
}

/** The grooming arm from the front: up by the hair with a comb, at the mouth with a lipstick. */
function groomingArmFromFront(comb: boolean, first: boolean): ArmPath {
  if (comb) return first ? armPath(SHOULDER.right, [19, 14], [18, 9]) : armPath(SHOULDER.right, [19, 13], [16, 8]);
  return first ? armPath(SHOULDER.right, [18, 17], [14, 15]) : armPath(SHOULDER.right, [18, 17], [13, 15]);
}

/** Sulking: drooping shoulders, head down, half-closed eyes, a frown and arms hanging. */
export function sulk(rig: Rig, frame: number): void {
  rig.eyes = 'half';
  rig.mouth = 'frown';
  rig.headDy = frame === 0 ? 1 : 2;
  if (!rig.seated) rig.bodyDy += 1;
  if (rig.view === 'side') {
    rig.leanX = -1;
    rig.armRight = armPath(SHOULDER.near, [10, 22]);
    rig.armLeft = armPath(SHOULDER.far, [12, 22]);
    return;
  }
  rig.armLeft = armPath(SHOULDER.left, [7, 22]);
  rig.armRight = armPath(SHOULDER.right, [15, 22]);
}
