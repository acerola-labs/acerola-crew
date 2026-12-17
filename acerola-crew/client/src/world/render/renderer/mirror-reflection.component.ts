import type { CharacterFrameRequest } from '../../../art/api.type';
import type { Character } from '../../sim/character.module';
import type { Rect } from '../furn-layer.util';
import type { WallVis } from '../scene/scene.component';
import { seasonalCostume } from '../seasonal/seasonal.component';
import { blankFrameRequest, tryCharacterFrame } from './character-frame.util';
import type { FrameState } from './frame.type';
import type { WorldServices } from './world-services.type';

/** How far (px) from the mirror's centre a person may stand to be reflected. */
const REFLECTION_REACH = 5;
/** Distance range (px) between the mirror's wall base and a person's feet: standing at the sink. */
const SINK_DISTANCE = { min: 14, max: 30 } as const;
/** Opacity of the reflection and of the bluish veil of the glass over it. */
const REFLECTION_ALPHA = 0.8;
const VEIL = { alpha: 0.28, color: '#cfe6f2' } as const;
/** How far (px) the reflection is shifted up inside the glass. */
const REFLECTION_LIFT = 6;

/** Whether somebody stands in front of the mirror, facing it. */
function isFacingMirror(person: Character, mirror: WallVis): boolean {
  if (person.inside || person.alpha < 0.5 || person.dir !== 'up' || person.seated) return false;
  if (Math.abs(person.x - mirror.cx) > REFLECTION_REACH) return false;
  const distance = person.y - mirror.baseY;
  return distance >= SINK_DISTANCE.min && distance <= SINK_DISTANCE.max;
}

/** Draws the reflection of whoever stands at the sink facing the bathroom mirror. */
export class MirrorReflection {
  private readonly request: CharacterFrameRequest = blankFrameRequest();

  constructor(private readonly services: WorldServices) {}

  /**
   * The reflection in the bathroom mirror: whoever stands at the sink facing the mirror shows up from the front in the glass
   * (face centred, half transparent, with the bluish veil of the glass over it).
   */
  draw(frame: FrameState, request: { mirror: WallVis; glass: Rect }): void {
    const { mirror, glass } = request;
    for (const person of this.services.sim.chars.values()) {
      if (!isFacingMirror(person, mirror)) continue;
      this.paintReflectionOf(person, frame, glass);
      return;
    }
  }

  /** Fills the frame request from the person (standing, or grooming) and paints the clipped, veiled sprite. */
  private paintReflectionOf(person: Character, frame: FrameState, glass: Rect): void {
    const request = this.request;
    request.appearance = person.appearance;
    request.pose = person.pose === 'groom' ? 'groom' : 'stand';
    request.held = person.pose === 'groom' ? person.held : 'none';
    request.seated = false;
    request.costume = seasonalCostume(frame.theme, person.info.seed);
    const sprite = tryCharacterFrame(this.services.art, request, person.animT);
    if (!sprite) return;
    const { ctx } = frame;
    ctx.save();
    ctx.beginPath();
    ctx.rect(glass.x, glass.y, glass.w, glass.h);
    ctx.clip();
    ctx.globalAlpha = REFLECTION_ALPHA * person.alpha;
    ctx.drawImage(sprite.canvas, Math.round(glass.x + glass.w / 2 - sprite.ax), Math.round(glass.y - REFLECTION_LIFT));
    ctx.globalAlpha = VEIL.alpha;
    ctx.fillStyle = VEIL.color;
    ctx.fillRect(glass.x, glass.y, glass.w, glass.h);
    ctx.restore();
  }
}
