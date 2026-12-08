// The Christmas version of the outdoor props: everything buried in snow, holly berries, poinsettias, lights on the pines and the
// hedges.
import { mulberry32 } from '../../../../shared/hash.util';
import { drawShadow, makeCanvas, paintCanopy, Painter } from './prop-kit.util';
import {
  bed,
  conifer,
  hedge,
  LIGHT_COLORS,
  roundTree,
  SNOW_OUTLINE,
  SNOW_TONES,
  type PropKind,
  type SpritePainter,
} from './seasonal-shapes.util';

const TREE_TONES: string[][] = [SNOW_TONES, ['#2f6a43', '#5a8f7a', '#a9c9c4', '#eef6f8'], ['#2c6250', '#4f8d86', '#a4c8cf', '#f2f8fb']];
const PINE_TONES = ['#24533f', '#2f6b4f', '#3f8a5f', '#62ab79'];
const PINE_EDGE = '#1d3f33';
const HOLLY_BERRY = '#d33b4a';
const HOLLY_LEAF = '#2f6b4f';

const christmasTree: SpritePainter = (seed) => roundTree(seed, TREE_TONES[seed % 3], SNOW_OUTLINE);

const christmasPine: SpritePainter = (seed) =>
  conifer(seed, { tones: PINE_TONES, edge: PINE_EDGE, snowCap: true, lights: seed % 2 === 0, star: seed % 3 === 0 });

/** A snow mound with holly: a few red berries and dark leaves. */
const christmasBush: SpritePainter = (seed) => {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(22, 16);
  drawShadow(ctx, { cx: 11, cy: 14, radiusX: 9, radiusY: 2, alpha: 0.22 });
  const painter = new Painter(ctx, 22, 16);
  paintCanopy(painter, rng, { cx: 11, cy: 9, radius: 6, tones: SNOW_TONES, outline: SNOW_OUTLINE });
  for (let berry = 0; berry < 4; berry++) painter.set(7 + Math.floor(rng() * 8), 6 + Math.floor(rng() * 5), HOLLY_BERRY);
  painter.set(9, 8, HOLLY_LEAF);
  painter.set(13, 7, HOLLY_LEAF);
  painter.flush();
  return { canvas, ax: 11, ay: 14 };
};

/** Poinsettias: a few red (sometimes white) flowers over green leaves. */
function plantPoinsettias(rng: () => number, painter: Painter): void {
  for (let plant = 0; plant < 12; plant++) {
    const x = 4 + Math.floor(rng() * 22);
    const y = 3 + Math.floor(rng() * 8);
    painter.set(x, y + 1, HOLLY_LEAF);
    painter.set(x - 1, y + 1, HOLLY_LEAF);
    painter.set(x, y, rng() < 0.7 ? '#d63a4a' : '#ffffff');
    painter.set(x, y - 1, '#d63a4a');
  }
}

/** A bed of poinsettias under the snow. */
const christmasFlowers: SpritePainter = (seed) => bed(seed, '#dfe9f2', plantPoinsettias, ['#f4f8fb', '#b4c8da']);

/** Colors of a snow-capped hedge: green leaves, with the top two rows white. */
function christmasHedgeColor({ isEdge, light, y }: { isEdge: boolean; light: number; y: number }): string {
  if (!isEdge && y <= 5) return y === 4 ? '#ffffff' : '#e2edf6';
  if (isEdge) return '#264a36';
  return light > 0 ? '#6aa956' : light > -0.4 ? '#4b8a45' : '#356b3c';
}

/** A string of small lights along the hedge. */
function hangHedgeLights(painter: Painter): void {
  for (let x = 4; x < 31; x += 5) painter.set(x, 9, LIGHT_COLORS[Math.floor((x / 5) % LIGHT_COLORS.length)]);
}

/** A hedge with a cap of snow and a string of small lights. */
const christmasHedge: SpritePainter = (seed) => hedge(seed, { colorOf: christmasHedgeColor, decorate: hangHedgeLights });

/** A rock under a mound of snow. */
const christmasRock: SpritePainter = (seed) => {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(16, 12);
  const painter = new Painter(ctx, 16, 12);
  paintCanopy(painter, rng, { cx: 8, cy: 7, radius: 4, tones: SNOW_TONES, outline: SNOW_OUTLINE });
  painter.flush();
  return { canvas, ax: 8, ay: 11 };
};

/** The Christmas painter of each re-skinned prop kind. */
export const CHRISTMAS_PROPS: Readonly<Partial<Record<PropKind, SpritePainter>>> = {
  tree: christmasTree,
  pine: christmasPine,
  bush: christmasBush,
  flowers: christmasFlowers,
  hedge: christmasHedge,
  rock: christmasRock,
};
