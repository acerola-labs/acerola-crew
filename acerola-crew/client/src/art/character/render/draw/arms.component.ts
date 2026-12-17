// The arms: a 2x2 brush dragged along the arm path (sleeve first, then skin, a hand at the end) and the hand-drawn crossed arms.
import type { TopStyle } from '../../../api.type';
import { ramp, shade, type Ramp } from '../../../core/color/color.module';
import type { ArmPath, Point } from '../rig/rig.module';
import type { DrawContext } from './context.util';

/** A sleeve: its colors and how many points of the arm path it covers before the bare skin starts. */
export interface Sleeve {
  colors: Ramp;
  length: number;
}

/** A sleeve that covers the whole arm. */
const FULL_SLEEVE = 99;

/** How many points of the arm path each top covers with a sleeve: short sleeves stop early, the rest cover the whole arm. */
const SLEEVE_LENGTH: Readonly<Record<TopStyle, number>> = {
  tshirt: 2,
  polo: 2,
  blouse: 3,
  hoodie: FULL_SLEEVE,
  shirt_tie: FULL_SLEEVE,
  sweater: FULL_SLEEVE,
  jacket: FULL_SLEEVE,
};

/** The sleeve of the character's top. */
export function sleeveOf({ look, colors }: DrawContext): Sleeve {
  return { colors: colors.top, length: SLEEVE_LENGTH[look.topStyle] ?? FULL_SLEEVE };
}

/** Options of `drawArm`. */
interface ArmOptions {
  /** Darkens the arm (the far arm in profile), 0 = not at all. */
  dim?: number;
  /** Paints a shadow line behind the arm, over the torso, so the near arm stands out from the body in profile. */
  backShadow?: boolean;
}

/** Every cell the brush visits along the arm path, bend after bend. A path of a single point is just that point. */
function cellsAlong(arm: ArmPath): Point[] {
  const { points } = arm;
  const cells: Point[] = [];
  for (let leg = 0; leg < points.length - 1; leg++) {
    const [fromX, fromY] = points[leg];
    const [toX, toY] = points[leg + 1];
    const steps = Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY));
    for (let step = leg === 0 ? 0 : 1; step <= steps; step++) {
      // Same operation order as the original renderer: rounding at .5 must not change a single pixel.
      const reach = Math.max(1, steps);
      cells.push([Math.round(fromX + ((toX - fromX) * step) / reach), Math.round(fromY + ((toY - fromY) * step) / reach)]);
    }
  }
  if (points.length === 1) cells.push([points[0][0], points[0][1]]);
  return cells;
}

/** Draws one arm. */
export function drawArm(ctx: DrawContext, arm: ArmPath, sleeve: Sleeve, options: ArmOptions = {}): void {
  const { buf, colors, rig } = ctx;
  const { dim = 0, backShadow = false } = options;
  const cells = cellsAlong(arm);
  const skin = dim ? ramp(shade(colors.skin.base, -dim), 0.07) : colors.skin;
  const cloth = dim ? ramp(shade(sleeve.colors.base, -dim), 0.08) : sleeve.colors;
  const [shiftX, shiftY] = [rig.leanX, rig.bodyDy];
  if (backShadow) {
    const shadow = shade(sleeve.colors.dd, -0.06);
    for (const [x, y] of cells) {
      if (buf.alpha(x + 2 + shiftX, y + shiftY) > 0) buf.set(x + 2 + shiftX, y + shiftY, shadow);
    }
  }
  cells.forEach(([x, y], index) => {
    const isLast = index === cells.length - 1;
    const isSleeve = index < sleeve.length && !isLast;
    const tone = isSleeve ? cloth : skin;
    buf.set(x + shiftX, y + shiftY, tone.base);
    buf.set(x + 1 + shiftX, y + shiftY, tone.dk);
    buf.set(x + shiftX, y + 1 + shiftY, isSleeve && index === sleeve.length - 1 ? tone.dk : tone.base);
    buf.set(x + 1 + shiftX, y + 1 + shiftY, tone.dk);
  });
  const [handX, handY] = cells[cells.length - 1];
  buf.set(handX + shiftX, handY + shiftY, skin.lt);
  buf.set(handX + 1 + shiftX, handY + shiftY, skin.base);
  buf.set(handX + shiftX, handY + 1 + shiftY, skin.base);
  buf.set(handX + 1 + shiftX, handY + 1 + shiftY, skin.dk);
}

/**
 * Arms crossed, seen from the front, painted pixel by pixel (with long sleeves a 2x2 brush would vanish into the shirt). The
 * forearm that is on the right of the screen goes over (light line plus base), the other shows below (dark line); the top hand
 * holds the left arm and taps its fingers, the bottom one peeks out on the right. Everything sits high on the chest: behind a
 * desk only ~4px of the torso show.
 */
export function drawCrossedArms(ctx: DrawContext, sleeve: Sleeve, fingersUp: boolean): void {
  const { buf, colors, rig } = ctx;
  const y = rig.bodyDy;
  const cloth = sleeve.colors;
  const skin = colors.skin;
  const forearm = sleeve.length < 4 ? skin : cloth;
  for (let row = 18; row <= 20; row++) {
    buf.set(6, row + y, row === 20 ? cloth.dk : cloth.base);
    buf.set(7, row + y, cloth.dk);
    buf.set(16, row + y, cloth.base);
    buf.set(17, row + y, row === 20 ? cloth.dd : cloth.dk);
  }
  // The lower forearm (only its bottom edge shows) and the hidden hand peeking out on the right.
  buf.hline(8, 15, 21 + y, forearm.dk);
  buf.set(16, 21 + y, skin.base);
  buf.set(17, 21 + y, skin.dk);
  // The upper forearm, from the right elbow to the hand over the left arm; it folds where the forearms cross.
  buf.hline(8, 17, 19 + y, forearm.lt);
  buf.hline(8, 17, 20 + y, forearm.base);
  buf.set(17, 20 + y, forearm.dk);
  buf.set(12, 20 + y, forearm.dk);
  // The hand over the left arm; on odd frames the fingers rise (tapping).
  const fingers = fingersUp ? 18 : 19;
  buf.set(5, fingers + y, skin.lt);
  buf.set(6, fingers + y, skin.base);
  buf.set(5, fingers + 1 + y, skin.base);
  buf.set(6, fingers + 1 + y, skin.dk);
  buf.set(7, 19 + y, skin.base);
  buf.set(7, 20 + y, skin.dk);
}
