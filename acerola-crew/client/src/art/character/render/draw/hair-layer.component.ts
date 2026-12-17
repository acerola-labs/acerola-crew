// The hair, drawn in two layers: the part behind the head (long hair falling past the shoulders) and the part in front of it.
import { shade } from '../../../core/color/color.module';
import type { Palette } from '../../../core/pixbuf/pixbuf.module';
import { HAIR, TEXTURED, type Tpl } from '../../hair/hair.data';
import { HEAD_X, HEAD_Y } from '../geometry.data';
import { hairPaletteFor } from '../palette.util';
import type { DrawContext } from './context.util';

/** Which layer of the hair: the one behind the head or the one in front of it. */
export type HairLayer = 'front' | 'back';

/** Cells of a textured template marked 'o' (curly hair) get light and dark flecks in a fixed pattern, so it never flickers. */
function fleckedColorKey(key: string, column: number, row: number, template: Tpl): string {
  if (key !== 'o') return key;
  const fleck = (column * 5 + (template.y + row) * 3) % 7;
  if (fleck === 0) return 'd';
  return fleck === 3 && row < template.rows.length / 2 ? 'h' : key;
}

/** Stamps a template with the fleck pattern of curly hair. */
function stampTextured(ctx: DrawContext, template: Tpl, palette: Palette, origin: readonly [number, number]): void {
  template.rows.forEach((cells, row) => {
    for (let column = 0; column < cells.length; column++) {
      if (cells[column] === '.' || cells[column] === ' ') continue;
      const key = fleckedColorKey(cells[column], column, row, template);
      ctx.buf.set(origin[0] + column, origin[1] + row, palette[key]);
    }
  });
}

/** Draws one layer of the hair of the look (a style may have no such layer, or none at all for this view). */
export function drawHairLayer(ctx: DrawContext, layer: HairLayer): void {
  const { look, colors, rig } = ctx;
  const template = HAIR[look.hairStyle]?.[rig.view]?.[layer];
  if (!template) return;
  // The 'a' cell is the hair band or bow: the bow takes the accessory color, a plain band follows the top.
  const palette: Palette = {
    ...hairPaletteFor(colors, look.hairStyle === 'buzz'),
    a: look.accessory === 'bow' ? colors.accessory.base : shade(look.top, 0.05),
  };
  const origin = [HEAD_X + template.x + rig.leanX, HEAD_Y + template.y + rig.bodyDy + rig.headDy] as const;
  if (TEXTURED.has(look.hairStyle)) stampTextured(ctx, template, palette, origin);
  else ctx.buf.stamp(template.rows, origin[0], origin[1], palette);
}
