// Seasonal decoration painted onto the building: rug motifs, wall garlands, cobwebs, bats and elevator wreaths.
import type { SeasonalTheme } from '../api.module';
import type { Doorway, WallSegment } from '../layout/types.type';
import { paletteOf, SEASONAL_PALETTES, type ActiveTheme } from './seasonal-palette.data';
import { propSprite } from './seasonal-sprites.component';

/** A rectangle in world px. */
interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Smallest rug that still gets a motif. */
const MIN_RUG_WIDTH = 25;
const MIN_RUG_HEIGHT = 16;
/** Horizontal spacing between rug motifs, px. */
const RUG_MOTIF_SPACING = 28;
/** Color of the motif eyes on a Halloween rug. */
const PUMPKIN_EYES = '#60416f';

/** Paints one motif centered at (cx, cy); the current fill color is the theme's stitch color. */
type RugMotifPainter = (ctx: CanvasRenderingContext2D, cx: number, cy: number) => void;

/** Christmas rug motif: a snowflake. */
const paintSnowflake: RugMotifPainter = (ctx, cx, cy) => {
  ctx.fillRect(cx - 4, cy, 9, 1);
  ctx.fillRect(cx, cy - 4, 1, 9);
  for (const offset of [-2, 2]) {
    ctx.fillRect(cx + offset, cy + offset, 1, 1);
    ctx.fillRect(cx + offset, cy - offset, 1, 1);
  }
};

/** Halloween rug motif: a small pumpkin face (the stitch color is restored afterwards). */
const paintPumpkin: RugMotifPainter = (ctx, cx, cy) => {
  ctx.fillRect(cx - 3, cy - 2, 7, 5);
  ctx.fillRect(cx, cy - 4, 1, 2);
  ctx.fillStyle = PUMPKIN_EYES;
  ctx.fillRect(cx - 2, cy - 1, 1, 1);
  ctx.fillRect(cx + 2, cy - 1, 1, 1);
  ctx.fillStyle = SEASONAL_PALETTES.halloween.rugStitch;
};

/** Rug motif of each theme. */
const RUG_MOTIFS: Readonly<Record<ActiveTheme, RugMotifPainter>> = { christmas: paintSnowflake, halloween: paintPumpkin };

/** Rug motifs (cached together with the floor). */
export function decorateSeasonalRug(ctx: CanvasRenderingContext2D, theme: SeasonalTheme, rug: PixelRect): void {
  const palette = paletteOf(theme);
  if (!palette || theme === 'none') return;
  const x = Math.round(rug.x);
  const y = Math.round(rug.y);
  const w = Math.floor(rug.w);
  const h = Math.floor(rug.h);
  if (w < MIN_RUG_WIDTH || h < MIN_RUG_HEIGHT) return;
  ctx.save();
  ctx.fillStyle = palette.rugStitch;
  ctx.fillRect(x + 4, y + 4, w - 8, 1);
  ctx.fillRect(x + 4, y + h - 5, w - 8, 1);
  for (let cx = x + 14; cx < x + w - 10; cx += RUG_MOTIF_SPACING) RUG_MOTIFS[theme](ctx, cx, Math.round(y + h / 2));
  ctx.restore();
}

/** Whether x falls inside a doorway (with `margin` px of slack on each side). */
function inDoorway(doorways: Doorway[] | undefined, x: number, margin: number): boolean {
  return doorways?.some((doorway) => x >= doorway.x - margin && x < doorway.x + doorway.w + margin) ?? false;
}

/** A north wall face. */
type FaceWall = Extract<WallSegment, { kind: 'face' }>;

/** Where the garland runs along a wall face. */
interface GarlandRun {
  /** First and last (exclusive) x of the garland. */
  start: number;
  end: number;
  /** Top y of the garland. */
  y: number;
}

/** Span of the garland along a wall face. */
function garlandRun(wall: FaceWall): GarlandRun {
  return { start: Math.round(wall.x + 3), end: Math.floor(wall.x + wall.w - 3), y: Math.round(wall.y + 5) };
}

/** Paints the garland and its bulbs, skipping the doorways. */
function paintGarland(ctx: CanvasRenderingContext2D, theme: ActiveTheme, wall: FaceWall, run: GarlandRun): void {
  const palette = SEASONAL_PALETTES[theme];
  for (let x = run.start; x < run.end; x++) {
    if (inDoorway(wall.doorways, x, 1)) continue;
    const sag = Math.round(Math.sin((((x - run.start) % 48) / 48) * Math.PI) * 3);
    ctx.fillStyle = palette.garland;
    ctx.fillRect(x, run.y + sag, 1, palette.garlandHeight);
    if ((x - run.start) % 12 === 6) {
      ctx.fillStyle = palette.bulb;
      ctx.fillRect(x, run.y + sag + 3, 2, 3);
      ctx.fillStyle = palette.bulbShine;
      ctx.fillRect(x, run.y + sag + 3, 1, 1);
    }
  }
}

/** Spider-web strands radiating from a corner at (x, y), mirrored by `side` (1 = left corner, -1 = right corner). */
function paintCornerWeb(ctx: CanvasRenderingContext2D, x: number, y: number, side: number): void {
  ctx.beginPath();
  for (const [dx, dy] of [
    [15, 0],
    [13, 7],
    [7, 13],
    [0, 15],
  ]) {
    ctx.moveTo(x, y + 2);
    ctx.lineTo(x + side * dx, y + 2 + dy);
  }
  for (const radius of [5, 10, 15]) {
    ctx.moveTo(x + side * radius, y + 2);
    ctx.lineTo(x + side * Math.round(radius * 0.7), y + 2 + Math.round(radius * 0.7));
    ctx.lineTo(x, y + 2 + radius);
  }
  ctx.stroke();
}

/** Narrowest wall face that also gets a hanging bat. */
const BAT_MIN_WALL_WIDTH = 90;

/** Halloween extras on a wall face: small webs in the corners and a bat in the middle of long walls. */
function paintHalloweenExtras(ctx: CanvasRenderingContext2D, wall: FaceWall, run: GarlandRun): void {
  // small webs in the corners; they do not cover the equipment
  ctx.strokeStyle = '#d6bfdd';
  ctx.lineWidth = 1;
  for (const side of [1, -1]) paintCornerWeb(ctx, side === 1 ? run.start : run.end, run.y, side);
  if (wall.w > BAT_MIN_WALL_WIDTH) {
    const bat = propSprite('bat');
    ctx.drawImage(bat.canvas, Math.round(wall.x + wall.w / 2 - bat.ax), run.y + 18 - bat.ay);
  }
}

/** Ornaments high on the wall, away from the screens and signs. The doorways stay free. */
export function decorateSeasonalWall(ctx: CanvasRenderingContext2D, theme: SeasonalTheme, wall: WallSegment): void {
  if (theme === 'none' || wall.kind !== 'face') return;
  ctx.save();
  const run = garlandRun(wall);
  paintGarland(ctx, theme, wall, run);
  if (theme === 'halloween') paintHalloweenExtras(ctx, wall, run);
  ctx.restore();
}

/** Garlands on the elevator frames (without covering the animated door). */
export function decorateElevator(ctx: CanvasRenderingContext2D, theme: SeasonalTheme, x: number, y: number): void {
  const palette = paletteOf(theme);
  if (!palette) return;
  const sprite = propSprite(palette.elevatorProp);
  ctx.drawImage(sprite.canvas, Math.round(x - sprite.ax), Math.round(y - 19 - sprite.ay));
}
