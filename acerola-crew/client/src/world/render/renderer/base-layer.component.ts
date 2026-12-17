import { TILE } from '../../../art/api.type';
import type { ArtModule } from '../../../art/api.type';
import type { SeasonalTheme } from '../../api.module';
import { layoutExterior, type ExteriorLayout, type SlotShell } from '../../layout/exterior.module';
import type { ExteriorProp } from '../../layout/types.type';
import type { WallVis } from '../scene/scene.component';
import { paintExterior } from './exterior-paint.module';
import { paintDoormat } from './doormat.module';
import type { ViewRect } from './frame.type';
import { buildGrass } from './grass.module';
import { paintPropLayers, type PropLayers } from './prop-layers.module';
import { paintVignette } from './vignette.module';

/** Pixels of margin kept around the cropped part of a layer, so that rounding never shows a seam. */
const CROP_MARGIN = 1;

/** Owner of the outdoor layers: the base canvas, the static props, the lawn pattern and the exterior layout they were painted for. */
export class BaseLayer {
  exterior: ExteriorLayout;
  shells: SlotShell[] = [];
  shellWindows: WallVis[] = [];
  /** The props that live in the layers (the rest stay in the depth-sorted list). */
  layered = new Set<ExteriorProp>();
  /** Colour that clears the screen: the average lawn colour, until the pattern is ready. */
  clearColor = '#7fae62';
  private canvas: HTMLCanvasElement | null = null;
  private propLayers: Pick<PropLayers, 'back' | 'front'> | null = null;
  private originX = 0;
  private originY = 0;
  private cols = -1;
  private grass: CanvasPattern | null = null;

  constructor(
    private readonly art: ArtModule,
    cols: number,
  ) {
    this.exterior = layoutExterior(cols);
  }

  /** Whether the building has a different width than the one the layers were painted for. */
  isStaleFor(cols: number): boolean {
    return this.cols !== cols;
  }

  /** Repaints everything for a building `cols` wide; `target` is the screen context that creates the lawn pattern. */
  build(request: { cols: number; theme: SeasonalTheme; target: CanvasRenderingContext2D }): void {
    const { cols, theme, target } = request;
    this.cols = cols;
    this.exterior = layoutExterior(cols);
    this.originX = this.exterior.bounds.x * TILE;
    this.originY = this.exterior.bounds.y * TILE;
    const painted = paintExterior(this.art, { exterior: this.exterior, cols, theme });
    this.shells = painted.shells;
    this.shellWindows = painted.shellWindows;
    const backdrop = buildGrass(painted.canvas, target);
    this.grass = backdrop.pattern;
    this.clearColor = backdrop.clearColor;
    this.finish(painted.ctx, cols);
    this.canvas = painted.canvas;
    const layers = paintPropLayers(this.exterior, theme);
    this.layered = layers.layered;
    this.propLayers = layers;
  }

  /** Finishing touches of the base: darker edges (vignette) and the doormat. */
  private finish(ctx: CanvasRenderingContext2D, cols: number): void {
    ctx.save();
    paintVignette(ctx, this.exterior, cols);
    paintDoormat(ctx);
    ctx.restore();
  }

  /** Fills the part of the view beyond the base canvas with the lawn pattern (anchored at the world origin, aligned with the base). */
  fillBeyond(ctx: CanvasRenderingContext2D, view: ViewRect): void {
    if (!this.grass || !this.canvas) return;
    const right = this.originX + this.canvas.width;
    const bottom = this.originY + this.canvas.height;
    if (view.x0 >= this.originX && view.y0 >= this.originY && view.x1 <= right && view.y1 <= bottom) return;
    ctx.fillStyle = this.grass;
    ctx.save();
    ctx.translate(this.originX, this.originY);
    ctx.fillRect(view.x0 - this.originX - 1, view.y0 - this.originY - 1, view.x1 - view.x0 + 2, view.y1 - view.y0 + 2);
    ctx.restore();
  }

  /** Draws the visible part of the base canvas. */
  blitBase(ctx: CanvasRenderingContext2D, view: ViewRect): void {
    this.blit(ctx, this.canvas, view);
  }

  /** Draws the visible part of the props behind the building. */
  blitPropsBehind(ctx: CanvasRenderingContext2D, view: ViewRect): void {
    this.blit(ctx, this.propLayers?.back ?? null, view);
  }

  /** Draws the visible part of the props in front of the building. */
  blitPropsInFront(ctx: CanvasRenderingContext2D, view: ViewRect): void {
    this.blit(ctx, this.propLayers?.front ?? null, view);
  }

  private blit(ctx: CanvasRenderingContext2D, layer: HTMLCanvasElement | null, view: ViewRect): void {
    if (!layer) return;
    const left = Math.max(0, Math.floor(view.x0 - this.originX) - CROP_MARGIN);
    const top = Math.max(0, Math.floor(view.y0 - this.originY) - CROP_MARGIN);
    const width = Math.min(layer.width - left, Math.ceil(view.x1 - view.x0) + 3);
    const height = Math.min(layer.height - top, Math.ceil(view.y1 - view.y0) + 3);
    if (width > 0 && height > 0) ctx.drawImage(layer, left, top, width, height, this.originX + left, this.originY + top, width, height);
  }
}
