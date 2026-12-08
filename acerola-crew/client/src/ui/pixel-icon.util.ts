// Pixel maps to SVG: draws a map of characters as crisp, merged rectangles (the engine behind every UI icon).

/** Screen pixels per map pixel. */
const PIXEL_SIZE = 2;
/** Default palette: every '#' is painted with the current text color. */
const DEFAULT_PALETTE: Readonly<Record<string, string>> = { '#': 'currentColor' };
/** Default class of the generated SVG. */
const DEFAULT_ICON_CLASS = 'ui-px-icon';

/** Path commands of one row: consecutive pixels of `mark` become a single rectangle. */
function rowRectangles(row: string, mark: string, y: number): string {
  let commands = '';
  let x = 0;
  while (x < row.length) {
    if (row[x] !== mark) {
      x++;
      continue;
    }
    let run = 1;
    while (row[x + run] === mark) run++;
    commands += `M${x} ${y}h${run}v1h-${run}z`;
    x += run;
  }
  return commands;
}

/** One `<path>` per palette entry, covering every pixel of that character (none when it does not appear). */
function pixelPaths(rows: readonly string[], palette: Readonly<Record<string, string>>): string {
  let paths = '';
  for (const [mark, color] of Object.entries(palette)) {
    const commands = rows.map((row, y) => rowRectangles(row, mark, y)).join('');
    if (commands) paths += `<path fill="${color}" d="${commands}"/>`;
  }
  return paths;
}

/** SVG markup of a pixel map: each palette character is a color, the rest is transparent; `cls` is the SVG class. */
export function pixelIcon(
  rows: readonly string[],
  palette: Readonly<Record<string, string>> = DEFAULT_PALETTE,
  cls = DEFAULT_ICON_CLASS,
): string {
  const height = rows.length;
  const width = Math.max(...rows.map((row) => row.length));
  return `<svg class="${cls}" width="${width * PIXEL_SIZE}" height="${height * PIXEL_SIZE}" viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges" aria-hidden="true" focusable="false">${pixelPaths(rows, palette)}</svg>`;
}
