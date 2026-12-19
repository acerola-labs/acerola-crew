import { describe, expect, it } from 'vitest';
import type { Pose } from '../../api.type';
import { frameInLoop, isSeated, POSE_DURATION, POSE_FRAMES } from './poses.module';

const POSES = Object.keys(POSE_FRAMES) as Pose[];

describe('pose tables', () => {
  it('describe the same poses', () => {
    expect(Object.keys(POSE_DURATION).sort()).toEqual([...POSES].sort());
  });

  it('give every pose at least one frame and a positive frame duration', () => {
    for (const pose of POSES) {
      expect(POSE_FRAMES[pose], pose).toBeGreaterThan(0);
      expect(POSE_DURATION[pose], pose).toBeGreaterThan(0);
    }
  });
});

describe('isSeated', () => {
  it('forces the poses that only make sense on a seat', () => {
    for (const pose of ['sit', 'type', 'sleep', 'wait'] as const) {
      expect(isSeated(pose, false), pose).toBe(true);
      expect(isSeated(pose), pose).toBe(true);
    }
  });

  it('forbids the poses that need the character on their feet', () => {
    for (const pose of ['walk', 'run', 'stretch', 'play', 'groom'] as const) expect(isSeated(pose, true), pose).toBe(false);
  });

  it('lets the request decide for every other pose', () => {
    expect(isSeated('raise_hand', true)).toBe(true);
    expect(isSeated('raise_hand', false)).toBe(false);
    expect(isSeated('raise_hand')).toBe(false);
  });
});

describe('frameInLoop', () => {
  it('keeps frames that are already inside the loop', () => {
    expect(frameInLoop('walk', 0)).toBe(0);
    expect(frameInLoop('walk', 3)).toBe(3);
  });

  it('wraps frames past the end and before the start', () => {
    expect(frameInLoop('walk', 4)).toBe(0);
    expect(frameInLoop('walk', 9)).toBe(1);
    expect(frameInLoop('walk', -1)).toBe(3);
    expect(frameInLoop('stand', -3)).toBe(1);
  });

  it('floors fractional frames', () => {
    expect(frameInLoop('walk', 2.9)).toBe(2);
  });
});
