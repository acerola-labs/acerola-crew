/// <reference types="node" />
// Regression net for the drawing base (PixelBuf, the color helpers and the sprite sheets). A fixed script of drawing calls and
// color conversions is run and fingerprinted (FNV-1a); the result is compared with core.golden.json. When the behavior is changed
// ON PURPOSE:
//
//   UPDATE_GOLDEN=1 npx vitest run client/src/art/core/core.golden.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { luminance, mix, outlineFor, parseColor, ramp, rgbToHsl, shade, toHex, tone, withAlpha } from './color/color.module';
import { PixelBuf } from './pixbuf/pixbuf.module';
import { floorSheet, rectAt, trim, wallSheet } from './sprite.util';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'core.golden.json');
const HASH_WIDTH = 8;

type Rgb = [number, number, number];

function hashBytes(bytes: Iterable<number>): string {
  let h = 0x811c9dc5;
  for (const byte of bytes) {
    h ^= byte & 0xff;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(HASH_WIDTH, '0');
}

function hashText(text: string): string {
  return hashBytes([...text].map((ch) => ch.charCodeAt(0)));
}

const COLORS = [
  '#000',
  '#fff',
  '#f0a',
  '#f0a8',
  '#123456',
  '#abcdef12',
  '#c99668',
  '#6cab57',
  '#272b3b',
  'transparent',
  'rgb(10, 20, 30)',
  'rgba(255,0,0,0.5)',
  'rgba(12,34,56,0.38)',
  'rgb(50% 20% 10%)',
  'hsl(200, 50%, 40%)',
  'hsla(10, 80%, 60%, 0.4)',
  'hsl(-40 100% 50% / 25%)',
  'nonsense',
  '#12',
  '#ggg',
  'rgb(a,b,c)',
  ' #FfAa00 ',
];

function colorScript(): string {
  const out: string[] = [];
  for (const c of COLORS) {
    const rgb = parseColor(c).slice(0, 3) as Rgb;
    out.push(parseColor(c).join(','), toHex(...rgb), withAlpha(c, 0.37), String(luminance(c)), rgbToHsl(...rgb).join(','));
    for (const k of [-0.5, -0.2, -0.045, 0, 0.02, 0.1, 0.6]) out.push(shade(c, k));
    for (const t of [-1, 0, 0.15, 0.5, 0.7, 1, 2]) out.push(mix(c, '#4a6fb0', t), mix('rgba(1,2,3,0.5)', c, t));
    out.push(JSON.stringify(ramp(c)), JSON.stringify(ramp(c, 0.045)));
    out.push(tone(c, { s: 0.1 }), tone(c, { l: -0.2, h: 40 }), tone(c, {}));
  }
  for (const [r, g, b] of [
    [0, 0, 0],
    [255, 255, 255],
    [201, 150, 104],
    [10, 200, 90],
    [130, 131, 132],
  ])
    out.push(outlineFor(r, g, b));
  return out.join('|');
}

/** Exercises every PixelBuf operation, in order, on one buffer and returns it. */
function pixbufScript(): PixelBuf {
  const buf = new PixelBuf(48, 40);
  buf.rect(2, 2, 20, 12, '#c99668');
  buf.rect(5.5, 4.5, 6, 3, 'rgba(10,200,90,0.5)');
  buf.set(30.7, 5.2, '#ff0000');
  buf.set(30, 5, 'rgba(0,0,255,0.5)');
  buf.set(-1, 3, '#fff');
  buf.put(3, 3, [1, 2, 3, 255]);
  buf.put(-5, 3, [1, 2, 3, 255]);
  buf.hline(30, 20, 8, '#123456');
  buf.vline(40, 3, 15, 'rgba(255,255,0,0.4)');
  buf.line(2, 20, 30, 38, '#aa3355');
  buf.line(30, 20, 5, 38.4, '#33aa55', 3);
  buf.line(10, 10, 10, 10, '#fff');
  buf.ellipse(36.5, 12, 6.5, 4, '#2255aa');
  buf.ellipse(10, 30, 3, 3, undefined);
  buf.shadow(24, 36, 10, 3);
  buf.shadow(10, 36, 5, 2, '#334455', 0.5);
  buf.under(2, 2, '#ffffff');
  buf.under(45, 38, 'rgba(255,0,0,0.5)');
  buf.stamp(['..ab..', '.abba.', 'ab..ba'], 34, 24, { a: '#ff8800', b: 'rgba(0,255,255,0.6)' });
  buf.stamp(['aab.', 'a..b'], 40, 30, { a: '#ff8800', b: '#00ff00' }, true);
  buf.ox = 3;
  buf.oy = 2;
  buf.rect(0, 0, 4, 4, '#101010');
  buf.clear(1, 1);
  buf.clearRect(2, 2, 2, 1);
  buf.ox = 0;
  buf.oy = 0;
  const other = new PixelBuf(10, 8);
  other.rect(1, 1, 8, 6, 'rgba(200,100,50,0.7)');
  other.set(0, 0, '#ffffff');
  buf.draw(other, 20, 28);
  buf.draw(other, -3, -2, true);
  buf.draw(other.flipped(), 38, 33);
  buf.draw(buf.crop(2, 2, 12, 8), 28, 30, true);
  buf.outline();
  buf.outline({ x: 0, y: 0, w: 30, h: 20 });
  return buf;
}

function pixbufDerived(buf: PixelBuf): string {
  return JSON.stringify([
    buf.bounds(),
    buf.countOpaque(),
    buf.alpha(5, 5),
    buf.alpha(-1, 0),
    buf.inside(47, 39),
    buf.inside(48, 39),
    new PixelBuf(3, 3).bounds(),
  ]);
}

function spriteScript(): string {
  const floor = floorSheet(2, 1, 20);
  const wall = wallSheet(3);
  floor.buf.rect(0, 0, 10, 10, '#abcdef');
  wall.buf.rect(0, -8, 5, 5, '#fedcba');
  const rect = rectAt(floor, 1, 2, 3, 4);
  const floorTrim = trim({ ...floor, rects: { screen: rect } });
  const wallTrim = trim(wall);
  const empty = trim(floorSheet(1, 1, 5));
  return JSON.stringify([
    floor.ax,
    floor.ay,
    wall.ax,
    wall.ay,
    rect,
    floorTrim.rects,
    floorTrim.ax,
    floorTrim.ay,
    wallTrim.ax,
    hashBytes(floorTrim.buf.data),
    hashBytes(wallTrim.buf.data),
    hashBytes(empty.buf.data),
  ]);
}

function currentHashes(): string[] {
  const buf = pixbufScript();
  return [hashText(colorScript()), hashBytes(buf.data), hashText(pixbufDerived(buf)), hashText(spriteScript())];
}

describe('core: golden fingerprints', () => {
  it('has not changed the color helpers, PixelBuf or the sprite sheets', () => {
    const current = currentHashes();
    if (process.env.UPDATE_GOLDEN) {
      writeFileSync(GOLDEN_FILE, `${JSON.stringify({ hashes: current.join('') })}\n`);
      return;
    }
    const golden = JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')) as { hashes: string };
    expect(current.join('')).toBe(golden.hashes);
  });
});
