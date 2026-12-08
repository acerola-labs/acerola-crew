// Day/night lighting: a cached light map (darkened, bluish exterior, lit interiors, lamp and street-light halos)
// multiplied over the scene, and the per-frame glows (monitors, TV, machines, car headlights, fireflies).
// The colors come from daylight.module (pure).
//
// Cost: by day nothing is drawn. Otherwise the map (half the world resolution) is only repainted when the
// light key changes (hour in steps of a few seconds, room light, shared-area occupancy, room assembly); per
// frame, one 'multiply' drawImage and a few cached glow sprites.
import { TILE, type ArtModule } from '../../art/api.type';
import type { Sim } from '../sim/sim.module';
import {
  ambientAt,
  ambientDistance,
  approachAmbient,
  effectiveHour,
  isNeutral,
  rgbCss,
  type Ambient,
  type DaylightMode,
} from './daylight.module';
import { areaLight } from './lighting-area.util';
import { FireflyField } from './lighting-fireflies.component';
import { drawGlows } from './lighting-glows.component';
import { MAP_SCALE, paintLightMap } from './lighting-map.component';
import { OccupancyLight } from './lighting-occupancy.component';
import type { LightScene, View } from './lighting-types.type';

export type { LightScene, View } from './lighting-types.type';

/** The light level is recomputed at most this often (ms). */
export const RECALC_MS = 4_000;
/** Duration (ms) of the transition when the preference or the forced hour changes. */
const FADE_MS = 1_200;
/** Longest frame time (ms) the fade accounts for. */
const MAX_FRAME_MS = 250;
/** How often (ms) the reduced-motion preference is re-read. */
const REDUCED_MOTION_CHECK_MS = 5_000;
/** Ambient distance below which the fade snaps to its target. */
const FADE_SNAP_DISTANCE = 3;

const prefersReducedMotion = (): boolean => {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

/** Day/night lighting of the world: light map plus per-frame glows. */
export class Lighting {
  /** Applied ambient (may be in transition toward the target). */
  ambient: Ambient = ambientAt(12);
  private target: Ambient = this.ambient;
  private calcAt = -1e9;
  private lastNow = 0;
  private mode: DaylightMode | null = null;
  private override: number | null = null;
  private map: HTMLCanvasElement | null = null;
  private mapCtx: CanvasRenderingContext2D | null = null;
  private mapKey = '';
  private mapX = 0;
  private mapY = 0;
  private readonly occupancy: OccupancyLight;
  private readonly fireflies = new FireflyField();
  private reduced = prefersReducedMotion();
  private reducedAt = 0;

  constructor(
    private readonly art: ArtModule,
    private readonly sim: Sim,
  ) {
    this.occupancy = new OccupancyLight(sim);
  }

  /**
   * Updates the ambient (recomputes the light at most every RECALC_MS, or at once when the preference or the
   * forced hour changes) and returns the effective hour, for the windows' sky.
   */
  update(now: number, mode: DaylightMode, override: number | null, date: Date): number {
    const hour = effectiveHour(mode, override, date);
    const changed = mode !== this.mode || override !== this.override;
    if (now - this.reducedAt > REDUCED_MOTION_CHECK_MS) {
      this.reducedAt = now;
      this.reduced = prefersReducedMotion();
    }
    if (changed || now - this.calcAt >= RECALC_MS) this.retarget(now, { mode, override, hour });
    this.fadeToTarget(now);
    return hour;
  }

  /** Night level of the applied ambient (0 = full day, 1 = deep night). */
  get night(): number {
    return this.ambient.night;
  }

  /** Multiplies the light map over what is visible (nothing by day). */
  // quality-allow: positional signature called by renderer.component.ts (converted by another agent)
  drawAmbient(ctx: CanvasRenderingContext2D, scene: LightScene, view: View, now: number, frameSeconds: number): void {
    this.occupancy.update(scene, now, frameSeconds, this.reduced);
    if (isNeutral(this.ambient)) return;
    const map = this.ensureMap(scene, now);
    if (!map) return;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    this.drawVisibleMap(ctx, map, view);
    this.fillBeyondMap(ctx, map, view);
    ctx.restore();
  }

  /** Additive glows: monitors, TV, machines, street-lamp bulbs, headlights and fireflies. */
  drawGlows(ctx: CanvasRenderingContext2D, scene: LightScene, view: View, now: number): void {
    drawGlows({ ctx, art: this.art, ambient: this.ambient, scene, view, now, reducedMotion: this.reduced, fireflies: this.fireflies });
  }

  /** Sets a new target ambient for the hour (jumps straight to it the first time or with reduced motion). */
  private retarget(now: number, request: { mode: DaylightMode; override: number | null; hour: number }): void {
    const first = this.mode === null;
    this.mode = request.mode;
    this.override = request.override;
    this.calcAt = now;
    this.target = ambientAt(request.hour);
    if (first || this.reduced) this.ambient = this.target;
  }

  /** Smooth transition toward the target (with reduced motion, it switches at once). */
  private fadeToTarget(now: number): void {
    const frameMs = Math.max(0, Math.min(MAX_FRAME_MS, now - this.lastNow));
    this.lastNow = now;
    if (this.ambient === this.target) return;
    this.ambient = this.reduced ? this.target : approachAmbient(this.ambient, this.target, (frameMs / FADE_MS) * 3);
    if (ambientDistance(this.ambient, this.target) < FADE_SNAP_DISTANCE) this.ambient = this.target;
  }

  /** Draws the visible part of the map (in whole map pixels), without smoothing: crisp like the rest of the art. */
  private drawVisibleMap(ctx: CanvasRenderingContext2D, map: HTMLCanvasElement, view: View): void {
    const startX = Math.max(0, Math.floor((view.x0 - this.mapX) / MAP_SCALE) - 1);
    const startY = Math.max(0, Math.floor((view.y0 - this.mapY) / MAP_SCALE) - 1);
    const endX = Math.min(map.width, Math.ceil((view.x1 - this.mapX) / MAP_SCALE) + 1);
    const endY = Math.min(map.height, Math.ceil((view.y1 - this.mapY) / MAP_SCALE) + 1);
    if (endX <= startX || endY <= startY) return;
    ctx.drawImage(
      map,
      startX,
      startY,
      endX - startX,
      endY - startY,
      this.mapX + startX * MAP_SCALE,
      this.mapY + startY * MAP_SCALE,
      (endX - startX) * MAP_SCALE,
      (endY - startY) * MAP_SCALE,
    );
  }

  /** Beyond the map: the same tone as the exterior. */
  private fillBeyondMap(ctx: CanvasRenderingContext2D, map: HTMLCanvasElement, view: View): void {
    const left = this.mapX;
    const top = this.mapY;
    const right = left + map.width * MAP_SCALE;
    const bottom = top + map.height * MAP_SCALE;
    ctx.fillStyle = rgbCss(this.ambient.outside);
    const width = view.x1 - view.x0 + 4;
    if (view.y0 < top) ctx.fillRect(view.x0 - 2, view.y0 - 2, width, top - view.y0 + 2);
    if (view.y1 > bottom) ctx.fillRect(view.x0 - 2, bottom, width, view.y1 - bottom + 2);
    const bandTop = Math.max(view.y0 - 2, top);
    const bandBottom = Math.min(view.y1 + 2, bottom);
    if (bandBottom <= bandTop) return;
    if (view.x0 < left) ctx.fillRect(view.x0 - 2, bandTop, left - view.x0 + 2, bandBottom - bandTop);
    if (view.x1 > right) ctx.fillRect(right, bandTop, view.x1 - right + 2, bandBottom - bandTop);
  }

  /** Makes sure the map canvas has the size of the exterior, repainting it when the light key changed. */
  private ensureMap(scene: LightScene, now: number): HTMLCanvasElement | null {
    const bounds = scene.exterior.bounds;
    this.resizeMap(Math.ceil((bounds.w * TILE) / MAP_SCALE), Math.ceil((bounds.h * TILE) / MAP_SCALE));
    if (!this.map || !this.mapCtx) return null;
    this.mapX = bounds.x * TILE;
    this.mapY = bounds.y * TILE;
    const key = this.lightKey(scene, now);
    if (key !== this.mapKey) {
      this.mapKey = key;
      const size = { width: this.map.width, height: this.map.height };
      paintLightMap(this.mapCtx, {
        ambient: this.ambient,
        scene,
        now,
        origin: { x: this.mapX, y: this.mapY },
        size,
        levels: this.occupancy.levels,
        columns: this.sim.building.cols,
      });
    }
    return this.map;
  }

  /** (Re)creates the map canvas when its size changed. */
  private resizeMap(width: number, height: number): void {
    if (this.map && this.map.width === width && this.map.height === height) return;
    try {
      this.map = document.createElement('canvas');
      this.map.width = width;
      this.map.height = height;
      this.mapCtx = this.map.getContext('2d');
    } catch {
      this.map = null;
      this.mapCtx = null;
    }
    this.mapKey = '';
  }

  /** Everything that changes the map, in discrete steps (avoids repainting it every frame). */
  private lightKey(scene: LightScene, now: number): string {
    const ambient = this.ambient;
    let key = `${Math.round(ambient.night * 200)}|${ambient.outside.join(',')}|${ambient.inside.join(',')}|${ambient.dim.join(',')}|${this.sim.building.cols}`;
    for (const area of scene.areas.values()) {
      const { lit, cover } = areaLight(area, now, this.occupancy.levels);
      key += `|${area.id}:${Math.round(lit * 24)}:${Math.round(cover * 20)}`;
    }
    for (const shell of scene.shells) if (scene.roomInSlot(shell.slot)) key += `|s${shell.slot}`;
    return key;
  }
}
