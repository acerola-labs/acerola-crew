// Cached sprite lookup for the outdoor area: exterior props (trees, bushes, lamps, cars...) and the world's visual utilities
// (contact shadow, radial glows). The painters live in props-plants, props-street and props-car.
import type { ExteriorProp } from '../layout/types.type';
import type { SeasonalTheme } from '../api.module';
import { hex, makeCanvas, shadowEllipse, type PropSprite } from './prop-kit.util';
import { buildCarSprite, CAR_COLORS } from './props-car.component';
import { bushSprite, flowersSprite, hedgeSprite, pineSprite, rockSprite, treeSprite } from './props-plants.component';
import { benchSprite, lampSprite, parasolSprite, totemSprite } from './props-street.component';
import { seasonalPropSprite } from './seasonal-props.module';

export type { PropSprite } from './prop-kit.util';

const cache = new Map<string, PropSprite>();

/** Returns the cached sprite under `key`, building and storing it on the first request. */
function cached(key: string, build: () => PropSprite): PropSprite {
  const hit = cache.get(key);
  if (hit) return hit;
  const sprite = build();
  cache.set(key, sprite);
  return sprite;
}

/** Kinds whose look does not depend on the seed or the theme. */
const FIXED_KINDS: ReadonlySet<ExteriorProp['kind']> = new Set<ExteriorProp['kind']>(['lamp', 'bench', 'totem']);
const SEED_VARIANTS = 7;

/** The 1x1 empty sprite of kinds the renderer draws by itself (such as paving). */
function blankSprite(): PropSprite {
  return { canvas: makeCanvas(1, 1)[0], ax: 0, ay: 0 };
}

/** Painter of each exterior prop kind, given the seed variant. */
const PROP_PAINTERS: Record<ExteriorProp['kind'], (seed: number) => PropSprite> = {
  tree: treeSprite,
  pine: pineSprite,
  bush: bushSprite,
  flowers: flowersSprite,
  hedge: hedgeSprite,
  lamp: lampSprite,
  bench: benchSprite,
  rock: rockSprite,
  parasol: parasolSprite,
  totem: totemSprite,
  paving: blankSprite,
};

/** The sprite of an exterior prop; in a seasonal theme the props that the event re-skins come from seasonal-props.module.ts. */
export function propSprite(prop: ExteriorProp, theme: SeasonalTheme = 'none'): PropSprite {
  const key = FIXED_KINDS.has(prop.kind) ? prop.kind : `${theme}:${prop.kind}:${prop.seed % SEED_VARIANTS}`;
  return cached(key, () => seasonalPropSprite(theme, prop) ?? PROP_PAINTERS[prop.kind](prop.seed % SEED_VARIANTS));
}

/** A car seen from the side (3/4), facing right; `flip` draws it facing left. */
export function carSprite(variant: number, flip: boolean): PropSprite {
  const paint = variant % CAR_COLORS.length;
  return cached(`car:${paint}:${flip ? 1 : 0}`, () => buildCarSprite(CAR_COLORS[paint], flip));
}

/** The contact shadow under characters. */
export function shadowSprite(): PropSprite {
  return cached('shadow', () => {
    const [canvas, ctx] = makeCanvas(14, 6);
    shadowEllipse(ctx, 7, 3, 6, 2, 0.28);
    return { canvas, ax: 7, ay: 3 };
  });
}

/** A radial glow (drawn with additive composition), cached by color and size. */
export function glowSprite(color: string, size = 64): HTMLCanvasElement {
  return cached(`glow:${color}:${size}`, () => {
    const [canvas, ctx] = makeCanvas(size, size);
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    const [red, green, blue] = hex(color);
    gradient.addColorStop(0, `rgba(${red},${green},${blue},0.9)`);
    gradient.addColorStop(0.4, `rgba(${red},${green},${blue},0.35)`);
    gradient.addColorStop(1, `rgba(${red},${green},${blue},0)`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    return { canvas, ax: size / 2, ay: size / 2 };
  }).canvas;
}
