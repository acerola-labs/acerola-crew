// Small overlay extras over the heads: conversation emoji bubbles and the floating coin texts.
import type { Character } from '../sim/character.module';
import { circlePath } from './overlay-shapes.util';
import { CHAT_FONT, FLOAT_FONT, TINY_ZOOM } from './overlay-style.data';
import type { OverlayEnv } from './overlay-types.type';

/** Radius of the conversation bubble. */
const CHAT_RADIUS = 12;
/** Fade-out time (ms) of the conversation bubble. */
const CHAT_FADE_OUT_MS = 300;
/** Pop-in length (ms) of the conversation bubble. */
const CHAT_POP_IN_MS = 200;
/** How long (ms) the bubble stays fully shown between pop-in and fade-out. */
const CHAT_HOLD_MS = 1000;

/** Paints the conversation emoji bubbles and the floating coin texts. */
export class ExtrasPainter {
  constructor(private readonly env: OverlayEnv) {}

  /** Mini bubbles of the conversations (emoji only). */
  drawChats(now: number): void {
    const { sim, renderer } = this.env;
    for (const character of sim.chars.values()) {
      if (!character.chatEmoji || now > character.chatUntil) continue;
      const head = renderer.heads.get(character.id);
      if (head && head.visible) this.drawChat(character, head, now);
    }
  }

  /** One conversation bubble beside the head, popping in and fading out. */
  private drawChat(character: Character, head: { x: number; y: number }, now: number): void {
    const { ctx, space } = this.env;
    const left = character.chatUntil - now;
    const progress = Math.min(1, left / CHAT_FADE_OUT_MS, 1 - (left - CHAT_HOLD_MS) / CHAT_POP_IN_MS);
    const radius = CHAT_RADIUS;
    const side = character.dir === 'left' ? -1 : 1;
    const x = Math.round(space.toScreenX(head.x) + side * 12);
    const y = Math.round(space.toScreenY(head.y) - 16 - (1 - Math.min(1, progress)) * 4);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, progress));
    ctx.fillStyle = 'rgba(16,20,32,0.2)';
    ctx.beginPath();
    circlePath(ctx, { x, y: y + 1.5, r: radius });
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    circlePath(ctx, { x, y, r: radius });
    ctx.moveTo(x - side * 4, y + radius - 2);
    ctx.lineTo(x - side * 9, y + radius + 4);
    ctx.lineTo(x - side * 1, y + radius - 1);
    ctx.fill();
    ctx.font = CHAT_FONT;
    ctx.textAlign = 'center';
    ctx.fillText(character.chatEmoji, x, y + 1);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  /** "+10" rising and fading over whoever won (or "-10" over whoever lost). */
  drawFloaters(now: number): void {
    const { ctx, sim, renderer, space } = this.env;
    const floaters = sim.social.floaters;
    if (!floaters.length || space.zoom < TINY_ZOOM) return;
    ctx.save();
    ctx.font = FLOAT_FONT;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    for (const floater of floaters) {
      const head = renderer.heads.get(floater.charId);
      if (!head || !head.visible || now < floater.at) continue;
      const age = Math.min(1, (now - floater.at) / (floater.until - floater.at));
      // beside the head (the speech bubble sits on top), rising
      const x = Math.round(space.toScreenX(head.x) + 10 * space.zoom + 12);
      const y = Math.round(space.toScreenY(head.y) + 4 * space.zoom - age * 24);
      ctx.globalAlpha = age < 0.12 ? age / 0.12 : Math.max(0, 1 - Math.max(0, age - 0.6) / 0.4);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(20,24,36,0.85)';
      ctx.strokeText(floater.text, x, y);
      ctx.fillStyle = floater.color;
      ctx.fillText(floater.text, x, y);
    }
    ctx.restore();
  }
}
