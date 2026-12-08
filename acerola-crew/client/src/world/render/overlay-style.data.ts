// Fonts, colors and sizes of the screen-space overlay (bubbles, labels, pills, sign texts).
import type { RoomActivity } from '../sim/behavior.module';
import type { Tone } from './overlay-types.type';

// Pixelify Sans has an almost closed capital "C" (reads "Oopa" instead of "Copa") at every weight/size used on the canvas;
// world texts use the system font, which is always legible.
const UI_FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif';

/** Font of the character name labels. */
export const LABEL_FONT = `600 10.5px ${UI_FONT}`;
/** Font of the activity, alert and delivery bubbles. */
export const BUBBLE_FONT = `500 11.5px ${UI_FONT}`;
/** Font of the speech bubbles of the social circles. */
export const SAY_FONT = `500 10.5px ${UI_FONT}`;
/** Font of the floating "+10" coin texts. */
export const FLOAT_FONT = `800 12px ${UI_FONT}`;
/** Font of the account letter inside the label chip. */
export const CHIP_FONT = `700 8px ${UI_FONT}`;
/** Font of the SUB / CODEX / visitor badges on a label. */
export const BADGE_FONT = `700 8px ${UI_FONT}`;
/** Font of the room name pills. */
export const ROOM_FONT = `700 12px ${UI_FONT}`;
/** Font of the core area pills. */
export const CORE_FONT = `600 11px ${UI_FONT}`;
/** Smaller font of the core area pills, tried before cutting the name. */
export const CORE_FONT_SMALL = `600 9.5px ${UI_FONT}`;
/** Font of the conversation emoji bubbles. */
export const CHAT_FONT = `14px ${UI_FONT}`;

/** Font of a sign text at the given pixel size. */
export function signFont(size: number): string {
  return `700 ${size}px ${UI_FONT}`;
}

/** Color of the activity bar of a room pill, per activity. */
export const ACTIVITY_COLORS: Readonly<Record<RoomActivity, string>> = {
  busy: '#5ee08a',
  waiting: '#ffa94d',
  rest: '#8a93a6',
  empty: '#4a5162',
};

/** Bubble colors per tone: background, border and text. */
export const TONE_COLORS: Readonly<Record<Tone, { bg: string; border: string; fg: string }>> = {
  alert: { bg: '#ffcf4a', border: '#c58f10', fg: '#3b2a00' },
  deliver: { bg: '#e2f0ff', border: '#7aa7d9', fg: '#17324f' },
  shell: { bg: '#1d2433', border: '#4b5d7e', fg: '#b9f6b4' },
  say: { bg: '#ffffff', border: 'rgba(40,48,66,0.38)', fg: '#1d2330' },
  info: { bg: '#fffdf8', border: 'rgba(40,48,66,0.22)', fg: '#232a36' },
};

/** Maximum width of the activity bubbles. */
export const BUBBLE_MAX_W = 220;
/** Maximum width of the alert bubbles (larger: the reason is the actionable information). */
export const ALERT_MAX_W = 340;
/** Maximum width of the speech bubbles of the circles (smaller than the activity bubble). */
export const SAY_MAX_W = 170;
/** Height of the activity bubbles. */
export const BUBBLE_H = 20;
/** Height of the speech bubbles. */
export const SAY_H = 17;
/** Height of the name labels. */
export const LABEL_H = 15;
/** How long (ms) an activity change counts as recent. */
export const RECENT_MS = 4000;
/** Minimum height (CSS px) of a sign on screen to write the name on it. */
export const SIGN_MIN_PX = 14;
/** Below this zoom (overview) the activity bubbles are rationed. */
export const OVERVIEW_ZOOM = 1.8;
/** Below this zoom (whole building on a small screen) only alerts and deliveries remain, as an icon. */
export const TINY_ZOOM = 0.6;
/** Overview: activity bubbles with text per area (room, core, corridor stretch). */
export const OVERVIEW_PER_ROOM = 1;
/** Overview: activity bubbles with text on the whole screen. */
export const OVERVIEW_TOTAL = 4;
/** Below this zoom the core areas get a floating name pill instead of a sign text. */
export const CORE_PILL_MAX_ZOOM = 1.4;
/** Icon of the shell wait bubble. */
export const SHELL_BUBBLE_ICON = '⏳';
/** Background of the hollow chip of Codex accounts (the same as the panels). */
export const CODEX_CHIP_BG = '#161b26';
/** Tool badge of the labels: discreet (light glass), without anyone's color. */
export const CODEX_BADGE = 'CODEX';
