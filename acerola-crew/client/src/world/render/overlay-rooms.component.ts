// Everything the overlay writes about rooms: selection outline, sign texts, name pills and the GitHub effect banners.
import { tr } from '../../../../shared/i18n.module';
import { TILE } from '../../art/api.type';
import { COL_W } from '../constants.data';
import type { RoomFx } from '../sim/github.module';
import { buildAnim, type BuildAnim } from './anim.module';
import { drawFxBanner } from './github-fx.component';
import { PillPainter } from './overlay-pills.component';
import { CORE_PILL_MAX_ZOOM, SIGN_MIN_PX } from './overlay-style.data';
import type { OverlayEnv } from './overlay-types.type';
import type { AreaVis } from './scene.component';

/** Names of the core areas, shown on their pills. */
const CORE_NAMES: Record<string, string> = {
  'core:recepcao': tr('Recepção'),
  'core:banheiros': tr('Banheiros'),
  'core:copa': tr('Copa'),
  'core:lounge': tr('Lounge'),
};

/** A pill is culled when its anchor is this far (CSS px) beyond the screen horizontally. */
const PILL_CULL_X = 200;
/** A pill is culled when its anchor is this far (CSS px) beyond the screen vertically. */
const PILL_CULL_Y = 40;
/** Width kept free between neighbour pills (so they do not invade the next column). */
const PILL_GUTTER = 8;
/** Share of the animation's walls that must be built before a room pill shows up. */
const PILL_MIN_WALLS = 0.6;

/** Sign rectangle in world px. */
interface SignRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Draws the room related overlay: the selection outline, the signs and pills and the effect banners. */
export class RoomLayer {
  private readonly pills: PillPainter;

  constructor(private readonly env: OverlayEnv) {
    this.pills = new PillPainter(env);
  }

  /** Pulsing outline around the selected room. */
  drawSelection(roomId: string | null, now: number): void {
    if (!roomId) return;
    const { ctx, sim, space } = this.env;
    const room = sim.rooms.get(roomId);
    if (!room || !room.present) return;
    const rect = room.layout.rect;
    const left = space.toScreenX(rect.x * TILE);
    const top = space.toScreenY(rect.y * TILE);
    const right = space.toScreenX((rect.x + rect.w) * TILE);
    const bottom = space.toScreenY((rect.y + rect.h) * TILE);
    ctx.save();
    ctx.strokeStyle = room.theme.accent;
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = 0.85 + Math.sin(now / 300) * 0.15;
    ctx.beginPath();
    ctx.roundRect(left - 2, top - 2, right - left + 4, bottom - top + 4, 6);
    ctx.stroke();
    ctx.restore();
  }

  /** Signs and pills first: they are fixed and big; bubbles and labels dodge them. */
  drawTexts(now: number): void {
    for (const vis of this.env.renderer.areas.values()) this.drawArea(vis, now);
  }

  /** The sign text when the sign is big enough to read; otherwise the floating name pill. */
  private drawArea(vis: AreaVis, now: number): void {
    const { renderer, space } = this.env;
    const room = vis.room;
    const anim = room ? buildAnim(room.phase, room.progress(now)) : null;
    const rect = renderer.signRect(vis);
    const readable = !!rect && rect.h * space.zoom >= SIGN_MIN_PX;
    if (rect && readable) this.drawSign(vis, rect, anim);
    if (room ? readable : space.zoom >= CORE_PILL_MAX_ZOOM) return;
    this.drawPill(vis, anim, now);
  }

  /** Name written on the sign: the room's, "Crew" for the reception, nothing for the other core areas. */
  private signText(vis: AreaVis): string | null {
    if (vis.room) return vis.room.info.name;
    return vis.id === 'core:recepcao' ? 'Crew' : null;
  }

  /** True when a box of the given size at (x, y) touches the screen. */
  private onScreen(box: SignRect): boolean {
    const { camera } = this.env;
    return box.x + box.w > 0 && box.x < camera.viewW && box.y + box.h > 0 && box.y < camera.viewH;
  }

  /** True when the anchor is farther beyond the screen than a pill is worth drawing. */
  private culled(cx: number, cy: number): boolean {
    const { camera } = this.env;
    return cx < -PILL_CULL_X || cx > camera.viewW + PILL_CULL_X || cy < -PILL_CULL_Y || cy > camera.viewH + PILL_CULL_Y;
  }

  /** Writes the room (or reception) name on its sign, once the sign is fully built and on screen. */
  private drawSign(vis: AreaVis, rect: SignRect, anim: BuildAnim | null): void {
    const { renderer, space, slots } = this.env;
    const text = this.signText(vis);
    if (!text || (anim && anim.sign < 1)) return;
    const box = { x: space.toScreenX(rect.x), y: space.toScreenY(rect.y), w: rect.w * space.zoom, h: rect.h * space.zoom };
    if (!this.onScreen(box)) return;
    this.pills.drawSignText({ text, box, dark: renderer.signIsDark(vis), accounts: vis.room?.accounts ?? [] });
    slots.place(box.x, box.y, box.w, box.h);
  }

  /** The floating name pill of a room or core area, unless it is off screen or the room is not there. */
  private drawPill(vis: AreaVis, anim: BuildAnim | null, now: number): void {
    const { space } = this.env;
    const rect = vis.layout.rect;
    const cx = space.toScreenX((rect.x + rect.w / 2) * TILE);
    const cy = space.toScreenY(rect.y * TILE + 6);
    if (this.culled(cx, cy)) return;
    const anchor = { cx, cy, maxW: COL_W * TILE * space.zoom - PILL_GUTTER };
    const room = vis.room;
    if (!room) {
      if (CORE_NAMES[vis.id]) this.pills.drawCorePill(CORE_NAMES[vis.id], anchor);
      return;
    }
    // old address of a move: the name is already on the new room
    if (!room.present || room.ghost || (anim && anim.walls < PILL_MIN_WALLS)) return;
    this.pills.drawRoomPill(room, anchor, now);
  }

  /** Party/alarm banner (GitHub events) at the top of the floor of each room with an effect. */
  drawFxBanners(now: number): void {
    const effects = this.env.sim.roomFx.active;
    if (!effects.size) return;
    for (const effect of effects.values()) this.drawBanner(effect, now);
  }

  /** The banner of one room effect, unless the room is gone, the effect ended or the banner is off screen. */
  private drawBanner(effect: RoomFx, now: number): void {
    const { ctx, sim, space, text, slots } = this.env;
    const room = sim.rooms.get(effect.roomId);
    if (!room || !room.present || now >= effect.end) return;
    const rect = room.layout.rect;
    const cx = space.toScreenX((rect.x + rect.w / 2) * TILE);
    const top = space.toScreenY((rect.y + 2) * TILE) + 4;
    if (this.culled(cx, top)) return;
    const maxW = rect.w * TILE * space.zoom - 12;
    const banner = drawFxBanner(
      ctx,
      effect,
      cx,
      top,
      maxW,
      now,
      (font, str, width) => text.fit(font, str, width),
      (font, str) => text.measure(font, str),
    );
    if (banner) slots.place(banner.x, banner.y, banner.w, banner.h);
  }
}
