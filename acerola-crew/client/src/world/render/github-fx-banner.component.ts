// Short GitHub banner ("PR #12 merged!" / "CI failed (main)") drawn by the overlay in screen space.
import type { RoomFx } from '../sim/github.module';
import { fxFade, reducedMotion } from './github-fx-motion.util';

const UI_FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif';
const BANNER_FONT = `800 11.5px ${UI_FONT}`;
const BANNER_H = 22;
/** Depth of the notches on both ends of the ribbon. */
const NOTCH = 6;
/** Horizontal padding around the text. */
const PADDING = 24;
/** Narrowest width that still shows text next to the emoji. */
const MIN_TEXT_WIDTH = 70;
const BADGE_RADIUS = 11;
const PENNANT_COLORS = ['#ff4d6d', '#3fa7ff', '#3ddc84', '#b06bff'];

/** Rectangle taken on screen (CSS px). */
export interface BannerRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Fits a text in a width (adding an ellipsis when needed) and measures a text, both for a given font. */
export interface BannerTextTools {
  fit: (font: string, text: string, maxW: number) => string;
  measure: (font: string, text: string) => number;
}

/** What is needed to draw one banner. */
export interface BannerSpec {
  effect: RoomFx;
  /** Horizontal center, CSS px. */
  cx: number;
  /** Top of the banner, CSS px. */
  top: number;
  /** Widest the banner may be. */
  maxW: number;
  now: number;
  text: BannerTextTools;
}

/** Fill, edge and ink colors of the banner. */
interface BannerColors {
  body: string;
  edge: string;
  ink: string;
}

/** Colors of the party ribbon (gold) or of the alarm one (red, pulsing between two tones). */
function bannerColors(party: boolean, pulse: number): BannerColors {
  if (party) return { body: '#ffcf3a', edge: '#c98a12', ink: '#3a2606' };
  return { body: pulse > 0.5 ? '#ef3340' : '#c8202e', edge: '#7a0d16', ink: '#ffffff' };
}

/** Only the emoji, on a circle (no room for text). */
function drawBadge(ctx: CanvasRenderingContext2D, badge: { cx: number; y: number; emoji: string; body: string }): BannerRect {
  const { cx, y, emoji, body } = badge;
  const radius = BADGE_RADIUS;
  ctx.fillStyle = 'rgba(16,20,32,0.25)';
  ctx.beginPath();
  ctx.arc(cx, y + radius + 1.5, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(cx, y + radius, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `13px ${UI_FONT}`;
  ctx.fillText(emoji, cx, y + radius + 1);
  ctx.restore();
  return { x: cx - radius, y, w: 2 * radius, h: 2 * radius };
}

/** Traces the notched ribbon shape, offset `dy` px down. */
function traceRibbon(ctx: CanvasRenderingContext2D, rect: BannerRect, dy: number): void {
  const { x, y, w, h } = rect;
  ctx.beginPath();
  ctx.moveTo(x, y + dy);
  ctx.lineTo(x + w, y + dy);
  ctx.lineTo(x + w - NOTCH, y + dy + h / 2);
  ctx.lineTo(x + w, y + dy + h);
  ctx.lineTo(x, y + dy + h);
  ctx.lineTo(x + NOTCH, y + dy + h / 2);
  ctx.closePath();
}

/** Colored pennants along the top edge of the party ribbon. */
function paintPennants(ctx: CanvasRenderingContext2D, rect: BannerRect): void {
  const { x, y, w } = rect;
  for (let i = 0, pennantX = x + NOTCH + 6; pennantX < x + w - NOTCH - 6; i++, pennantX += 9) {
    ctx.fillStyle = PENNANT_COLORS[i % PENNANT_COLORS.length];
    ctx.beginPath();
    ctx.moveTo(pennantX - 3, y);
    ctx.lineTo(pennantX + 3, y);
    ctx.lineTo(pennantX, y + 4);
    ctx.closePath();
    ctx.fill();
  }
}

/** The ribbon with its shadow, edge, body and (for parties) pennants, then the text. */
function drawRibbon(
  ctx: CanvasRenderingContext2D,
  ribbon: { rect: BannerRect; colors: BannerColors; party: boolean; text: string; cx: number },
): void {
  const { rect, colors, party, text, cx } = ribbon;
  ctx.fillStyle = 'rgba(16,20,32,0.28)';
  traceRibbon(ctx, rect, 2);
  ctx.fill();
  ctx.fillStyle = colors.edge;
  traceRibbon(ctx, rect, 1);
  ctx.fill();
  ctx.fillStyle = colors.body;
  traceRibbon(ctx, rect, 0);
  ctx.fill();
  if (party) paintPennants(ctx, rect);
  ctx.fillStyle = colors.ink;
  ctx.fillText(text, Math.round(cx), rect.y + rect.h / 2 + 1);
}

/**
 * Draws the party banner (gold, notched ends) or the alarm one (red) centered on `cx` with its top at `top` (CSS px): it
 * enters going down and leaves fading; the party sways a little and the alarm pulses, both still with prefers-reduced-motion.
 * Without room for the text it becomes only the emoji. Returns the rectangle taken (so the bubbles can dodge it).
 */
export function drawBanner(ctx: CanvasRenderingContext2D, spec: BannerSpec): BannerRect | null {
  const { effect, cx, top, maxW, now, text } = spec;
  const fade = fxFade(effect, now);
  if (fade <= 0) return null;
  const still = reducedMotion();
  const party = effect.kind === 'party';
  const emoji = party ? '🎉' : '🚨';
  const enter = still ? 0 : Math.max(0, 1 - (now - effect.start) / 260);
  const wave = !still && party ? Math.sin((now - effect.start) / 320) * 1.5 : 0;
  const y = Math.round(top - enter * 10 + wave);
  const label = maxW >= MIN_TEXT_WIDTH ? text.fit(BANNER_FONT, `${emoji} ${effect.text}`, maxW - PADDING - 2 * NOTCH) : '';
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.font = BANNER_FONT;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const pulse = still ? 0 : 0.5 + 0.5 * Math.sin(((now - effect.start) / 700) * Math.PI * 2);
  const colors = bannerColors(party, pulse);
  if (!label || label === '…') return drawBadge(ctx, { cx, y, emoji, body: colors.body });
  const w = Math.round(text.measure(BANNER_FONT, label) + PADDING + 2 * NOTCH);
  const rect = { x: Math.round(cx - w / 2), y, w, h: BANNER_H };
  drawRibbon(ctx, { rect, colors, party, text: label, cx });
  ctx.restore();
  return rect;
}
