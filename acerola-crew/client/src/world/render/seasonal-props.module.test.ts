// Regression net for the seasonal props: a fake canvas records every drawing call, so a hash of each sprite family
// pins the exact pixels the painters produce (the refactor must not change a single one).
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SeasonalTheme } from '../api.module';
import type { ExteriorProp } from '../layout/types.type';
import { seasonalPropSprite } from './seasonal-props.module';

/** A recording stand-in for a canvas 2D context: pixels live in a plain buffer and every call is logged. */
function fakeContext(width: number, height: number, log: string[]): unknown {
  const pixels = new Uint8ClampedArray(width * height * 4);
  const context = {
    imageSmoothingEnabled: true,
    fillStyle: '',
    fillRect: (x: number, y: number, w: number, h: number) => log.push(`fill ${String(context.fillStyle)} ${x},${y},${w},${h}`),
    getImageData: () => ({ data: new Uint8ClampedArray(pixels), width, height }),
    putImageData: (image: { data: Uint8ClampedArray }) => log.push(`put ${createHash('sha1').update(image.data).digest('hex')}`),
  };
  return context;
}

/** Hash of everything drawn for one sprite. */
function drawingHash(theme: SeasonalTheme, kind: ExteriorProp['kind'], seed: number): string {
  const log: string[] = [];
  vi.stubGlobal('document', {
    createElement: () => {
      const canvas = { width: 0, height: 0, getContext: () => fakeContext(canvas.width, canvas.height, log) };
      return canvas;
    },
  });
  const sprite = seasonalPropSprite(theme, { kind, x: 0, y: 0, seed });
  log.push(sprite ? `anchor ${sprite.ax},${sprite.ay} ${(sprite.canvas as unknown as { width: number }).width}` : 'none');
  return createHash('sha1').update(log.join('\n')).digest('hex');
}

const THEMES = ['christmas', 'halloween'] as const;
const THEMED_KINDS = ['tree', 'pine', 'bush', 'flowers', 'hedge', 'rock'] as const;
const SEEDS = [0, 1, 2, 3, 4, 5, 6];

/** Hash of every seed of one themed prop. */
const familyHash = (theme: SeasonalTheme, kind: ExteriorProp['kind']): string =>
  createHash('sha1')
    .update(SEEDS.map((seed) => drawingHash(theme, kind, seed)).join())
    .digest('hex');

const GOLDEN: Record<string, string> = {
  'christmas:tree': '20c8966691c91af6567dc9b45db4f3556cf5f1c8',
  'christmas:pine': 'befd7324d24ac7a795bda9d8ac730b21abdfed03',
  'christmas:bush': 'fb24fcd292653bf4495dc86490bc3af93438b724',
  'christmas:flowers': 'cb368cffcca7f9f2d2dc79091cf8ec7d6911d8b2',
  'christmas:hedge': 'f51c67898048ab89f9b169e5d47817faaadcf5cf',
  'christmas:rock': 'f7adb0d35aaf70536ea021a2e3e056b6d3b67859',
  'halloween:tree': 'd776461dcaaa80d1c7083064a58eb44bf5f0e3ed',
  'halloween:pine': 'e13ffaef47829ccd4a7f0a5ad2842d93f4ef085c',
  'halloween:bush': '606109ed632c48c27565864afc0973874bbf6c4f',
  'halloween:flowers': '3f20efd6344c6f9971a26c0b060854dd13107823',
  'halloween:hedge': '7cdc0d35146bbf2dddbd2b6cf35a07e19faed1ab',
  'halloween:rock': '7e25f378738de3ce585bdbc2b79f5253e24ca1f4',
};

describe('seasonal props', () => {
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => vi.unstubAllGlobals());

  it('leaves unthemed kinds and the plain theme alone', () => {
    expect(drawingHash('none', 'tree', 0)).toBe(drawingHash('none', 'tree', 0));
    expect(seasonalPropSprite('none', { kind: 'tree', x: 0, y: 0, seed: 1 })).toBeNull();
    expect(seasonalPropSprite('christmas', { kind: 'lamp', x: 0, y: 0, seed: 1 })).toBeNull();
    expect(seasonalPropSprite('halloween', { kind: 'bench', x: 0, y: 0, seed: 1 })).toBeNull();
  });

  it('draws the same pixels as before for every themed prop', () => {
    const actual: Record<string, string> = {};
    for (const theme of THEMES) for (const kind of THEMED_KINDS) actual[`${theme}:${kind}`] = familyHash(theme, kind);
    expect(actual).toEqual(GOLDEN);
  });
});
