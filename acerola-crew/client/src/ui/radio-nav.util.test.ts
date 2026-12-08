import { describe, expect, it } from 'vitest';
import { nextEnabledIndex, radioStepFor } from './radio-nav.util';

describe('radioStepFor', () => {
  it('maps the arrow keys and ignores everything else', () => {
    expect(['ArrowRight', 'ArrowDown'].map(radioStepFor)).toEqual([1, 1]);
    expect(['ArrowLeft', 'ArrowUp'].map(radioStepFor)).toEqual([-1, -1]);
    expect(['Enter', 'x', 'constructor'].map(radioStepFor)).toEqual([null, null, null]);
  });
});

describe('nextEnabledIndex', () => {
  const enabled = () => false;

  it('moves one step and wraps around both ends', () => {
    expect(nextEnabledIndex({ from: 1, step: 1, count: 4, isDisabled: enabled })).toBe(2);
    expect(nextEnabledIndex({ from: 3, step: 1, count: 4, isDisabled: enabled })).toBe(0);
    expect(nextEnabledIndex({ from: 0, step: -1, count: 4, isDisabled: enabled })).toBe(3);
  });

  it('skips disabled options and never returns the starting one', () => {
    expect(nextEnabledIndex({ from: 0, step: 1, count: 4, isDisabled: (index) => index === 1 || index === 2 })).toBe(3);
    expect(nextEnabledIndex({ from: 0, step: 1, count: 3, isDisabled: (index) => index !== 0 })).toBeNull();
    expect(nextEnabledIndex({ from: 0, step: 1, count: 1, isDisabled: enabled })).toBeNull();
  });
});
