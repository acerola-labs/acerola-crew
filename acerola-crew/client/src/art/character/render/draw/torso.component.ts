// The torso: the shirt block, shaded left to right, and the details that make each kind of top what it is (the hoodie's
// strings, the tie, the jacket's zipper...). Each top has one painter for the front/back view and one for profile.
import type { TopStyle } from '../../../api.type';
import type { Ramp } from '../../../core/color/color.module';
import type { PixelBuf } from '../../../core/pixbuf/pixbuf.module';
import { across, torsoTop, type DrawContext } from './context.util';
import { drawLanyard } from './lanyard.component';

/** What a top's painter works with: the buffer, the top's two ramps, the first torso row and, in profile, the lean. */
interface TopKit {
  buf: PixelBuf;
  /** The top's own colors. */
  cloth: Ramp;
  /** The top's accent (tie, strings, collar). */
  accent: Ramp;
  /** First row of the torso. */
  y: number;
  /** Horizontal lean of the body (profile only; from the front and back it is always 0). */
  lean: number;
  /** Seen from the front (as opposed to from the back); unused in profile. */
  front: boolean;
}

type TopPainter = (kit: TopKit) => void;

// ---- seen from the front or back (x 8..15)

const tshirtFrontOrBack: TopPainter = ({ buf, cloth, accent, y, front }) => {
  buf.rect(10, y, 4, 1, cloth.dk);
  if (!front) return;
  buf.rect(10, y + 2, 2, 2, accent.base);
  buf.set(11, y + 3, accent.dk);
};

const hoodieFrontOrBack: TopPainter = ({ buf, cloth, accent, y, front }) => {
  if (front) {
    buf.rect(9, y, 6, 1, cloth.dk);
    buf.set(9, y, cloth.lt);
    buf.set(10, y + 1, accent.lt);
    buf.set(10, y + 2, accent.base);
    buf.set(13, y + 1, accent.lt);
    buf.set(13, y + 2, accent.base);
    buf.rect(9, y + 3, 6, 2, cloth.dk);
    buf.rect(10, y + 3, 4, 1, cloth.base);
  } else {
    buf.rect(9, y, 6, 3, cloth.dk);
    buf.rect(10, y, 4, 2, cloth.dd);
    buf.rect(10, y, 4, 1, cloth.dk);
  }
  buf.rect(8, y + 5, 8, 1, cloth.dd);
};

const shirtTieFrontOrBack: TopPainter = ({ buf, cloth, accent, y, front }) => {
  if (!front) {
    buf.rect(9, y, 6, 1, cloth.hi);
    return;
  }
  for (const x of [9, 10, 13, 14]) buf.set(x, y, cloth.hi);
  buf.set(11, y, accent.lt);
  buf.set(12, y, accent.base);
  across(y + 1, y + 4, (row) => {
    buf.set(11, row, accent.base);
    buf.set(12, row, accent.dk);
  });
  buf.set(11, y + 5, accent.dk);
};

const sweaterFrontOrBack: TopPainter = ({ buf, cloth, accent, y, front }) => {
  if (front) buf.rect(10, y, 4, 1, cloth.dd);
  buf.rect(8, y + 2, 8, 1, accent.base);
  buf.set(15, y + 2, accent.dk);
  buf.rect(8, y + 5, 8, 1, cloth.dd);
};

const jacketFrontOrBack: TopPainter = ({ buf, cloth, accent, y, front }) => {
  if (!front) {
    buf.vline(11, y + 1, y + 5, cloth.dk);
    buf.rect(9, y, 6, 1, cloth.lt);
    return;
  }
  buf.rect(10, y, 4, 6, accent.base);
  buf.set(13, y, accent.dk);
  across(y, y + 5, (row) => buf.set(13, row, accent.dk));
  buf.set(10, y, cloth.hi);
  buf.set(13, y, cloth.lt);
  buf.set(10, y + 1, cloth.lt);
  buf.set(13, y + 1, cloth.base);
};

const blouseFrontOrBack: TopPainter = ({ buf, cloth, accent, y, front }) => {
  if (front) {
    buf.rect(9, y, 6, 1, accent.lt);
    buf.set(11, y + 1, accent.lt);
    buf.set(12, y + 1, accent.base);
    buf.set(11, y + 3, accent.dk);
  } else {
    buf.rect(9, y, 6, 1, accent.base);
  }
  // The blouse flares past the torso at the hem.
  buf.rect(7, y + 5, 10, 1, cloth.dk);
  buf.set(7, y + 5, cloth.base);
};

const poloFrontOrBack: TopPainter = ({ buf, cloth, accent, y, front }) => {
  if (!front) {
    buf.rect(9, y, 6, 1, accent.base);
    return;
  }
  buf.set(9, y, accent.lt);
  buf.set(10, y, accent.base);
  buf.set(13, y, accent.base);
  buf.set(14, y, accent.dk);
  buf.set(11, y, cloth.dk);
  buf.set(12, y, cloth.dk);
  buf.set(11, y + 1, cloth.dk);
  buf.set(11, y + 2, accent.lt);
};

const FRONT_OR_BACK_TOPS: Readonly<Record<TopStyle, TopPainter>> = {
  tshirt: tshirtFrontOrBack,
  hoodie: hoodieFrontOrBack,
  shirt_tie: shirtTieFrontOrBack,
  sweater: sweaterFrontOrBack,
  jacket: jacketFrontOrBack,
  blouse: blouseFrontOrBack,
  polo: poloFrontOrBack,
};

// ---- in profile (x 8..14, facing left)

const hoodieSide: TopPainter = ({ buf, cloth, accent, y, lean }) => {
  buf.rect(12 + lean, y - 1, 3, 2, cloth.dk);
  buf.set(13 + lean, y - 1, cloth.base);
  buf.set(9 + lean, y + 1, accent.base);
  buf.set(9 + lean, y + 2, accent.base);
  buf.rect(9 + lean, y + 4, 4, 1, cloth.dk);
};

const shirtTieSide: TopPainter = ({ buf, cloth, accent, y, lean }) => {
  buf.set(9 + lean, y, cloth.hi);
  buf.set(10 + lean, y, cloth.hi);
  across(y + 1, y + 4, (row) => buf.set(9 + lean, row, accent.base));
  buf.set(9 + lean, y, accent.dk);
};

const jacketSide: TopPainter = ({ buf, cloth, accent, y, lean }) => {
  across(1, 3, (down) => buf.set(9 + lean, y + down, accent.base));
  buf.set(10 + lean, y, cloth.hi);
};

const sweaterSide: TopPainter = ({ buf, cloth, accent, y, lean }) => {
  buf.rect(9 + lean, y + 2, 6, 1, accent.base);
  buf.rect(9 + lean, y + 5, 6, 1, cloth.dd);
};

const poloSide: TopPainter = ({ buf, accent, y, lean }) => {
  buf.set(10 + lean, y, accent.base);
  buf.set(11 + lean, y, accent.base);
};

const blouseSide: TopPainter = ({ buf, cloth, accent, y, lean }) => {
  buf.set(9 + lean, y, accent.lt);
  buf.set(10 + lean, y, accent.lt);
  buf.set(9 + lean, y + 2, accent.base);
  buf.rect(8 + lean, y + 5, 7, 1, cloth.dk);
};

const tshirtSide: TopPainter = ({ buf, accent, y, lean }) => buf.set(9 + lean, y + 2, accent.base);

const SIDE_TOPS: Readonly<Record<TopStyle, TopPainter>> = {
  tshirt: tshirtSide,
  hoodie: hoodieSide,
  shirt_tie: shirtTieSide,
  sweater: sweaterSide,
  jacket: jacketSide,
  blouse: blouseSide,
  polo: poloSide,
};

// ---- the block

/** The torso block in profile: 7px wide, light on the front edge (left), dark on the back. */
function paintSideBlock({ buf, cloth, y, lean }: TopKit): void {
  buf.rect(8 + lean, y, 7, 6, cloth.base);
  across(y, y + 5, (row) => {
    buf.set(8 + lean, row, cloth.lt);
    buf.set(14 + lean, row, cloth.dk);
  });
  buf.rect(8 + lean, y + 5, 7, 1, cloth.dk);
}

/** The torso block from the front or back: 8px wide, light on the left edge, dark on the right, a dark hem. */
function paintFrontBlock({ buf, cloth, y }: TopKit): void {
  buf.rect(8, y, 8, 6, cloth.base);
  across(y, y + 5, (row) => {
    buf.set(8, row, cloth.lt);
    buf.set(15, row, cloth.dk);
  });
  buf.rect(8, y + 5, 8, 1, cloth.dk);
  buf.set(8, y + 5, cloth.base);
}

/** Draws the torso of the look, with the lanyard and badge if the character wears one. */
export function drawTorso(ctx: DrawContext): void {
  const { buf, colors, rig, look } = ctx;
  const inProfile = rig.view === 'side';
  const kit: TopKit = {
    buf,
    cloth: colors.top,
    accent: colors.accent,
    y: torsoTop(rig),
    lean: inProfile ? rig.leanX : 0,
    front: rig.view === 'down',
  };
  if (inProfile) {
    paintSideBlock(kit);
    SIDE_TOPS[look.topStyle]?.(kit);
  } else {
    paintFrontBlock(kit);
    FRONT_OR_BACK_TOPS[look.topStyle]?.(kit);
  }
  drawLanyard(ctx);
}
