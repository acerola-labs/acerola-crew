// Seasonal themes (Christmas, Halloween) for the world: the colors and costumes each theme swaps in, the seasonal furniture
// sprites, and the entry point to the decoration painters.
import type { CharacterFrameRequest, FurnitureKind, Sprite, WallStyle } from '../../art/api.type';
import { mix } from '../../art/core/color.module';
import type { SeasonalProp } from '../../art/seasonal.util';
import { hash32 } from '../../../../shared/hash.util';
import type { SeasonalTheme } from '../api.module';
import type { AreaLayout } from '../layout/types.type';
import { paletteOf, WALL_BLEND, type ActiveTheme } from './seasonal-palette.data';
import { propSprite } from './seasonal-sprites.component';

export { decorateElevator, decorateSeasonalRug, decorateSeasonalWall } from './seasonal-decor.component';
export { drawSeasonalAmbient, drawSeasonalLights, drawSeasonalWindow } from './seasonal-weather.component';

/** Halloween costumes, picked by seed. */
const HALLOWEEN_COSTUMES = ['witch', 'pumpkin', 'vampire'] as const;

/** Costume of the characters in each decorating theme, for a seed. */
const COSTUME_BY_THEME: Readonly<Record<ActiveTheme, (seed: number) => CharacterFrameRequest['costume']>> = {
  christmas: () => 'santa',
  halloween: (seed) => HALLOWEEN_COSTUMES[(seed >>> 0) % HALLOWEEN_COSTUMES.length],
};

/** The color of the ground outside the building in a seasonal theme (snow, murky autumn grass); undefined keeps the plain grass. */
export function seasonalGroundTint(theme: SeasonalTheme): string | undefined {
  return paletteOf(theme)?.groundTint;
}

/** The costume the characters wear in a seasonal theme; undefined keeps their normal look. */
export function seasonalCostume(theme: SeasonalTheme, seed: number): CharacterFrameRequest['costume'] {
  return theme === 'none' ? undefined : COSTUME_BY_THEME[theme](seed);
}

/** The seasonal sprite that replaces the tall plant of a room in each decorating theme. */
const TALL_PLANT_PROP: Readonly<Record<ActiveTheme, (seed: number) => SeasonalProp>> = {
  christmas: () => 'tree',
  halloween: (seed) => (seed % 3 === 0 ? 'ghost' : 'pumpkin'),
};

/** The seasonal sprite that replaces the small plant in each decorating theme. */
const SMALL_PLANT_PROP: Readonly<Record<ActiveTheme, SeasonalProp>> = { christmas: 'gift', halloween: 'pumpkin' };

/** Seasonal stand-in for the first tall plant of a room (only the one whose id hashes to `seed`). */
function tallPlantSprite(theme: ActiveTheme, area: AreaLayout, seed: number): Sprite | null {
  const first = area.furniture.find((piece) => piece.kind === 'plant_tall');
  if (!first || hash32(first.id) !== seed) return null;
  return propSprite(TALL_PLANT_PROP[theme](seed));
}

/** Reuses plant footprints: no new collision or change of paths. */
export function seasonalFurniture(theme: SeasonalTheme, kind: FurnitureKind, area: AreaLayout, seed: number): Sprite | null {
  if (theme === 'none' || area.kind === 'restroom') return null;
  if (kind === 'plant_tall') return tallPlantSprite(theme, area, seed);
  if (kind === 'plant_small') return propSprite(SMALL_PLANT_PROP[theme]);
  return null;
}

/** The color a rug takes in a seasonal theme (its own color when there is no theme). */
export function seasonalRugColor(theme: SeasonalTheme, original: string): string {
  return paletteOf(theme)?.rugColor ?? original;
}

/** The wall style in a seasonal theme: the base warmed toward the theme and the theme's trim (glass walls stay as they are). */
export function seasonalWallStyle(theme: SeasonalTheme, original: WallStyle): WallStyle {
  const palette = paletteOf(theme);
  if (!palette || original.pattern === 'glass') return original;
  return { ...original, base: mix(original.base, palette.wallBlend, WALL_BLEND), trim: palette.wallTrim };
}
