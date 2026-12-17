// The hand itself as the item: rock, paper or scissors, drawn in skin tones next to the arm's hand, with an outline of its own
// where it passes over clothes (the general outline only catches the outside of the sprite).
import { mix } from '../../../core/color/color.module';
import type { PixelBuf, Palette } from '../../../core/pixbuf/pixbuf.module';
import type { Point } from '../rig/rig.module';
import type { DrawContext } from './context.util';

/** The three hand shapes of rock-paper-scissors. */
export type HandGesture = 'rock' | 'paper' | 'scissors';

/** A gesture's rows (L = light, s = base, S = shade of the skin) and where its top-left sits relative to the hand (the 2x2 brush corner). */
interface GestureTemplate {
  rows: readonly string[];
  dx: number;
  dy: number;
}

/** Seen in profile the gestures point to the front (left); seen from behind they are the same drawing mirrored (to the right, arm open to the side). */
const GESTURES_IN_PROFILE: Readonly<Record<HandGesture, GestureTemplate>> = {
  // A round fist, bigger than the idle hand.
  rock: { rows: ['.LLs', 'LsLs', 'sssS', '.SS.'], dx: -2, dy: -1 },
  // An open hand fanned out: four separate fingers and the thumb up.
  paper: { rows: ['..L.L.', 'L.L.Ls', '.LsLss', 'LsssSS', '.SSSS.'], dx: -4, dy: -3 },
  // The index and middle fingers open in a V to the front.
  scissors: { rows: ['L....', '.L...', '..Lss', '.SsSS', 'S....'], dx: -3, dy: -2 },
};

/** Seen from the front the gestures appear in front of the chest. */
const GESTURES_FROM_FRONT: Readonly<Record<HandGesture, GestureTemplate>> = {
  rock: { rows: ['.LL.', 'LsLs', 'sSsS', '.SS.'], dx: -1, dy: -1 },
  paper: { rows: ['L.L.L', 'L.L.s', 'sLsLs', 'sssss', 'SsssS', '.SSS.'], dx: -2, dy: -4 },
  scissors: { rows: ['L...s', 'L...s', '.L.s.', '.LsS.', '.sSS.', '..S..'], dx: -2, dy: -4 },
};

/** Where a gesture is stamped: its top-left corner, and whether it is mirrored. */
interface Placement {
  rows: readonly string[];
  x: number;
  y: number;
  mirrored: boolean;
}

function placementOf(ctx: DrawContext, gesture: HandGesture, hand: Point): Placement {
  const [handX, handY] = hand;
  if (ctx.rig.view === 'down') {
    const template = GESTURES_FROM_FRONT[gesture];
    return { rows: template.rows, x: handX + template.dx, y: handY + template.dy, mirrored: false };
  }
  const template = GESTURES_IN_PROFILE[gesture];
  const mirrored = ctx.rig.view === 'up';
  // Mirrored around the center of the hand (the brush covers handX..handX+1).
  const x = mirrored ? handX - template.dx - template.rows[0].length + 2 : handX + template.dx;
  return { rows: template.rows, x, y: handY + template.dy, mirrored };
}

/** The color of a pixel as a number, or -1 outside the buffer. */
function pixelColorKey(buf: PixelBuf, x: number, y: number): number {
  const column = x + buf.ox;
  const row = y + buf.oy;
  if (!buf.inside(column, row)) return -1;
  const index = (row * buf.w + column) * 4;
  return (buf.data[index] << 16) | (buf.data[index + 1] << 8) | buf.data[index + 2];
}

/** A '#rrggbb' color as a number, or -1 if it is not one. */
function hexColorKey(color: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(color);
  return match ? parseInt(match[1], 16) : -1;
}

/** Outlines the gesture where it lies over something that is not skin (so a fist against a white shirt still reads). */
function outlineGesture(ctx: DrawContext, placement: Placement): void {
  const { buf, colors } = ctx;
  const { rows, x, y, mirrored } = placement;
  const width = rows[0].length;
  const ink = mix(colors.skin.dd, '#1d2433', 0.45);
  const isHand = (column: number, row: number): boolean => {
    if (row < 0 || row >= rows.length || column < 0 || column >= width) return false;
    const cell = rows[row][mirrored ? width - 1 - column : column];
    return cell !== '.' && cell !== ' ';
  };
  const skinKeys = [colors.skin.lt, colors.skin.base, colors.skin.dk, colors.skin.hi].map(hexColorKey);
  for (let row = -1; row <= rows.length; row++) {
    for (let column = -1; column <= width; column++) {
      const touchesHand = isHand(column - 1, row) || isHand(column + 1, row) || isHand(column, row - 1) || isHand(column, row + 1);
      if (isHand(column, row) || !touchesHand) continue;
      const pixelX = x + column;
      const pixelY = y + row;
      if (buf.alpha(pixelX, pixelY) < 160 || skinKeys.includes(pixelColorKey(buf, pixelX, pixelY))) continue;
      buf.set(pixelX, pixelY, ink);
    }
  }
}

/** Draws a hand gesture with the hand at `hand` (the corner of the arm's 2x2 brush). */
export function drawHandGesture(ctx: DrawContext, gesture: HandGesture, hand: Point): void {
  const { colors, buf } = ctx;
  const palette: Palette = { L: colors.skin.lt, s: colors.skin.base, S: colors.skin.dk };
  const placement = placementOf(ctx, gesture, hand);
  buf.stamp(placement.rows, placement.x, placement.y, palette, placement.mirrored);
  outlineGesture(ctx, placement);
}
