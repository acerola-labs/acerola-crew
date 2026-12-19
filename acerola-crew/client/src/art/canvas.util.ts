import type { Sprite } from './api.type';
import { PixelBuf } from './core/pixbuf/pixbuf.module';
import type { BufSprite } from './core/sprite.util';

/** Copies a pixel buffer into a new canvas (at least 1x1, so empty buffers still produce a valid canvas). */
export function toCanvas(buf: PixelBuf): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, buf.w);
  canvas.height = Math.max(1, buf.h);
  const ctx = canvas.getContext('2d');
  if (ctx && buf.w > 0 && buf.h > 0) ctx.putImageData(new ImageData(buf.data, buf.w, buf.h), 0, 0);
  return canvas;
}

/** Turns a pixel-buffer sprite into a canvas sprite that keeps the same anchor and dynamic regions. */
export function toSprite(sprite: BufSprite): Sprite {
  return { canvas: toCanvas(sprite.buf), ax: sprite.ax, ay: sprite.ay, rects: sprite.rects };
}

/** Enlarges a pixel buffer by an integer factor with nearest-neighbor sampling. */
export function scalePixels(source: PixelBuf, scale: number): PixelBuf {
  const out = new PixelBuf(source.w * scale, source.h * scale);
  for (let y = 0; y < out.h; y++) {
    for (let x = 0; x < out.w; x++) {
      const sourceIndex = (Math.floor(y / scale) * source.w + Math.floor(x / scale)) * 4;
      const targetIndex = (y * out.w + x) * 4;
      out.data[targetIndex] = source.data[sourceIndex];
      out.data[targetIndex + 1] = source.data[sourceIndex + 1];
      out.data[targetIndex + 2] = source.data[sourceIndex + 2];
      out.data[targetIndex + 3] = source.data[sourceIndex + 3];
    }
  }
  return out;
}
