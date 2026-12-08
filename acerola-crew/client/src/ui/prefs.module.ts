// UI preferences, persisted in localStorage ('crew:prefs').
// Pure: the storage is injected (testable in node).
import { DEFAULT_SOUND_SETTINGS, sanitizeSoundSettings, type SoundSettings } from '../audio/scheduler.module';
import type { Dismissal } from './dismiss.util';
import type { CoreLayout, DaylightMode, WorldOptions } from '../world/api.module';
import { DEFAULT_WORLD_OPTIONS } from '../world/api.module';

/** localStorage key under which the preferences are saved. */
export const PREFS_KEY = 'crew:prefs';

/** Most hidden accounts kept. */
const MAX_HIDDEN_ACCOUNTS = 20;
/** Most dismissals kept (the most recent ones). */
const MAX_DISMISSALS = 50;

/** Everything the user can set in the interface; this is the shape saved under `PREFS_KEY`. */
export interface UiPrefs {
  showNames: boolean;
  bubbles: WorldOptions['bubbles'];
  liveliness: WorldOptions['liveliness'];
  /** Day/night cycle: automatic (local time), always day or always night. */
  daylight: DaylightMode;
  theme: NonNullable<WorldOptions['theme']>;
  /** Common rooms: full or compact (applies when the page reloads). */
  coreLayout: CoreLayout;
  /** Power saving: office drawn at density 1 (off by default). */
  powerSave: boolean;
  /** Synthesized sounds (master switch; off by default). */
  sound: boolean;
  /** Master volume and sound categories. */
  sounds: SoundSettings;
  /** Browser Notification for alerts while the tab is hidden. */
  browserNotifications: boolean;
  /** Toast when a usage window (5 h or week) of an account reaches 80% and 95%. */
  quotaAlerts: boolean;
  sidebarOpen: boolean;
  feedOpen: boolean;
  /** Task list open at the foot of the terminal (collapsed, only the count and the current step show). */
  termTasksOpen: boolean;
  /** Accounts hidden in the sidebar (AccountInfo.id). */
  hiddenAccounts: string[];
  /** Dismissed agents: they leave the office of this page until the session does something new (see ui/dismiss.util.ts). */
  dismissedAgents: Dismissal[];
  /** Crew World: notice when the first visitor enters your building (on every connection). On by default. */
  worldVisitNotify: boolean;
}

/** The preferences of a user who never changed anything. */
export const DEFAULT_PREFS: UiPrefs = {
  showNames: DEFAULT_WORLD_OPTIONS.showNames,
  bubbles: DEFAULT_WORLD_OPTIONS.bubbles,
  liveliness: DEFAULT_WORLD_OPTIONS.liveliness,
  daylight: 'auto',
  theme: 'auto',
  coreLayout: 'full',
  powerSave: false,
  sound: false,
  sounds: DEFAULT_SOUND_SETTINGS,
  browserNotifications: false,
  quotaAlerts: true,
  sidebarOpen: true,
  feedOpen: true,
  termTasksOpen: true,
  hiddenAccounts: [],
  dismissedAgents: [],
  worldVisitNotify: true,
};

/** The part of `Storage` the preferences use. */
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** A raw saved object read as a loose record. */
type RawRecord = Record<string, unknown>;

const BUBBLES_VALUES = ['all', 'important', 'none'] as const;
const LIVELINESS_VALUES = ['calm', 'normal', 'lively'] as const;
const DAYLIGHT_VALUES = ['auto', 'day', 'night'] as const;
const THEME_VALUES = ['auto', 'none', 'christmas', 'halloween'] as const;
const CORE_LAYOUT_VALUES = ['full', 'compact'] as const;

const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
const bool = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);

/** Looks and world behavior preferences. */
function sanitizeWorldPrefs(
  raw: RawRecord,
): Pick<UiPrefs, 'showNames' | 'bubbles' | 'liveliness' | 'daylight' | 'theme' | 'coreLayout' | 'powerSave'> {
  const defaults = DEFAULT_PREFS;
  // old preferences: the "day and night" switch turned off becomes "always day"
  const legacyDaylight = raw.dayNight === false ? 'day' : defaults.daylight;
  return {
    showNames: bool(raw.showNames, defaults.showNames),
    bubbles: oneOf(raw.bubbles, BUBBLES_VALUES, defaults.bubbles),
    liveliness: oneOf(raw.liveliness, LIVELINESS_VALUES, defaults.liveliness),
    daylight: oneOf(raw.daylight, DAYLIGHT_VALUES, legacyDaylight),
    theme: oneOf(raw.theme, THEME_VALUES, defaults.theme),
    coreLayout: oneOf(raw.coreLayout, CORE_LAYOUT_VALUES, defaults.coreLayout),
    powerSave: bool(raw.powerSave, defaults.powerSave),
  };
}

/** Sound and alert preferences. */
function sanitizeAlertPrefs(raw: RawRecord): Pick<UiPrefs, 'sound' | 'sounds' | 'browserNotifications' | 'quotaAlerts'> {
  const defaults = DEFAULT_PREFS;
  return {
    sound: bool(raw.sound, defaults.sound),
    sounds: sanitizeSoundSettings(raw.sounds),
    browserNotifications: bool(raw.browserNotifications, defaults.browserNotifications),
    quotaAlerts: bool(raw.quotaAlerts, defaults.quotaAlerts),
  };
}

/** Which panels are open. */
function sanitizePanelPrefs(raw: RawRecord): Pick<UiPrefs, 'sidebarOpen' | 'feedOpen' | 'termTasksOpen'> {
  const defaults = DEFAULT_PREFS;
  return {
    sidebarOpen: bool(raw.sidebarOpen, defaults.sidebarOpen),
    feedOpen: bool(raw.feedOpen, defaults.feedOpen),
    termTasksOpen: bool(raw.termTasksOpen, defaults.termTasksOpen),
  };
}

/** Hidden accounts, dismissed agents and the Crew World notice. */
function sanitizeListPrefs(raw: RawRecord): Pick<UiPrefs, 'hiddenAccounts' | 'dismissedAgents' | 'worldVisitNotify'> {
  return {
    hiddenAccounts: hiddenAccountsOf(raw.hiddenAccounts),
    dismissedAgents: dismissals(raw.dismissedAgents),
    worldVisitNotify: bool(raw.worldVisitNotify, DEFAULT_PREFS.worldVisitNotify),
  };
}

/** Hidden accounts saved: only the strings (at most 20). */
function hiddenAccountsOf(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string').slice(0, MAX_HIDDEN_ACCOUNTS) : [];
}

/** Validates field by field: unknown or corrupted values fall back to the default. */
export function sanitizePrefs(raw: unknown): UiPrefs {
  const record = raw && typeof raw === 'object' ? (raw as RawRecord) : {};
  return { ...sanitizeWorldPrefs(record), ...sanitizeAlertPrefs(record), ...sanitizePanelPrefs(record), ...sanitizeListPrefs(record) };
}

/** Saved dismissals: only the entries with a valid id and time (at most 50, the most recent). */
function dismissals(raw: unknown): Dismissal[] {
  if (!Array.isArray(raw)) return [];
  const out: Dismissal[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as RawRecord;
    if (typeof entry.id !== 'string' || !entry.id || typeof entry.at !== 'number' || !Number.isFinite(entry.at)) continue;
    out.push({ id: entry.id, at: entry.at });
  }
  return out.slice(-MAX_DISMISSALS);
}

/** Reads the saved preferences; with no storage, nothing saved or a damaged value, the defaults. */
export function loadPrefs(storage: StorageLike | null): UiPrefs {
  if (!storage) return { ...DEFAULT_PREFS };
  try {
    const raw = storage.getItem(PREFS_KEY);
    return sanitizePrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

/** Saves the preferences; a full or blocked storage is ignored. */
export function savePrefs(storage: StorageLike | null, prefs: UiPrefs): void {
  if (!storage) return;
  try {
    storage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage full or blocked (private tab): the preferences only last for this session.
  }
}

/** The part of the preferences the world (canvas) consumes. */
export function worldOptionsFrom(prefs: UiPrefs): Partial<WorldOptions> {
  return {
    showNames: prefs.showNames,
    bubbles: prefs.bubbles,
    liveliness: prefs.liveliness,
    dayNight: prefs.daylight !== 'day',
    daylight: prefs.daylight,
    theme: prefs.theme,
    powerSave: prefs.powerSave,
  };
}

/** localStorage, guarded against browsers that throw when it is accessed. */
export function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
