// Tiny lowercase bitmap font (3x5) for crisp labels on the preview page. Pure.
// Accents and tilde sit 2 rows ABOVE the glyph (y-3..y-2, with 1 row of slack) and the cedilla 2 rows
// below (y+5..y+6): reserve that space when positioning labels with accents.
const GLYPHS: Readonly<Record<string, string>> = {
  a: '010101111101101',
  b: '110101110101110',
  c: '011100100100011',
  d: '110101101101110',
  e: '111100110100111',
  f: '111100110100100',
  g: '011100101101011',
  h: '101101111101101',
  i: '111010010010111',
  j: '001001001101010',
  k: '101101110101101',
  l: '100100100100111',
  m: '101111111101101',
  n: '110101101101101',
  o: '010101101101010',
  p: '110101110100100',
  q: '010101101110011',
  r: '110101110101101',
  s: '011100010001110',
  t: '111010010010010',
  u: '101101101101111',
  v: '101101101101010',
  w: '101101111111101',
  x: '101101010101101',
  y: '101101010010010',
  z: '111001010100111',
  '0': '111101101101111',
  '1': '010110010010111',
  '2': '110001010100111',
  '3': '110001010001110',
  '4': '101101111001001',
  '5': '111100110001110',
  '6': '011100111101111',
  '7': '111001010010010',
  '8': '111101111101111',
  '9': '111101111001110',
  _: '000000000000111',
  '-': '000000111000000',
  '#': '101111101111101',
  '.': '000000000000010',
  '(': '010100100100010',
  ')': '010001001001010',
  '/': '001001010100100',
  ' ': '000000000000000',
  ':': '000010000010000',
  ',': '000000000010100',
  '×': '000101010101000',
  '—': '000000111000000',
  '>': '100010001010100',
  '<': '001010100010001',
  '+': '000010111010000',
};

/** Diacritic marks: 3-column rows and the vertical offset of the first row. */
const MARKS = {
  acute: { dy: -3, rows: ['001', '010'] },
  grave: { dy: -3, rows: ['100', '010'] },
  circ: { dy: -3, rows: ['010', '101'] },
  tilde: { dy: -3, rows: ['011', '110'] },
  cedilla: { dy: 5, rows: ['010', '110'] },
} as const;

type Mark = keyof typeof MARKS;

const DIACRITIC: Readonly<Record<string, readonly [string, Mark]>> = {
  á: ['a', 'acute'],
  à: ['a', 'grave'],
  â: ['a', 'circ'],
  ã: ['a', 'tilde'],
  é: ['e', 'acute'],
  ê: ['e', 'circ'],
  í: ['i', 'acute'],
  ó: ['o', 'acute'],
  ô: ['o', 'circ'],
  õ: ['o', 'tilde'],
  ú: ['u', 'acute'],
  ç: ['c', 'cedilla'],
};

const GLYPH_COLUMNS = 3;
const GLYPH_CELLS = 15;
/** Horizontal advance per letter: 3 px of glyph + 1 px of spacing. */
const LETTER_ADVANCE = 4;

/** Width in px of `text` drawn by pixelText (3 px per letter + 1 px of spacing). */
export function pixelTextWidth(text: string): number {
  return Math.max(0, [...text].length * LETTER_ADVANCE - 1);
}

/** Fills the lit cells of a 3-column bitmap (row-major string of 0/1) with its top-left corner at (x, y). */
function fillBitmap(ctx: CanvasRenderingContext2D, bitmap: string, x: number, y: number): void {
  for (let i = 0; i < GLYPH_CELLS; i++) {
    if (bitmap[i] === '1') ctx.fillRect(x + (i % GLYPH_COLUMNS), y + Math.floor(i / GLYPH_COLUMNS), 1, 1);
  }
}

/** Draws the accent or cedilla of a letter whose glyph has its top-left corner at (x, y). */
function drawMark(ctx: CanvasRenderingContext2D, mark: Mark, x: number, y: number): void {
  const { dy, rows } = MARKS[mark];
  rows.forEach((row, rowIndex) => {
    for (let column = 0; column < GLYPH_COLUMNS; column++) {
      if (row[column] === '1') ctx.fillRect(x + column, y + dy + rowIndex, 1, 1);
    }
  });
}

/** Draws lowercase text (3x5 per letter, 1px spacing, with accents and cedilla) via fillRect and returns its width. */
// quality-allow: positional signature kept for the existing preview-page callers
export function pixelText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string): number {
  ctx.fillStyle = color;
  let cursorX = x;
  for (const raw of text.toLowerCase()) {
    const diacritic = DIACRITIC[raw];
    const letter = diacritic ? diacritic[0] : raw;
    fillBitmap(ctx, GLYPHS[letter] ?? GLYPHS[' '], cursorX, y);
    if (diacritic) drawMark(ctx, diacritic[1], cursorX, y);
    cursorX += LETTER_ADVANCE;
  }
  return cursorX - x;
}
