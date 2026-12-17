// Alpha compositing on raw RGBA byte arrays (the two Porter-Duff cases the pixel buffer needs).
import type { RGBA } from '../color/space.util';

const MAX_BYTE = 255;
const CHANNELS = 4;

/** Index of the first channel (red) of the pixel at (x, y) in a width-w RGBA byte array. */
export function pixelIndex(x: number, y: number, width: number): number {
  return (y * width + x) * CHANNELS;
}

/**
 * Composes a source pixel OVER the pixel at `index` (source-over). The source pixel is read from `source` at `sourceIndex`, so a
 * color tuple (index 0) and another buffer's bytes can both be blended without copying.
 */
export function blendOver(target: Uint8ClampedArray, index: number, source: ArrayLike<number>, sourceIndex = 0): void {
  const red = source[sourceIndex];
  const green = source[sourceIndex + 1];
  const blue = source[sourceIndex + 2];
  const alpha = source[sourceIndex + 3];
  if (alpha >= MAX_BYTE) {
    target[index] = red;
    target[index + 1] = green;
    target[index + 2] = blue;
    target[index + 3] = MAX_BYTE;
    return;
  }
  if (alpha <= 0) return;
  const sourceAlpha = alpha / MAX_BYTE;
  const targetAlpha = target[index + 3] / MAX_BYTE;
  const outAlpha = sourceAlpha + targetAlpha * (1 - sourceAlpha);
  target[index] = (red * sourceAlpha + target[index] * targetAlpha * (1 - sourceAlpha)) / outAlpha;
  target[index + 1] = (green * sourceAlpha + target[index + 1] * targetAlpha * (1 - sourceAlpha)) / outAlpha;
  target[index + 2] = (blue * sourceAlpha + target[index + 2] * targetAlpha * (1 - sourceAlpha)) / outAlpha;
  target[index + 3] = outAlpha * MAX_BYTE;
}

/** Composes a color UNDER the pixel at `index` (destination-over): it only shows where the pixel is not fully opaque. */
export function blendUnder(target: Uint8ClampedArray, index: number, color: RGBA): void {
  const [red, green, blue, alpha] = color;
  const targetAlpha = target[index + 3] / MAX_BYTE;
  if (targetAlpha >= 1) return;
  const sourceAlpha = (alpha / MAX_BYTE) * (1 - targetAlpha);
  const outAlpha = targetAlpha + sourceAlpha;
  if (outAlpha <= 0) return;
  target[index] = (target[index] * targetAlpha + red * sourceAlpha) / outAlpha;
  target[index + 1] = (target[index + 1] * targetAlpha + green * sourceAlpha) / outAlpha;
  target[index + 2] = (target[index + 2] * targetAlpha + blue * sourceAlpha) / outAlpha;
  target[index + 3] = outAlpha * MAX_BYTE;
}
