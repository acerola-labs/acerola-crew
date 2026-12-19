// The "rig" of a character frame: where the limbs, head and held item are for one pose, frame and viewing direction. Poses fill
// a rig in (rig/*.ts); the drawing code (draw/*.ts) only reads it. All positions are in standing coordinates (see geometry.ts):
// the offsets in the rig (`bodyDy`, `leanX`...) are added on top when drawing.
import type { HeldItem } from '../../../api.type';
import type { HeadView } from '../../hair/hair.data';
import { SEAT_DROP, TORSO_TOP } from '../geometry.data';

/** A position on the sheet: [x, y]. */
export type Point = readonly [x: number, y: number];

/** An arm as the path a 2x2 brush follows: shoulder, then any number of bends, then the hand (the last point). */
export interface ArmPath {
  readonly points: readonly Point[];
}

/** 'half' = lids half closed (boredom); 'happy' = eyes closed in an arch (^ ^), laughing. */
export type EyeState = 'open' | 'closed' | 'half' | 'happy';

/** 'wide' = a roaring laugh (mouth wide, tongue showing); 'frown' = a sad mouth (corners down). */
export type MouthState = 'none' | 'open' | 'wide' | 'frown';

/** How far a leg is shifted: vertically seen from the front or back, horizontally in profile. */
export interface LegOffset {
  dx: number;
  dy: number;
}

/** Where every moving part of a character is for one pose, frame and viewing side. */
export interface Rig {
  view: HeadView;
  seated: boolean;
  /** Vertical shift of the torso, arms and head together (sitting, breathing, bouncing). */
  bodyDy: number;
  /** Extra vertical shift of the head alone (a nod, dozing off). */
  headDy: number;
  /** Horizontal lean in profile (running, laughing): shifts the head and torso. */
  leanX: number;
  /** Left and right leg as seen on screen; in profile the left one is the far leg. */
  legLeft: LegOffset;
  legRight: LegOffset;
  /** Left and right arm as seen on screen; in profile the left one is the far arm. */
  armLeft: ArmPath;
  armRight: ArmPath;
  eyes: EyeState;
  mouth: MouthState;
  held: HeldItem;
  /** The held item is behind the body (seen from the back). */
  heldBehind: boolean;
  /** Both hands hold the item (the hands are drawn over it). */
  bothHands: boolean;
  /**
   * A FIXED position for the item, independent of the hand: the popcorn bucket on the lap while the hand travels between the
   * bucket and the mouth. null = the item follows the right hand.
   */
  heldAt: Point | null;
  /** Seated: the tip of the right shoe lifts 1px (a tapping foot, impatience). */
  toeTap: boolean;
  /** Fingertips (2px of skin) tapping on the arm: seen from the back, with the arms crossed. */
  fingerTapAt: Point | null;
  /** A popcorn kernel between the fingers (2px) on its way to the mouth. */
  kernelAt: Point | null;
  /** Seen from the front: arms crossed, drawn by hand (see draw/arms.ts). `fingersUp` raises the tapping fingers. */
  crossedArms: { fingersUp: boolean } | null;
}

/**
 * Where an arm starts. Seen from the front or back the two shoulders are left and right on screen; in profile (facing left) the
 * arms are the far one and the near one.
 */
export const SHOULDER = {
  left: [6, TORSO_TOP],
  right: [16, TORSO_TOP],
  far: [12, TORSO_TOP],
  near: [10, TORSO_TOP],
} as const satisfies Record<string, Point>;

/** Builds an arm from its path. */
export function armPath(...points: Point[]): ArmPath {
  return { points };
}

/** Arms hanging straight down at the sides (seen from the front or back). */
export const ARM_DOWN_LEFT: ArmPath = armPath(SHOULDER.left, [6, 22]);
/** The right arm hanging straight down. */
export const ARM_DOWN_RIGHT: ArmPath = armPath(SHOULDER.right, [16, 22]);

/** The hand (last point) of an arm. */
export function handOf(arm: ArmPath): Point {
  return arm.points[arm.points.length - 1];
}

/** A rig standing still: the starting point every pose adjusts. */
export function restingRig(view: HeadView, seated: boolean, held: HeldItem): Rig {
  const profile = view === 'side';
  return {
    view,
    seated,
    bodyDy: seated ? SEAT_DROP : 0,
    headDy: 0,
    leanX: 0,
    legLeft: { dx: 0, dy: 0 },
    legRight: { dx: 0, dy: 0 },
    armLeft: profile ? armPath(SHOULDER.far, [12, 22]) : ARM_DOWN_LEFT,
    armRight: profile ? armPath(SHOULDER.near, [10, 22]) : ARM_DOWN_RIGHT,
    eyes: 'open',
    mouth: 'none',
    held,
    heldBehind: view === 'up',
    bothHands: false,
    heldAt: null,
    toeTap: false,
    fingerTapAt: null,
    kernelAt: null,
    crossedArms: null,
  };
}
