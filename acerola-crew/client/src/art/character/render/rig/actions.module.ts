// Poses of one single action: raising a hand, talking, stretching, table tennis and drinking.
import type { HeldItem } from '../../../api.type';
import { armPath, SHOULDER, type Rig } from './rig.module';

/** Raising a hand to ask for attention: the arm goes up and waves 1px on the second frame. */
export function raiseHand(rig: Rig, frame: number): void {
  const wave = frame === 1 ? 1 : 0;
  rig.armRight =
    rig.view === 'side' ? armPath(SHOULDER.near, [4, 14], [3 - wave, 6]) : armPath(SHOULDER.right, [19, 14], [19 + wave, 7 + wave]);
  rig.mouth = rig.view === 'down' && frame === 0 ? 'open' : 'none';
}

/** Talking: the mouth opens on the first frame and a hand gestures (the other hand, from the front, on the second). */
export function talk(rig: Rig, frame: number): void {
  rig.mouth = frame === 0 ? 'open' : 'none';
  if (rig.view === 'side') {
    rig.armRight = armPath(SHOULDER.near, [9, 21], frame === 0 ? [6, 19] : [7, 21]);
  } else if (frame === 0) {
    rig.armRight = armPath(SHOULDER.right, [17, 21], [18, 19]);
  } else {
    rig.armLeft = armPath(SHOULDER.left, [5, 21], [4, 19]);
  }
}

/** Stretching with both arms up, eyes closed; the body rises 1px on the second frame and the mouth opens (yawn) from the front. */
export function stretch(rig: Rig, frame: number): void {
  rig.eyes = 'closed';
  rig.mouth = rig.view === 'down' ? 'open' : 'none';
  if (frame === 1) rig.bodyDy -= 1;
  const handY = frame === 0 ? 4 : 3;
  if (rig.view === 'side') {
    rig.armRight = armPath(SHOULDER.near, [5, 13], [5, handY]);
    rig.armLeft = armPath(SHOULDER.far, [17, 12], [16, handY]);
  } else {
    rig.armLeft = armPath(SHOULDER.left, [4, 13], frame === 0 ? [5, 5] : [4, 4]);
    rig.armRight = armPath(SHOULDER.right, [18, 13], frame === 0 ? [17, 5] : [18, 4]);
  }
}

/** Table tennis: always holding the paddle; the arm swings back (frame 0) and forward (frame 1). */
export function playPingPong(rig: Rig, frame: number): void {
  rig.held = 'paddle';
  if (rig.view === 'side') {
    rig.armRight = frame === 0 ? armPath(SHOULDER.near, [13, 20], [15, 18]) : armPath(SHOULDER.near, [8, 19], [5, 18]);
  } else {
    rig.armRight = frame === 0 ? armPath(SHOULDER.right, [18, 20], [19, 18]) : armPath(SHOULDER.right, [18, 17], [19, 14]);
  }
}

/** Drinking: with nothing in hand it is coffee. The cup is down on frame 0 and at the mouth on frame 1. */
export function drink(rig: Rig, frame: number, requested: HeldItem): void {
  if (requested === 'none') rig.held = 'coffee';
  const atMouth = frame === 1;
  if (rig.view === 'side') {
    rig.armRight = atMouth ? armPath(SHOULDER.near, [8, 19], [6, 15]) : armPath(SHOULDER.near, [10, 21], [8, 21]);
  } else if (rig.view === 'down') {
    rig.armRight = atMouth ? armPath(SHOULDER.right, [16, 19], [13, 15]) : armPath(SHOULDER.right, [17, 21], [16, 21]);
  } else {
    rig.armRight = atMouth ? armPath(SHOULDER.right, [18, 17], [16, 14]) : armPath(SHOULDER.right, [17, 21], [16, 21]);
  }
}
