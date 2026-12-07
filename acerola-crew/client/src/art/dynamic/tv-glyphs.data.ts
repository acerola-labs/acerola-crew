// The 3x5 pixel letters used by the TV vignettes ("GOL", "KO"): '#' is a lit pixel, '.' an empty one.

/** 3x5 letters for the TV vignettes; each row becomes only a few fills (contiguous runs). */
export const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  G: ['###', '#..', '#.#', '#.#', '###'],
  O: ['###', '#.#', '#.#', '#.#', '###'],
  L: ['#..', '#..', '#..', '#..', '###'],
  K: ['#.#', '##.', '#..', '##.', '#.#'],
};
