// Speech and activity bubbles over the characters' heads: pooling, sizing, dodging and painting.
import type { Character } from '../sim/character.module';
import type { BubbleSpec } from './overlay-bubble-specs.module';
import type { Box } from './overlay-shapes.util';
import { ALERT_MAX_W, BUBBLE_FONT, BUBBLE_H, BUBBLE_MAX_W, SAY_FONT, SAY_H, SAY_MAX_W, TONE_COLORS } from './overlay-style.data';
import { iconLift } from './overlay-text.util';
import type { Bubble, OverlayEnv } from './overlay-types.type';
import type { HeadInfo } from './renderer.component';

/** Corner radius of a bubble. */
const BUBBLE_RADIUS = 7;
/** Half-width of the bubble tail. */
const TAIL_HALF = 4.5;
/** Pulse amplitude of the alert bubble. */
const ALERT_PULSE = 0.035;

/** Creates, places and paints the bubbles; the objects are reused between frames (no allocation in the hot path). */
export class BubbleLayer {
  private readonly pool: Bubble[] = [];
  private used = 0;

  constructor(private readonly env: OverlayEnv) {}

  /** Starts a frame: every pooled bubble is free again. */
  reset(): void {
    this.used = 0;
  }

  /** A pooled bubble filled with the given character, head and spec. */
  take(character: Character, head: HeadInfo, spec: BubbleSpec): Bubble {
    let bubble = this.pool[this.used];
    if (!bubble) {
      bubble = {
        type: 'bubble',
        ch: character,
        head,
        ...spec,
        chip: false,
        extraLift: 0,
        x: 0,
        y: 0,
        w: 0,
        h: 0,
        fitted: '',
        lifted: false,
      };
      this.pool[this.used] = bubble;
    } else {
      Object.assign(bubble, spec, { ch: character, head, chip: false, extraLift: 0, lifted: false });
    }
    this.used++;
    return bubble;
  }

  /** Computes the bubble box (full or icon only) at the base position over the head. */
  private layout(bubble: Bubble): void {
    const { camera, space } = this.env;
    // above the head icon (when there is one), which is drawn in world space
    const lift = Math.max(1, iconLift(this.env.sim, bubble.ch)) * space.zoom + bubble.extraLift;
    this.size(bubble);
    bubble.x = Math.max(4, Math.min(camera.viewW - bubble.w - 4, Math.round(space.toScreenX(bubble.head.x) - bubble.w / 2)));
    bubble.y = Math.round(space.toScreenY(bubble.head.y) - lift - bubble.h - 6);
  }

  /** Width, height and fitted text of the bubble. */
  private size(bubble: Bubble): void {
    const { text } = this.env;
    const say = bubble.tone === 'say';
    const iconW = bubble.icon && !say ? text.measure(BUBBLE_FONT, bubble.icon) + 4 : 0;
    if (bubble.chip || !bubble.text) {
      bubble.fitted = '';
      bubble.w = Math.round(Math.max(20, (say ? text.measure(BUBBLE_FONT, bubble.icon) + 4 : iconW) + 10));
    } else if (say) {
      bubble.fitted = text.fit(SAY_FONT, bubble.text, SAY_MAX_W - 14);
      bubble.w = Math.round(Math.min(SAY_MAX_W, text.measure(SAY_FONT, bubble.fitted) + 14));
    } else {
      const maxW = bubble.tone === 'alert' ? ALERT_MAX_W : BUBBLE_MAX_W;
      bubble.fitted = text.fit(BUBBLE_FONT, bubble.text, maxW - 16 - iconW);
      bubble.w = Math.round(Math.min(maxW, text.measure(BUBBLE_FONT, bubble.fitted) + iconW + 14));
    }
    bubble.h = say && !bubble.chip ? SAY_H : BUBBLE_H;
  }

  /** Places the bubble without covering what is already on screen. Returns false when it must disappear. */
  place(bubble: Bubble): boolean {
    const { slots } = this.env;
    this.layout(bubble);
    if (!slots.overlaps(bubble.x, bubble.y, bubble.w, bubble.h)) {
      slots.place(bubble.x, bubble.y, bubble.w, bubble.h);
      return true;
    }
    if (bubble.tone === 'alert') {
      this.placeAlert(bubble);
      return true;
    }
    if (bubble.chip) return false;
    // does not fit with text: try only the icon, in the same spot
    bubble.chip = true;
    this.layout(bubble);
    if (slots.overlaps(bubble.x, bubble.y, bubble.w, bubble.h)) return false;
    slots.place(bubble.x, bubble.y, bubble.w, bubble.h);
    return true;
  }

  /** The alert never disappears: it goes one step up (long tail down to the head) or stays on top. */
  private placeAlert(bubble: Bubble): void {
    const { slots } = this.env;
    const raisedY = bubble.y - bubble.h - 6;
    if (!slots.overlaps(bubble.x, raisedY, bubble.w, bubble.h)) {
      bubble.y = raisedY;
      bubble.lifted = true;
    }
    slots.place(bubble.x, bubble.y, bubble.w, bubble.h);
  }

  /** Paints one bubble: connector, shadow, body with tail and content. */
  draw(bubble: Bubble, now: number): void {
    const { ctx, space } = this.env;
    const headX = space.toScreenX(bubble.head.x);
    const pulse = bubble.tone === 'alert' ? 1 + Math.sin(now / 160) * ALERT_PULSE : 1;
    ctx.save();
    ctx.globalAlpha = bubble.alpha;
    if (bubble.lifted) this.drawConnector(bubble, headX);
    if (pulse !== 1) {
      ctx.translate(headX, bubble.y + bubble.h);
      ctx.scale(pulse, pulse);
      ctx.translate(-headX, -(bubble.y + bubble.h));
    }
    this.paintBody(bubble, headX);
    this.paintContent(bubble);
    ctx.restore();
  }

  /** Line to the normal tail position (the bubble went up to dodge another). */
  private drawConnector(bubble: Bubble, headX: number): void {
    const { ctx } = this.env;
    const { x, y, w, h } = bubble;
    const connectorX = Math.max(x + 8, Math.min(x + w - 8, Math.round(headX)));
    ctx.strokeStyle = TONE_COLORS[bubble.tone].border;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(connectorX + 0.5, y + h);
    ctx.lineTo(connectorX + 0.5, y + 2 * h + 11);
    ctx.stroke();
  }

  /** Shadow, rounded body and tail. */
  private paintBody(bubble: Bubble, headX: number): void {
    const { ctx } = this.env;
    const { x, y, w, h } = bubble;
    const { bg: background, border } = TONE_COLORS[bubble.tone];
    const tailX = Math.max(x + 8, Math.min(x + w - 8, Math.round(headX)));
    ctx.fillStyle = 'rgba(16,20,32,0.22)';
    ctx.beginPath();
    ctx.roundRect(x, y + 2, w, h, BUBBLE_RADIUS);
    ctx.fill();
    ctx.fillStyle = background;
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, BUBBLE_RADIUS);
    ctx.fill();
    ctx.stroke();
    this.paintTail(tailX, { x, y, w, h }, background);
  }

  /** The triangle under the bubble: filled, outlined, and the seam with the body painted over. */
  private paintTail(tailX: number, box: Box, background: string): void {
    const { ctx } = this.env;
    const bottom = box.y + box.h;
    ctx.beginPath();
    ctx.moveTo(tailX - TAIL_HALF, bottom - 1);
    ctx.lineTo(tailX, bottom + 5);
    ctx.lineTo(tailX + TAIL_HALF, bottom - 1);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(tailX - TAIL_HALF, bottom - 0.5);
    ctx.lineTo(tailX, bottom + 5);
    ctx.lineTo(tailX + TAIL_HALF, bottom - 0.5);
    ctx.stroke();
    ctx.fillStyle = background;
    ctx.fillRect(tailX - 4, bottom - 2, 8, 2);
  }

  /** Text, icon or speech inside the bubble. */
  private paintContent(bubble: Bubble): void {
    const { ctx, text } = this.env;
    const { x, y, w, h } = bubble;
    const say = bubble.tone === 'say' && !bubble.chip;
    ctx.font = say ? SAY_FONT : BUBBLE_FONT;
    ctx.fillStyle = TONE_COLORS[bubble.tone].fg;
    if (say && bubble.fitted) {
      this.fillCentered(bubble.fitted, x + w / 2, y + h / 2 + 1);
    } else if (bubble.chip || !bubble.fitted) {
      this.fillCentered(bubble.icon || '…', x + w / 2, y + h / 2 + 1);
    } else {
      let textX = x + 7;
      if (bubble.icon) {
        ctx.fillText(bubble.icon, textX, y + h / 2 + 1);
        textX += text.measure(BUBBLE_FONT, bubble.icon) + 4;
      }
      ctx.fillText(bubble.fitted, textX, y + h / 2 + 1);
    }
  }

  /** Writes the text centered on x. */
  private fillCentered(content: string, x: number, y: number): void {
    const { ctx } = this.env;
    ctx.textAlign = 'center';
    ctx.fillText(content, x, y);
    ctx.textAlign = 'left';
  }
}
