// The face: the base head template, with the eye and mouth colors of the current expression, plus the extra pixels that
// expressions need (laughing eyes, a frown, a roaring laugh).
import { luminance, mix, shade } from '../../../core/color/color.module';
import type { Palette } from '../../../core/pixbuf/pixbuf.module';
import { HEAD_BASE, type HeadView } from '../../hair/hair.data';
import { HEAD_X, HEAD_Y } from '../geometry.data';
import type { CharacterPalette } from '../palette.util';
import type { EyeState, MouthState } from '../rig/rig.module';
import { type Brush, brushAt, type DrawContext } from './context.util';

/** The two eye colors of the template ('e' on top, 'E' below) for each eye state. */
const EYE_TONES: Readonly<Record<EyeState, (colors: CharacterPalette) => { top: string; bottom: string }>> = {
  open: (colors) => ({ top: colors.eyeTop, bottom: colors.eyeBottom }),
  closed: (colors) => ({ top: colors.skin.base, bottom: shade(colors.skin.base, -0.3) }),
  happy: (colors) => ({ top: colors.skin.base, bottom: shade(colors.skin.base, -0.3) }),
  // Half closed: the top row becomes an eyelid and the bottom one takes the darker eye tone (on dark skin eyeTop is the light
  // glint, so the pupil takes eyeBottom).
  half: (colors) => ({
    top: shade(colors.skin.base, -0.16),
    bottom: luminance(colors.eyeTop) > 0.5 ? colors.eyeBottom : colors.eyeTop,
  }),
};

/** Mouths that show the inside of the mouth. */
const OPEN_MOUTHS: ReadonlySet<MouthState> = new Set<MouthState>(['open', 'wide']);

/** The pink the lipstick look ('f') blends into the mouth. */
const LIPSTICK_PINK = '#c0505a';

/** The head template's color map: skin, eyes, blush and mouth. */
function headPalette({ colors, rig, look }: DrawContext): Palette {
  const eyes = EYE_TONES[rig.eyes](colors);
  const closedMouth = look.look === 'f' ? mix(colors.mouth, LIPSTICK_PINK, 0.25) : colors.mouth;
  return {
    s: colors.skin.base,
    S: colors.skin.dk,
    L: colors.skin.lt,
    e: eyes.top,
    E: eyes.bottom,
    b: colors.blush,
    m: OPEN_MOUTHS.has(rig.mouth) ? colors.mouthOpen : closedMouth,
    r: colors.skin.dk,
  };
}

/** Laughing eyes: a 3px arch "^" in place of each eye (the pupil turns into skin). */
function paintHappyEyes(put: Brush, colors: CharacterPalette, view: HeadView): void {
  const ink = mix(colors.skin.base, '#1d1826', 0.7);
  const eyeColumns = view === 'down' ? [4, 9] : [3];
  for (const x of eyeColumns) {
    put(x, 6, ink);
    put(x, 7, colors.skin.base);
    put(x - 1, 7, ink);
    put(x + 1, 7, ink);
  }
}

/** A sad mouth: the corners drop 1px (an arch turned downward). */
function paintFrown(put: Brush, colors: CharacterPalette, view: HeadView): void {
  const corner = shade(colors.mouth, -0.12);
  if (view === 'down') {
    put(5, 10, corner);
    put(8, 10, corner);
  } else {
    put(3, 10, corner);
  }
}

/** A roaring laugh: the mouth opens sideways and the tongue shows below. */
function paintWideMouth(put: Brush, colors: CharacterPalette, view: HeadView): void {
  const tongue = '#d8646e';
  if (view === 'down') {
    put(5, 9, colors.mouthOpen);
    put(8, 9, colors.mouthOpen);
    put(6, 10, tongue);
    put(7, 10, tongue);
  } else {
    put(1, 9, colors.mouthOpen);
    put(2, 10, tongue);
  }
}

type ExpressionPainter = (put: Brush, colors: CharacterPalette, view: HeadView) => void;

/** Extra pixels some eye states need on top of the template. */
const EYE_EXTRAS: Readonly<Partial<Record<EyeState, ExpressionPainter>>> = { happy: paintHappyEyes };

/** Extra pixels some mouth states need on top of the template. */
const MOUTH_EXTRAS: Readonly<Partial<Record<MouthState, ExpressionPainter>>> = { frown: paintFrown, wide: paintWideMouth };

/** The head template with the current expression, and a glint on the forehead (the light comes from above and the left). */
export function drawHead(ctx: DrawContext): void {
  const { buf, colors, rig } = ctx;
  const template = HEAD_BASE[rig.view];
  const dy = rig.bodyDy + rig.headDy;
  const origin = [HEAD_X + template.x + rig.leanX, HEAD_Y + template.y + dy] as const;
  buf.stamp(template.rows, origin[0], origin[1], headPalette(ctx));
  if (rig.view !== 'up') {
    const put = brushAt(buf, origin);
    EYE_EXTRAS[rig.eyes]?.(put, colors, rig.view);
    MOUTH_EXTRAS[rig.mouth]?.(put, colors, rig.view);
    buf.set(HEAD_X + 3 + rig.leanX, HEAD_Y + 7 + dy, colors.skin.lt);
  }
}
