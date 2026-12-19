// The lanyard and the badge hanging on the chest, for characters that wear one (the office staff).
import { shade } from '../../../core/color/color.module';
import type { HeadView } from '../../hair/hair.data';
import { type DrawContext, torsoTop } from './context.util';

const BADGE_PAPER = '#f6f4ee';

/** The strap goes around the neck; from the front a badge hangs from it with a photo and a line of text. */
function lanyardFront({ buf, rig }: DrawContext, strap: string): void {
  const y = torsoTop(rig);
  for (const x of [10, 13]) {
    buf.set(x, y, strap);
    buf.set(x, y + 1, strap);
  }
  buf.set(11, y + 2, strap);
  buf.set(12, y + 2, strap);
  buf.rect(10, y + 3, 4, 3, BADGE_PAPER);
  buf.rect(10, y + 3, 4, 1, shade(strap, -0.05));
  buf.set(11, y + 4, '#7f93b3');
  buf.set(12, y + 4, '#c9d2e0');
  buf.set(13, y + 5, '#d6d3cb');
}

/** From behind only the strap shows, across the shoulders. */
function lanyardBack({ buf, rig }: DrawContext, strap: string): void {
  const y = torsoTop(rig);
  buf.hline(9, 14, y, strap);
  buf.set(9, y + 1, shade(strap, -0.1));
  buf.set(14, y + 1, shade(strap, -0.1));
}

/** In profile the strap runs diagonally and the badge hangs at the front of the chest. */
function lanyardSide({ buf, rig }: DrawContext, strap: string): void {
  const y = torsoTop(rig);
  const lean = rig.leanX;
  buf.set(11 + lean, y, strap);
  buf.set(10 + lean, y + 1, strap);
  buf.set(9 + lean, y + 2, strap);
  buf.rect(8 + lean, y + 3, 2, 3, BADGE_PAPER);
  buf.set(8 + lean, y + 3, shade(strap, -0.05));
  buf.set(9 + lean, y + 3, shade(strap, -0.05));
}

const LANYARD_VIEWS: Readonly<Record<HeadView, (ctx: DrawContext, strap: string) => void>> = {
  down: lanyardFront,
  up: lanyardBack,
  side: lanyardSide,
};

/** Draws the lanyard of the look, if it has one. */
export function drawLanyard(ctx: DrawContext): void {
  const strap = ctx.look.lanyard;
  if (strap) LANYARD_VIEWS[ctx.rig.view](ctx, strap);
}
