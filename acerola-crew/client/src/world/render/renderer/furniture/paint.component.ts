import type { ScreenMode } from '../../../../art/api.type';
import { seasonalFurniture } from '../../seasonal/seasonal.component';
import { furnitureSprites, type AreaVis, type FurnVis } from '../../scene/scene.component';
import { deskScreenMode } from '../desk-screen.util';
import type { FrameState } from '../frame.type';
import { animateFurniture } from './animation.module';
import { furnState } from '../furn-state.util';
import type { WorldServices } from '../world-services.type';

/** One furniture drawing: which piece, how big, and which part of it. */
export interface FurnitureDraw {
  furn: FurnVis;
  area: AreaVis;
  /** Build-animation scale (1 = full size). */
  scale: number;
  /** Draw only the front part (chair back, stall door), which goes over whoever is inside. */
  front: boolean;
  /** Draw only the animated parts (screen, steam): the sprite is already in the furniture layer. */
  overlayOnly: boolean;
  /** Redraw over the furniture layer: only the opaque pixels of the sprite, so translucent ones are not blended twice. */
  hard: boolean;
}

/** Alpha below which a pixel does not count as opaque. */
const OPAQUE_ALPHA = 255;

/** Draws pieces of furniture, with their animated parts, and owns the cache of opaque-only sprite copies. */
export class FurniturePainter {
  private readonly opaqueCopies = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();

  constructor(private readonly services: WorldServices) {}

  /** Sprite state of a piece of furniture (a coffee machine brewing, a stall occupied). */
  stateOf(furn: FurnVis, now: number): number {
    return furnState(this.services.sim, furn, now);
  }

  /** Monitor screen of a desk: it follows the activity of whoever sits there. */
  deskScreen(desk: FurnVis, area: AreaVis): ScreenMode {
    return deskScreenMode(this.services.sim, desk, area);
  }

  /** Draws a piece of furniture (or the requested part of it). */
  draw(job: FurnitureDraw, frame: FrameState): void {
    const { furn, area, scale, front } = job;
    const state = this.stateOf(furn, frame.now);
    const sprites = furnitureSprites(this.services.art, furn, state);
    if (!sprites) return;
    const sprite = front ? sprites.front : (seasonalFurniture(frame.theme, furn.kind, area.layout, furn.seed) ?? sprites.base);
    if (!sprite) return;
    const dx = Math.round(furn.ax - sprite.ax);
    const dy = Math.round(furn.ay - sprite.ay);
    const { ctx } = frame;
    const scaled = scale !== 1;
    if (scaled) this.beginScale(ctx, furn, scale);
    if (!job.overlayOnly) ctx.drawImage(job.hard ? this.opaqueOnly(sprite.canvas) : sprite.canvas, dx, dy);
    if (!front) animateFurniture(this.services, frame, { furn, area, sprite, dx, dy, state });
    if (scaled) ctx.restore();
  }

  /** Scales around the piece's anchor (the base of the piece stays on the floor). */
  private beginScale(ctx: CanvasRenderingContext2D, furn: FurnVis, scale: number): void {
    ctx.save();
    ctx.translate(furn.ax, furn.ay);
    ctx.scale(scale, scale);
    ctx.translate(-furn.ax, -furn.ay);
  }

  /**
   * A copy of the sprite with only its opaque pixels. Redrawing over the already painted layer would blend the translucent
   * pixels twice (the shadow under a desk got darker); the opaque ones replace exactly what is there.
   */
  private opaqueOnly(source: HTMLCanvasElement): HTMLCanvasElement {
    const cached = this.opaqueCopies.get(source);
    if (cached) return cached;
    const copy = document.createElement('canvas');
    copy.width = source.width;
    copy.height = source.height;
    const ctx = copy.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(source, 0, 0);
    const image = ctx.getImageData(0, 0, copy.width, copy.height);
    for (let i = 3; i < image.data.length; i += 4) if (image.data[i] < OPAQUE_ALPHA) image.data[i] = 0;
    ctx.putImageData(image, 0, 0);
    this.opaqueCopies.set(source, copy);
    return copy;
  }
}
