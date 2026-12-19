// Colors and small parameters of each seasonal theme (Christmas, Halloween).
import type { SeasonalTheme } from '../../api.module';
import type { SeasonalProp } from '../../../art/seasonal.util';

/** A theme that actually decorates (everything but "none"). */
export type ActiveTheme = Exclude<SeasonalTheme, 'none'>;

/** Everything one theme needs to color the building and its surroundings. */
export interface SeasonalPalette {
  /** Ground color outside the building (snow, murky autumn grass). */
  groundTint: string;
  /** Replacement color of the rugs. */
  rugColor: string;
  /** Stitched border and motif color of the rug decoration. */
  rugStitch: string;
  /** Color the wall base is blended toward, and the blend amount is shared (see WALL_BLEND). */
  wallBlend: string;
  /** Wall trim color. */
  wallTrim: string;
  /** Garland strand color along the wall top. */
  garland: string;
  /** Height of one garland strand column, px. */
  garlandHeight: number;
  /** Bulb color on the garland. */
  bulb: string;
  /** Shine color on the bulb. */
  bulbShine: string;
  /** Prop hung on the elevator frames. */
  elevatorProp: SeasonalProp;
  /** Center color of the soft light glow. */
  glowCenter: string;
  /** Color of the small light dots on the wall. */
  lightDot: string;
}

/** How much a theme's wall color is blended into the original wall base. */
export const WALL_BLEND = 0.18;

/** Palette of each decorating theme. */
export const SEASONAL_PALETTES: Readonly<Record<ActiveTheme, SeasonalPalette>> = {
  christmas: {
    groundTint: '#e4edf6',
    rugColor: '#a93649',
    rugStitch: '#ddb66e',
    wallBlend: '#ffe3b4',
    wallTrim: '#4e7756',
    garland: '#347653',
    garlandHeight: 3,
    bulb: '#f5d491',
    bulbShine: '#fff0be',
    elevatorProp: 'wreath',
    glowCenter: '#ffd58b',
    lightDot: '#ffe4a9',
  },
  halloween: {
    groundTint: '#56604a',
    rugColor: '#60416f',
    rugStitch: '#e5a457',
    wallBlend: '#bc97d1',
    wallTrim: '#725486',
    garland: '#584068',
    garlandHeight: 1,
    bulb: '#eea24d',
    bulbShine: '#ffd78a',
    elevatorProp: 'bat',
    glowCenter: '#d8a5ed',
    lightDot: '#ffd181',
  },
};

/** The palette of a theme, or undefined for "none". */
export function paletteOf(theme: SeasonalTheme): SeasonalPalette | undefined {
  return theme === 'none' ? undefined : SEASONAL_PALETTES[theme];
}
