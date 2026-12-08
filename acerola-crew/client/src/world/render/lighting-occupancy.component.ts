// Presence lighting: shared areas (cafe, lounge, restrooms) light up while someone is inside, with a smooth fade.
import { presenceLit } from './lighting-area.util';
import type { Box, LightScene } from './lighting-types.type';
import type { Sim } from '../sim/sim.module';

/** Occupancy of the shared areas is re-evaluated at most this often (ms). */
const OCCUPANCY_MS = 250;
/** Fade speed of the presence light (per second of frame time). */
const FADE_PER_SECOND = 3.5;
/** Below this distance the fade snaps to its target. */
const FADE_SNAP = 0.02;

/** Smoothed presence light level (0 = dim, 1 = lit) of each shared area. */
export class OccupancyLight {
  /** Current level (0 = dim, 1 = lit) of each shared area, by area id. */
  readonly levels = new Map<string, number>();
  private readonly busy = new Map<string, boolean>();
  private checkedAt = 0;

  constructor(private readonly sim: Sim) {}

  /** Re-checks who is inside (throttled) and eases every level toward its target. */
  update(scene: LightScene, now: number, frameSeconds: number, reducedMotion: boolean): void {
    if (now - this.checkedAt >= OCCUPANCY_MS) {
      this.checkedAt = now;
      this.refreshBusy(scene);
    }
    const step = reducedMotion ? 1 : Math.min(1, frameSeconds * FADE_PER_SECOND);
    for (const [id, busy] of this.busy) {
      const current = this.levels.get(id) ?? (busy ? 1 : 0);
      const want = busy ? 1 : 0;
      this.levels.set(id, Math.abs(want - current) < FADE_SNAP ? want : current + (want - current) * step);
    }
  }

  private refreshBusy(scene: LightScene): void {
    for (const area of scene.areas.values()) {
      if (area.room || !presenceLit(area)) continue;
      this.busy.set(area.id, this.someoneIn(area.layout.rect));
    }
  }

  private someoneIn(rect: Box): boolean {
    for (const character of this.sim.chars.values()) {
      if (character.gone || character.inside) continue;
      if (character.tx >= rect.x && character.ty >= rect.y && character.tx < rect.x + rect.w && character.ty < rect.y + rect.h) return true;
    }
    return false;
  }
}
