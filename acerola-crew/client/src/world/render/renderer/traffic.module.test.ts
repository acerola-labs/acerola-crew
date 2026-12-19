import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ExteriorLayout } from '../../layout/exterior.module';
import { Traffic } from './traffic.module';

const EXTERIOR = { bounds: { x: 0, y: 0, w: 10, h: 10 }, lanes: [{ y: 100, dir: 1 }] } as unknown as ExteriorLayout;

afterEach(() => vi.restoreAllMocks());

describe('traffic', () => {
  it('lets a car in at the entry edge and keeps the next one for later', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const traffic = new Traffic();
    traffic.update({ exterior: EXTERIOR, now: 0, dt: 0 });
    expect(traffic.cars).toHaveLength(1);
    expect(traffic.cars[0]).toMatchObject({ x: -40, y: 100, dir: 1, speed: 38, variant: 0 });
    traffic.update({ exterior: EXTERIOR, now: 1000, dt: 0 });
    expect(traffic.cars).toHaveLength(1);
  });

  it('moves cars by at most a tenth of a second per frame and removes the ones that left', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const traffic = new Traffic();
    traffic.update({ exterior: EXTERIOR, now: 0, dt: 5 });
    expect(traffic.cars[0].x).toBeCloseTo(-40 + 38 * 0.1);
    traffic.cars[0].x = 160 + 40 + 11;
    traffic.update({ exterior: EXTERIOR, now: 1, dt: 0 });
    expect(traffic.cars).toHaveLength(0);
  });
});
