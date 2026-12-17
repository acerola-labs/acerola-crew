// Tests of the 3/4-view faces, shadows and wood grain.
import { describe, expect, it } from 'vitest';
import { ramp } from '../core/color/color.module';
import { PixelBuf } from '../core/pixbuf/pixbuf.module';
import { contact, frontFace, topFace, woodGrain } from './faces.util';

const MAT = ramp('#d9b88e', 0.06);

function alphaAt(buf: PixelBuf, x: number, y: number): number {
  return buf.data[(y * buf.w + x) * 4 + 3];
}

function filledPixels(buf: PixelBuf): number {
  let count = 0;
  for (let i = 3; i < buf.data.length; i += 4) if (buf.data[i] > 0) count++;
  return count;
}

describe('topFace and frontFace', () => {
  it('fill exactly their rectangle', () => {
    const buf = new PixelBuf(10, 10);
    topFace(buf, { x: 2, y: 2, w: 4, h: 3 }, MAT);
    expect(filledPixels(buf)).toBe(12);
    const front = new PixelBuf(10, 10);
    frontFace(front, { x: 1, y: 1, w: 5, h: 2 }, MAT);
    expect(filledPixels(front)).toBe(10);
  });
});

describe('contact', () => {
  it('skips the four corners and stays under existing pixels', () => {
    const buf = new PixelBuf(8, 6);
    contact(buf, { x: 1, y: 1, w: 5, h: 4 });
    expect(alphaAt(buf, 1, 1)).toBe(0);
    expect(alphaAt(buf, 5, 4)).toBe(0);
    expect(alphaAt(buf, 3, 2)).toBeGreaterThan(0);
    expect(filledPixels(buf)).toBe(5 * 4 - 4);
  });
});

describe('woodGrain', () => {
  const area = { x: 1, y: 1, w: 20, h: 10 };

  it('is deterministic for a seed and differs between seeds', () => {
    const first = new PixelBuf(24, 14);
    const again = new PixelBuf(24, 14);
    const other = new PixelBuf(24, 14);
    woodGrain(first, area, { mat: MAT, seed: 5 });
    woodGrain(again, area, { mat: MAT, seed: 5 });
    woodGrain(other, area, { mat: MAT, seed: 6 });
    expect(Array.from(first.data)).toEqual(Array.from(again.data));
    expect(Array.from(first.data)).not.toEqual(Array.from(other.data));
  });

  it('draws only inside the rectangle, in both directions', () => {
    for (const vertical of [false, true]) {
      const buf = new PixelBuf(24, 14);
      woodGrain(buf, area, { mat: MAT, seed: 2, vertical });
      expect(filledPixels(buf)).toBeGreaterThan(0);
      for (let y = 0; y < 14; y++) {
        for (let x = 0; x < 24; x++) {
          const inside = x >= area.x && x < area.x + area.w && y >= area.y && y < area.y + area.h;
          if (!inside) expect(alphaAt(buf, x, y)).toBe(0);
        }
      }
    }
  });
});
