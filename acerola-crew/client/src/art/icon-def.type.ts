import type { Palette } from './core/pixbuf/pixbuf.module';

/** Pixel art icon template: ASCII rows, the palette that colors each letter and optional outline softening. */
export interface IconDef {
  rows: readonly string[];
  pal: Palette;
  /**
   * Outline opacity (0-1). Default 1. Thin strands (cobweb) get a translucent outline so they
   * do not turn into thick dark strokes, staying legible on both the light floor and the chair.
   */
  outlineAlpha?: number;
  /**
   * Outline opacity in the "holes" (transparent areas enclosed by the drawing, like the cobweb
   * cells). Without it the halo fills every cell and the cobweb becomes a gray blur. Default = outlineAlpha.
   */
  holeOutlineAlpha?: number;
}
