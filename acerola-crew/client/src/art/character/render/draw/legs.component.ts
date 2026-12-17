// Legs and shoes. What is drawn depends on the side we see the character from and on whether they are seated: each of those
// five situations has its own painter, picked from a table.
import { ramp, type Ramp } from '../../../core/color/color.module';
import type { PixelBuf } from '../../../core/pixbuf/pixbuf.module';
import { HIPS_TOP } from '../geometry.data';
import type { LegOffset } from '../rig/rig.module';
import type { DrawContext } from './context.util';

/** What the legs are made of: the trousers (or skirt), the shoes and, for shorts and skirts, the bare skin. */
interface Outfit {
  buf: PixelBuf;
  pants: Ramp;
  shoes: Ramp;
  skin: Ramp;
  /** Shorts and skirts leave the lower leg bare. */
  bareLegs: boolean;
  skirt: boolean;
  shorts: boolean;
  legLeft: LegOffset;
  legRight: LegOffset;
  toeTap: boolean;
  /** Where the hips are (the legs start here), with the body bounce applied. */
  hips: number;
  view: DrawContext['rig']['view'];
}

type LegsPainter = (outfit: Outfit) => void;

/** The row where the sole of a seated shoe rests, and where a standing leg ends. */
const SEATED_SOLE_ROW = 30;
const STANDING_FOOT_ROW = 28;

// ---- seated

/** Seated, from the front: the lap (thighs toward the camera) and the tips of the shoes. */
const seatedFront: LegsPainter = (outfit) => {
  const { buf, pants, shoes, skin, hips } = outfit;
  buf.rect(8, hips, 8, 1, pants.lt);
  buf.rect(8, hips + 1, 8, 1, pants.base);
  buf.set(15, hips, pants.base);
  buf.set(15, hips + 1, pants.dk);
  buf.set(11, hips + 1, pants.dk);
  if (outfit.bareLegs) {
    buf.rect(9, hips + 2, 2, 1, skin.base);
    buf.rect(13, hips + 2, 2, 1, skin.dk);
  } else {
    buf.rect(8, hips + 2, 3, 1, pants.dk);
    buf.rect(13, hips + 2, 3, 1, pants.dk);
  }
  buf.rect(8, SEATED_SOLE_ROW, 3, 1, shoes.base);
  buf.set(8, SEATED_SOLE_ROW, shoes.lt);
  if (outfit.toeTap) {
    // The toe of the right foot in the air (the heel stays on the floor).
    buf.rect(13, SEATED_SOLE_ROW - 1, 3, 1, shoes.base);
    buf.set(13, SEATED_SOLE_ROW - 1, shoes.lt);
    buf.set(14, SEATED_SOLE_ROW, shoes.dk);
  } else {
    buf.rect(13, SEATED_SOLE_ROW, 3, 1, shoes.base);
    buf.set(13, SEATED_SOLE_ROW, shoes.lt);
  }
};

/** Seated, from the back: just the seat. */
const seatedBack: LegsPainter = ({ buf, pants, hips }) => {
  buf.rect(8, hips, 8, 2, pants.base);
  buf.rect(8, hips + 1, 8, 1, pants.dk);
  buf.set(11, hips, pants.dk);
  buf.set(12, hips, pants.dk);
};

/** Seated, in profile: the thigh straight to the front (left) and the shin down. */
const seatedSide: LegsPainter = ({ buf, pants, shoes, skin, bareLegs, hips, toeTap }) => {
  buf.rect(7, hips - 1, 7, 2, pants.base);
  buf.rect(7, hips - 1, 6, 1, pants.lt);
  buf.set(13, hips, pants.dk);
  const shin = bareLegs ? skin : pants;
  buf.rect(7, hips + 1, 2, SEATED_SOLE_ROW - (hips + 1), shin.base);
  buf.set(8, hips + 1, shin.dk);
  if (toeTap) {
    // The toe lifted, the heel resting.
    buf.rect(5, SEATED_SOLE_ROW - 1, 2, 1, shoes.base);
    buf.set(5, SEATED_SOLE_ROW - 1, shoes.lt);
    buf.rect(7, SEATED_SOLE_ROW, 2, 1, shoes.base);
  } else {
    buf.rect(5, SEATED_SOLE_ROW, 4, 1, shoes.base);
    buf.set(5, SEATED_SOLE_ROW, shoes.lt);
  }
};

// ---- standing

/** One standing leg, seen from the front or back: 3px wide from the hip to the foot, with a two-row shoe (light toe, dark sole). */
function standingLeg(outfit: Outfit, x: number, footDy: number): void {
  const { buf, pants, shoes, skin, hips } = outfit;
  const footRow = STANDING_FOOT_ROW + footDy;
  for (let y = hips + 2; y <= footRow; y++) {
    const tone = outfit.bareLegs && y >= hips + 3 ? skin : pants;
    buf.set(x, y, tone.base);
    buf.set(x + 1, y, tone.base);
    buf.set(x + 2, y, tone.dk);
  }
  buf.rect(x, footRow + 1, 3, 1, shoes.base);
  buf.set(x, footRow + 1, shoes.lt);
  buf.rect(x, footRow + 2, 3, 1, shoes.dk);
}

/** The waist, and the skirt flaring over the hips. */
function paintWaist(outfit: Outfit): void {
  const { buf, pants, hips } = outfit;
  buf.rect(8, hips, 8, 2, pants.base);
  buf.set(15, hips, pants.dk);
  buf.set(15, hips + 1, pants.dk);
  if (!outfit.skirt) return;
  buf.rect(7, hips + 2, 10, 1, pants.base);
  buf.set(16, hips + 2, pants.dk);
  buf.rect(8, hips + 2, 1, 1, pants.lt);
  buf.set(11, hips + 1, pants.dk);
  buf.set(12, hips + 2, pants.dk);
}

/** Standing, from the front or back. Seen from behind the legs swap sides on screen, and so do their offsets. */
const standingFrontOrBack: LegsPainter = (outfit) => {
  const { buf, pants, hips, view } = outfit;
  paintWaist(outfit);
  const fromBehind = view === 'up';
  standingLeg(outfit, 8, fromBehind ? outfit.legRight.dy : outfit.legLeft.dy);
  standingLeg(outfit, 13, fromBehind ? outfit.legLeft.dy : outfit.legRight.dy);
  if (!outfit.bareLegs || outfit.shorts) {
    buf.set(10, hips + 2, pants.dk);
    buf.set(13, hips + 2, pants.base);
  }
};

/** A leg in profile: 3px wide, running from the hip (x~10) to a foot shifted by `reach`; the far leg is a bit darker. */
function sideLeg(outfit: Outfit, reach: number, lift: number, far: boolean): void {
  const { buf, hips, skin: skinRamp, pants: pantsRamp, shoes: shoesRamp } = outfit;
  const pants = far ? ramp(pantsRamp.dk, 0.07) : pantsRamp;
  const skin = far ? ramp(skinRamp.dk, 0.07) : skinRamp;
  const shoes = far ? ramp(shoesRamp.dk, 0.08) : shoesRamp;
  const top = hips + 2;
  const bottom = STANDING_FOOT_ROW - lift;
  for (let y = top; y <= bottom; y++) {
    const progress = (y - top) / Math.max(1, bottom - top);
    const x = Math.round(10 + reach * progress);
    const tone = outfit.bareLegs && y >= hips + 3 ? skin : pants;
    buf.set(x, y, tone.lt);
    buf.set(x + 1, y, tone.base);
    buf.set(x + 2, y, tone.dk);
  }
  const footX = Math.round(10 + reach);
  buf.rect(footX - 1, bottom + 1, 4, 1, shoes.base);
  buf.set(footX - 1, bottom + 1, shoes.lt);
  buf.rect(footX - 1, bottom + 2, 4, 1, shoes.dk);
}

/** Standing, in profile (facing left): the hip block, the skirt if any, and the two legs mid-stride. */
const standingSide: LegsPainter = (outfit) => {
  const { buf, pants, hips } = outfit;
  buf.rect(9, hips, 5, 2, pants.base);
  buf.set(9, hips, pants.lt);
  buf.set(13, hips, pants.dk);
  buf.set(13, hips + 1, pants.dk);
  if (outfit.skirt) {
    buf.rect(8, hips + 1, 7, 2, pants.base);
    buf.set(8, hips + 1, pants.lt);
    buf.set(14, hips + 2, pants.dk);
  }
  sideLeg(outfit, outfit.legLeft.dx, -outfit.legLeft.dy, true);
  sideLeg(outfit, outfit.legRight.dx, -outfit.legRight.dy, false);
};

type LegsSituation = 'seatedFront' | 'seatedBack' | 'seatedSide' | 'standingFrontOrBack' | 'standingSide';

const LEGS_PAINTERS: Readonly<Record<LegsSituation, LegsPainter>> = {
  seatedFront,
  seatedBack,
  seatedSide,
  standingFrontOrBack,
  standingSide,
};

/** Which of the five situations the rig is in. */
function situationOf({ rig }: DrawContext): LegsSituation {
  if (rig.view === 'side') return rig.seated ? 'seatedSide' : 'standingSide';
  if (!rig.seated) return 'standingFrontOrBack';
  return rig.view === 'down' ? 'seatedFront' : 'seatedBack';
}

/** Draws the legs and shoes. */
export function drawLegs(ctx: DrawContext): void {
  const { buf, colors, rig, look } = ctx;
  const style = look.bottomStyle ?? 'pants';
  const outfit: Outfit = {
    buf,
    pants: colors.bottom,
    shoes: colors.shoes,
    skin: colors.skin,
    bareLegs: style !== 'pants',
    skirt: style === 'skirt',
    shorts: style === 'shorts',
    legLeft: rig.legLeft,
    legRight: rig.legRight,
    toeTap: rig.toeTap,
    hips: HIPS_TOP + rig.bodyDy,
    view: rig.view,
  };
  LEGS_PAINTERS[situationOf(ctx)](outfit);
}
