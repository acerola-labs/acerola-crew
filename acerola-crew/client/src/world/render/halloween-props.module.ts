// The Halloween version of the outdoor props: an autumn graveyard with dead trees, pumpkins, mushrooms, dark pines and gravestones.
import { drawShadow, makeCanvas, Painter, type PropSprite } from './prop-kit.util';
import { bed, conifer, hedge, paintTrunk, roundTree, type PropKind, type SpritePainter } from './seasonal-shapes.util';

const AUTUMN_TONES: string[][] = [
  ['#7a2f1b', '#b4511f', '#dd7f2b', '#f4b24b'],
  ['#5e2a22', '#9a3f1e', '#cf6b27', '#eea03f'],
];
const AUTUMN_OUTLINE = '#3f2418';
const DARK_PINE_TONES = ['#1e1830', '#2c2346', '#3d3160', '#574682'];
const DARK_PINE_EDGE = '#120d20';

/** A bare branch: from where it leaves the trunk to its tip. */
type Branch = readonly [fromX: number, fromY: number, toX: number, toY: number];

/** The crooked branches of a dead tree. */
const DEAD_TREE_BRANCHES: readonly Branch[] = [
  [17, 28, 7, 12],
  [19, 26, 29, 8],
  [18, 20, 14, 3],
  [11, 17, 5, 17],
  [25, 15, 31, 20],
];
const BRANCH_LIT = '#4a3a52';
const BRANCH_SHADOW = '#2d2236';

/** One branch, a line of two-pixel steps (lit, then shadowed). */
function paintBranch(painter: Painter, [fromX, fromY, toX, toY]: Branch): void {
  const steps = Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY));
  for (let step = 0; step <= steps; step++) {
    const x = Math.round(fromX + ((toX - fromX) * step) / steps);
    const y = Math.round(fromY + ((toY - fromY) * step) / steps);
    painter.set(x, y, BRANCH_LIT);
    painter.set(x + 1, y, BRANCH_SHADOW);
  }
}

/** A bare, twisted tree: a trunk and a few crooked branches, no crown. */
function deadTree(): PropSprite {
  const [canvas, ctx] = makeCanvas(36, 48);
  drawShadow(ctx, { cx: 18, cy: 45, radiusX: 10, radiusY: 3, alpha: 0.25 });
  const painter = new Painter(ctx, 36, 48);
  paintTrunk(painter, { left: 16, width: 5, top: 24, bottom: 46 });
  DEAD_TREE_BRANCHES.forEach((branch) => paintBranch(painter, branch));
  painter.flush();
  return { canvas, ax: 18, ay: 45 };
}

/** One tree in three is dead and bare; the others wear autumn leaves. */
const halloweenTree: SpritePainter = (seed) => (seed % 3 === 0 ? deadTree() : roundTree(seed, AUTUMN_TONES[seed % 2], AUTUMN_OUTLINE));

const halloweenPine: SpritePainter = (seed) =>
  conifer(seed, { tones: DARK_PINE_TONES, edge: DARK_PINE_EDGE, snowCap: false, lights: false, star: false });

/** A pumpkin: where its base sits, how big, and whether its carved face glows. */
interface PumpkinSpec {
  cx: number;
  baseY: number;
  radius: number;
  lit: boolean;
}

const PUMPKIN_OUTLINE = '#6b3414';
const PUMPKIN_RIDGE = '#f0a647';
const PUMPKIN_LIT_SIDE = '#e18b39';
const PUMPKIN_SHADOW_SIDE = '#c56832';
const PUMPKIN_STEM = '#557342';
const PUMPKIN_GLOW = '#ffd680';

/** Color of a pumpkin pixel: outline, a ridge every fourth column, or the lit left / shadowed right side. */
function pumpkinColor(cell: { isEdge: boolean; x: number }): string {
  if (cell.isEdge) return PUMPKIN_OUTLINE;
  if (Math.abs(cell.x) % 4 === 0) return PUMPKIN_RIDGE;
  return cell.x < 0 ? PUMPKIN_LIT_SIDE : PUMPKIN_SHADOW_SIDE;
}

/** A pumpkin of the given size, its carved face lit from inside when `lit`. */
function paintPumpkin(painter: Painter, pumpkin: PumpkinSpec): void {
  const { cx, baseY, radius, lit } = pumpkin;
  for (let y = -radius; y <= radius; y++) {
    const half = Math.round(radius * 1.25 * Math.sqrt(1 - (y * y) / (radius * radius + 0.01)));
    for (let x = -half; x <= half; x++) {
      const isEdge = Math.abs(x) === half || Math.abs(y) === radius;
      painter.set(cx + x, baseY - radius + y, pumpkinColor({ isEdge, x }));
    }
  }
  painter.set(cx, baseY - radius * 2 - 1, PUMPKIN_STEM);
  painter.set(cx, baseY - radius * 2, PUMPKIN_STEM);
  if (!lit) return;
  painter.set(cx - 2, baseY - radius, PUMPKIN_GLOW);
  painter.set(cx + 2, baseY - radius, PUMPKIN_GLOW);
  for (let x = -2; x <= 2; x++) painter.set(cx + x, baseY - radius + 2, PUMPKIN_GLOW);
}

/** A patch of pumpkins where a bush would be. */
const halloweenBush: SpritePainter = (seed) => {
  const [canvas, ctx] = makeCanvas(22, 16);
  drawShadow(ctx, { cx: 11, cy: 14, radiusX: 9, radiusY: 2, alpha: 0.22 });
  const painter = new Painter(ctx, 22, 16);
  paintPumpkin(painter, { cx: 6, baseY: 14, radius: 4, lit: seed % 2 === 0 });
  paintPumpkin(painter, { cx: 15, baseY: 14, radius: 5, lit: seed % 2 === 1 });
  painter.flush();
  return { canvas, ax: 11, ay: 14 };
};

/** Mushrooms scattered over the dark soil: purple or orange caps on pale stems. */
function plantMushrooms(rng: () => number, painter: Painter): void {
  for (let mushroom = 0; mushroom < 10; mushroom++) {
    const x = 4 + Math.floor(rng() * 22);
    const y = 4 + Math.floor(rng() * 6);
    const cap = rng() < 0.5 ? '#8d5bd1' : '#e8873a';
    painter.set(x, y + 1, '#e8e0cf');
    painter.set(x - 1, y, cap);
    painter.set(x, y, cap);
    painter.set(x + 1, y, cap);
  }
}

/** A bed of mushrooms in the dark soil. */
const halloweenFlowers: SpritePainter = (seed) => bed(seed, '#2f2336', plantMushrooms);

/** Colors of a dusky hedge. */
function halloweenHedgeColor({ isEdge, light }: { isEdge: boolean; light: number }): string {
  if (isEdge) return '#1c2a22';
  return light > 0 ? '#566b45' : light > -0.4 ? '#3f5238' : '#2d3a2b';
}

/** A few orange lanterns along the hedge. */
function hangHedgeLanterns(painter: Painter): void {
  for (let x = 5; x < 31; x += 8) painter.set(x, 8, '#f08a2c');
}

const halloweenHedge: SpritePainter = (seed) => hedge(seed, { colorOf: halloweenHedgeColor, decorate: hangHedgeLanterns });

const GRAVE_EDGE = '#4d5562';
const GRAVE_LIT = '#a4abb5';
const GRAVE_SHADOW = '#858d99';
/** The pixels of the cross cut into the gravestone. */
const GRAVE_CROSS: readonly (readonly [number, number])[] = [
  [7, 5],
  [7, 6],
  [8, 6],
  [7, 7],
  [6, 7],
  [8, 7],
  [7, 8],
  [7, 9],
  [7, 10],
];

/** A gravestone with a cross cut into it, in place of a rock. */
const halloweenRock: SpritePainter = () => {
  const [canvas, ctx] = makeCanvas(16, 18);
  drawShadow(ctx, { cx: 8, cy: 16, radiusX: 6, radiusY: 2, alpha: 0.25 });
  const painter = new Painter(ctx, 16, 18);
  for (let y = 2; y < 16; y++) {
    // The top rows are rounded: the stone widens from the top until row 5.
    const half = y < 5 ? y : 4;
    for (let x = 8 - half; x <= 8 + half - 1; x++) {
      const isEdge = x === 8 - half || x === 8 + half - 1 || y === 2 || y === 15;
      painter.set(x, y, isEdge ? GRAVE_EDGE : x < 8 ? GRAVE_LIT : GRAVE_SHADOW);
    }
  }
  for (const [x, y] of GRAVE_CROSS) painter.set(x, y, GRAVE_EDGE);
  painter.flush();
  return { canvas, ax: 8, ay: 16 };
};

/** The Halloween painter of each re-skinned prop kind. */
export const HALLOWEEN_PROPS: Readonly<Partial<Record<PropKind, SpritePainter>>> = {
  tree: halloweenTree,
  pine: halloweenPine,
  bush: halloweenBush,
  flowers: halloweenFlowers,
  hedge: halloweenHedge,
  rock: halloweenRock,
};
