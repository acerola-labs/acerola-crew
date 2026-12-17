// The random variations of a project room, drawn from its seed, and the color helper used by the room decoration.
import { mulberry32 } from '../../../../../shared/hash.util';

/** Meeting corner (extra seats for subagents). */
export type MeetingStyle = 'table' | 'round' | 'lounge';
/** Corner of the lower part of the room (rows 9-10). */
export type CornerStyle = 'rest' | 'print' | 'green' | 'standdesk' | 'stands';

/** Variations drawn from the seed (exported for tests). */
export interface RoomVariant {
  mirror: boolean;
  meeting: MeetingStyle;
  left: CornerStyle;
  right: CornerStyle;
}

const VARIANT_SEED_SALT = 0x7a11;
/** Meeting style by the roll of the dice: the first entry whose limit is above the roll wins. */
const MEETING_BY_ROLL: readonly { below: number; style: MeetingStyle }[] = [
  { below: 0.45, style: 'table' },
  { below: 0.78, style: 'round' },
  { below: Infinity, style: 'lounge' },
];
const LEFT_CORNERS: readonly CornerStyle[] = ['rest', 'print', 'green'];
const RIGHT_CORNERS: readonly CornerStyle[] = ['standdesk', 'stands', 'green'];
/** Corner used on the right when the draw repeats the left one. */
const FALLBACK_CORNER: CornerStyle = 'stands';
const HEX_COLOR = /^#?([0-9a-f]{6})$/i;
const BYTE_MAX = 255;

/** Lightens (amount > 0) or darkens (amount < 0) a hex color; anything that is not a hex color comes back unchanged. */
export function shade(hex: string, amount: number): string {
  const match = HEX_COLOR.exec(hex.trim());
  if (!match) return hex;
  const packed = parseInt(match[1], 16);
  const adjust = (channel: number) =>
    Math.max(0, Math.min(BYTE_MAX, Math.round(channel + (amount > 0 ? (BYTE_MAX - channel) * amount : channel * amount))));
  const red = adjust((packed >> 16) & BYTE_MAX);
  const green = adjust((packed >> 8) & BYTE_MAX);
  const blue = adjust(packed & BYTE_MAX);
  return `#${((red << 16) | (green << 8) | blue).toString(16).padStart(6, '0')}`;
}

/** Draws the variations of a room (deterministic from the seed). */
export function roomVariant(seed: number): RoomVariant {
  const rng = mulberry32((seed ^ VARIANT_SEED_SALT) >>> 0);
  const mirror = rng() < 0.5;
  const meetingRoll = rng();
  const meeting = MEETING_BY_ROLL.find((entry) => meetingRoll < entry.below)!.style;
  const left = LEFT_CORNERS[Math.floor(rng() * LEFT_CORNERS.length) % LEFT_CORNERS.length];
  const drawnRight = RIGHT_CORNERS[Math.floor(rng() * RIGHT_CORNERS.length) % RIGHT_CORNERS.length];
  return { mirror, meeting, left, right: drawnRight === left ? FALLBACK_CORNER : drawnRight };
}
