import { describe, expect, it } from 'vitest';
import { PROP_FADE, SHELL_FADE } from './room-fade.data';

describe('room fades', () => {
  it('props come in while the room builds and go out while it is dismantled', () => {
    expect(PROP_FADE.building(0)).toBe(0);
    expect(PROP_FADE.building(1)).toBe(1);
    expect(PROP_FADE.dismantling(0.5)).toBe(1);
    expect(PROP_FADE.dismantling(1)).toBe(0);
  });

  it('shell props do the opposite', () => {
    expect(SHELL_FADE.building(0)).toBe(1);
    expect(SHELL_FADE.building(1)).toBe(0);
    expect(SHELL_FADE.dismantling(0.5)).toBe(0);
    expect(SHELL_FADE.dismantling(1)).toBe(1);
  });

  it('has no fade for a finished room', () => {
    expect(PROP_FADE.ready).toBeUndefined();
    expect(SHELL_FADE.ready).toBeUndefined();
  });
});
