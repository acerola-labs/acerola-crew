// The item in the character's hand: one painter per item, picked from a table by the item's name.
import type { HeldItem } from '../../../api.type';
import type { DrawContext } from './draw-context.util';
import { drawHandGesture } from './hand-gestures.component';
import {
  COMB,
  CONTROLLER,
  CONTROLLER_SIDE,
  type ItemSprite,
  LIPSTICK,
  MUG,
  PADDLE,
  PHONE,
  PHONE_SIDE,
  POPCORN,
  WATER_CUP,
} from './item-sprites.data';

/** Where and how an item is painted: its top-left corner, and whether it is seen in profile. */
interface ItemKit {
  ctx: DrawContext;
  x: number;
  y: number;
  side: boolean;
}

type ItemPainter = (kit: ItemKit) => void;

/** Stamps a sprite at the item's corner; `mirrored` flips it when seen in profile. */
function stampSprite({ ctx, x, y, side }: ItemKit, sprite: ItemSprite, mirrored = false): void {
  ctx.buf.stamp(sprite.rows, x, y, sprite.palette, mirrored && side);
}

/** Stamps one sprite from the front and another in profile. */
const spriteOrSide =
  (front: ItemSprite, profile: ItemSprite): ItemPainter =>
  (kit) =>
    stampSprite(kit, kit.side ? profile : front);

const papers: ItemPainter = ({ ctx, x, y, side }) => {
  const { buf } = ctx;
  if (side) {
    buf.rect(x, y, 2, 6, '#f6f4ee');
    buf.vline(x + 1, y, y + 5, '#d9d5cb');
    return;
  }
  buf.rect(x + 1, y - 1, 6, 6, '#e7e3d8');
  buf.rect(x, y, 6, 6, '#f8f6f0');
  for (let line = 0; line < 3; line++) buf.hline(x + 1, x + 3 + (line % 2), y + 1 + line * 2, '#a6b0c0');
};

/** A book open in front of the chest (both hands, seen from the front). */
function openBook({ ctx, x, y }: ItemKit): void {
  const { buf } = ctx;
  buf.rect(x, y, 8, 5, '#f6f3ea');
  buf.vline(x + 3, y, y + 4, '#cfc8b8');
  buf.vline(x + 4, y, y + 4, '#e2dccd');
  for (let line = 0; line < 2; line++) {
    buf.hline(x + 1, x + 2, y + 1 + line * 2, '#a8b0bf');
    buf.hline(x + 5, x + 6, y + 1 + line * 2, '#a8b0bf');
  }
  buf.hline(x, x + 7, y + 5, '#3f63a8');
}

const book: ItemPainter = (kit) => {
  const { ctx, x, y, side } = kit;
  const { buf, rig } = ctx;
  if (side) {
    buf.rect(x, y, 2, 6, '#3f63a8');
    buf.vline(x + 1, y + 1, y + 4, '#f2efe6');
  } else if (rig.view === 'down' && rig.bothHands) {
    openBook(kit);
  } else {
    buf.rect(x, y, 5, 6, '#3f63a8');
    buf.rect(x + 1, y + 1, 3, 1, '#f2c14e');
    buf.vline(x + 4, y, y + 5, '#2d4a85');
  }
};

const laptop: ItemPainter = ({ ctx, x, y, side }) => {
  const { buf } = ctx;
  if (side) {
    buf.rect(x, y, 2, 7, '#aeb6c2');
    buf.vline(x, y, y + 6, '#d3d8df');
    return;
  }
  buf.rect(x, y, 8, 5, '#b9c0cb');
  buf.hline(x, x + 7, y, '#d9dee5');
  buf.rect(x + 3, y + 2, 2, 1, '#eef1f5');
  buf.hline(x, x + 7, y + 4, '#8d96a5');
};

const box: ItemPainter = ({ ctx, x, y, side }) => {
  const { buf } = ctx;
  const width = side ? 6 : 10;
  buf.rect(x, y, width, 7, '#c99a5e');
  buf.hline(x, x + width - 1, y, '#dcb27a');
  buf.hline(x, x + width - 1, y + 6, '#a87b45');
  buf.rect(x + Math.floor(width / 2) - 1, y, 2, 7, '#e8d3a8');
  buf.vline(x + width - 1, y + 1, y + 5, '#b3854d');
};

/** The lipstick is not seen from behind. */
const lipstick: ItemPainter = (kit) => {
  if (kit.ctx.rig.view !== 'up') stampSprite(kit, LIPSTICK);
};

/** Rock, paper and scissors are the hand itself. */
const handGesture =
  (gesture: 'rock' | 'paper' | 'scissors'): ItemPainter =>
  ({ ctx, x, y }) =>
    drawHandGesture(ctx, gesture, [x, y]);

const ITEM_PAINTERS: Readonly<Record<HeldItem, ItemPainter>> = {
  none: () => {},
  coffee: (kit) => stampSprite(kit, MUG, true),
  water: (kit) => stampSprite(kit, WATER_CUP),
  papers,
  book,
  laptop,
  box,
  paddle: (kit) => stampSprite(kit, PADDLE, true),
  popcorn: (kit) => stampSprite(kit, POPCORN),
  controller: spriteOrSide(CONTROLLER, CONTROLLER_SIDE),
  phone: spriteOrSide(PHONE, PHONE_SIDE),
  lipstick,
  comb: (kit) => stampSprite(kit, COMB),
  rock: handGesture('rock'),
  paper: handGesture('paper'),
  scissors: handGesture('scissors'),
};

/** Draws the item the rig holds with its top-left corner at (x, y). */
export function drawHeldItem(ctx: DrawContext, x: number, y: number): void {
  ITEM_PAINTERS[ctx.rig.held]({ ctx, x, y, side: ctx.rig.view === 'side' });
}
