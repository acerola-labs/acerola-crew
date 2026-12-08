// Seasonal lights and weather: soft lights on the walls, snow on the windows, and snow or fireflies over the outdoor map.
import { hash32 } from '../../../../shared/hash.util';
import type { SeasonalTheme } from '../api.module';
import type { AreaLayout } from '../layout/types.type';
import { paletteOf, type ActiveTheme } from './seasonal-palette.data';
import { glowSprite } from './seasonal-sprites.component';

/** A rectangle in world px. */
interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The part of the world on screen, and the zoom. */
interface SeasonalView extends PixelRect {
  scale: number;
}

/** Below this light level the wall lights are skipped. */
const MIN_VISIBLE_LIGHT = 0.01;
/** Spacing of the wall lights along a wall, px. */
const LIGHT_SPACING = 24;
/** Margin around doorways where no light is hung, px. */
const LIGHT_DOORWAY_MARGIN = 10;

/** Soft decorative light, limited to the wall face. Does not interfere with switched-off rooms. */
export function drawSeasonalLights(ctx: CanvasRenderingContext2D, theme: SeasonalTheme, layout: AreaLayout, light: number): void {
  const palette = paletteOf(theme);
  if (!palette || light <= MIN_VISIBLE_LIGHT) return;
  ctx.save();
  for (const wall of layout.walls) {
    if (wall.kind !== 'face') continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(wall.x, wall.y + 4, wall.w, 27);
    ctx.clip();
    for (let x = wall.x + 14; x < wall.x + wall.w - 6; x += LIGHT_SPACING) {
      if (wall.doorways?.some((doorway) => x >= doorway.x - LIGHT_DOORWAY_MARGIN && x <= doorway.x + doorway.w + LIGHT_DOORWAY_MARGIN))
        continue;
      ctx.globalAlpha = light * 0.3;
      ctx.drawImage(glowSprite(theme), Math.round(x - 17), wall.y - 8);
      ctx.globalAlpha = light * 0.85;
      ctx.fillStyle = palette.lightDot;
      ctx.fillRect(Math.round(x), wall.y + 9, 2, 2);
    }
    ctx.restore();
  }
  ctx.restore();
}

/** Snow piling up and drifting on a window pane (Christmas only). */
// quality-allow: positional signature called by renderer.component.ts (converted by another agent)
export function drawSeasonalWindow(ctx: CanvasRenderingContext2D, theme: SeasonalTheme, glass: PixelRect, now: number, seed: number): void {
  if (theme !== 'christmas') return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(glass.x, glass.y, glass.w, glass.h);
  ctx.clip();
  ctx.fillStyle = '#edf3f3';
  ctx.globalAlpha *= 0.7;
  ctx.fillRect(glass.x, glass.y + glass.h - 2, glass.w, 2);
  for (let i = 0; i < 12; i++) {
    const x = ((seed >>> 0) + i * 17) % Math.max(1, Math.floor(glass.w));
    const y = (Math.floor(now / 180) + i * 11) % Math.max(1, Math.floor(glass.h));
    ctx.fillRect(Math.floor(glass.x + x), Math.floor(glass.y + y), 1, 1);
  }
  ctx.restore();
}

/** Resolution of the deterministic pseudo-random numbers. */
const RANDOM_RESOLUTION = 100000;

/** Deterministic pseudo-random number in [0, 1) for particle `index`, with `salt` to get independent values from the same index. */
function particleRandom(index: number, salt: number): number {
  return (hash32(`${index}:${salt}`) % RANDOM_RESOLUTION) / RANDOM_RESOLUTION;
}

/** What a speck painter needs to place one speck. */
interface SpeckPaint {
  ctx: CanvasRenderingContext2D;
  view: SeasonalView;
  index: number;
  now: number;
  /** Speck size in px (grows when zoomed out). */
  speck: number;
}

/** Paints one speck of weather, or nothing for the indexes the theme skips. */
type SpeckPainter = (paint: SpeckPaint) => void;

/** A snowflake drifting down. */
function paintSnowflake({ ctx, view, index, now, speck }: SpeckPaint): void {
  const baseX = particleRandom(index, 1) * view.w;
  const baseY = particleRandom(index, 2) * view.h;
  const speed = 10 + particleRandom(index, 3) * 16;
  const x = view.x + ((baseX + Math.sin(now / 1100 + index) * 7 + view.w) % view.w);
  const y = view.y + ((baseY + (now / 1000) * speed) % view.h);
  ctx.fillStyle = particleRandom(index, 4) < 0.25 ? 'rgba(255,255,255,0.95)' : 'rgba(235,244,255,0.75)';
  const size = particleRandom(index, 5) < 0.2 ? speck * 2 : speck;
  ctx.fillRect(Math.round(x), Math.round(y), size, size);
}

/** A firefly pulsing among the trees (one in three indexes). */
function paintFirefly({ ctx, view, index, now, speck }: SpeckPaint): void {
  if (index % 3 !== 0) return;
  const x = view.x + particleRandom(index, 1) * view.w + Math.sin(now / 1600 + index) * 10;
  const y = view.y + particleRandom(index, 2) * view.h + Math.cos(now / 1900 + index * 1.3) * 8;
  const glow = Math.sin(now / 520 + index * 2.1) ** 2;
  ctx.fillStyle = `rgba(255,179,71,${(0.25 + glow * 0.7).toFixed(2)})`;
  ctx.fillRect(Math.round(x), Math.round(y), speck * 2, speck * 2);
}

/** Weather painter of each theme. */
const SPECK_PAINTERS: Readonly<Record<ActiveTheme, SpeckPainter>> = { christmas: paintSnowflake, halloween: paintFirefly };

/** Densest the weather gets. */
const MAX_SPECKS = 700;
/** Screen area (px^2) each speck covers on average. */
const AREA_PER_SPECK = 900;

/**
 * Weather and critters over the outdoor map: snow drifting down at Christmas, fireflies pulsing among the trees at Halloween.
 * Painted in world coordinates over the part of the map on screen, above the night darkness (so the flakes stay white), and
 * never inside the building.
 */
// quality-allow: positional signature called by renderer.component.ts (converted by another agent)
export function drawSeasonalAmbient(
  ctx: CanvasRenderingContext2D,
  theme: SeasonalTheme,
  view: SeasonalView,
  indoors: PixelRect,
  now: number,
): void {
  if (theme === 'none') return;
  // Zoomed out, a 1px speck is less than a screen pixel: grow the specks with the zoom and keep roughly the same density on screen.
  const speck = Math.max(1, Math.round(1.5 / view.scale));
  const count = Math.min(MAX_SPECKS, Math.round((view.w * view.h) / (AREA_PER_SPECK * speck * speck)));
  ctx.save();
  // Everything but the building: a clip with the whole view and the building outline, filled by the even-odd rule.
  ctx.beginPath();
  ctx.rect(view.x, view.y, view.w, view.h);
  ctx.rect(indoors.x, indoors.y, indoors.w, indoors.h);
  ctx.clip('evenodd');
  for (let index = 0; index < count; index++) SPECK_PAINTERS[theme]({ ctx, view, index, now, speck });
  ctx.restore();
}
