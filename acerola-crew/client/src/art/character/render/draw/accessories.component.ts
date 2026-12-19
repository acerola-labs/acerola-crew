// Glasses, hats, headphones, earrings and bows, painted over the head in head coordinates.
import type { Accessory } from '../../../api.type';
import { shade, type Ramp } from '../../../core/color/color.module';
import type { Palette } from '../../../core/pixbuf/pixbuf.module';
import type { HeadView } from '../../hair/hair.data';
import { type Brush, across, brushAt, type DrawContext, headOrigin } from './context.util';

/** What an accessory is painted with: a brush for single pixels, a stamp for pixel rows, and its own color ramp. */
interface Kit {
  put: Brush;
  /** Stamps rows of cells (see PixelBuf.stamp) at an offset from the head origin. */
  stamp: (rows: readonly string[], dx: number, dy: number, palette: Palette) => void;
  tone: Ramp;
}

type ViewPainter = (kit: Kit) => void;

/** How an accessory looks from each side; a view it has no art for stays bare (earrings are not seen from the back). */
type AccessoryArt = Readonly<Partial<Record<HeadView, ViewPainter>>>;

const LENS_GLASS = 'rgba(225,240,255,0.6)';
const SUNGLASSES_BLACK = '#15161c';
const SUNGLASSES_GLINT = '#5a6b8a';
const WOOL_WHITE = '#f4f2ee';

/** The two temples seen from the back: all that shows of glasses there. */
const temples =
  (colorOf: (tone: Ramp) => string): ViewPainter =>
  ({ put, tone }) => {
    put(0, 10, colorOf(tone));
    put(13, 10, colorOf(tone));
  };

// ---- glasses

/** Two framed lenses (the eye stays visible inside), a bridge and the arms. */
const glassesFront: ViewPainter = ({ put, tone }) => {
  const frame = shade(tone.dk, -0.08);
  for (const left of [3, 8]) {
    put(left, 10, frame);
    put(left + 1, 10, frame);
    put(left + 2, 10, frame);
    put(left, 11, frame);
    put(left + 2, 11, LENS_GLASS);
  }
  for (const x of [1, 2, 6, 7, 11, 12]) put(x, 10, tone.base);
};

const glassesSide: ViewPainter = ({ put, tone }) => {
  const frame = shade(tone.dk, -0.08);
  for (const x of [2, 3, 4]) put(x, 10, frame);
  put(2, 11, frame);
  put(4, 11, frame);
  across(5, 8, (x) => put(x, 10, tone.base));
};

// ---- sunglasses

const sunglassesFront: ViewPainter = ({ put }) => {
  across(2, 11, (x) => put(x, 10, SUNGLASSES_BLACK));
  for (const x of [2, 3, 4, 5, 8, 9, 10, 11]) put(x, 11, x === 3 || x === 9 ? SUNGLASSES_GLINT : SUNGLASSES_BLACK);
  put(0, 10, SUNGLASSES_BLACK);
  put(13, 10, SUNGLASSES_BLACK);
};

const sunglassesSide: ViewPainter = ({ put }) => {
  across(1, 4, (x) => put(x, 10, SUNGLASSES_BLACK));
  across(1, 3, (x) => put(x, 11, x === 2 ? SUNGLASSES_GLINT : SUNGLASSES_BLACK));
  across(5, 8, (x) => put(x, 10, SUNGLASSES_BLACK));
};

// ---- headphones

/** Headband over the head and an ear cup on each side (front and back look alike). */
const headphonesFrontOrBack: ViewPainter = ({ put, tone }) => {
  across(3, 10, (x) => put(x, 1, x < 6 ? tone.lt : tone.base));
  put(2, 2, tone.base);
  put(11, 2, tone.dk);
  across(3, 8, (y) => {
    put(1, y, tone.base);
    put(12, y, tone.dk);
  });
  across(9, 12, (y) => {
    put(0, y, tone.base);
    put(1, y, y === 9 ? tone.lt : tone.base);
    put(12, y, tone.dk);
    put(13, y, tone.dk);
  });
};

const headphonesSide: ViewPainter = ({ put, tone }) => {
  across(5, 9, (x) => put(x, 2, x === 7 ? tone.lt : tone.base));
  put(4, 3, tone.base);
  put(10, 3, tone.dk);
  across(4, 8, (y) => put(7, y, tone.dk));
  across(9, 12, (y) => across(6, 9, (x) => put(x, y, y === 9 || x === 6 ? tone.lt : tone.base)));
  put(9, 12, tone.dk);
};

// ---- caps and beanies

/** The color map of a hat template: o = base, h = light, H = highlight, d = shade. */
const hatPalette = (tone: Ramp): Palette => ({ o: tone.base, h: tone.lt, H: tone.hi, d: tone.dk });

const CAP_FRONT = ['....oooooo....', '..oohhhhoooo..', '.ohhHhhhooood.', '.oohhhooooood.', 'bbbbbbbbbbbbbb'];
const CAP_BACK = ['....oooooo....', '..oohhhhoooo..', '.ohhHhhhooood.', '.oohhhooooood.', '.oooo....oodd.', '.....d..d.....'];
const CAP_SIDE = ['.....oooooo...', '...oohhhhooo..', '..ohHhhhoooood', '..ohhhooooooo.', 'bbbbbboooood..'];

const capFront: ViewPainter = ({ put, stamp, tone }) => {
  stamp(CAP_FRONT, 0, 2, { ...hatPalette(tone), b: tone.dk });
  put(6, 3, WOOL_WHITE);
  put(7, 3, WOOL_WHITE);
};

const capBack: ViewPainter = ({ stamp, tone }) => stamp(CAP_BACK, 0, 2, hatPalette(tone));

const capSide: ViewPainter = ({ stamp, tone }) => stamp(CAP_SIDE, -1, 2, { ...hatPalette(tone), b: tone.dk });

const BEANIE_FRONT_OR_BACK = ['......ww......', '....oooooo....', '..oohhhooooo..', '.ohhHhhoooood.', '.ohhhhooooood.', 'rrrrrrrrrrrrrr'];
const BEANIE_SIDE = ['.....ww.......', '....oooooo....', '..oohhhooooo..', '.ohhHhhoooood.', '.ohhhhooooood.', '.rrrrrrrrrrrr.'];

/** Paints a beanie: the folded rim ('r') gets a little knit texture on the row above the brim. */
function beanie(rows: readonly string[]): ViewPainter {
  return ({ put, stamp, tone }) => {
    stamp(rows, 0, 1, { ...hatPalette(tone), r: tone.dk, w: WOOL_WHITE });
    for (let x = 1; x <= 12; x += 2) put(x, 6, shade(tone.dk, -0.06));
  };
}

// ---- earrings and bow

const earringsFront: ViewPainter = ({ put, tone }) => {
  put(0, 12, tone.base);
  put(13, 12, tone.dk);
};

const earringsSide: ViewPainter = ({ put, tone }) => put(8, 12, tone.base);

const BOW = ['oo.oo', 'ohdho', '.o.o.'];

/** A bow sits at the back of the head: on the right seen from the front, on the left from behind. */
function bow(dx: number, dy: number): ViewPainter {
  return ({ stamp, tone }) => stamp(BOW, dx, dy, { o: tone.base, h: tone.lt, d: tone.dd });
}

/** The art of every accessory, by the side it is seen from. */
const ACCESSORY_ART: Readonly<Record<Accessory, AccessoryArt>> = {
  none: {},
  glasses: { down: glassesFront, side: glassesSide, up: temples((tone) => tone.dk) },
  sunglasses: { down: sunglassesFront, side: sunglassesSide, up: temples(() => SUNGLASSES_BLACK) },
  headphones: { down: headphonesFrontOrBack, up: headphonesFrontOrBack, side: headphonesSide },
  cap: { down: capFront, up: capBack, side: capSide },
  beanie: { down: beanie(BEANIE_FRONT_OR_BACK), up: beanie(BEANIE_FRONT_OR_BACK), side: beanie(BEANIE_SIDE) },
  earrings: { down: earringsFront, side: earringsSide },
  bow: { down: bow(8, 2), up: bow(1, 2), side: bow(7, 1) },
};

/** Draws the accessory of the look over the head. */
export function drawAccessory(ctx: DrawContext): void {
  const { buf, rig, look, colors } = ctx;
  const origin = headOrigin(rig);
  const kit: Kit = {
    put: brushAt(buf, origin),
    stamp: (rows, dx, dy, palette) => buf.stamp(rows, origin[0] + dx, origin[1] + dy, palette),
    tone: colors.accessory,
  };
  ACCESSORY_ART[look.accessory]?.[rig.view]?.(kit);
}
