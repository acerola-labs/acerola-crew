/** Colour of the ring under the selected character. */
const SELECTED_RING = '#7fe3ff';
/** Colour of the ring under the character the pointer is over. */
const HOVER_RING = '#ffffff';
/** Colour and length (ms) of the pulsing ring under someone who needs you. */
const ALERT_RING = { color: '#ffb11f', periodMs: 1100 } as const;

/** Where a ring goes and how it looks. */
interface RingStyle {
  x: number;
  y: number;
  color: string;
  now: number;
  /** A selected ring breathes and is brighter; a hover ring is steady and fainter. */
  pulse: boolean;
}

/** A ring on the floor under the feet. */
function drawRing(ctx: CanvasRenderingContext2D, ring: RingStyle): void {
  const breathe = ring.pulse ? 1 + Math.sin(ring.now / 220) * 0.08 : 1;
  ctx.save();
  ctx.globalAlpha *= ring.pulse ? 0.95 : 0.6;
  ctx.strokeStyle = ring.color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(ring.x, ring.y, 8 * breathe, 3.5 * breathe, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** An expanding, fading ring under someone who is waiting for you. */
function drawAlertRing(ctx: CanvasRenderingContext2D, spot: { x: number; y: number; now: number }): void {
  const phase = (spot.now % ALERT_RING.periodMs) / ALERT_RING.periodMs;
  ctx.save();
  ctx.strokeStyle = ALERT_RING.color;
  ctx.lineWidth = 1.5;
  ctx.globalAlpha *= 0.9 * (1 - phase);
  ctx.beginPath();
  ctx.ellipse(spot.x, spot.y, 6 + phase * 12, 2.5 + phase * 5, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** What a character needs to pick its rings. */
export interface RingTarget {
  /** Position of the feet (world px). */
  x: number;
  y: number;
  now: number;
  /** The character is waiting for the user. */
  alerting: boolean;
  /** The character is the selected one; or the hovered one. */
  selected: boolean;
  hovered: boolean;
}

/** The rings on the floor under a character: the alert pulse, then the selection or the hover ring. */
export function drawGroundRings(ctx: CanvasRenderingContext2D, target: RingTarget): void {
  const { x, y, now } = target;
  if (target.alerting) drawAlertRing(ctx, { x, y, now });
  if (target.selected) drawRing(ctx, { x, y, now, color: SELECTED_RING, pulse: true });
  else if (target.hovered) drawRing(ctx, { x, y, now, color: HOVER_RING, pulse: false });
}
