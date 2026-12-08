// Cached text measuring and ellipsis fitting on a 2D canvas context.

/** Entries after which the width cache is dropped. */
const MAX_WIDTH_ENTRIES = 4000;
/** Entries after which the fitted-text cache is dropped. */
const MAX_FITTED_ENTRIES = 2000;

/** Measures and fits text with caches keyed by font and text. */
export class TextMeter {
  private readonly widths = new Map<string, number>();
  private readonly fitted = new Map<string, string>();

  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  /** Drops the measurements (e.g. after a font has loaded). */
  clear(): void {
    this.widths.clear();
    this.fitted.clear();
  }

  /** Width in px of the text in the given font. */
  measure(font: string, text: string): number {
    const key = `${font}|${text}`;
    let width = this.widths.get(key);
    if (width === undefined) {
      if (this.widths.size > MAX_WIDTH_ENTRIES) this.widths.clear();
      this.ctx.font = font;
      width = this.ctx.measureText(text).width;
      this.widths.set(key, width);
    }
    return width;
  }

  /** Cuts the text with an ellipsis to fit in `maxW` px. */
  fit(font: string, text: string, maxW: number): string {
    const key = `${font}|${maxW}|${text}`;
    const hit = this.fitted.get(key);
    if (hit !== undefined) return hit;
    if (this.fitted.size > MAX_FITTED_ENTRIES) this.fitted.clear();
    const out = this.measure(font, text) > maxW ? this.ellipsize(font, text, maxW) : text;
    this.fitted.set(key, out);
    return out;
  }

  /** Binary search for the longest prefix that fits with an ellipsis; empty if not even one character does. */
  private ellipsize(font: string, text: string, maxW: number): string {
    let low = 0;
    let high = text.length;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.measure(font, `${text.slice(0, mid).trimEnd()}…`) <= maxW) low = mid;
      else high = mid - 1;
    }
    return low > 0 ? `${text.slice(0, low).trimEnd()}…` : '';
  }
}
