// CONTRACT of the world (the office canvas) consumed by the UI (client/src/ui/**).
// Implementation: client/src/world/create-world.module.ts -> createWorld().
// Rule: changes here must be ADDITIVE.

/** What is selected in the world: an agent, a room or nothing. */
export type Selection = { type: 'agent'; id: string } | { type: 'room'; id: string } | null;

/** The user-facing options of the world; the UI changes them through `setOptions`. */
export interface WorldOptions {
  /** Show labels with the characters' names. */
  showNames: boolean;
  /** Activity bubbles: all, only the important ones (needs you, selected, recent changes) or none. */
  bubbles: 'all' | 'important' | 'none';
  /** How often idle agents wander around the office. */
  liveliness: 'calm' | 'normal' | 'lively';
  /** The camera follows the selected agent. */
  followSelected: boolean;
  /** Day/night cycle by local time (windows, lighting). */
  dayNight: boolean;
  /** (Optional, additive) Day/night cycle: automatic, always day or always night. Takes precedence over `dayNight`. */
  daylight?: DaylightMode;
  /** Visual theme: automatic (follows the calendar; see seasonalThemeFor), none, Christmas or Halloween. */
  theme?: OfficeTheme;
  /**
   * (Optional, additive) Power save: the scene is drawn at density 1 and enlarged; names and bubbles stay at the screen's
   * density. Much less CPU on screens of density 2-3.
   */
  powerSave?: boolean;
}

/** Building core: full (reception, restrooms, cafe and lounge) or compact (reception and a lounge with a cafe). */
export type CoreLayout = 'full' | 'compact';

/** Theme the renderer draws: the original office ('none') or one of the seasonal ones. */
export type SeasonalTheme = 'none' | 'christmas' | 'halloween';
/** Theme the user picks: automatic (by the calendar) or a fixed one. */
export type OfficeTheme = 'auto' | SeasonalTheme;

/** Month indexes (0-based) the automatic theme cares about. */
const OCTOBER = 9;
const NOVEMBER = 10;
const DECEMBER = 11;
/** Last day of December that is still Christmas. */
const LAST_CHRISTMAS_DAY = 26;

/**
 * Theme drawn on a date (local time). In automatic: Halloween from October 1st to 31st, Christmas from November 1st to
 * December 26th and, the rest of the year, the original office.
 */
export function seasonalThemeFor(theme: OfficeTheme | undefined, date: Date): SeasonalTheme {
  if (theme && theme !== 'auto') return theme;
  const month = date.getMonth();
  if (month === OCTOBER) return 'halloween';
  if (month === NOVEMBER || (month === DECEMBER && date.getDate() <= LAST_CHRISTMAS_DAY)) return 'christmas';
  return 'none';
}

/** Day/night cycle: follows local time, or pins day or night. */
export type DaylightMode = 'auto' | 'day' | 'night';

/** Ambient sounds the world suggests (who plays them, and whether they play, is up to the UI). */
export type SoundCueKind = 'keys' | 'elevator' | 'pingpong' | 'table' | 'arcade';

/** One ambient sound the world asks the UI to play. */
export interface SoundCue {
  kind: SoundCueKind;
  /** 0..1: proximity (zoom, off screen...). */
  gain: number;
  /** -1 (left) .. 1 (right): position on the screen. */
  pan: number;
  /** Keyboard: how many keys in the burst. */
  count?: number;
}

/** What the UI can ask of the world and listen to; the optional members are additive extensions. */
export interface WorldApi {
  /** Selects (or clears) an agent/room. `focus` moves the camera to it. */
  select(selection: Selection, options?: { focus?: boolean }): void;
  getSelection(): Selection;
  /** Fired when the selection changes (by a click on the canvas or by select()). */
  onSelect(callback: (selection: Selection) => void): () => void;
  /** Agent under the cursor (for UI tooltips). */
  onHover(callback: (agentId: string | null) => void): () => void;
  focusAgent(id: string, options?: { follow?: boolean }): void;
  focusRoom(id: string): void;
  /** Frames the whole building. */
  overview(): void;
  zoomBy(factor: number): void;
  getOptions(): WorldOptions;
  setOptions(options: Partial<WorldOptions>): void;
  /** Screen position (CSS px, relative to the viewport) right above the character's head, or null when not visible. */
  screenPositionOf(agentId: string): { x: number; y: number } | null;
  /**
   * (Optional, additive) Screen area covered by UI panels, in CSS px. The world frames (overview) and centers
   * (focusAgent/focusRoom/follow) inside the free area.
   */
  setViewInsets?(insets: Partial<ViewInsets>): void;
  /**
   * (Optional, additive) Social life of an agent present in the office: personality, coin wallet, friendships/rivalries with
   * whoever is there now and the circle they take part in. null if not there.
   */
  social?(agentId: string): AgentSocial | null;
  /**
   * (Optional, additive) Agents dismissed by the user (ui/dismiss.ts): the character leaves through the elevator, like
   * someone ending the session, and disappears. With all of a room's agents dismissed, it turns off the light and goes
   * away too. It only changes what this page draws: the session stays open and the server still counts on it.
   */
  setDismissed?(agentIds: readonly string[]): void;
  /** (Optional, additive) Right click on an office room: the room id and the click point (window px). */
  onRoomContextMenu?(callback: (roomId: string, at: { x: number; y: number }) => void): () => void;
  /** (Optional, additive) Social happenings (matches and bets) for the feed. */
  onSocialEvent?(callback: (event: SocialEvent) => void): () => void;
  /**
   * (Optional, additive) Timelapse: with `playback`, the world draws the replayed day (its clock and animation factor);
   * `null` goes back to live. Each call restarts the world from scratch (nobody walks to the desk: everyone already
   * appears in place), so call it on entering, on jumping to another point and on leaving; the next store snapshot is
   * applied as the initial load.
   */
  setPlayback?(playback: WorldPlayback | null): void;
  /**
   * (Optional, additive) Project city: with `root`, the office shows only that project's rooms (worktrees included; see
   * shared/projects.ts); null goes back to showing all of them. Restarts the world, like setPlayback.
   */
  setProject?(root: string | null): void;
  getProject?(): string | null;
  /** (Optional, additive) Ambient sounds: keyboard of whoever works in sight, elevator, circles. */
  onSound?(callback: (cue: SoundCue) => void): () => void;
  /**
   * (Optional, additive) Office off screen (the city scene is open): stops drawing and the camera keyboard; on return, the
   * simulation advances the time that passed (as with the tab in the background).
   */
  setSuspended?(suspended: boolean): void;
  /**
   * (Optional, additive) Frames-per-second cap of the drawing (0 = no cap). With the terminal open in a window the office
   * stays in sight, but at 30 fps it uses about half the CPU.
   */
  setFrameCap?(fps: number): void;
  /** Stops the world and frees everything it holds. */
  destroy(): void;
}

/** Clocks of the timelapse (see world/playback.ts). */
export interface WorldPlayback {
  /** Replayed instant (epoch ms): the sky's, the lighting's and the wall clock's time. */
  clock(): number;
  /** Animation factor (1 = real time; 0 = paused). */
  scale(): number;
}

/** Social life of an agent in the office: traits, coins, bonds and what they are doing. */
export interface AgentSocial {
  traits: { emoji: string; label: string; desc: string }[];
  /** Catchphrase (a short saying of the character). */
  catchphrase: string;
  /** Coin balance (🪙). */
  coins: number;
  /** How much they have earned working (initial balance + tasks + orders + deliveries). */
  earned: number;
  wins: number;
  losses: number;
  /** Present colleagues they have a friendship or rivalry with; `record` = [wins, losses] against them. */
  bonds: { id: string; name: string; kind: 'amizade' | 'rivalidade'; record: [number, number] | null }[];
  /** What they are doing in a circle right now ("📺 Watching football on TV with Rafaela"), or null. */
  doing: string | null;
  /** Statement: most recent movements first. */
  ledger: { at: number; delta: number; icon: string; text: string }[];
}

/** A resolved match/bet (becomes a line of the feed). */
export interface SocialEvent {
  id: string;
  at: number;
  icon: string;
  /** Protagonist (who won). */
  agentId: string;
  /** Text without the protagonist's name: "won 🪙10 from Caio at rock-paper-scissors". */
  text: string;
  /** Where it happened ("Lounge", "Copa"...). */
  place: string;
}

/** Viewport margins covered by the UI (CSS px). */
export interface ViewInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** The options the world starts with. */
export const DEFAULT_WORLD_OPTIONS: WorldOptions = {
  showNames: true,
  bubbles: 'important',
  liveliness: 'normal',
  followSelected: false,
  dayNight: true,
  theme: 'auto',
};
