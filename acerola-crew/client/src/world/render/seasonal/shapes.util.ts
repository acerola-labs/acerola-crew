// Shapes shared by the seasonal prop painters (trunks, round trees, conifers, low beds and hedges), so each event only has to
// choose colors and decorations.
import { mulberry32 } from '../../../../../shared/hash.util';
import type { ExteriorProp } from '../../layout/types.type';
import { drawShadow, makeCanvas, paintCanopy, Painter, toneIndexOf, type PropSprite } from '../prop-kit.util';

/** The kinds of exterior props. */
export type PropKind = ExteriorProp['kind'];

/** Draws one prop sprite from a seed. */
export type SpritePainter = (seed: number) => PropSprite;

/** Snow-laden foliage, from the shaded side to the lit one. */
export const SNOW_TONES = ['#7f98ae', '#b4c8da', '#e2edf6', '#ffffff'];
/** Outline of snow-laden foliage. */
export const SNOW_OUTLINE = '#5d7690';

/** Light colors of the strings of lights (Christmas pines and hedges). */
export const LIGHT_COLORS = ['#ff5a5a', '#ffd45a', '#5ab4ff', '#7be07b'];

/** Trunk shading: the left column is lit, the right one in shadow. */
const TRUNK_LIT = '#8a6243';
const TRUNK_BODY = '#6b4a32';
const TRUNK_SHADOW = '#4a3222';

/** Where a trunk stands: its left column, its width and the rows it covers. */
export interface TrunkSpec {
  left: number;
  width: number;
  top: number;
  bottom: number;
}

/** A trunk shaded from lit (left) to dark (right). */
export function paintTrunk(painter: Painter, trunk: TrunkSpec): void {
  const { left, width, top, bottom } = trunk;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < left + width; x++) {
      painter.set(x, y, x === left ? TRUNK_LIT : x === left + width - 1 ? TRUNK_SHADOW : TRUNK_BODY);
    }
  }
}

/** Canvas size of the trees. */
const TREE_WIDTH = 36;
const TREE_HEIGHT = 48;

/** A round-crowned tree with the given foliage tones. */
export function roundTree(seed: number, tones: string[], outline: string): PropSprite {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(TREE_WIDTH, TREE_HEIGHT);
  drawShadow(ctx, { cx: 18, cy: 45, radiusX: 12, radiusY: 3, alpha: 0.25 });
  const painter = new Painter(ctx, TREE_WIDTH, TREE_HEIGHT);
  paintTrunk(painter, { left: 16, width: 5, top: 30, bottom: 46 });
  paintCanopy(painter, rng, { cx: 18, cy: 18, radius: 11 + Math.floor(rng() * 3), tones, outline });
  painter.flush();
  return { canvas, ax: 18, ay: 45 };
}

/** How a conifer looks: foliage tones (dark to light), edge color, and the extras it wears. */
export interface ConiferStyle {
  tones: string[];
  edge: string;
  /** Whiten the top of each tier. */
  snowCap: boolean;
  /** String colored bulbs over the foliage. */
  lights: boolean;
  /** Crown the tree with a star. */
  star: boolean;
}

const CONIFER_WIDTH = 28;
const CONIFER_AXIS = 14;
const CONIFER_TIERS = 4;
const TIER_STEP = 8;
const TIER_HEIGHT = 14;
const TIER_FIRST_ROW = 4;
/** How much each tier is wider than the one above it, on top of the base half-width of 5. */
const TIER_FLARE = 2.2;
/** The top share of a tier that wears snow. */
const SNOW_CAP_DEPTH = 0.4;
/** Chance that a foliage pixel is a light bulb. */
const BULB_CHANCE = 0.06;
const CONIFER_LIGHT_THRESHOLDS = [-0.6, -0.1, 0.5];
const STAR_COLOR = '#ffd45a';
const STAR_PIXELS: readonly (readonly [number, number])[] = [
  [14, 0],
  [13, 1],
  [14, 1],
  [15, 1],
  [14, 2],
];

/** Where a conifer pixel sits in its tier: edge or not, shaded tone, and how far down the tier it is (0 top .. 1 bottom). */
interface ConiferCell {
  isEdge: boolean;
  toneIndex: number;
  depth: number;
}

/** Color of one conifer pixel: foliage or edge, whitened under a snow cap, sometimes a light bulb. */
function coniferColor(rng: () => number, style: ConiferStyle, cell: ConiferCell): string {
  let color = cell.isEdge ? style.edge : style.tones[cell.toneIndex];
  if (style.snowCap && cell.depth < SNOW_CAP_DEPTH) color = SNOW_TONES[Math.min(3, cell.toneIndex + (cell.isEdge ? 0 : 1))];
  if (style.lights && !cell.isEdge && rng() < BULB_CHANCE) color = LIGHT_COLORS[Math.floor(rng() * LIGHT_COLORS.length)];
  return color;
}

/** One row of a conifer tier. */
function paintTierRow(painter: Painter, rng: () => number, style: ConiferStyle, row: { y: number; top: number; tier: number }): void {
  const { y, top, tier } = row;
  const bottom = top + TIER_HEIGHT;
  const depth = (y - top) / (bottom - top);
  const half = Math.round(depth * (5 + tier * TIER_FLARE));
  for (let x = CONIFER_AXIS - half; x <= CONIFER_AXIS + half; x++) {
    const isEdge = x === CONIFER_AXIS - half || x === CONIFER_AXIS + half || y === bottom - 1;
    const light = (CONIFER_AXIS - x) / (half + 1) - depth + (rng() - 0.5) * 0.5;
    const toneIndex = toneIndexOf(light, CONIFER_LIGHT_THRESHOLDS);
    painter.set(x, y, coniferColor(rng, style, { isEdge, toneIndex, depth }));
  }
}

/** A conifer of four tiers; see ConiferStyle for the extras. */
export function conifer(seed: number, style: ConiferStyle): PropSprite {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(CONIFER_WIDTH, TREE_HEIGHT);
  drawShadow(ctx, { cx: 14, cy: 45, radiusX: 9, radiusY: 3, alpha: 0.25 });
  const painter = new Painter(ctx, CONIFER_WIDTH, TREE_HEIGHT);
  paintTrunk(painter, { left: 12, width: 4, top: 38, bottom: 46 });
  for (let tier = 0; tier < CONIFER_TIERS; tier++) {
    const top = TIER_FIRST_ROW + tier * TIER_STEP;
    for (let y = top; y < top + TIER_HEIGHT; y++) paintTierRow(painter, rng, style, { y, top, tier });
  }
  if (style.star) for (const [x, y] of STAR_PIXELS) painter.set(x, y, STAR_COLOR);
  painter.flush();
  return { canvas, ax: CONIFER_AXIS, ay: 45 };
}

const BED_WIDTH = 30;
const BED_HEIGHT = 14;
const BED_TOP_ROW = 4;
const BED_BOTTOM_ROW = 12;
const STONE_BORDER = ['#b9b5aa', '#8d8a82'];

/** A bed of something low: a stone border (`border[0]` lit, `border[1]` the front edge) around soil, scattered with `plants`. */
export function bed(seed: number, soil: string, plants: (rng: () => number, painter: Painter) => void, border = STONE_BORDER): PropSprite {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(BED_WIDTH, BED_HEIGHT);
  const painter = new Painter(ctx, BED_WIDTH, BED_HEIGHT);
  for (let y = BED_TOP_ROW; y < BED_BOTTOM_ROW + 1; y++) {
    for (let x = 1; x < 29; x++) {
      const isBorder = y === BED_TOP_ROW || y === BED_BOTTOM_ROW || x === 1 || x === 28;
      painter.set(x, y, isBorder ? (y === BED_BOTTOM_ROW ? border[1] : border[0]) : soil);
    }
  }
  plants(rng, painter);
  painter.flush();
  return { canvas, ax: 15, ay: 13 };
}

/** One pixel of a hedge: whether it is on the edge, how lit it is (noisy, lighter near the top) and its row. */
export interface HedgeCell {
  isEdge: boolean;
  light: number;
  y: number;
}

/** How a hedge is colored (per pixel) and decorated (after the body is drawn). */
export interface HedgeLook {
  colorOf(cell: HedgeCell): string;
  decorate(painter: Painter): void;
}

const HEDGE_WIDTH = 34;
const HEDGE_HEIGHT = 16;
const HEDGE_TOP_ROW = 3;
const HEDGE_BOTTOM_ROW = 13;
/** How many pixels the top rows are pulled in on each side, to round the corners. */
const HEDGE_CORNER_INSET = [2, 1];

/** A hedge: a wide rounded block whose colors and decorations come from `look`. */
export function hedge(seed: number, look: HedgeLook): PropSprite {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(HEDGE_WIDTH, HEDGE_HEIGHT);
  drawShadow(ctx, { cx: 17, cy: 14, radiusX: 15, radiusY: 2, alpha: 0.2 });
  const painter = new Painter(ctx, HEDGE_WIDTH, HEDGE_HEIGHT);
  for (let y = HEDGE_TOP_ROW; y < HEDGE_BOTTOM_ROW + 1; y++) {
    const corner = HEDGE_CORNER_INSET[y - HEDGE_TOP_ROW] ?? 0;
    for (let x = 1 + corner; x <= 32 - corner; x++) {
      const isEdge = y === HEDGE_TOP_ROW || y === HEDGE_BOTTOM_ROW || x === 1 + corner || x === 32 - corner;
      const light = -(y - HEDGE_TOP_ROW) / 10 + (rng() - 0.5) * 0.6;
      painter.set(x, y, look.colorOf({ isEdge, light, y }));
    }
  }
  look.decorate(painter);
  painter.flush();
  return { canvas, ax: 17, ay: 14 };
}
