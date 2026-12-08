import { TILE } from '../../../art/api.type';
import { VIGNETTE_ALPHA, VIGNETTE_EDGE, VIGNETTE_TONE } from './vignette.module';

/** The lawn beyond the drawn area: a repeating pattern, and the colour to clear the screen with until it is ready. */
export interface GrassBackdrop {
  pattern: CanvasPattern | null;
  clearColor: string;
}

/** The backdrop used when the base canvas cannot be sampled. */
const PLAIN_BACKDROP: GrassBackdrop = { pattern: null, clearColor: '#6f9a5a' };
/** Opacity of the average colour laid over the sample: it softens the big blotches that would show as stripes when repeated. */
const AVERAGE_OVERLAY_ALPHA = 0.6;
/** The sample is a square of this many tiles. */
const SAMPLE_TILES = 4;
/** The four mirror images of the 2x2 sample (flip across x, flip across y), so the repeat has no seams. */
const MIRRORS = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
] as const;

/** Sum of the red, green and blue channels over every pixel, and the pixel count. */
function channelSums(ctx: CanvasRenderingContext2D, size: number): { red: number; green: number; blue: number; count: number } {
  const data = ctx.getImageData(0, 0, size, size).data;
  let red = 0;
  let green = 0;
  let blue = 0;
  for (let i = 0; i < data.length; i += 4) {
    red += data[i];
    green += data[i + 1];
    blue += data[i + 2];
  }
  return { red, green, blue, count: data.length / 4 };
}

/** A square twice the sample size holding the top-left sample of `source` and its three mirror images. */
function mirroredTile(source: HTMLCanvasElement, sample: number): { tile: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const tile = document.createElement('canvas');
  tile.width = 2 * sample;
  tile.height = 2 * sample;
  const ctx = tile.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  for (const [mirrorX, mirrorY] of MIRRORS) {
    ctx.setTransform(mirrorX ? -1 : 1, 0, 0, mirrorY ? -1 : 1, mirrorX ? 2 * sample : 0, mirrorY ? 2 * sample : 0);
    ctx.drawImage(source, 0, 0, sample, sample, 0, 0, sample, sample);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return { tile, ctx };
}

/**
 * The lawn outside the drawn area: a mirrored 2x2 sample of the base canvas (no seams), smoothed towards its average colour and
 * already in the tone of the vignette edge. `target` creates the pattern.
 */
export function buildGrass(source: HTMLCanvasElement, target: CanvasRenderingContext2D): GrassBackdrop {
  const sample = SAMPLE_TILES * TILE;
  try {
    const { tile, ctx } = mirroredTile(source, sample);
    const sums = channelSums(ctx, 2 * sample);
    const average = `rgb(${Math.round(sums.red / sums.count)},${Math.round(sums.green / sums.count)},${Math.round(sums.blue / sums.count)})`;
    ctx.globalAlpha = AVERAGE_OVERLAY_ALPHA;
    ctx.fillStyle = average;
    ctx.fillRect(0, 0, 2 * sample, 2 * sample);
    ctx.globalAlpha = 1;
    ctx.fillStyle = VIGNETTE_EDGE;
    ctx.fillRect(0, 0, 2 * sample, 2 * sample);
    const pattern = target.createPattern(tile, 'repeat');
    // the clear colour (before the pattern loads): the average already in the tone of the vignette
    const keep = VIGNETTE_ALPHA;
    const tone = (mean: number, edge: number) => Math.round(mean * (1 - keep) + edge * keep);
    const clearColor = `rgb(${tone(sums.red / sums.count, VIGNETTE_TONE.r)},${tone(sums.green / sums.count, VIGNETTE_TONE.g)},${tone(sums.blue / sums.count, VIGNETTE_TONE.b)})`;
    return { pattern, clearColor };
  } catch {
    return PLAIN_BACKDROP;
  }
}
