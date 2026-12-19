// The generic rule for how the arms hold an item, applied after the pose has had its say. Poses that already place the hand
// (drinking, cheering...) are left alone; for the rest, big items go in both hands in front of the chest and small ones in the
// right hand with the elbow bent.
import type { Pose } from '../../../api.type';
import { TWO_HANDED_ITEMS } from '../held-items.data';
import { armPath, SHOULDER, type Rig } from './rig.module';

/** Poses that position the hands (and the item) on their own: the generic rule does not touch them. */
const PLACES_OWN_HANDS: ReadonlySet<Pose> = new Set<Pose>([
  'play',
  'drink',
  'raise_hand',
  'stretch',
  'cheer',
  'laugh',
  'game',
  'rps',
  'groom',
  'sulk',
]);

/** Poses whose hands are busy with something else: a small item does not bend the arm (typing, pressing a button...). */
const HANDS_BUSY: ReadonlySet<Pose> = new Set<Pose>(['type', 'use', 'sleep', 'talk']);

/** Poses in which a paddle is simply carried; in any other pose it is put down. */
const CARRIES_PADDLE: ReadonlySet<Pose> = new Set<Pose>(['stand', 'walk', 'run']);

/** Puts the arms around the held item (if any) and drops items that make no sense for the pose. */
export function holdItem(rig: Rig, pose: Pose): void {
  if (handsAreFree(rig, pose)) {
    if (TWO_HANDED_ITEMS.has(rig.held) || pose === 'read') holdWithBothHands(rig);
    else if (!HANDS_BUSY.has(pose)) holdInOneHand(rig);
  }
  if (rig.held === 'paddle' && pose !== 'play') rig.held = CARRIES_PADDLE.has(pose) ? 'paddle' : 'none';
}

/** There is an item and neither the pose nor the rig already places the hands for it. */
function handsAreFree(rig: Rig, pose: Pose): boolean {
  return rig.held !== 'none' && !rig.heldAt && !PLACES_OWN_HANDS.has(pose);
}

/** Both hands in front of the chest, the item between them. */
function holdWithBothHands(rig: Rig): void {
  rig.bothHands = true;
  if (rig.view === 'side') {
    rig.armRight = armPath(SHOULDER.near, [10, 21], [7, 21]);
    rig.armLeft = armPath(SHOULDER.far, [12, 21], [8, 20]);
  } else {
    rig.armLeft = armPath(SHOULDER.left, [6, 20], [8, 21]);
    rig.armRight = armPath(SHOULDER.right, [16, 20], [14, 21]);
  }
}

/** A cup, bottle or paddle in one hand, the arm bent in front. */
function holdInOneHand(rig: Rig): void {
  rig.armRight = rig.view === 'side' ? armPath(SHOULDER.near, [10, 21], [8, 21]) : armPath(SHOULDER.right, [17, 21], [16, 21]);
}
