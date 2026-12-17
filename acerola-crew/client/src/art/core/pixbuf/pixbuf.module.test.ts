// Tests of the pixel buffer: origin, compositing, lines, stamps, outline and bounds.
import { describe, expect, it } from 'vitest';
import { PixelBuf } from './pixbuf.module';

const pixel = (buf: PixelBuf, x: number, y: number) => [...buf.data.slice((y * buf.w + x) * 4, (y * buf.w + x) * 4 + 4)];

describe('PixelBuf painting', () => {
  it('set paints an opaque pixel, floors fractional coordinates and ignores out of range and undefined colors', () => {
    const buf = new PixelBuf(4, 4);
    buf.set(1.9, 2.2, '#ff0000');
    buf.set(-1, 0, '#ffffff');
    buf.set(9, 9, '#ffffff');
    buf.set(0, 0, undefined);
    expect(pixel(buf, 1, 2)).toEqual([255, 0, 0, 255]);
    expect(buf.countOpaque()).toBe(1);
  });

  it('the origin shifts painting operations but not the absolute ones', () => {
    const buf = new PixelBuf(8, 8);
    buf.ox = 3;
    buf.oy = 2;
    buf.set(0, 0, '#00ff00');
    buf.put(1, 0, [1, 2, 3, 255]);
    expect(pixel(buf, 3, 2)).toEqual([0, 255, 0, 255]);
    expect(pixel(buf, 4, 2)).toEqual([1, 2, 3, 255]);
    expect(buf.alpha(0, 0)).toBe(255);
    expect(buf.inside(0, 0)).toBe(true);
  });

  it('a translucent color composes over what is there, and under() only fills what is transparent', () => {
    const buf = new PixelBuf(2, 1);
    buf.set(0, 0, '#000000');
    buf.set(0, 0, 'rgba(255,255,255,0.5)');
    expect(pixel(buf, 0, 0)[0]).toBeGreaterThan(100);
    expect(pixel(buf, 0, 0)[3]).toBe(255);
    buf.under(0, 0, '#ff0000');
    expect(pixel(buf, 0, 0)[0]).toBeLessThan(255);
    buf.under(1, 0, '#ff0000');
    expect(pixel(buf, 1, 0)).toEqual([255, 0, 0, 255]);
  });

  it('clear and clearRect make pixels transparent again', () => {
    const buf = new PixelBuf(4, 4);
    buf.rect(0, 0, 4, 4, '#123456');
    buf.clear(0, 0);
    buf.clearRect(2, 2, 2, 2);
    expect(buf.countOpaque()).toBe(16 - 1 - 4);
  });
});

describe('PixelBuf shapes', () => {
  it('hline and vline are inclusive and accept their ends in any order', () => {
    const buf = new PixelBuf(5, 5);
    buf.hline(3, 1, 0, '#fff');
    buf.vline(4, 4, 2, '#fff');
    expect(buf.countOpaque()).toBe(3 + 3);
  });

  it('line draws both end points and a thick brush covers a square', () => {
    const buf = new PixelBuf(10, 10);
    buf.line(0, 0, 5, 5, '#fff');
    expect(buf.alpha(0, 0)).toBe(255);
    expect(buf.alpha(5, 5)).toBe(255);
    expect(buf.countOpaque()).toBe(6);
    const thick = new PixelBuf(10, 10);
    thick.line(1, 1, 1, 1, '#fff', 3);
    expect(thick.countOpaque()).toBe(9);
  });

  it('ellipse fills symmetrically and a missing color draws nothing', () => {
    const buf = new PixelBuf(12, 12);
    buf.ellipse(6, 6, 3, 3, '#fff');
    expect(buf.countOpaque()).toBeGreaterThan(20);
    expect(buf.alpha(6, 6)).toBe(255);
    expect(buf.alpha(0, 0)).toBe(0);
    const empty = new PixelBuf(12, 12);
    empty.ellipse(6, 6, 3, 3, undefined);
    expect(empty.countOpaque()).toBe(0);
  });

  it('shadow is denser in the middle than on the rim', () => {
    const buf = new PixelBuf(20, 10);
    buf.shadow(10, 5, 8, 3);
    expect(buf.alpha(10, 5)).toBeGreaterThan(buf.alpha(3, 5));
    expect(buf.alpha(3, 5)).toBeGreaterThan(0);
  });
});

describe('PixelBuf stamp, draw, crop, flip', () => {
  const palette = { a: '#ff0000', b: '#00ff00' };

  it('stamp skips dots, spaces and unknown characters, and flip mirrors inside the template width', () => {
    const buf = new PixelBuf(4, 1);
    buf.stamp(['a.zb'], 0, 0, palette);
    expect(pixel(buf, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(buf.alpha(1, 0)).toBe(0);
    expect(buf.alpha(2, 0)).toBe(0);
    const flipped = new PixelBuf(4, 1);
    flipped.stamp(['a..b'], 0, 0, palette, true);
    expect(pixel(flipped, 0, 0)).toEqual([0, 255, 0, 255]);
    expect(pixel(flipped, 3, 0)).toEqual([255, 0, 0, 255]);
  });

  it('draw copies another buffer, flipped() mirrors it and crop cuts a region', () => {
    const source = new PixelBuf(3, 1);
    source.set(0, 0, '#ff0000');
    const target = new PixelBuf(5, 2);
    target.draw(source, 1, 1);
    expect(pixel(target, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(pixel(source.flipped(), 2, 0)).toEqual([255, 0, 0, 255]);
    const cut = target.crop(1, 1, 2, 1);
    expect(cut.w).toBe(2);
    expect(pixel(cut, 0, 0)).toEqual([255, 0, 0, 255]);
  });
});

describe('PixelBuf outline and bounds', () => {
  it('outline adds a 4-neighborhood border around opaque pixels, never pure black', () => {
    const buf = new PixelBuf(5, 5);
    buf.set(2, 2, '#c99668');
    buf.outline();
    expect(buf.countOpaque()).toBe(5);
    expect(pixel(buf, 2, 1).slice(0, 3)).not.toEqual([0, 0, 0]);
    expect(buf.alpha(1, 1)).toBe(0);
  });

  it('outline limited to a region leaves the rest untouched', () => {
    const buf = new PixelBuf(5, 5);
    buf.set(2, 2, '#c99668');
    buf.outline({ x: 0, y: 0, w: 5, h: 2 });
    expect(buf.countOpaque()).toBe(2);
  });

  it('bounds is the box of the visible pixels and null when empty', () => {
    const buf = new PixelBuf(8, 8);
    expect(buf.bounds()).toBeNull();
    buf.set(2, 3, '#fff');
    buf.set(5, 6, '#fff');
    expect(buf.bounds()).toEqual({ x: 2, y: 3, w: 4, h: 4 });
  });
});
