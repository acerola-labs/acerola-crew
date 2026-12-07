// Where the held item goes: relative to the hand that carries it, or at a fixed spot in front of the chest when both hands hold it.
import type { HeldItem } from '../../../api.type';
import { HAND_GESTURES } from '../held-items.data';
import { handOf, type Point } from '../rig/rig.module';
import { type DrawContext, torsoTop } from './draw-context.util';

/** How far from the hand an item's top-left corner sits, seen from the front and in profile. */
interface HandOffset {
  front: Point;
  side: Point;
}

const SAME_ON_BOTH_SIDES = (offset: Point): HandOffset => ({ front: offset, side: offset });

/** Offsets of the items held in one hand; any other item sits 2px above the hand. */
const OFFSET_FROM_HAND: Readonly<Partial<Record<HeldItem, HandOffset>>> = {
  coffee: { front: [0, -3], side: [-3, -3] },
  water: { front: [0, -3], side: [-2, -3] },
  paddle: { front: [1, -4], side: [-2, -5] },
  // The popcorn is held by the side of the bucket (the hand sits on the back/left rim).
  popcorn: { front: [1, -4], side: [-5, -4] },
  controller: SAME_ON_BOTH_SIDES([-2, 0]),
  phone: { front: [0, -4], side: [-2, -3] },
  lipstick: SAME_ON_BOTH_SIDES([-2, 1]),
  comb: SAME_ON_BOTH_SIDES([-1, -2]),
};

const DEFAULT_OFFSET: Point = [0, -2];

/** Where items held with both hands sit in front of the chest: x, and rows below the first one. */
const IN_FRONT_OF_CHEST: Readonly<Partial<Record<HeldItem, Point>>> = {
  phone: [10, 0],
  box: [7, 0],
  laptop: [8, 1],
};

const IN_FRONT_OF_CHEST_DEFAULT: Point = [9, 0];

/** An open book is held a bit lower and further left than the other items. */
const OPEN_BOOK_IN_FRONT: Point = [8, 1];

/** Where the item held with both hands sits. */
function bothHandsPosition(ctx: DrawContext, hand: Point): Point {
  const { rig } = ctx;
  if (rig.view === 'side') return [hand[0] - 2, hand[1] - 3];
  const below = torsoTop(rig) + 1;
  const openBook = rig.held === 'book' && rig.view === 'down';
  const [x, rows] = openBook ? OPEN_BOOK_IN_FRONT : (IN_FRONT_OF_CHEST[rig.held] ?? IN_FRONT_OF_CHEST_DEFAULT);
  return [x, below + rows];
}

/** The top-left corner of the held item, or null if nothing is held. */
export function itemPosition(ctx: DrawContext): Point | null {
  const { rig } = ctx;
  if (rig.held === 'none') return null;
  if (rig.heldAt) return [rig.heldAt[0] + rig.leanX, rig.heldAt[1] + rig.bodyDy];
  const [handX, handY] = handOf(rig.armRight);
  const hand: Point = [handX + rig.leanX, handY + rig.bodyDy];
  if (HAND_GESTURES.has(rig.held)) return hand;
  if (rig.bothHands) return bothHandsPosition(ctx, hand);
  const offset = OFFSET_FROM_HAND[rig.held];
  const [dx, dy] = offset ? offset[rig.view === 'side' ? 'side' : 'front'] : DEFAULT_OFFSET;
  return [hand[0] + dx, hand[1] + dy];
}
