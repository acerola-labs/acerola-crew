// GitHub in the office, drawing side: party (confetti falling in the room) and alarm (red beacons on the room corners,
// light turning over the floor, red tone pulsing on the floor and a "!" bubble over whoever saw the CI fail), plus the
// short banner ("PR #12 merged!") that the overlay draws in screen space.
// With prefers-reduced-motion nothing blinks or turns (still light, fixed tone, no confetti rain).
// Performance: only walks the rooms with an effect (almost always none); sprites are cached; the confetti uses the
// fixed particle pool, with a rate limit per room.
import { TILE } from '../../art/api.type';
import type { HeadInfo } from './renderer.component';
import type { Particles } from './particles.component';
import type { RoomFx } from '../sim/github.module';
import type { Sim } from '../sim/sim.module';
import { drawBeacons, type RoomRects } from './github-fx-beacons.component';
import { drawBanner, type BannerRect } from './github-fx-banner.component';
import { fxFade, reducedMotion } from './github-fx-motion.util';
import { bangSprite } from './github-fx-sprites.component';

export { beaconFacing, beaconFrame, fxFade, reducedMotion } from './github-fx-motion.util';
export type { BannerRect } from './github-fx-banner.component';

/** Confetti per second in each party room (~160 in the air per room; the pool has 600). */
const CONFETTI_RATE = 42;
/** Longest frame step counted for the confetti rate, in seconds. */
const MAX_STEP = 0.1;

/** The visible window of the world, in world px. */
interface View {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Rectangles (world px) of a room: the whole room and the floor (without walls). */
function roomRects(rect: { x: number; y: number; w: number; h: number }): RoomRects {
  return {
    room: { x: rect.x * TILE, y: rect.y * TILE, w: rect.w * TILE, h: rect.h * TILE },
    floor: { x: (rect.x + 0.5) * TILE, y: (rect.y + 2) * TILE, w: (rect.w - 1) * TILE, h: (rect.h - 3) * TILE },
  };
}

/** Confetti rate multiplier: strong at first, thinning out in the last 2 s. */
function confettiIntensity(effect: RoomFx, now: number): number {
  return Math.min(1, (effect.end - now) / 2000) * (now - effect.start < 1500 ? 1.6 : 1);
}

/** Draws the "!" bubble over the agent in charge, to the right of the head icon (the overlay lifts the activity bubble to not cover it). */
function drawBang(ctx: CanvasRenderingContext2D, head: HeadInfo, bob: number): void {
  const sprite = bangSprite();
  ctx.drawImage(sprite, Math.round(head.x + 4), Math.round(head.y - sprite.height - 1 - bob));
}

/** Draws and feeds the room effects of the GitHub integration (party and alarm). */
export class RoomFxRenderer {
  /** Accumulator of the confetti rate per room. */
  private acc = new Map<string, number>();

  private visibleRoom(sim: Sim, effect: RoomFx, view: View): RoomRects | null {
    const room = sim.rooms.get(effect.roomId);
    if (!room || !room.present || room.phase === 'dismantling') return null;
    const rects = roomRects(room.layout.rect);
    const bounds = rects.room;
    if (bounds.x > view.x1 || bounds.x + bounds.w < view.x0 || bounds.y - 8 > view.y1 || bounds.y + bounds.h < view.y0) return null;
    return rects;
  }

  /** Red tone pulsing on the floor of the rooms in alarm (before furniture and characters). */
  drawFloor(ctx: CanvasRenderingContext2D, sim: Sim, now: number, view: View): void {
    if (!sim.roomFx.active.size) return;
    const still = reducedMotion();
    for (const effect of sim.roomFx.active.values()) {
      if (effect.kind !== 'alarm' || now >= effect.end) continue;
      const rects = this.visibleRoom(sim, effect, view);
      if (!rects) continue;
      const pulse = still ? 0.5 : 0.5 + 0.5 * Math.sin(((now - effect.start) / 1100) * Math.PI * 2);
      const floor = rects.floor;
      ctx.globalAlpha = fxFade(effect, now) * (0.08 + 0.09 * pulse);
      ctx.fillStyle = '#ff2a36';
      ctx.fillRect(floor.x, floor.y, floor.w, floor.h);
    }
    ctx.globalAlpha = 1;
  }

  /** Spawns the confetti of one room for this frame and returns the new accumulator. */
  private spawnConfetti(particles: Particles, rects: RoomRects, acc: number): number {
    const floor = rects.floor;
    const top = rects.room.y + 4;
    let pending = acc;
    while (pending >= 1) {
      pending -= 1;
      const y = top + Math.random() * 6;
      particles.confettiFall(floor.x + 2 + Math.random() * (floor.w - 4), y, floor.y + floor.h - 4 - y);
    }
    return pending;
  }

  /** Confetti falling in the party rooms (before the particles move). */
  // quality-allow: positional signature called by renderer.component.ts (converted separately); move to an object once it follows
  emit(particles: Particles, sim: Sim, now: number, dt: number, view: View): void {
    if (!sim.roomFx.active.size) {
      if (this.acc.size) this.acc.clear();
      return;
    }
    const still = reducedMotion();
    for (const [id, effect] of sim.roomFx.active) {
      if (effect.kind !== 'party' || now >= effect.end || still) {
        this.acc.delete(id);
        continue;
      }
      const rects = this.visibleRoom(sim, effect, view);
      if (!rects) continue;
      const acc = (this.acc.get(id) ?? 0) + Math.min(MAX_STEP, dt) * CONFETTI_RATE * confettiIntensity(effect, now);
      this.acc.set(id, this.spawnConfetti(particles, rects, acc));
    }
    for (const id of this.acc.keys()) if (!sim.roomFx.active.has(id)) this.acc.delete(id);
  }

  /**
   * Beacons on the two top corners of the room in alarm, with the light turning over the floor, and the "!" bubble of
   * the agent in charge. Drawn over the light/darkness (it shines at night and with the room switched off too).
   */
  // quality-allow: positional signature called by renderer.component.ts (converted separately); move to an object once it follows
  drawLights(ctx: CanvasRenderingContext2D, sim: Sim, heads: ReadonlyMap<string, HeadInfo>, now: number, view: View): void {
    if (!sim.roomFx.active.size) return;
    const still = reducedMotion();
    for (const effect of sim.roomFx.active.values()) {
      if (effect.kind !== 'alarm' || now >= effect.end) continue;
      const fade = fxFade(effect, now);
      const rects = this.visibleRoom(sim, effect, view);
      if (rects) drawBeacons(ctx, { rects, elapsed: now - effect.start, fade, still });
      const head = effect.agentId ? heads.get(effect.agentId) : undefined;
      if (!head?.visible) continue;
      ctx.globalAlpha = fade;
      drawBang(ctx, head, still ? 0 : Math.round(Math.abs(Math.sin((now - effect.start) / 260)) * 2));
      ctx.globalAlpha = 1;
    }
  }
}

/**
 * Draws the banner of an effect: party (gold) or alarm (red), centered on `cx` with its top at `top` (CSS px). Returns the
 * rectangle taken, or null when the effect has faded out.
 */
// quality-allow: positional signature called by overlay.component.ts (converted separately); use drawBanner in new code
export function drawFxBanner(
  ctx: CanvasRenderingContext2D,
  effect: RoomFx,
  cx: number,
  top: number,
  maxW: number,
  now: number,
  fit: (font: string, text: string, maxW: number) => string,
  measure: (font: string, text: string) => number,
): BannerRect | null {
  return drawBanner(ctx, { effect, cx, top, maxW, now, text: { fit, measure } });
}
