/**
 * Art module (procedural pixel art) of Crew: implementation of the ArtModule contract (./api.type.ts).
 *
 * Everything is drawn in code: generation happens in PixelBuf (pure, testable in Node) and only at the end
 * becomes a canvas, once per parameter combination (cache). The draw* functions called on every
 * frame (screens, board, window, clock, floors, walls) only do fillRect/drawImage of ready-made tiles.
 */
import { partsKey, type AppearanceParts } from '../../../shared/appearance/appearance.module';
import { hash32 } from '../../../shared/hash.util';
import {
  type Appearance,
  type ArtModule,
  type CharacterFrameRequest,
  type Doorway,
  type FloorKind,
  type FurnitureKind,
  type FurnitureSprites,
  type IconName,
  type Pose,
  type RoomTheme,
  type Sprite,
  type WallStyle,
} from './api.type';
import { appearanceFromSeed as appearanceFromSeedPure, appearanceKey } from './character/appearance.util';
import { CHAR_H, CHAR_W, POSE_DURATION, POSE_FRAMES, isSeated, renderCharacter } from './character/render.module';
import { scalePixels, toCanvas, toSprite } from './canvas.util';
import { Cache } from './core/cache.module';
import { drawBoard, drawClock, drawScreen, drawWindowView, footballLance } from './dynamic.component';
import { normalizeFurniture, renderFurniture } from './furniture/render-furniture.module';
import { renderIcon } from './icons/icons.module';
import { drawFloorArea, drawRugArea, drawSouthWallStrip, drawWallCap, drawWallFaceStrip, type FloorOptions } from './surface-draw.module';
import { roomTheme as roomThemePure } from './theme.module';

export * from './api.type';
export { hash32 };
export { drawBoard, drawClock, drawScreen, drawWindowView, footballLance };
export { editorConflict, editorOptions, fitToOptions, type EditorOptions } from './character/appearance.util';

// ------------------------------------------------------------------ caches

const charCache = new Cache<Sprite>(30000);
const furnCache = new Cache<FurnitureSprites>(4000);
const iconCache = new Cache<Sprite>(64);
const avatarCache = new Cache<HTMLCanvasElement>(2000);

const appearanceKeys = new WeakMap<Appearance, string>();
function keyOf(appearance: Appearance): string {
  let key = appearanceKeys.get(appearance);
  if (!key) {
    key = appearanceKey(appearance);
    appearanceKeys.set(appearance, key);
  }
  return key;
}

// ------------------------------------------------------------------ characters

/** Options of the deterministic appearance generator: look, subagent flag and editor-chosen parts. */
type AppearanceOptions = { look?: 'f' | 'm'; sub?: boolean; parts?: AppearanceParts };

/** Deterministic appearance for a seed, optionally overridden by the parts picked in the character editor. */
export function appearanceFromSeed(seed: number, opts: AppearanceOptions = {}): Appearance {
  return appearanceFromSeedPure(seed, opts);
}

/** Number of animation frames of a pose (1 when the pose has no table entry). */
export function poseFrameCount(pose: Pose): number {
  return POSE_FRAMES[pose] ?? 1;
}

/** Duration in ms of each animation frame of a pose (500 when the pose has no table entry). */
export function poseFrameDuration(pose: Pose): number {
  return POSE_DURATION[pose] ?? 500;
}

/** Cached sprite of one character frame; the frame number wraps around the pose length. */
export function characterSprite(req: CharacterFrameRequest): Sprite {
  const frameCount = poseFrameCount(req.pose);
  const frame = ((Math.floor(req.frame) % frameCount) + frameCount) % frameCount;
  const seated = isSeated(req.pose, req.seated);
  const key = `${keyOf(req.appearance)}|${req.dir}|${req.pose}|${frame}|${req.held ?? 'none'}|${seated ? 1 : 0}|${req.costume ?? 'none'}`;
  return charCache.get(key, () => toSprite(renderCharacter({ ...req, frame, seated })));
}

/** Top of the character crop used for avatars, and its height: head plus shoulders. */
const AVATAR_CROP_Y = 2;
const AVATAR_CROP_H = 20;

/** Cached head-and-shoulders avatar of a seed, enlarged by an integer scale for the UI. */
export function avatarCanvas(seed: number, opts: AppearanceOptions & { scale?: number } = {}): HTMLCanvasElement {
  const scale = Math.max(1, Math.round(opts.scale ?? 3));
  const key = `${seed}|${opts.look ?? '-'}|${opts.sub ? 1 : 0}|${scale}|${partsKey(opts.parts)}`;
  return avatarCache.get(key, () => {
    const sprite = renderCharacter({ appearance: appearanceFromSeedPure(seed, opts), dir: 'down', pose: 'stand', frame: 0 });
    // Bust: head + shoulders (20x20 from the top of the hair).
    const crop = sprite.buf.crop(2, AVATAR_CROP_Y, CHAR_W - 4, AVATAR_CROP_H);
    return toCanvas(scalePixels(crop, scale));
  });
}

// ------------------------------------------------------------------ furniture and icons

/** Cached sprites of a furniture piece; equivalent seeds and variants share the same canvas. */
export function furnitureSprites(kind: FurnitureKind, variant?: string, state?: number, opts: { seed?: number } = {}): FurnitureSprites {
  const normalized = normalizeFurniture(kind, variant, state, opts.seed);
  const key = `${kind}|${normalized.variant ?? '-'}|${normalized.state}|${normalized.vseed}`;
  return furnCache.get(key, () => {
    const rendered = renderFurniture(kind, normalized.variant, normalized.state, normalized.vseed);
    return { base: toSprite(rendered.base), front: rendered.front ? toSprite(rendered.front) : undefined };
  });
}

/** Cached sprite of a small status icon. */
export function iconSprite(name: IconName): Sprite {
  return iconCache.get(name, () => toSprite(renderIcon(name)));
}

/** Colors and variants of the project room that a seed maps to. */
export function roomTheme(seed: number): RoomTheme {
  return roomThemePure(seed);
}

// ------------------------------------------------------------------ floors, rugs and walls
// The positional signatures below are the public ArtModule contract used by world/; each one only
// packs its arguments into a named request for surface-draw.module.ts.

/** Draws a floor area (world px, multiples of TILE); `opts.seed` varies the details per tile. */
// quality-allow: positional signature fixed by the ArtModule contract
export function drawFloor(
  ctx: CanvasRenderingContext2D,
  kind: FloorKind,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: FloorOptions,
): void {
  drawFloorArea({ ctx, kind, area: { x, y, w, h }, opts });
}

/** Draws a decorative rug over the floor. */
// quality-allow: positional signature fixed by the ArtModule contract
export function drawRug(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, seed: number): void {
  drawRugArea({ ctx, area: { x, y, w, h }, color, seed });
}

/** Draws a north wall face (2 tiles high) with optional doorways left open. */
// quality-allow: positional signature fixed by the ArtModule contract
export function drawWallFace(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  style: WallStyle,
  opts: { doorways?: Doorway[] } = {},
): void {
  drawWallFaceStrip({ ctx, x, y, w, style, doorways: opts.doorways });
}

/** Draws a wall cap (sides and stretches without a face) over an arbitrary rectangle. */
// quality-allow: positional signature fixed by the ArtModule contract
export function drawWallTop(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, style: WallStyle): void {
  drawWallCap(ctx, { x, y, w, h }, style);
}

/** Draws a south wall (1 tile high) with optional doorways left open. */
// quality-allow: positional signature fixed by the ArtModule contract
export function drawSouthWall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  style: WallStyle,
  opts: { doorways?: Doorway[] } = {},
): void {
  drawSouthWallStrip({ ctx, x, y, w, style, doorways: opts.doorways });
}

// ------------------------------------------------------------------ per-frame screens
// drawScreen, drawBoard, drawWindowView and drawClock come from ./dynamic.component (re-exported above).

/** For debugging/preview: default size of the character sprites. */
export const CHARACTER_SHEET = { w: CHAR_W, h: CHAR_H } as const;

// Compile-time guarantee that this module fulfills the ArtModule contract.
const _contract: ArtModule = {
  appearanceFromSeed,
  characterSprite,
  poseFrameCount,
  poseFrameDuration,
  furnitureSprites,
  drawFloor,
  drawRug,
  drawWallFace,
  drawWallTop,
  drawSouthWall,
  drawScreen,
  drawBoard,
  drawWindowView,
  drawClock,
  roomTheme,
  iconSprite,
  avatarCanvas,
};
void _contract;
