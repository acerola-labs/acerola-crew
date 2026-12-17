// Tiny drawing helpers shared by the exterior prop painters (props-*.component.ts).

/** A pixel rectangle: x, y, width, height. */
export type PixelRect = readonly [number, number, number, number];

/** One color followed by every rectangle painted with it. */
export type ColorLayer = readonly [string, ...PixelRect[]];

/** Paints each layer in order: sets the fill color once, then fills all of its rectangles. */
export function paintLayers(ctx: CanvasRenderingContext2D, layers: readonly ColorLayer[]): void {
  for (const [color, ...rects] of layers) {
    ctx.fillStyle = color;
    for (const [x, y, w, h] of rects) ctx.fillRect(x, y, w, h);
  }
}
