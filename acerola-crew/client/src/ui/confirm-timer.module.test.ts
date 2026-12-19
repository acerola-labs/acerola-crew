import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmTimer } from './confirm-timer.module';

describe('ConfirmTimer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps the value until the time runs out, then forgets it and tells the owner', () => {
    const timer = new ConfirmTimer<string>();
    const expired = vi.fn();
    timer.arm('stop', 1000, expired);
    expect(timer.value).toBe('stop');
    vi.advanceTimersByTime(999);
    expect(timer.value).toBe('stop');
    expect(expired).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(timer.value).toBeNull();
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it('reset cancels the pending expiry', () => {
    const timer = new ConfirmTimer<string>();
    const expired = vi.fn();
    timer.arm('stop', 1000, expired);
    timer.reset();
    vi.advanceTimersByTime(5000);
    expect(timer.value).toBeNull();
    expect(expired).not.toHaveBeenCalled();
  });

  it('arming again replaces the value and restarts the time', () => {
    const timer = new ConfirmTimer<string>();
    const first = vi.fn();
    const second = vi.fn();
    timer.arm('a', 1000, first);
    vi.advanceTimersByTime(800);
    timer.arm('b', 1000, second);
    vi.advanceTimersByTime(800);
    expect(timer.value).toBe('b');
    vi.advanceTimersByTime(200);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
