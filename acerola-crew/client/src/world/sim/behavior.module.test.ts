import { describe, expect, it } from 'vitest';
import { lightLevel, modeFor, screenModeFor, shouldRun } from './behavior.module';

describe('lightLevel', () => {
  it('turning on flickers through the fixed steps and then ramps up to 1', () => {
    const levels = [0, 69, 70, 159, 160, 219, 220, 329].map((ms) => lightLevel(true, ms));
    expect(levels).toEqual([0.75, 0.75, 0.1, 0.1, 0.9, 0.9, 0.25, 0.25]);
    expect(lightLevel(true, 330)).toBeCloseTo(0.25);
    expect(lightLevel(true, 440)).toBeCloseTo(0.75);
    expect(lightLevel(true, 10_000)).toBe(1);
  });
  it('turning off shakes and then fades to 0', () => {
    expect([0, 59, 60, 119].map((ms) => lightLevel(false, ms))).toEqual([0.55, 0.55, 0.95, 0.95]);
    expect(lightLevel(false, 120)).toBeCloseTo(0.95);
    expect(lightLevel(false, 360)).toBeCloseTo(0.475);
    expect(lightLevel(false, 5_000)).toBe(0);
  });
  it('negative elapsed time counts as zero', () => {
    expect(lightLevel(true, -50)).toBe(0.75);
  });
});

describe('screenModeFor', () => {
  it('maps activity kinds to monitor contents and falls back to code', () => {
    expect(screenModeFor('test')).toBe('terminal');
    expect(screenModeFor('mcp')).toBe('browser');
    expect(screenModeFor('skill')).toBe('tasks');
    expect(screenModeFor('error')).toBe('alert');
    expect(screenModeFor('done')).toBe('idle');
    expect(screenModeFor('other')).toBe('code');
    expect(screenModeFor(undefined)).toBe('code');
  });
});

describe('shouldRun', () => {
  it('uses a different distance threshold per mode and never runs for the others', () => {
    expect(shouldRun(3, 'wait')).toBe(true);
    expect(shouldRun(2, 'wait')).toBe(false);
    expect(shouldRun(13, 'work')).toBe(true);
    expect(shouldRun(12, 'work')).toBe(false);
    expect(shouldRun(21, 'shell')).toBe(true);
    expect(shouldRun(1000, 'idle')).toBe(false);
    expect(shouldRun(1000, 'leave')).toBe(false);
  });
});

describe('modeFor', () => {
  it('a subagent whose parent is gone leaves, unless it is done', () => {
    expect(modeFor('working', { kind: 'sub', parentGone: true })).toBe('leave');
    expect(modeFor('done', { kind: 'sub', parentGone: true })).toBe('deliver');
  });
  it('working with a long foreground command counts as shell', () => {
    const shells = [{ id: 'job', label: 'build', kind: 'shell' as const, startedAt: 0, background: false }];
    expect(modeFor('working', { kind: 'main', shells, now: 20_000 })).toBe('shell');
    expect(modeFor('working', { kind: 'main', shells, now: 5_000 })).toBe('work');
  });
});
