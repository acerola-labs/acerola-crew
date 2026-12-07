import { describe, expect, it } from 'vitest';
import { pixelText, pixelTextWidth } from './pixelfont.component';

/** A context that only records the rectangles it was asked to fill. */
function recordingContext(): { ctx: CanvasRenderingContext2D; rects: string[] } {
  const rects: string[] = [];
  const ctx = { fillStyle: '', fillRect: (x: number, y: number, w: number, h: number) => rects.push(`${x},${y},${w},${h}`) };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, rects };
}

describe('pixelTextWidth', () => {
  it('is 4 px per letter minus the trailing space, and 0 for empty text', () => {
    expect(pixelTextWidth('')).toBe(0);
    expect(pixelTextWidth('a')).toBe(3);
    expect(pixelTextWidth('abc')).toBe(11);
  });
});

describe('pixelText', () => {
  it('draws the glyph cells and returns the advance used', () => {
    const { ctx, rects } = recordingContext();
    expect(pixelText(ctx, 'i', 10, 20, '#fff')).toBe(4);
    expect(rects).toEqual([
      '10,20,1,1',
      '11,20,1,1',
      '12,20,1,1',
      '11,21,1,1',
      '11,22,1,1',
      '11,23,1,1',
      '10,24,1,1',
      '11,24,1,1',
      '12,24,1,1',
    ]);
  });

  it('places an accent two rows above the glyph and the cedilla below it', () => {
    const accented = recordingContext();
    pixelText(accented.ctx, 'á', 0, 10, '#fff');
    const plain = recordingContext();
    pixelText(plain.ctx, 'a', 0, 10, '#fff');
    const accentRects = accented.rects.filter((rect) => !plain.rects.includes(rect));
    expect(accentRects.length).toBeGreaterThan(0);
    expect(accentRects.every((rect) => Number(rect.split(',')[1]) < 10)).toBe(true);
    const cedilla = recordingContext();
    pixelText(cedilla.ctx, 'ç', 0, 10, '#fff');
    expect(cedilla.rects.some((rect) => Number(rect.split(',')[1]) >= 15)).toBe(true);
  });
});
