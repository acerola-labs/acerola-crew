// Facts about the items a character can hold that both the rig (where the arms go) and the drawing (where the item sits)
// need to agree on.
import type { HeldItem } from '../../api.type';

/** The hand itself makes the shape (rock, paper, scissors): there is no object, and the hand is drawn by draw/hand-gestures.ts. */
export const HAND_GESTURES: ReadonlySet<HeldItem> = new Set<HeldItem>(['rock', 'paper', 'scissors']);

/** Items too big for one hand: both hands hold them, in front of the chest. */
export const TWO_HANDED_ITEMS: ReadonlySet<HeldItem> = new Set<HeldItem>(['box', 'laptop', 'papers', 'book']);
