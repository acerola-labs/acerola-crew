import type { ArtModule, CharacterFrameRequest, Sprite } from '../../../art/api.type';

/** Fewest frames and shortest frame time (ms) a pose may report: art without the pose gives invalid counts or durations. */
const MIN_FRAME_COUNT = 1;
const MIN_FRAME_MS = 30;
/** Frame time (ms) used when the art reports none. */
const DEFAULT_FRAME_MS = 500;

/** An empty frame request, to be filled in for each character (the art needs an appearance before it can draw). */
export function blankFrameRequest(): CharacterFrameRequest {
  return {
    appearance: undefined as unknown as CharacterFrameRequest['appearance'],
    dir: 'down',
    pose: 'stand',
    frame: 0,
    held: 'none',
    seated: false,
  };
}

/** The character sprite at the animation time `animT` (tolerates art without the pose: invalid count or duration). */
export function characterFrame(art: ArtModule, request: CharacterFrameRequest, animT: number): Sprite {
  const count = Math.max(MIN_FRAME_COUNT, art.poseFrameCount(request.pose) || 1);
  const duration = Math.max(MIN_FRAME_MS, art.poseFrameDuration(request.pose) || DEFAULT_FRAME_MS);
  request.frame = Math.floor(animT / duration) % count;
  return art.characterSprite(request);
}

/** Like `characterFrame`, but null instead of an error when the art cannot draw it. */
export function tryCharacterFrame(art: ArtModule, request: CharacterFrameRequest, animT: number): Sprite | null {
  try {
    return characterFrame(art, request, animT);
  } catch {
    return null;
  }
}
