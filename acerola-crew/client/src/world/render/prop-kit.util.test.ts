// The pure pieces of the prop kit: color parsing and the lighting-to-tone rule.
import { describe, expect, it } from 'vitest';
import { hex, toneIndexOf } from './prop-kit.util';

describe('prop kit', () => {
  it('parses #rrggbb colors', () => {
    expect(hex('#ff8000')).toEqual([255, 128, 0]);
    expect(hex('#000000')).toEqual([0, 0, 0]);
  });

  it('counts how many thresholds the light exceeds', () => {
    const thresholds = [-0.5, 0.05, 0.55];
    expect([-1, -0.5, 0, 0.05, 0.3, 0.55, 0.9].map((light) => toneIndexOf(light, thresholds))).toEqual([0, 0, 1, 1, 2, 2, 3]);
  });
});
