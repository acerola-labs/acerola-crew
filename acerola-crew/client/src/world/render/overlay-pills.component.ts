// Room name pills, core area pills and the texts written on the signs.
import type { RoomActivity } from '../sim/behavior.module';
import type { RoomState } from '../sim/room-state.module';
import { accountDot, circlePath, type Box } from './overlay-shapes.util';
import { ACTIVITY_COLORS, CORE_FONT, CORE_FONT_SMALL, LABEL_FONT, ROOM_FONT, signFont } from './overlay-style.data';
import type { OverlayEnv } from './overlay-types.type';

/** Where a pill is anchored (the bottom center of the pill sits just above this point) and how wide it may get. */
export interface PillAnchor {
  cx: number;
  cy: number;
  maxW: number;
}

/** A text to write on a sign: the sign box, the colors to use and the accounts present in the room. */
export interface SignText {
  text: string;
  box: Box;
  dark: boolean;
  accounts: string[];
}

/** What a room pill shows, already measured. */
interface RoomPillLayout {
  text: string;
  dots: string[];
  countText: string;
  countW: number;
  compact: boolean;
  textW: number;
  w: number;
}

/** Height of a room pill. */
const ROOM_PILL_H = 22;
/** Height of a core pill. */
const CORE_PILL_H = 18;
/** Corner radius of the room pill. */
const ROOM_PILL_RADIUS = 7;
/** Width of each account dot slot of a room pill. */
const DOT_SLOT = 10;
/** Fixed width of the room pill besides the text, dots and count. */
const PILL_PADDING = 18;
/** Widest a room name may get in the pill. */
const ROOM_NAME_MAX_W = 180;
/** Smallest font size of a sign text. */
const SIGN_MIN_FONT = 7;
/** Largest font size of a sign text. */
const SIGN_MAX_FONT = 18;

/** Paints the pills and the sign texts. */
export class PillPainter {
  constructor(private readonly env: OverlayEnv) {}

  /** Writes the name on its sign (shrinking the font down to 7px) and the account dots beside it. */
  drawSignText(sign: SignText): void {
    const { ctx } = this.env;
    const { x, y, w, h } = sign.box;
    let size = Math.min(SIGN_MAX_FONT, Math.max(SIGN_MIN_FONT, Math.floor(h * 0.72)));
    let font = signFont(size);
    while (size > SIGN_MIN_FONT && this.env.text.measure(font, sign.text) > w - 4) {
      size--;
      font = signFont(size);
    }
    const fitted = this.env.text.fit(font, sign.text, w - 4);
    ctx.font = font;
    ctx.textAlign = 'center';
    const cx = Math.round(x + w / 2);
    const cy = Math.round(y + h / 2) + 0.5;
    ctx.fillStyle = sign.dark ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.45)';
    ctx.fillText(fitted, cx, cy + 1);
    ctx.fillStyle = sign.dark ? '#f5f1e6' : '#26303e';
    ctx.fillText(fitted, cx, cy);
    ctx.textAlign = 'left';
    this.drawSignAccounts(sign);
  }

  /** Dots in the account color, at the corner of the sign. */
  private drawSignAccounts(sign: SignText): void {
    const { ctx, sim } = this.env;
    const { x, y, w, h } = sign.box;
    const radius = Math.max(2.5, Math.min(4, h * 0.22));
    let dx = x + w + radius + 3;
    for (const id of sign.accounts) {
      const account = sim.accounts.get(id);
      if (!account) continue;
      accountDot(ctx, { x: dx, y: y + h / 2, r: radius }, account);
      ctx.beginPath();
      circlePath(ctx, { x: dx, y: y + h / 2, r: radius });
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(20,24,36,0.65)';
      ctx.stroke();
      dx += radius * 2 + 2;
    }
  }

  /** Floating name pill of a room: activity bar, name, account dots and head count. */
  drawRoomPill(room: RoomState, anchor: PillAnchor, now: number): void {
    const { ctx, slots } = this.env;
    const layout = this.layoutRoomPill(room, anchor.maxW);
    const h = ROOM_PILL_H;
    const box = { x: Math.round(anchor.cx - layout.w / 2), y: Math.round(anchor.cy - h - 4), w: layout.w, h };
    ctx.save();
    ctx.globalAlpha = room.lightOn ? 1 : 0.8;
    this.paintPillBody(box);
    this.drawActivityBar(room.activity, box, now);
    this.paintPillContent(room, layout, box);
    ctx.restore();
    slots.place(box.x, box.y, box.w, box.h);
  }

  /** Measures what fits: with little room the name beats the count and dots; without room for 3 letters it turns compact. */
  private layoutRoomPill(room: RoomState, maxW: number): RoomPillLayout {
    const { sim, text: meter } = this.env;
    const name = room.info.name;
    let dots = room.accounts.filter((id) => sim.accounts.has(id));
    const count = this.headCount(room.id);
    let countText = count > 0 ? String(count) : '';
    let countW = countText ? meter.measure(LABEL_FONT, countText) + 14 : 0;
    let text = meter.fit(ROOM_FONT, name, Math.min(ROOM_NAME_MAX_W, maxW - (PILL_PADDING + dots.length * DOT_SLOT + countW)));
    if (text.length < Math.min(7, name.length)) {
      const alone = meter.fit(ROOM_FONT, name, maxW - PILL_PADDING);
      if (alone.length >= 4) {
        text = alone;
        dots = [];
        countText = '';
        countW = 0;
      }
    }
    // Only turns into a compact pill when the name had to be cut (short names like "app" fit whole).
    const compact = text !== name && text.length < 4;
    const textW = compact ? 0 : meter.measure(ROOM_FONT, text);
    const extras = PILL_PADDING + dots.length * DOT_SLOT + countW;
    const w = Math.round(compact ? Math.max(12, 10 + countW + dots.length * DOT_SLOT) : textW + extras);
    return { text, dots, countText, countW, compact, textW, w };
  }

  /** How many characters are in the room and not leaving. */
  private headCount(roomId: string): number {
    let count = 0;
    for (const character of this.env.sim.chars.values()) if (character.roomId === roomId && !character.leaving) count++;
    return count;
  }

  /** Drop shadow and dark body of a pill. */
  private paintPillBody(box: Box): void {
    const { ctx } = this.env;
    const { x, y, w, h } = box;
    ctx.fillStyle = 'rgba(16,20,32,0.28)';
    ctx.beginPath();
    ctx.roundRect(x, y + 2, w, h, ROOM_PILL_RADIUS);
    ctx.fill();
    ctx.fillStyle = 'rgba(22,27,40,0.9)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, ROOM_PILL_RADIUS);
    ctx.fill();
  }

  /** Name, account dots and head count inside the pill. */
  private paintPillContent(room: RoomState, layout: RoomPillLayout, box: Box): void {
    const { ctx, sim } = this.env;
    const { x, y, h } = box;
    let dx = x + 10;
    if (!layout.compact) {
      ctx.font = ROOM_FONT;
      ctx.fillStyle = room.activity === 'rest' ? '#aab2c2' : '#f3f5fa';
      ctx.fillText(layout.text, x + 10, y + h / 2 + 1);
      dx = x + 10 + layout.textW + 8;
    }
    for (const id of layout.dots) {
      accountDot(ctx, { x: dx + 3, y: y + h / 2, r: 3.5 }, sim.accounts.get(id)!);
      dx += DOT_SLOT;
    }
    if (!layout.countText) return;
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.roundRect(dx + 2, y + 4, layout.countW - 4, h - 8, 5);
    ctx.fill();
    ctx.font = LABEL_FONT;
    ctx.fillStyle = '#dfe5f2';
    ctx.fillText(layout.countText, dx + 7, y + h / 2 + 0.5);
  }

  /** State strip at the left of the pill: green pulsing (working), orange blinking (needs you), gray (rest). */
  private drawActivityBar(activity: RoomActivity, box: Box, now: number): void {
    const { ctx } = this.env;
    const wave = 0.5 + 0.5 * Math.sin(now / (activity === 'waiting' ? 160 : 450));
    ctx.save();
    ctx.fillStyle = ACTIVITY_COLORS[activity];
    if (activity === 'waiting') ctx.globalAlpha *= 0.45 + 0.55 * wave;
    else if (activity === 'busy') ctx.globalAlpha *= 0.75 + 0.25 * wave;
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, 5, box.h, [7, 0, 0, 7]);
    ctx.fill();
    ctx.restore();
  }

  /** Floating name pill of a core area (reception, restrooms, pantry, lounge). */
  drawCorePill(name: string, anchor: PillAnchor): void {
    const { ctx, slots, text: meter } = this.env;
    const room = anchor.maxW - 14;
    // a slightly smaller font before cutting the name
    const font = meter.measure(CORE_FONT, name) <= room ? CORE_FONT : CORE_FONT_SMALL;
    const text = meter.fit(font, name, room);
    if (text.length < 3) return;
    const w = Math.round(meter.measure(font, text) + 14);
    const h = CORE_PILL_H;
    const x = Math.round(anchor.cx - w / 2);
    const y = Math.round(anchor.cy - h - 4);
    ctx.fillStyle = 'rgba(22,27,40,0.62)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 6);
    ctx.fill();
    ctx.font = font;
    ctx.fillStyle = '#e8ecf5';
    ctx.fillText(text, x + 7, y + h / 2 + 1);
    slots.place(x, y, w, h);
  }
}
