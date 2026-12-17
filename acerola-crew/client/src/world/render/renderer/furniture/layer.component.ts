import type { FurnitureSprites } from '../../../../art/api.type';
import { overlaps, redrawSet, type DepthRect, type Rect } from '../../furn-layer.util';
import { furnitureSprites, type AreaVis, type FurnVis } from '../../scene/scene.component';
import { seasonalFurniture } from '../../seasonal/seasonal.component';
import type { FrameState } from '../frame.type';
import { hasDynamicSprite } from '../furn-state.util';
import type { FurniturePainter } from './paint.component';
import type { WorldServices } from '../world-services.type';

/** A furniture piece of the layer: its depth and the sprite rectangle in the world. */
interface LayerItem extends DepthRect {
  furn: FurnVis;
  area: AreaVis;
}

/** The base sprites of every stable area painted once, in the global depth order. */
export interface FurnLayer {
  canvas: HTMLCanvasElement;
  /** Top-left corner of the layer in the world. */
  x: number;
  y: number;
  /** The rectangle of the layer in the world (for the overlap test without allocating). */
  rect: Rect;
  /** By increasing `ay`, each with the sprite rectangle in the world. */
  items: LayerItem[];
  /** The areas that were stable (not building or dismantling) when the layer was painted. */
  areas: AreaVis[];
  areaSet: Set<AreaVis>;
  /** The furniture whose sprite depends on its state, and the states the layer was painted with. */
  dynamic: FurnVis[];
  dynamicStates: number[];
}

/** Extent of the sprites that go in the layer. */
interface Extent {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What `paint` collects while it walks the furniture. */
interface LayerParts {
  items: LayerItem[];
  sprites: HTMLCanvasElement[];
  extent: Extent;
  dynamic: FurnVis[];
  dynamicStates: number[];
}

/** Whether an area is neither building nor being dismantled (its furniture does not scale). */
function isStable(area: AreaVis): boolean {
  const phase = area.room?.phase;
  return phase !== 'building' && phase !== 'dismantling';
}

/** Owner of the furniture layer: the base furniture of all stable areas, repainted only when the set of areas or a state changes. */
export class FurnitureLayer {
  /** The current layer (null when there is nothing to paint). */
  current: FurnLayer | null = null;
  private readonly stable: AreaVis[] = [];
  /** Furniture to redraw after a character or a furniture front (reused every frame). */
  private readonly redrawn: LayerItem[] = [];

  constructor(
    private readonly services: WorldServices,
    private readonly painter: FurniturePainter,
  ) {}

  /**
   * Brings the layer up to date: repainted when the set of stable areas or the state of a furniture changes; a new theme or art
   * rebuilds the `AreaVis` and therefore the set. Null when there is nothing to paint.
   */
  refresh(areas: ReadonlyMap<string, AreaVis>, frame: FrameState): FurnLayer | null {
    this.stable.length = 0;
    for (const area of areas.values()) if (isStable(area)) this.stable.push(area);
    if (this.current && this.isCurrent(this.current, frame.now)) return this.current;
    return (this.current = this.paint(frame));
  }

  /** Draws the part of the layer that the view shows. */
  blit(frame: FrameState): void {
    const layer = this.current;
    if (!layer) return;
    const { view, ctx } = frame;
    const left = Math.max(layer.x, Math.floor(view.x0));
    const top = Math.max(layer.y, Math.floor(view.y0));
    const right = Math.min(layer.x + layer.canvas.width, Math.ceil(view.x1));
    const bottom = Math.min(layer.y + layer.canvas.height, Math.ceil(view.y1));
    if (right > left && bottom > top)
      ctx.drawImage(layer.canvas, left - layer.x, top - layer.y, right - left, bottom - top, left, top, right - left, bottom - top);
  }

  /** After something was drawn in `hit` with depth `depth`: redraws the layer's furniture that stands in front of it. */
  redrawInFront(request: { hit: Rect; depth: number }, frame: FrameState): void {
    const layer = this.current;
    if (!layer || !overlaps(request.hit, layer.rect)) return;
    for (const item of redrawSet(layer.items, request.hit, request.depth, this.redrawn)) {
      this.painter.draw({ furn: item.furn, area: item.area, scale: 1, front: false, overlayOnly: false, hard: true }, frame);
    }
  }

  /** Whether the layer was painted for these areas and these furniture states. */
  private isCurrent(layer: FurnLayer, now: number): boolean {
    const { stable } = this;
    if (layer.areas.length !== stable.length) return false;
    if (layer.areas.some((area, index) => area !== stable[index])) return false;
    return layer.dynamic.every((furn, index) => layer.dynamicStates[index] === this.painter.stateOf(furn, now));
  }

  /** The furniture of the stable areas in depth order (a stable sort: ties keep the order of areas and furniture). */
  private sortedFurniture(): { furn: FurnVis; area: AreaVis }[] {
    const all: { furn: FurnVis; area: AreaVis }[] = [];
    for (const area of this.stable) for (const furn of area.furniture) all.push({ furn, area });
    return all.sort((first, second) => first.furn.ay - second.furn.ay);
  }

  /** The sprite the layer shows for a piece: the seasonal one when there is one, else the base. */
  private layerSprite(furn: FurnVis, area: AreaVis, request: { sprites: FurnitureSprites; frame: FrameState }) {
    return seasonalFurniture(request.frame.theme, furn.kind, area.layout, furn.seed) ?? request.sprites.base;
  }

  /** Paints the layer; null when no stable furniture has a sprite. */
  private paint(frame: FrameState): FurnLayer | null {
    const parts: LayerParts = {
      items: [],
      sprites: [],
      extent: { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
      dynamic: [],
      dynamicStates: [],
    };
    for (const { furn, area } of this.sortedFurniture()) {
      const state = this.painter.stateOf(furn, frame.now);
      // sprites that depend on the state are tracked here, or the layer would freeze the old sprite
      if (hasDynamicSprite(furn.kind)) {
        parts.dynamic.push(furn);
        parts.dynamicStates.push(state);
      }
      const sprites = furnitureSprites(this.services.art, furn, state);
      if (!sprites) continue;
      const sprite = this.layerSprite(furn, area, { sprites, frame });
      if (sprite) this.addItem(parts, { furn, area, sprite });
    }
    return parts.items.length ? this.compose(parts) : null;
  }

  /** Records one sprite of the layer and grows the extent. */
  private addItem(
    parts: LayerParts,
    piece: { furn: FurnVis; area: AreaVis; sprite: { canvas: HTMLCanvasElement; ax: number; ay: number } },
  ): void {
    const { furn, area, sprite } = piece;
    const item: LayerItem = {
      furn,
      area,
      ay: furn.ay,
      x: Math.round(furn.ax - sprite.ax),
      y: Math.round(furn.ay - sprite.ay),
      w: sprite.canvas.width,
      h: sprite.canvas.height,
    };
    parts.items.push(item);
    parts.sprites.push(sprite.canvas);
    const extent = parts.extent;
    extent.left = Math.min(extent.left, item.x);
    extent.top = Math.min(extent.top, item.y);
    extent.right = Math.max(extent.right, item.x + item.w);
    extent.bottom = Math.max(extent.bottom, item.y + item.h);
  }

  /** Draws the sprites into one canvas and wraps it up with the data the later frames need. */
  private compose(parts: LayerParts): FurnLayer {
    const { items, sprites, extent } = parts;
    const canvas = document.createElement('canvas');
    canvas.width = extent.right - extent.left;
    canvas.height = extent.bottom - extent.top;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    items.forEach((item, index) => ctx.drawImage(sprites[index], item.x - extent.left, item.y - extent.top));
    const rect = { x: extent.left, y: extent.top, w: canvas.width, h: canvas.height };
    return {
      canvas,
      x: extent.left,
      y: extent.top,
      rect,
      items,
      areas: this.stable.slice(),
      areaSet: new Set(this.stable),
      dynamic: parts.dynamic,
      dynamicStates: parts.dynamicStates,
    };
  }
}
