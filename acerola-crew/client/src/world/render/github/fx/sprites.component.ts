// Sprites of the GitHub alarm, generated once: the beacon frames, the "!" bubble and the red halo.
type Rows = readonly string[];

/** Draws a palette-keyed pixel map; characters without a palette entry stay transparent. */
function pixelSprite(rows: Rows, palette: Readonly<Record<string, string>>): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = rows[0].length;
  canvas.height = rows.length;
  const ctx = canvas.getContext('2d')!;
  for (let y = 0; y < rows.length; y++) {
    for (let x = 0; x < rows[y].length; x++) {
      const color = palette[rows[y][x]];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return canvas;
}

// Beacon: red dome over a metal base. One turn in four frames: lamp facing front (glow in the middle), going right, back
// (dark dome) and coming back from the left.
const BEACON_ROWS: Rows[] = [
  ['..kkkkk..', '.kRbwbrk.', 'kRRbwbRrk', 'kRRbwbRrk', 'kRRRRRRrk', 'kmmmmmmmk', 'kMMMMMMMk', '.kkkkkkk.'],
  ['..kkkkk..', '.kRRRwbk.', 'kRRRRRwbk', 'kRRRRRwbk', 'kRRRRRRrk', 'kmmmmmmmk', 'kMMMMMMMk', '.kkkkkkk.'],
  ['..kkkkk..', '.kddddek.', 'kdddddddk', 'kdddddddk', 'kdddddeek', 'kmmmmmmmk', 'kMMMMMMMk', '.kkkkkkk.'],
  ['..kkkkk..', '.kbwRRrk.', 'kbwRRRRrk', 'kbwRRRRrk', 'kRRRRRRrk', 'kmmmmmmmk', 'kMMMMMMMk', '.kkkkkkk.'],
];
const BEACON_PALETTE = {
  k: '#3a1012',
  R: '#ff3b3b',
  r: '#c4161f',
  b: '#ff9a9a',
  w: '#fff4f4',
  d: '#9b161d',
  e: '#6d0d12',
  m: '#8d96a6',
  M: '#5c6372',
};

// "!" bubble (red, with a tail) over whoever saw the CI fail.
const BANG_ROWS: Rows = [
  '.kkkkkkk.',
  'krrrrrrrk',
  'krrrwrrrk',
  'krrrwrrrk',
  'krrrwrrrk',
  'krrrrrrrk',
  'krrrwrrrk',
  'krrrrrrrk',
  '.kkkkkkk.',
  '...krk...',
  '....k....',
];
const BANG_PALETTE = { k: '#4a0d10', r: '#e5383b', w: '#ffffff' };

let beacons: HTMLCanvasElement[] | null = null;
let bang: HTMLCanvasElement | null = null;
const glows = new Map<number, HTMLCanvasElement>();

/** The four beacon frames (built on first use). */
export function beaconFrames(): HTMLCanvasElement[] {
  return (beacons ??= BEACON_ROWS.map((rows) => pixelSprite(rows, BEACON_PALETTE)));
}

/** The "!" bubble sprite (built on first use). */
export function bangSprite(): HTMLCanvasElement {
  return (bang ??= pixelSprite(BANG_ROWS, BANG_PALETTE));
}

/**
 * Red halo (radial gradient drawn on top with opacity): tints both the light wall and the dark one red; with 'lighter',
 * red would vanish over white.
 */
export function redGlow(size: number): HTMLCanvasElement {
  const hit = glows.get(size);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,36,48,0.75)');
  gradient.addColorStop(0.45, 'rgba(255,36,48,0.3)');
  gradient.addColorStop(1, 'rgba(255,36,48,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  glows.set(size, canvas);
  return canvas;
}
