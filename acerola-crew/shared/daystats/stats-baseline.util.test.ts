import { describe, expect, it } from 'vitest';
import { growthOver, hasNoUsage, isImpossibleJump, maxBaseline, type Baseline } from './stats-baseline.util';

const base = (patch: Partial<Baseline> = {}): Baseline => ({ toolCalls: 0, tokensIn: 0, tokensOut: 0, costUSD: 0, ...patch });

describe('baseline helpers', () => {
  it('takes the highest value of each number', () => {
    expect(maxBaseline(base({ toolCalls: 5, tokensIn: 1 }), base({ toolCalls: 2, tokensIn: 9, costUSD: 3 }))).toEqual(
      base({ toolCalls: 5, tokensIn: 9, costUSD: 3 }),
    );
  });

  it('measures growth over the high-water mark and never goes negative', () => {
    expect(growthOver(base({ toolCalls: 7, tokensIn: 1 }), base({ toolCalls: 5, tokensIn: 4 }))).toEqual(base({ toolCalls: 2 }));
  });

  it('a session without tools or tokens has no usage (cost is ignored)', () => {
    expect(hasNoUsage(base({ costUSD: 4 }))).toBe(true);
    expect(hasNoUsage(base({ tokensOut: 1 }))).toBe(false);
  });

  it('only a short interval makes a big growth impossible', () => {
    const big = base({ toolCalls: 61 });
    expect(isImpossibleJump(big, 1_000)).toBe(true);
    expect(isImpossibleJump(big, 10_000)).toBe(true);
    expect(isImpossibleJump(big, 10_001)).toBe(false);
    expect(isImpossibleJump(base({ toolCalls: 60 }), 1_000)).toBe(false);
  });
});
