// The colors of one character, derived from its look. Every body part gets a "ramp" (base, light, highlight, dark, darkest) so
// shading is consistent, and the face gets its few single colors (eyes, blush, mouth, stubble).
import type { Appearance } from '../../api.type';
import { luminance, mix, ramp, shade, type Ramp } from '../../core/color/color.module';
import type { Palette } from '../../core/pixbuf/pixbuf.module';

/** Skin tones darker than this get light eye highlights instead of dark ones (the eye has to stand out against the skin). */
const DARK_SKIN_LUMINANCE = 0.38;

/** Palettes cached so far; dropped wholesale when it grows past this many (looks are few, sprites are drawn often). */
const CACHE_LIMIT = 4096;

/** Every color of one character, as ramps per body part plus the face's single colors. */
export interface CharacterPalette {
  skin: Ramp;
  hair: Ramp;
  top: Ramp;
  /** The accent of the top (tie, hoodie strings, collar). */
  accent: Ramp;
  bottom: Ramp;
  shoes: Ramp;
  /** The color of the accessory (glasses frames, hat, headphones, bow). */
  accessory: Ramp;
  eyeTop: string;
  eyeBottom: string;
  blush: string;
  mouth: string;
  mouthOpen: string;
  /** A shaved head: hair color blended into the skin. */
  shaved: string;
  stubble: string;
}

const cache = new Map<Appearance, CharacterPalette>();

/** The palette of a look. Looks are plain objects reused for every frame, so the palette is cached by identity. */
export function paletteFor(look: Appearance): CharacterPalette {
  const cached = cache.get(look);
  if (cached) return cached;
  const darkSkin = luminance(look.skin) < DARK_SKIN_LUMINANCE;
  const palette: CharacterPalette = {
    skin: ramp(look.skin, 0.07),
    hair: ramp(look.hair, 0.09),
    top: ramp(look.top, 0.08),
    accent: ramp(look.topAccent, 0.08),
    bottom: ramp(look.bottom, 0.07),
    shoes: ramp(look.shoes, 0.08),
    accessory: ramp(look.accessoryColor, 0.1),
    eyeTop: darkSkin ? '#ece8f2' : '#1d1826',
    eyeBottom: darkSkin ? mix(look.eyes, '#0c0910', 0.55) : mix(look.eyes, '#1d1826', 0.25),
    blush: mix(look.skin, '#ff7a7a', 0.32),
    mouth: shade(look.skin, -0.2),
    mouthOpen: '#7a2e35',
    shaved: mix(look.skin, look.hair, 0.42),
    stubble: mix(look.skin, look.hair, 0.3),
  };
  if (cache.size > CACHE_LIMIT) cache.clear();
  cache.set(look, palette);
  return palette;
}

/**
 * The letters of the hair templates (see hair.ts) mapped to colors: o = base, h = light, H = highlight, d = shadow,
 * D = deep shadow, z = shaved, k = bare scalp shine. A buzz cut blends everything toward the skin.
 */
export function hairPaletteFor(palette: CharacterPalette, buzzCut: boolean): Palette {
  const { hair, skin } = palette;
  if (buzzCut) {
    return {
      o: mix(hair.base, skin.base, 0.3),
      h: mix(hair.lt, skin.base, 0.3),
      H: mix(hair.hi, skin.base, 0.35),
      d: mix(hair.dk, skin.base, 0.2),
      D: hair.dd,
      z: palette.shaved,
      k: skin.hi,
    };
  }
  return { o: hair.base, h: hair.lt, H: hair.hi, d: hair.dk, D: hair.dd, z: palette.shaved, k: skin.hi };
}
