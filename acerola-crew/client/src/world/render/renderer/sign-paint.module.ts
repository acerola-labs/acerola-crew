import { TILE } from '../../../art/api.type';
import type { WorldAssets } from '../../assets.util';
import { opaqueBounds, toWallVis, wallItemOrigin, wallSprites, type AreaVis, type WallVis } from '../scene/scene.component';
import type { Rect } from '../furn-layer.util';
import type { WorldServices } from './world-services.type';

/** Id of the reception, whose sign can be the picture loaded with the world. */
const RECEPTION_ID = 'core:recepcao';
/** The signage picture fits in this box: width in tiles, height in px. */
const SIGNAGE_BOX = { tiles: 5, height: 24 } as const;
/** The signage hangs this far (px) above the wall base. */
const SIGNAGE_LIFT = 8;
/** Text area of a sign sprite that does not mark it: inside the opaque bounds by this much (px). */
const TEXT_INSET = 3;
/** Same for the luminance sample, from the sprite edge. */
const SAMPLE_INSET = 2;
/** A sign whose text area is darker than this (0..255) needs light text. */
const DARK_LUMINANCE = 120;
/** Pixels fainter than this alpha do not count in the luminance. */
const MIN_PIXEL_ALPHA = 128;

/** Whether each sign canvas is dark, cached for the life of the canvas. */
const darkSigns = new WeakMap<HTMLCanvasElement, boolean>();

/** The picture that replaces the sign of the reception (when loaded and the area has no room), else null. */
function signageOf(services: WorldServices, area: AreaVis): NonNullable<WorldAssets['signage']> | null {
  if (area.room || area.id !== RECEPTION_ID) return null;
  return services.assets?.signage ?? null;
}

/** Draws the signage picture at the largest whole-number scale that fits (sharp pixels), or smoothed when it must shrink. */
function drawSignage(
  ctx: CanvasRenderingContext2D,
  request: { signage: NonNullable<WorldAssets['signage']>; wall: WallVis; slide: number },
): void {
  const { signage, wall, slide } = request;
  const fit = Math.min((SIGNAGE_BOX.tiles * TILE) / signage.w, SIGNAGE_BOX.height / signage.h);
  const scale = fit >= 1 ? Math.floor(fit) : fit;
  const width = Math.round(signage.w * scale);
  const height = Math.round(signage.h * scale);
  ctx.save();
  ctx.imageSmoothingEnabled = scale < 1;
  ctx.drawImage(signage.img, Math.round(wall.cx - width / 2), Math.round(wall.baseY - SIGNAGE_LIFT - height) + slide, width, height);
  ctx.restore();
}

/** The name plate of an area (the sharp text is written by the overlay in screen space). */
export function drawSign(ctx: CanvasRenderingContext2D, request: { services: WorldServices; area: AreaVis; slide: number }): void {
  const { services, area, slide } = request;
  const wall = area.sign;
  if (!wall) return;
  const signage = signageOf(services, area);
  if (signage) {
    drawSignage(ctx, { signage, wall, slide });
    return;
  }
  const sprites = wallSprites(services.art, 'sign', wall.variant, 0, wall.seed);
  if (!sprites) return;
  const origin = wallItemOrigin(wall, sprites.base);
  ctx.drawImage(sprites.base.canvas, origin.x, origin.y + slide);
}

/** The text area inside a sign sprite: the one the art marks, or the opaque area minus a small inset. */
function textRectOf(sprite: { canvas: HTMLCanvasElement; rects?: { sign?: Rect } }): Rect {
  const marked = sprite.rects?.sign;
  if (marked) return marked;
  const bounds = opaqueBounds(sprite.canvas);
  return { x: bounds.x + TEXT_INSET, y: bounds.y + TEXT_INSET, w: bounds.w - 2 * TEXT_INSET, h: bounds.h - 2 * TEXT_INSET };
}

/** The text area of the name plate of an area (world px), if it has one drawn by the art. */
export function signRect(services: WorldServices, area: AreaVis): Rect | null {
  const wall = area.sign;
  if (!wall || signageOf(services, area)) return null;
  const sprites = wallSprites(services.art, 'sign', wall.variant, 0, wall.seed);
  if (!sprites) return null;
  const origin = wallItemOrigin(wall, sprites.base);
  const rect = textRectOf(sprites.base);
  return { x: origin.x + rect.x, y: origin.y + rect.y, w: rect.w, h: rect.h };
}

/**
 * The rectangle (world px) of the painting on the wall of an area, drawn with the walls: the Visit scene puts the stamp board of
 * the lobby on top of the reception's one.
 */
export function paintingRect(services: WorldServices, area: AreaVis | undefined): Rect | null {
  const item = area?.layout.wallItems.find((candidate) => candidate.kind === 'painting');
  if (!area || !item) return null;
  const wall = toWallVis(item, area.id);
  const sprites = wallSprites(services.art, 'painting', item.variant === 'wide' ? undefined : item.variant, 0, wall.seed);
  if (!sprites) return null;
  const origin = wallItemOrigin(wall, sprites.base);
  const bounds = opaqueBounds(sprites.base.canvas);
  return { x: origin.x + bounds.x, y: origin.y + bounds.y, w: bounds.w, h: bounds.h };
}

/** Average luminance of the visible pixels of the text area, against the dark threshold. */
function isTextAreaDark(canvas: HTMLCanvasElement, area: Rect): boolean {
  const data = canvas.getContext('2d')!.getImageData(area.x, area.y, Math.max(1, area.w), Math.max(1, area.h)).data;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < MIN_PIXEL_ALPHA) continue;
    sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    count++;
  }
  return count > 0 && sum / count < DARK_LUMINANCE;
}

/** Whether the text area of the sign is dark (to choose the colour of the text); cached per sprite. */
export function signIsDark(services: WorldServices, area: AreaVis): boolean {
  const wall = area.sign;
  const sprites = wall ? wallSprites(services.art, 'sign', wall.variant, 0, wall.seed) : null;
  if (!sprites) return false;
  const canvas = sprites.base.canvas;
  const known = darkSigns.get(canvas);
  if (known !== undefined) return known;
  let dark = false;
  try {
    const marked = sprites.base.rects?.sign ?? {
      x: SAMPLE_INSET,
      y: SAMPLE_INSET,
      w: canvas.width - 2 * SAMPLE_INSET,
      h: canvas.height - 2 * SAMPLE_INSET,
    };
    dark = isTextAreaDark(canvas, marked);
  } catch {
    dark = false;
  }
  darkSigns.set(canvas, dark);
  return dark;
}
