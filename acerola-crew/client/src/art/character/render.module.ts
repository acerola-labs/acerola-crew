// Procedural rendering of the chibi characters (pure: it paints into a PixelBuf, no canvas needed).
//
// A frame is a 24x34 sheet anchored at (12, 31), the center of the feet. What it looks like is decided in three steps, each in
// its own folder of ./render:
//   1. the look and the colors   -> palette.ts (the look turned into color ramps)
//   2. the pose                  -> rig/ (where the limbs, head and held item are for this pose, frame and side)
//   3. the painting              -> draw/ (every part of the body, in back-to-front order)
// This file only joins the three and adds the final outline and ground shadow.
import type { CharacterFrameRequest } from '../api.type';
import { PixelBuf } from '../core/pixbuf/pixbuf.module';
import type { BufSprite } from '../core/sprite.util';
import type { HeadView } from './hair/hair.data';
import { drawCharacter } from './render/draw/character-scene.module';
import { CHAR_AX, CHAR_AY, CHAR_H, CHAR_W, SEAT_DROP } from './render/geometry.data';
import { paletteFor } from './render/palette.util';
import { isSeated, POSE_DURATION, POSE_FRAMES } from './render/poses.module';
import { buildRig } from './render/rig/build-rig.module';

export { CHAR_AX, CHAR_AY, CHAR_H, CHAR_W, isSeated, POSE_DURATION, POSE_FRAMES, SEAT_DROP };

const GROUND_SHADOW_COLOR = '#1c2034';

/** The side of the head the template set calls for: facing left and right both use the profile (right is the left one flipped). */
const VIEW_OF_DIRECTION: Readonly<Record<Exclude<CharacterFrameRequest['dir'], 'right'>, HeadView>> = {
  up: 'up',
  down: 'down',
  left: 'side',
};

/** Renders one frame of a character. Facing right is the left-facing frame flipped, so the two always match. */
export function renderCharacter(request: CharacterFrameRequest): BufSprite {
  if (request.dir === 'right') {
    const facingLeft = renderCharacter({ ...request, dir: 'left' });
    return { buf: facingLeft.buf.flipped(), ax: CHAR_W - facingLeft.ax, ay: facingLeft.ay };
  }
  const buf = new PixelBuf(CHAR_W, CHAR_H);
  const look = request.appearance;
  const view = VIEW_OF_DIRECTION[request.dir];
  const rig = buildRig(request, view);
  drawCharacter({ buf, look, colors: paletteFor(look), rig }, request);
  buf.outline();
  // A seated character has the chair's shadow, not their own.
  if (!rig.seated) buf.shadow(CHAR_AX, CHAR_AY - 0.5, 6, 2, GROUND_SHADOW_COLOR, 0.2);
  return { buf, ax: CHAR_AX, ay: CHAR_AY };
}
