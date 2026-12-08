import type { IconName } from '../../../art/api.type';
import type { Character } from '../../sim/character.module';
import { HOURGLASS_FLIP_MS, hourglassIcon } from '../../sim/shell.module';

/** The icon above a head, with the "xN" count when several shells run (0 = no count). */
export interface HeadIcon {
  name: IconName;
  badge: number;
}

/** How long (ms) the hourglass is lifted by one pixel right after it flips. */
const HOURGLASS_HOP_MS = 110;
/** How long (ms) an icon hops when it appears. */
const ICON_HOP_MS = 250;

/** The little bounce of the hourglass: one pixel up right after each flip. */
const hourglassBounce = (now: number): number => (now % HOURGLASS_FLIP_MS < HOURGLASS_HOP_MS ? 1 : 0);

/** Bounce (px) of the icons that move on their own; the others hop once when they appear. */
const BOUNCE_OF_ICON: Partial<Record<IconName, (now: number) => number>> = {
  alert: (now) => Math.round(Math.abs(Math.sin(now / 180)) * 4),
  zzz: (now) => Math.round(Math.sin(now / 500) * 1.5),
  hourglass: hourglassBounce,
  hourglass_flip: hourglassBounce,
};

/** Whether a character is waiting for a shell (a command running in the background) and should show the hourglass. */
export function isWaitingForShell(person: Character): boolean {
  return person.mode === 'shell' && person.shellSince > 0 && !person.leaving;
}

/** The icon a character shows above the head: the alert while waiting for the user, the hourglass while waiting for a shell. */
export function headIconOf(person: Character, now: number): HeadIcon | null {
  let name: IconName | null = person.mode === 'wait' ? 'alert' : person.icon;
  let badge = 0;
  if (isWaitingForShell(person) && (!name || name === 'zzz')) {
    // turning hourglass (with "xN" when more than one shell runs)
    name = hourglassIcon(now);
    badge = person.shellCount;
  }
  return name ? { name, badge } : null;
}

/** How many pixels the icon is lifted right now. */
export function iconBounce(request: { name: IconName; person: Character; now: number }): number {
  const { name, person, now } = request;
  const own = BOUNCE_OF_ICON[name];
  if (own) return own(now);
  return Math.round(Math.max(0, 1 - (now - person.iconAt) / ICON_HOP_MS) * 4);
}
