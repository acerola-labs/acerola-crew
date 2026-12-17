import { buildAnim, NO_ANIM, type BuildAnim } from '../../anim.module';
import type { AreaVis } from '../../scene/scene.component';

/** Build or dismantle animation state of an area at `now` (a settled area has none). */
export function areaBuildAnim(area: AreaVis, now: number): BuildAnim {
  return area.room ? buildAnim(area.room.phase, area.room.progress(now)) : NO_ANIM;
}
