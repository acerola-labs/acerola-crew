import { TILE } from '../../../art/api.type';
import type { ExteriorProp } from '../../layout/types.type';
import { propSprite } from '../props/props.component';
import type { FrameState } from './frame.type';
import { safeDraw } from './safe-draw.util';
import type { WorldServices } from './world-services.type';

/** Side of a paving patch (tiles). */
const PAVING_TILES = 2;

/** Paints the outdoor props that stay in the depth-sorted list (the static ones are in the prop layers). */
export class ExteriorPropPainter {
  private readonly pavings = new Map<string, HTMLCanvasElement>();

  constructor(private readonly services: WorldServices) {}

  /** Draws a prop with the given opacity (1 = fully visible). */
  draw(frame: FrameState, request: { prop: ExteriorProp; alpha: number }): void {
    const { ctx } = frame;
    const { prop, alpha } = request;
    if (prop.kind === 'paving') {
      this.drawImageAt(ctx, { image: this.pavingCanvas(prop), x: prop.x, y: prop.y, alpha });
      return;
    }
    const sprite = propSprite(prop, frame.theme);
    this.drawImageAt(ctx, { image: sprite.canvas, x: Math.round(prop.x - sprite.ax), y: Math.round(prop.y - sprite.ay), alpha });
  }

  private drawImageAt(ctx: CanvasRenderingContext2D, request: { image: HTMLCanvasElement; x: number; y: number; alpha: number }): void {
    if (request.alpha < 1) ctx.globalAlpha = request.alpha;
    ctx.drawImage(request.image, request.x, request.y);
    ctx.globalAlpha = 1;
  }

  /** A paving patch (2x2 tiles) with the same drawing as the neighbouring sidewalk (world coordinates). */
  private pavingCanvas(prop: ExteriorProp): HTMLCanvasElement {
    const key = `${prop.x},${prop.y}`;
    const cached = this.pavings.get(key);
    if (cached) return cached;
    const canvas = document.createElement('canvas');
    canvas.width = PAVING_TILES * TILE;
    canvas.height = PAVING_TILES * TILE;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.translate(-prop.x, -prop.y);
    const size = PAVING_TILES * TILE;
    safeDraw(() => this.services.art.drawFloor(ctx, 'sidewalk', prop.x, prop.y, size, size, { seed: prop.seed }));
    this.pavings.set(key, canvas);
    return canvas;
  }
}
