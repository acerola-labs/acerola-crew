// The outdoor props of the seasonal maps. Every event re-skins the same props the layout already places (trees, pines, bushes,
// flowerbeds, hedges, rocks), so the map keeps its shape and its collisions: only what stands there changes. Christmas buries
// everything in snow and hangs lights on the pines; Halloween turns the forest into an autumn graveyard.
import type { SeasonalTheme } from '../api.module';
import type { ExteriorProp } from '../layout/types.type';
import { CHRISTMAS_PROPS } from './christmas-props.module';
import { HALLOWEEN_PROPS } from './halloween-props.module';
import type { PropSprite } from './prop-kit.util';
import type { PropKind, SpritePainter } from './seasonal-shapes.util';

/** Seeds are folded into this many variants, so a theme only has to paint a handful of sprites per kind. */
const SEED_VARIANTS = 7;

/** The painters of each themed prop. Props that are not listed (lamps, benches, the totem...) look the same all year. */
const THEMED_PROPS: Readonly<Record<Exclude<SeasonalTheme, 'none'>, Readonly<Partial<Record<PropKind, SpritePainter>>>>> = {
  christmas: CHRISTMAS_PROPS,
  halloween: HALLOWEEN_PROPS,
};

/** The sprite a prop has in a seasonal theme, or null if it looks the same as always. */
export function seasonalPropSprite(theme: SeasonalTheme, prop: ExteriorProp): PropSprite | null {
  if (theme === 'none') return null;
  return THEMED_PROPS[theme][prop.kind]?.(prop.seed % SEED_VARIANTS) ?? null;
}
