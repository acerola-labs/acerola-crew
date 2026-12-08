// Decides which bubble (if any) a character shows right now: waiting, delivery, speech, shell wait or activity.
import { tr } from '../../../../shared/i18n.module';
import type { WorldOptions } from '../api.module';
import type { Character } from '../sim/character.module';
import { shellAgeKey, shellBubbleAlpha, shellBubbleText, unitHash } from '../sim/shell.module';
import { RECENT_MS, SHELL_BUBBLE_ICON } from './overlay-style.data';
import { sayIcon, waitBubbleText } from './overlay-text.util';
import type { Tone } from './overlay-types.type';

/** What a bubble says and how important it is. */
export interface BubbleSpec {
  icon: string;
  text: string;
  tone: Tone;
  prio: number;
  alpha: number;
  changedAt: number;
}

/** Everything needed to decide one character's bubble. */
export interface BubbleQuery {
  ch: Character;
  now: number;
  mode: WorldOptions['bubbles'];
  selected: boolean;
  hovered: boolean;
  /** Visiting someone else's building. */
  visit: boolean;
}

/** Resolver of one kind of bubble: the spec, or null to let the next kind try. */
type SpecResolver = (query: BubbleQuery) => BubbleSpec | null;

/** Priority of the bubbles the user is pointing at. */
const PRIO_SELECTED = 80;
const PRIO_HOVERED = 75;
/** Priority of the wait (alert) bubble: the highest. */
const PRIO_ALERT = 100;
/** Priority of a delivery bubble. */
const PRIO_DELIVER = 90;
/** Priority of a speech bubble. */
const PRIO_SAY = 55;
/** Priority of a recent activity bubble and of a shell bubble that is blinking. */
const PRIO_RECENT = 50;
/** Priority of the always-on shell bubble ("all" mode). */
const PRIO_SHELL_ALWAYS = 45;
/** Priority of an old activity bubble in "all" mode. */
const PRIO_OLD = 30;
/** Fade-in and fade-out times (ms) of the delivery, speech and activity bubbles. */
const FADE = { deliverIn: 150, deliverOut: 400, sayIn: 120, sayOut: 300, activityIn: 150, activityOut: 500 } as const;
/** Time (ms) after entering the shell state in which an activity change still hides the shell bubble. */
const SHELL_SETTLE_MS = 500;
/** Spread (ms) of the shell bubble blink between characters. */
const SHELL_BLINK_SPREAD_MS = 9000;
/** Below this opacity the blinking shell bubble is not shown at all. */
const SHELL_MIN_ALPHA = 0.01;

/** Priority of a bubble for the character the user points at (selected or hovered); 0 when not pointed at. */
function pointedPrio(query: BubbleQuery): number {
  if (query.selected) return PRIO_SELECTED;
  return query.hovered ? PRIO_HOVERED : 0;
}

/** Waiting for the user: icon and the reason, always on top. */
function waitSpec(query: BubbleQuery): BubbleSpec | null {
  const { ch: character, now } = query;
  if (character.mode !== 'wait') return null;
  const text = query.visit ? tr('Esperando o dono') : waitBubbleText(character.info.waitingFor);
  return { icon: '✋', text, tone: 'alert', prio: PRIO_ALERT, alpha: 1, changedAt: now };
}

/** A delivery ("done", "sent") that is still on. */
function deliverSpec(query: BubbleQuery): BubbleSpec | null {
  const { ch: character, now } = query;
  if (!character.bubbleText || now >= character.bubbleUntil) return null;
  const alpha = Math.min(1, (now - character.bubbleAt) / FADE.deliverIn, (character.bubbleUntil - now) / FADE.deliverOut);
  return {
    icon: character.bubbleIcon,
    text: character.bubbleText,
    tone: 'deliver',
    prio: PRIO_DELIVER,
    alpha,
    changedAt: character.bubbleAt,
  };
}

/** Speech of the circles (invite, chat, cheering, bet): short and above the recent activity. */
function saySpec(query: BubbleQuery): BubbleSpec | null {
  const { ch: character, now } = query;
  if (!character.sayText || now >= character.sayUntil || character.leaving) return null;
  const alpha = Math.min(1, (now - character.sayAt) / FADE.sayIn, (character.sayUntil - now) / FADE.sayOut);
  return { icon: sayIcon(character.sayText), text: character.sayText, tone: 'say', prio: PRIO_SAY, alpha, changedAt: character.sayAt };
}

/** Text of the shell bubble, rebuilt only when the displayed time changes (not every frame). */
function shellText(character: Character, now: number, visit: boolean): string {
  // visit: only the label, no timer (no time came from the world)
  if (visit) return character.shellLabel;
  const age = now - character.shellSince;
  const key = shellAgeKey(age);
  if (key !== character.shellTextKey || !character.shellText) {
    character.shellTextKey = key;
    character.shellText = shellBubbleText(character.shellLabel, age);
  }
  return character.shellText;
}

/**
 * Bubble of whoever waits on a shell. "all" mode: always; "important": on entering the state and then for 4 s every ~30 s;
 * selected/hovered: always. A new activity (e.g. the end of one of the shells) takes the turn while it is recent.
 */
function shellSpec(query: BubbleQuery): BubbleSpec | null {
  const { ch: character, now } = query;
  const pointed = pointedPrio(query);
  if (character.mode !== 'shell' || character.shellSince <= 0 || character.leaving) return null;
  const recent = now - character.activityChangedAt < RECENT_MS && character.activityChangedAt > character.shellEnteredAt + SHELL_SETTLE_MS;
  if (recent && !pointed) return null;
  const base = {
    icon: SHELL_BUBBLE_ICON,
    text: shellText(character, now, query.visit),
    tone: 'shell' as const,
    alpha: 1,
    changedAt: character.shellEnteredAt,
  };
  if (pointed) return { ...base, prio: pointed };
  if (query.mode === 'all') return { ...base, prio: PRIO_SHELL_ALWAYS };
  // each character at its own pace (the bubbles of a room do not blink together)
  const alpha = shellBubbleAlpha(now - character.shellEnteredAt, unitHash(character.info.seed, 0, 3) * SHELL_BLINK_SPREAD_MS);
  return alpha > SHELL_MIN_ALPHA ? { ...base, prio: PRIO_RECENT, alpha } : null;
}

/** The current activity: always for the pointed-at character, for all workers in "all" mode, and briefly after each change. */
function activitySpec(query: BubbleQuery): BubbleSpec | null {
  const { ch: character, now } = query;
  const activity = character.info.activity;
  if (!activity || character.leaving) return null;
  const age = now - character.activityChangedAt;
  const base = { icon: activity.icon, text: activity.text, tone: 'info' as const, alpha: 1, changedAt: character.activityChangedAt };
  const pointed = pointedPrio(query);
  if (pointed) return { ...base, prio: pointed };
  if (query.mode === 'all' && character.mode === 'work') return { ...base, prio: age < RECENT_MS ? PRIO_RECENT : PRIO_OLD };
  if (age >= RECENT_MS || character.activityChangedAt <= 0) return null;
  return { ...base, prio: PRIO_RECENT, alpha: Math.min(1, age / FADE.activityIn, (RECENT_MS - age) / FADE.activityOut) };
}

/** The kinds of bubble, in the order they win over each other. */
const RESOLVERS: readonly SpecResolver[] = [waitSpec, deliverSpec, saySpec, shellSpec, activitySpec];

/** The bubble a character shows, or null when it shows none. */
export function resolveBubbleSpec(query: BubbleQuery): BubbleSpec | null {
  if (query.mode === 'none') return null;
  for (const resolve of RESOLVERS) {
    const spec = resolve(query);
    if (spec) return spec;
  }
  return null;
}
