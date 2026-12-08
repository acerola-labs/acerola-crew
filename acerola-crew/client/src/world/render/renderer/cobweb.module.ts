import { TILE, type Sprite } from '../../../art/api.type';
import type { Character } from '../../sim/character.module';
import { cobwebScale } from '../../sim/shell.module';
import type { FrameState } from './frame.type';
import type { HeadInfo } from './head-registry.module';
import { iconSprite } from './icon-queue.module';
import type { WorldServices } from './world-services.type';

/** A cobweb next to a neighbour sticks out at most this far (px) from the body. */
const WEB_MAX_OUT = 9;
/** Anyone this close (in tiles, on the same row) on one side makes that side "crowded". */
const NEIGHBOUR_REACH_TILES = 2.2;
/** Heads whose feet are within this many px vertically are on the same row. */
const SAME_ROW_PX = 10;
/** How much of the web's width is its corner, which hangs outside the body (in units of the scale). */
const WEB_CORNER = 3;

/** A person that is visible just beside `head` on the given side (-1 left, 1 right), on the same row and within about two desks? */
function neighbourAt(heads: ReadonlyMap<string, HeadInfo>, request: { head: HeadInfo; side: -1 | 1 }): boolean {
  const { head, side } = request;
  for (const other of heads.values()) {
    if (other === head || !other.visible || Math.abs(other.feetY - head.feetY) > SAME_ROW_PX) continue;
    const dx = (other.x - head.x) * side;
    if (dx > 0 && dx < NEIGHBOUR_REACH_TILES * TILE) return true;
  }
  return false;
}

/** A cobweb pinned to a shoulder (its corner, on top, sticks out of the body; mirrored on the right side). */
function drawWeb(
  ctx: CanvasRenderingContext2D,
  request: { web: Sprite; head: HeadInfo; left: boolean; scale: number; crowded: boolean },
): void {
  const { web, head, left, scale, crowded } = request;
  const w = web.canvas.width * scale;
  const h = web.canvas.height * scale;
  const out = crowded ? Math.min(w - WEB_CORNER * scale, WEB_MAX_OUT) : w - WEB_CORNER * scale;
  const y = Math.round(head.by + 2);
  if (left) {
    ctx.drawImage(web.canvas, Math.round(head.bx - out), y, w, h);
    return;
  }
  const x = Math.round(head.bx + head.bw + out - w);
  ctx.save();
  ctx.translate(x + w, y);
  ctx.scale(-1, 1);
  ctx.drawImage(web.canvas, 0, 0, w, h);
  ctx.restore();
}

/** Whether a person is sitting at their own desk waiting for a shell (the only one a web can grow on). */
function isWaitingAtDesk(person: Character): boolean {
  if (person.mode !== 'shell' || !person.shellSince || person.leaving) return false;
  return person.seated && person.atSpot === person.homeSpot;
}

/** Draws the webs of one person: one on the side without a neighbour, and a second one on the other side when napping. */
function drawWebsOf(
  ctx: CanvasRenderingContext2D,
  request: { person: Character; head: HeadInfo; heads: ReadonlyMap<string, HeadInfo>; web: Sprite; scale: number },
): void {
  const { person, head, heads, web, scale } = request;
  let left = (person.info.seed & 1) === 0;
  const busyLeft = neighbourAt(heads, { head, side: -1 });
  const busyRight = neighbourAt(heads, { head, side: 1 });
  if (left ? busyLeft && !busyRight : busyRight && !busyLeft) left = !left;
  ctx.globalAlpha = person.alpha;
  drawWeb(ctx, { web, head, left, scale, crowded: left ? busyLeft : busyRight });
  if (person.shellStage === 'nap') drawWeb(ctx, { web, head, left: !left, scale: 1, crowded: left ? busyRight : busyLeft });
}

/**
 * A cobweb in the corner of whoever waits for a shell for over 10 min (whole-number scale: 1x, then 2x at 20 min). Napping, they
 * are covered: one web on each side. The web goes to the side without a neighbour; with neighbours on both sides it covers more
 * of the person (it does not invade the next desk).
 */
export function drawCobwebs(services: WorldServices, request: { frame: FrameState; heads: ReadonlyMap<string, HeadInfo> }): void {
  const { frame, heads } = request;
  // a visit has no time from the world, so no cobwebs
  if (services.sim.visit) return;
  for (const person of services.sim.chars.values()) {
    if (!isWaitingAtDesk(person)) continue;
    const scale = cobwebScale(frame.now - person.shellSince);
    if (!scale) continue;
    const head = heads.get(person.id);
    if (!head || !head.visible) continue;
    const web = iconSprite(services.art, 'cobweb');
    if (!web) return;
    drawWebsOf(frame.ctx, { person, head, heads, web, scale });
  }
  frame.ctx.globalAlpha = 1;
}
