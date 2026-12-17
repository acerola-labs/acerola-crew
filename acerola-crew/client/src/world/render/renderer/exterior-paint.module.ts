import { TILE, type ArtModule } from '../../../art/api.type';
import type { SeasonalTheme } from '../../api.module';
import { coreCols } from '../../constants.data';
import { slotShell, type ExteriorLayout, type SlotShell } from '../../layout/exterior.module';
import { slotAt } from '../../layout/geometry.util';
import { seasonalGroundTint } from '../seasonal/seasonal.component';
import { paintShell, toWallVis, type WallVis } from '../scene/scene.component';

/** Colour of the dashed lane markings on the street. */
const LANE_MARK_COLOR = 'rgba(255,236,170,0.75)';
/** Lane marking dash (px): where the first one starts, how long it is and the step between dashes. */
const LANE_DASH = { start: 4, length: 12, step: 24, thickness: 2 } as const;
/** The grass is made this much less saturated: it must not compete with the office. */
const GRASS_DESATURATION = 'rgba(128,128,128,0.16)';

/** The outdoor base canvas, painted in world coordinates (a translated context), and what was learned while painting it. */
export interface ExteriorCanvas {
  canvas: HTMLCanvasElement;
  /** Context of `canvas`, already translated so that world coordinates land on it. */
  ctx: CanvasRenderingContext2D;
  shells: SlotShell[];
  shellWindows: WallVis[];
}

/** Creates a canvas the size of the layout bounds whose context draws in world coordinates. */
export function createWorldCanvas(exterior: ExteriorLayout): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const bounds = exterior.bounds;
  const canvas = document.createElement('canvas');
  canvas.width = bounds.w * TILE;
  canvas.height = bounds.h * TILE;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.translate(-bounds.x * TILE, -bounds.y * TILE);
  return { canvas, ctx };
}

/** Dashed lane markings along the middle of the street. */
function paintLaneMarks(ctx: CanvasRenderingContext2D, exterior: ExteriorLayout, canvas: HTMLCanvasElement): void {
  const originX = exterior.bounds.x * TILE;
  const markY = exterior.streetY + Math.round(exterior.streetH / 2) - 1;
  ctx.fillStyle = LANE_MARK_COLOR;
  for (let x = originX + LANE_DASH.start; x < originX + canvas.width; x += LANE_DASH.step)
    ctx.fillRect(x, markY, LANE_DASH.length, LANE_DASH.thickness);
}

/** Paints the courtyard floors and walls of every slot (north and south of each column) and collects their windows. */
function paintSlotShells(art: ArtModule, ctx: CanvasRenderingContext2D, cols: number): Pick<ExteriorCanvas, 'shells' | 'shellWindows'> {
  const shells: SlotShell[] = [];
  const shellWindows: WallVis[] = [];
  for (let col = coreCols(); col < cols; col++) {
    for (const side of ['north', 'south'] as const) {
      const shell = slotShell(slotAt(col, side), col === cols - 1);
      shells.push(shell);
      paintShell(art, ctx, shell.floors, shell.walls);
      for (const opening of shell.windows) shellWindows.push(toWallVis(opening, `shell:${shell.slot}`));
    }
  }
  return { shells, shellWindows };
}

/** Grass about 15% less saturated: the lawn does not compete with the office. */
function desaturate(ctx: CanvasRenderingContext2D, exterior: ExteriorLayout): void {
  const bounds = exterior.bounds;
  ctx.save();
  try {
    ctx.globalCompositeOperation = 'saturation';
    ctx.fillStyle = GRASS_DESATURATION;
    ctx.fillRect(bounds.x * TILE, bounds.y * TILE, bounds.w * TILE, bounds.h * TILE);
  } catch {
    // a browser without the blend mode keeps the colours as they are
  }
  ctx.restore();
}

/** Paints the outdoor base: lawn and street, the courtyards of the slots and the closings of the corridor. */
export function paintExterior(art: ArtModule, request: { exterior: ExteriorLayout; cols: number; theme: SeasonalTheme }): ExteriorCanvas {
  const { exterior, cols, theme } = request;
  const { canvas, ctx } = createWorldCanvas(exterior);
  const ground = seasonalGroundTint(theme);
  const floors = exterior.floors.map((patch) => (patch.kind === 'grass' && ground ? { ...patch, tint: ground } : patch));
  paintShell(art, ctx, floors, []);
  paintLaneMarks(ctx, exterior, canvas);
  const { shells, shellWindows } = paintSlotShells(art, ctx, cols);
  desaturate(ctx, exterior);
  return { canvas, ctx, shells, shellWindows };
}
