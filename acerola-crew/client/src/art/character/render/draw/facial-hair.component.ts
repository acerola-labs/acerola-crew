// Beards, mustaches and the like, painted over the face in head coordinates (see draw-context.ts#headOrigin).
import { shade } from '../../../core/color/color.module';
import { type Brush, across, brushAt, type DrawContext, headOrigin } from './context.util';

type FacialHairStyle = NonNullable<DrawContext['look']['facialHair']>;

/** The colors a facial hair is painted with: its own tone, a darker one for the shaded side and the darkest. */
interface Tones {
  main: string;
  dark: string;
}

/** Paints one style, given the brush and the tones. */
type StylePainter = (put: Brush, tones: Tones) => void;

/** Paints a pixel in the main tone unless told otherwise. */
function withDefaultTone(put: Brush, tones: Tones): (x: number, y: number, color?: string) => void {
  return (x, y, color = tones.main) => put(x, y, color);
}

/** Beard seen from the front: cheeks, chin and jaw, darker on the right (shaded) side. */
const beardFront: StylePainter = (put, tones) => {
  const paint = withDefaultTone(put, tones);
  for (const x of [1, 12]) for (const y of [10, 11]) paint(x, y, tones.dark);
  across(1, 12, (x) => paint(x, 12, x > 9 ? tones.dark : tones.main));
  across(2, 11, (x) => {
    if (x < 6 || x > 7) paint(x, 13, x > 9 ? tones.dark : tones.main);
  });
  across(3, 10, (x) => paint(x, 14, tones.dark));
};

/** A full beard is the stubble shape plus a dark line at the corners of the mouth. */
const fullBeardFront: StylePainter = (put, tones) => {
  beardFront(put, tones);
  put(5, 12, tones.dark);
  put(8, 12, tones.dark);
};

const mustacheFront: StylePainter = (put, tones) => {
  across(5, 8, (x) => put(x, 12, x === 8 ? tones.dark : tones.main));
};

const goateeFront: StylePainter = (put, tones) => {
  put(5, 13, tones.main);
  put(8, 13, tones.dark);
  across(5, 8, (x) => put(x, 14, x > 6 ? tones.dark : tones.main));
};

/** Beard in profile (facing left): from the sideburn to the chin. */
const beardSide: StylePainter = (put, tones) => {
  for (const y of [10, 11]) put(7, y, tones.dark);
  across(1, 8, (x) => put(x, 12, tones.main));
  across(1, 8, (x) => {
    if (x !== 2) put(x, 13, x > 5 ? tones.dark : tones.main);
  });
  across(2, 8, (x) => put(x, 14, tones.dark));
};

const mustacheSide: StylePainter = (put, tones) => {
  put(1, 12, tones.main);
  put(2, 12, tones.main);
  put(3, 12, tones.dark);
};

const goateeSide: StylePainter = (put, tones) => {
  put(1, 13, tones.main);
  put(2, 14, tones.main);
  put(3, 14, tones.dark);
};

const nothing: StylePainter = () => {};

const FRONT_STYLES: Readonly<Record<FacialHairStyle, StylePainter>> = {
  none: nothing,
  stubble: beardFront,
  beard: fullBeardFront,
  mustache: mustacheFront,
  goatee: goateeFront,
};

const SIDE_STYLES: Readonly<Record<FacialHairStyle, StylePainter>> = {
  none: nothing,
  stubble: beardSide,
  beard: beardSide,
  mustache: mustacheSide,
  goatee: goateeSide,
};

/** Tones of a style: stubble has its own color, every other style follows the hair. */
function tonesOf({ colors }: DrawContext, style: FacialHairStyle): Tones {
  return style === 'stubble'
    ? { main: colors.stubble, dark: shade(colors.stubble, -0.04) }
    : { main: colors.hair.base, dark: colors.hair.dk };
}

/** Draws the facial hair of the look (nothing seen from the back: the head covers it). */
export function drawFacialHair(ctx: DrawContext): void {
  const style = ctx.look.facialHair ?? 'none';
  const { rig, buf } = ctx;
  if (rig.view === 'up') return;
  const styles = rig.view === 'down' ? FRONT_STYLES : SIDE_STYLES;
  styles[style](brushAt(buf, headOrigin(rig)), tonesOf(ctx, style));
}
