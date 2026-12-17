// Furniture materials (colour ramps) and shared colours.
import { ramp } from '../core/color/color.module';

/** Colour ramps of the materials furniture is made of (wood, metal, plastic, plants, fabric). */
export const MATERIALS = {
  oak: ramp('#d9b88e', 0.06),
  oakDark: ramp('#b88c5e', 0.06),
  white: ramp('#e9e8e4', 0.045),
  walnut: ramp('#7a5a45', 0.065),
  steel: ramp('#b9c0ca', 0.06),
  steelDark: ramp('#6d7583', 0.07),
  graphite: ramp('#474d5c', 0.065),
  plastic: ramp('#e4e6ea', 0.045),
  stone: ramp('#e8e6e1', 0.04),
  terracotta: ramp('#c9714a', 0.07),
  ceramic: ramp('#eeebe4', 0.05),
  leaf: ramp('#4c9a55', 0.08),
  leafDark: ramp('#2f7044', 0.07),
  cardboard: ramp('#c99a5e', 0.06),
  blueFabric: ramp('#4f78b8', 0.07),
  orange: ramp('#ec8a3c', 0.07),
} as const;

/** Saturated accent colours (folders, books, small objects). */
export const ACCENTS = ['#3f7fd8', '#ec8a3c', '#4cae6a', '#e05a5a', '#f2c14e', '#8d66cf', '#36b0b0', '#e47aa8'] as const;

/** Default screen background in the sprite (same as the 'off' mode: matte navy, never near black). */
export const SCREEN_BG = '#22324f';

/** Glow colour of a lit screen. */
export const SCREEN_GLOW = '#4aa3f0';
