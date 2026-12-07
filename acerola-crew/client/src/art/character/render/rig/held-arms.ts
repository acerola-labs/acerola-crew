// The generic rule for how the arms hold an item, applied after the pose has had its say. Poses that already place the hand
// (drinking, cheering...) are left alone; for the rest, big items go in both hands in front of the chest and small ones in the
// right hand with the elbow bent.
import type { Pose } from '../../../api';
import { TWO_HANDED_ITEMS } from '../held-items';
import { armPath, SHOULDER, type Rig } from './types';

/** Poses that position the hands (and the item) on their own: the generic rule does not touch them. */
const PLACES_OWN_HANDS: ReadonlySet<Pose> = new Set<Pose>(['play', 'drink', 'raise_hand', 'stretch', 'cheer', 'laugh', 'game', 'rps', 'groom', 'sulk']);

/** Poses whose hands are busy with something else: a small item does not bend the arm (typing, pressing a button...). */
const HANDS_BUSY: ReadonlySet<Pose> = new Set<Pose>(['type', 'use', 'sleep', 'talk']);

/** Poses in which a paddle is simply carried; in any other pose it is put down. */
const CARRIES_PADDLE: ReadonlySet<Pose> = new Set<Pose>(['stand', 'walk', 'run']);

/** Puts the arms around the held item (if any) and drops items that make no sense for the pose. */
export function holdItem(rig: Rig, pose: Pose): void {
  const item = rig.held;
  const handsFree = item !== 'none' && !rig.heldAt && !PLACES_OWN_HANDS.has(pose);
  if (handsFree && (TWO_HANDED_ITEMS.has(item) || pose === 'read')) {
    rig.bothHands = true;
    if (rig.view === 'side') {
      rig.armRight = armPath(SHOULDER.near, [10, 21], [7, 21]);
      rig.armLeft = armPath(SHOULDER.far, [12, 21], [8, 20]);
    } else {
      rig.armLeft = armPath(SHOULDER.left, [6, 20], [8, 21]);
      rig.armRight = armPath(SHOULDER.right, [16, 20], [14, 21]);
    }
  } else if (handsFree && !HANDS_BUSY.has(pose)) {
    // A cup, bottle or paddle in one hand, the arm bent in front.
    rig.armRight = rig.view === 'side' ? armPath(SHOULDER.near, [10, 21], [8, 21]) : armPath(SHOULDER.right, [17, 21], [16, 21]);
  }
  if (item === 'paddle' && pose !== 'play') rig.held = CARRIES_PADDLE.has(pose) ? 'paddle' : 'none';
}
