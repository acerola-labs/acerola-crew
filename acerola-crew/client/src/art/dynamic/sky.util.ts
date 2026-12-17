// The sky over the day: the gradient colors for a given hour and how "night" and "day" it is at that hour.
import { mix } from '../core/color/color.module';

/** Sky color keys along the day: [hour, top color, horizon color]. */
const SKY_KEYS: readonly (readonly [number, string, string])[] = [
  [0, '#0b1230', '#1f2b57'],
  [4.6, '#0e1838', '#28335f'],
  [5.6, '#38397a', '#e48a6c'],
  [6.6, '#6ea6df', '#f5c99c'],
  [8, '#79b8eb', '#d2ebfa'],
  [16, '#70b0e8', '#d8edf8'],
  [17.4, '#5f86c8', '#f5b37c'],
  [18.4, '#4a4f96', '#ef8a68'],
  [19.4, '#26295f', '#7a4e86'],
  [20.4, '#111b42', '#2b3565'],
  [24, '#0b1230', '#1f2b57'],
];

/** The sky at one hour: gradient colors plus how night-like and day-like it is (both 0..1). */
export interface Sky {
  top: string;
  bottom: string;
  night: number;
  day: number;
}

/** Wraps any hour (also negative or past 24) into [0, 24). */
export function wrapHour(hour: number): number {
  return ((hour % 24) + 24) % 24;
}

/** How dark it is: fully night late and early, fading out through dawn and in through dusk. */
function nightAmount(hourOfDay: number): number {
  if (hourOfDay < 5 || hourOfDay > 20) return 1;
  if (hourOfDay < 6.2) return Math.max(0, (6.2 - hourOfDay) / 1.2);
  if (hourOfDay > 19) return Math.min(1, (hourOfDay - 19) / 1.2);
  return 0;
}

/** How bright the daylight is: full midday, ramping up from 6 to 7 and down from 17 to 18.5. */
function dayAmount(hourOfDay: number): number {
  if (hourOfDay > 7 && hourOfDay < 17) return 1;
  if (hourOfDay >= 6 && hourOfDay <= 7) return hourOfDay - 6;
  if (hourOfDay >= 17 && hourOfDay <= 18.5) return (18.5 - hourOfDay) / 1.5;
  return 0;
}

/** The sky for an hour of the day (0..24, fractional), blending between the two surrounding color keys. */
export function skyAt(hour: number): Sky {
  const hourOfDay = wrapHour(hour);
  let i = 0;
  while (i < SKY_KEYS.length - 2 && SKY_KEYS[i + 1][0] <= hourOfDay) i++;
  const [hourBefore, topBefore, bottomBefore] = SKY_KEYS[i];
  const [hourAfter, topAfter, bottomAfter] = SKY_KEYS[i + 1];
  const blend = (hourOfDay - hourBefore) / Math.max(0.001, hourAfter - hourBefore);
  return {
    top: mix(topBefore, topAfter, blend),
    bottom: mix(bottomBefore, bottomAfter, blend),
    night: nightAmount(hourOfDay),
    day: dayAmount(hourOfDay),
  };
}
