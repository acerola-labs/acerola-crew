import { describe, expect, it } from 'vitest';
import { seasonalGroundTint } from './seasonal.component';

describe('seasonalGroundTint', () => {
  it('keeps the plain grass outside the events', () => {
    expect(seasonalGroundTint('none')).toBeUndefined();
  });

  it('gives each event its own ground color', () => {
    const christmas = seasonalGroundTint('christmas');
    const halloween = seasonalGroundTint('halloween');
    expect(christmas).toMatch(/^#[0-9a-f]{6}$/);
    expect(halloween).toMatch(/^#[0-9a-f]{6}$/);
    expect(christmas).not.toBe(halloween);
  });
});
