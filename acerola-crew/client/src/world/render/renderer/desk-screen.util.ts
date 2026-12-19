import type { ScreenMode } from '../../../art/api.type';
import { screenModeFor } from '../../sim/behavior.module';
import type { Character } from '../../sim/character.module';
import type { Sim } from '../../sim/sim.module';
import type { AreaVis, FurnVis } from '../scene/scene.component';

/** Below this room light the monitors are off. */
const MONITOR_OFF_LIGHT = 0.3;

/** What the screen shows for the person at the desk, by what they are doing. */
function screenOfPerson(person: Character, desk: FurnVis): ScreenMode {
  if (person.mode === 'wait') return 'alert';
  if (person.atSpot !== desk.seatSpot) return 'idle';
  if (person.mode === 'work') return screenModeFor(person.info.activity?.kind);
  // waiting for a shell: a terminal with the progress bar moving (the "movie" of the popcorn)
  if (person.mode === 'shell') return 'progress';
  return 'idle';
}

/** Monitor screen of a desk: it follows the activity of whoever sits there. */
export function deskScreenMode(sim: Sim, desk: FurnVis, area: AreaVis): ScreenMode {
  const room = area.room;
  if (room && room.light(sim.now) < MONITOR_OFF_LIGHT) return 'off';
  const owner = desk.seatSpot ? sim.spots.ownerOf(desk.seatSpot) : undefined;
  const person = owner ? sim.chars.get(owner) : undefined;
  if (!person || person.leaving) return 'off';
  return screenOfPerson(person, desk);
}
