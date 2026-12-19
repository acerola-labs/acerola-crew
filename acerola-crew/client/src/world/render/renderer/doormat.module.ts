import { TILE } from '../../../art/api.type';
import { CORRIDOR_Y } from '../../constants.data';

/** Left edge, width and height of the doormat (px): in front of the glass entrance, west of the corridor. */
const MAT = { x: -1.75 * TILE, w: 1.5 * TILE, h: 2.5 * TILE } as const;
/** Colours of the doormat: border, body and the stripes. */
const MAT_COLORS = { border: '#3f4652', body: '#596170', stripe: '#4b525f' } as const;

/** The doormat in front of the glass entrance of the corridor. */
export function paintDoormat(ctx: CanvasRenderingContext2D): void {
  const top = (CORRIDOR_Y + 1.25) * TILE;
  ctx.fillStyle = MAT_COLORS.border;
  ctx.fillRect(MAT.x, top, MAT.w, MAT.h);
  ctx.fillStyle = MAT_COLORS.body;
  ctx.fillRect(MAT.x + 2, top + 2, MAT.w - 4, MAT.h - 4);
  ctx.fillStyle = MAT_COLORS.stripe;
  for (let y = top + 4; y < top + MAT.h - 4; y += 3) ctx.fillRect(MAT.x + 3, y, MAT.w - 6, 1);
}
