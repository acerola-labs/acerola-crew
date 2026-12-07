// The outdoor props of the seasonal maps. Every event re-skins the same props the layout already places (trees, pines, bushes,
// flowerbeds, hedges, rocks), so the map keeps its shape and its collisions: only what stands there changes. Christmas buries
// everything in snow and hangs lights on the pines; Halloween turns the forest into an autumn graveyard.
import { mulberry32 } from '../../../../shared/hash';
import type { SeasonalTheme } from '../api.module';
import type { ExteriorProp } from '../layout/types.type';
import { canopy, makeCanvas, Painter, shadowEllipse, type PropSprite } from './prop-kit.util';

type PropKind = ExteriorProp['kind'];
type SpritePainter = (seed: number) => PropSprite;

/** Snow-laden foliage, from the shaded side to the lit one. */
const SNOW_TONES = ['#7f98ae', '#b4c8da', '#e2edf6', '#ffffff'];
const SNOW_OUTLINE = '#5d7690';

/** Light colors of the strings of lights on the Christmas pines. */
const LIGHT_COLORS = ['#ff5a5a', '#ffd45a', '#5ab4ff', '#7be07b'];

// ---- shared shapes

/** A trunk of the given height, shaded left (light) to right (dark). */
function trunk(p: Painter, x0: number, width: number, top: number, bottom: number): void {
  for (let y = top; y < bottom; y++) {
    for (let x = x0; x < x0 + width; x++) {
      p.set(x, y, x === x0 ? '#8a6243' : x === x0 + width - 1 ? '#4a3222' : '#6b4a32');
    }
  }
}

/** A round-crowned tree with the given foliage tones. */
function roundTree(seed: number, tones: string[], outline: string): PropSprite {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(36, 48);
  shadowEllipse(ctx, 18, 45, 12, 3, 0.25);
  const p = new Painter(ctx, 36, 48);
  trunk(p, 16, 5, 30, 46);
  canopy(p, rng, 18, 18, 11 + Math.floor(rng() * 3), tones, outline);
  p.flush();
  return { canvas, ax: 18, ay: 45 };
}

/** A conifer of four tiers; `snowCap` whitens the top of each tier and `lights` strings colored bulbs over it. */
function conifer(seed: number, options: { tones: string[]; edge: string; snowCap: boolean; lights: boolean; star: boolean }): PropSprite {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(28, 48);
  shadowEllipse(ctx, 14, 45, 9, 3, 0.25);
  const p = new Painter(ctx, 28, 48);
  trunk(p, 12, 4, 38, 46);
  for (let tier = 0; tier < 4; tier++) {
    const top = 4 + tier * 8;
    const bottom = top + 14;
    for (let y = top; y < bottom; y++) {
      const half = Math.round(((y - top) / (bottom - top)) * (5 + tier * 2.2));
      for (let x = 14 - half; x <= 14 + half; x++) {
        const isEdge = x === 14 - half || x === 14 + half || y === bottom - 1;
        const light = (14 - x) / (half + 1) - (y - top) / (bottom - top) + (rng() - 0.5) * 0.5;
        const toneIndex = light > 0.5 ? 3 : light > -0.1 ? 2 : light > -0.6 ? 1 : 0;
        const capped = options.snowCap && (y - top) / (bottom - top) < 0.4;
        let color = isEdge ? options.edge : options.tones[toneIndex];
        if (capped) color = SNOW_TONES[Math.min(3, toneIndex + (isEdge ? 0 : 1))];
        if (options.lights && !isEdge && rng() < 0.06) color = LIGHT_COLORS[Math.floor(rng() * LIGHT_COLORS.length)];
        p.set(x, y, color);
      }
    }
  }
  if (options.star) {
    for (const [x, y] of [[14, 0], [13, 1], [14, 1], [15, 1], [14, 2]]) p.set(x, y, '#ffd45a');
  }
  p.flush();
  return { canvas, ax: 14, ay: 45 };
}

/** A pumpkin of the given size, its carved face lit from inside when `lit`. */
function pumpkin(p: Painter, cx: number, baseY: number, radius: number, lit: boolean): void {
  for (let y = -radius; y <= radius; y++) {
    const half = Math.round(radius * 1.25 * Math.sqrt(1 - (y * y) / (radius * radius + 0.01)));
    for (let x = -half; x <= half; x++) {
      const edge = Math.abs(x) === half || Math.abs(y) === radius;
      const ridge = Math.abs(x) % 4 === 0 && !edge;
      p.set(cx + x, baseY - radius + y, edge ? '#6b3414' : ridge ? '#f0a647' : x < 0 ? '#e18b39' : '#c56832');
    }
  }
  p.set(cx, baseY - radius * 2 - 1, '#557342');
  p.set(cx, baseY - radius * 2, '#557342');
  if (!lit) return;
  p.set(cx - 2, baseY - radius, '#ffd680');
  p.set(cx + 2, baseY - radius, '#ffd680');
  for (let x = -2; x <= 2; x++) p.set(cx + x, baseY - radius + 2, '#ffd680');
}

/** A bare, twisted tree: a trunk and a few crooked branches, no crown. */
function deadTree(): PropSprite {
  const [canvas, ctx] = makeCanvas(36, 48);
  shadowEllipse(ctx, 18, 45, 10, 3, 0.25);
  const p = new Painter(ctx, 36, 48);
  trunk(p, 16, 5, 24, 46);
  const branch = (fromX: number, fromY: number, toX: number, toY: number): void => {
    const steps = Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY));
    for (let step = 0; step <= steps; step++) {
      const x = Math.round(fromX + ((toX - fromX) * step) / steps);
      const y = Math.round(fromY + ((toY - fromY) * step) / steps);
      p.set(x, y, '#4a3a52');
      p.set(x + 1, y, '#2d2236');
    }
  };
  branch(17, 28, 7, 12);
  branch(19, 26, 29, 8);
  branch(18, 20, 14, 3);
  branch(11, 17, 5, 17);
  branch(25, 15, 31, 20);
  p.flush();
  return { canvas, ax: 18, ay: 45 };
}

/** A bed of something low: a stone border around soil, scattered with `plants`. */
function bed(seed: number, soil: string, plants: (rng: () => number, p: Painter) => void, border = ['#b9b5aa', '#8d8a82']): PropSprite {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(30, 14);
  const p = new Painter(ctx, 30, 14);
  for (let y = 4; y < 13; y++) {
    for (let x = 1; x < 29; x++) {
      const isBorder = y === 4 || y === 12 || x === 1 || x === 28;
      p.set(x, y, isBorder ? (y === 12 ? border[1] : border[0]) : soil);
    }
  }
  plants(rng, p);
  p.flush();
  return { canvas, ax: 15, ay: 13 };
}

// ---- Christmas

const CHRISTMAS_TREE_TONES: string[][] = [SNOW_TONES, ['#2f6a43', '#5a8f7a', '#a9c9c4', '#eef6f8'], ['#2c6250', '#4f8d86', '#a4c8cf', '#f2f8fb']];

const christmasTree: SpritePainter = (seed) => roundTree(seed, CHRISTMAS_TREE_TONES[seed % 3], SNOW_OUTLINE);

const christmasPine: SpritePainter = (seed) =>
  conifer(seed, { tones: ['#24533f', '#2f6b4f', '#3f8a5f', '#62ab79'], edge: '#1d3f33', snowCap: true, lights: seed % 2 === 0, star: seed % 3 === 0 });

/** A snow mound with holly: a few red berries and dark leaves. */
const christmasBush: SpritePainter = (seed) => {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(22, 16);
  shadowEllipse(ctx, 11, 14, 9, 2, 0.22);
  const p = new Painter(ctx, 22, 16);
  canopy(p, rng, 11, 9, 6, SNOW_TONES, SNOW_OUTLINE);
  for (let berry = 0; berry < 4; berry++) p.set(7 + Math.floor(rng() * 8), 6 + Math.floor(rng() * 5), '#d33b4a');
  p.set(9, 8, '#2f6b4f');
  p.set(13, 7, '#2f6b4f');
  p.flush();
  return { canvas, ax: 11, ay: 14 };
};

/** A bed of poinsettias under the snow. */
const christmasFlowers: SpritePainter = (seed) =>
  bed(
    seed,
    '#dfe9f2',
    (rng, p) => {
      for (let plant = 0; plant < 12; plant++) {
        const x = 4 + Math.floor(rng() * 22);
        const y = 3 + Math.floor(rng() * 8);
        p.set(x, y + 1, '#2f6b4f');
        p.set(x - 1, y + 1, '#2f6b4f');
        p.set(x, y, rng() < 0.7 ? '#d63a4a' : '#ffffff');
        p.set(x, y - 1, '#d63a4a');
      }
    },
    ['#f4f8fb', '#b4c8da'],
  );

/** A hedge with a cap of snow and a string of small lights. */
const christmasHedge: SpritePainter = (seed) => {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(34, 16);
  shadowEllipse(ctx, 17, 14, 15, 2, 0.2);
  const p = new Painter(ctx, 34, 16);
  for (let y = 3; y < 14; y++) {
    for (let x = 1; x < 33; x++) {
      const corner = y === 3 ? 2 : y === 4 ? 1 : 0;
      if (x < 1 + corner || x > 32 - corner) continue;
      const edge = y === 3 || y === 13 || x === 1 + corner || x === 32 - corner;
      const light = -(y - 3) / 10 + (rng() - 0.5) * 0.6;
      let color = edge ? '#264a36' : light > 0 ? '#6aa956' : light > -0.4 ? '#4b8a45' : '#356b3c';
      if (y <= 5 && !edge) color = y === 4 ? '#ffffff' : '#e2edf6';
      p.set(x, y, color);
    }
  }
  for (let x = 4; x < 31; x += 5) p.set(x, 9, LIGHT_COLORS[(x / 5) % LIGHT_COLORS.length | 0]);
  p.flush();
  return { canvas, ax: 17, ay: 14 };
};

const christmasRock: SpritePainter = (seed) => {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(16, 12);
  const p = new Painter(ctx, 16, 12);
  canopy(p, rng, 8, 7, 4, SNOW_TONES, SNOW_OUTLINE);
  p.flush();
  return { canvas, ax: 8, ay: 11 };
};

// ---- Halloween

const AUTUMN_TONES: string[][] = [
  ['#7a2f1b', '#b4511f', '#dd7f2b', '#f4b24b'],
  ['#5e2a22', '#9a3f1e', '#cf6b27', '#eea03f'],
];

/** One tree in three is dead and bare; the others wear autumn leaves. */
const halloweenTree: SpritePainter = (seed) => (seed % 3 === 0 ? deadTree() : roundTree(seed, AUTUMN_TONES[seed % 2], '#3f2418'));

const halloweenPine: SpritePainter = (seed) =>
  conifer(seed, { tones: ['#1e1830', '#2c2346', '#3d3160', '#574682'], edge: '#120d20', snowCap: false, lights: false, star: false });

/** A patch of pumpkins where a bush would be. */
const halloweenBush: SpritePainter = (seed) => {
  const [canvas, ctx] = makeCanvas(22, 16);
  shadowEllipse(ctx, 11, 14, 9, 2, 0.22);
  const p = new Painter(ctx, 22, 16);
  pumpkin(p, 6, 14, 4, seed % 2 === 0);
  pumpkin(p, 15, 14, 5, seed % 2 === 1);
  p.flush();
  return { canvas, ax: 11, ay: 14 };
};

/** A bed of mushrooms in the dark soil. */
const halloweenFlowers: SpritePainter = (seed) =>
  bed(seed, '#2f2336', (rng, p) => {
    for (let mushroom = 0; mushroom < 10; mushroom++) {
      const x = 4 + Math.floor(rng() * 22);
      const y = 4 + Math.floor(rng() * 6);
      const cap = rng() < 0.5 ? '#8d5bd1' : '#e8873a';
      p.set(x, y + 1, '#e8e0cf');
      p.set(x - 1, y, cap);
      p.set(x, y, cap);
      p.set(x + 1, y, cap);
    }
  });

const halloweenHedge: SpritePainter = (seed) => {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(34, 16);
  shadowEllipse(ctx, 17, 14, 15, 2, 0.2);
  const p = new Painter(ctx, 34, 16);
  for (let y = 3; y < 14; y++) {
    for (let x = 1; x < 33; x++) {
      const corner = y === 3 ? 2 : y === 4 ? 1 : 0;
      if (x < 1 + corner || x > 32 - corner) continue;
      const edge = y === 3 || y === 13 || x === 1 + corner || x === 32 - corner;
      const light = -(y - 3) / 10 + (rng() - 0.5) * 0.6;
      p.set(x, y, edge ? '#1c2a22' : light > 0 ? '#566b45' : light > -0.4 ? '#3f5238' : '#2d3a2b');
    }
  }
  for (let x = 5; x < 31; x += 8) p.set(x, 8, '#f08a2c');
  p.flush();
  return { canvas, ax: 17, ay: 14 };
};

/** A gravestone with a cross cut into it, in place of a rock. */
const halloweenRock: SpritePainter = () => {
  const [canvas, ctx] = makeCanvas(16, 18);
  shadowEllipse(ctx, 8, 16, 6, 2, 0.25);
  const p = new Painter(ctx, 16, 18);
  for (let y = 2; y < 16; y++) {
    const half = y < 5 ? 2 + y - 2 : 4;
    for (let x = 8 - half; x <= 8 + half - 1; x++) {
      const edge = x === 8 - half || x === 8 + half - 1 || y === 2 || y === 15;
      p.set(x, y, edge ? '#4d5562' : x < 8 ? '#a4abb5' : '#858d99');
    }
  }
  p.set(7, 6, '#4d5562');
  p.set(8, 6, '#4d5562');
  for (let y = 5; y <= 10; y++) p.set(7, y, '#4d5562');
  p.set(6, 7, '#4d5562');
  p.set(8, 7, '#4d5562');
  p.flush();
  return { canvas, ax: 8, ay: 16 };
};

/** The painters of each themed prop. Props that are not listed (lamps, benches, the totem...) look the same all year. */
const THEMED_PROPS: Readonly<Record<Exclude<SeasonalTheme, 'none'>, Readonly<Partial<Record<PropKind, SpritePainter>>>>> = {
  christmas: { tree: christmasTree, pine: christmasPine, bush: christmasBush, flowers: christmasFlowers, hedge: christmasHedge, rock: christmasRock },
  halloween: { tree: halloweenTree, pine: halloweenPine, bush: halloweenBush, flowers: halloweenFlowers, hedge: halloweenHedge, rock: halloweenRock },
};

/** The sprite a prop has in a seasonal theme, or null if it looks the same as always. */
export function seasonalPropSprite(theme: SeasonalTheme, prop: ExteriorProp): PropSprite | null {
  if (theme === 'none') return null;
  return THEMED_PROPS[theme][prop.kind]?.(prop.seed % 7) ?? null;
}
