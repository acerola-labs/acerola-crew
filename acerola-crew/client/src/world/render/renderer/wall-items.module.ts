import type { FurnitureKind, ScreenMode, Sprite, SpriteRectName } from '../../../art/api.type';
import type { Rect } from '../furn-layer.util';
import { wallItemOrigin, wallSprites, type AreaVis, type WallVis } from '../scene/scene.component';
import { decorateElevator } from '../seasonal/seasonal.component';
import type { FrameState } from './frame.type';
import type { MirrorReflection } from './mirror-reflection.component';
import { safeDraw } from './safe-draw.util';
import { drawWindow } from './window-paint.module';
import type { WorldServices } from './world-services.type';

/** What the wall items need besides the frame: the world, the elevator doors and the mirror painter. */
export interface WallItemContext {
  services: WorldServices;
  elevatorDoors: readonly WallVis[];
  reflection: MirrorReflection;
}

/** One wall item to draw: where it is, how far the rising walls lowered it, and who owns it. */
interface WallItemJob {
  context: WallItemContext;
  frame: FrameState;
  area: AreaVis;
  wall: WallVis;
  rise: number;
}

/** A wall item sprite already drawn: the sprite, and the corner where it was placed (with the rise applied). */
interface DrawnItem {
  sprite: Sprite;
  x: number;
  y: number;
}

/** What the lounge TV shows when nobody picked a programme: the modes take turns. */
const IDLE_TV_MODES: readonly ScreenMode[] = ['browser', 'idle', 'chat', 'code'];
/** How long (ms) each idle TV mode stays on. */
const IDLE_TV_MODE_MS = 9000;

/** Draws the sprite of a wall item in its variant and state, and returns where it went (null without art). */
function drawSprite(job: WallItemJob, look: { variant: string | undefined; state: number }): DrawnItem | null {
  const { wall, frame } = job;
  const sprites = wallSprites(job.context.services.art, wall.kind, look.variant, look.state, wall.seed);
  if (!sprites) return null;
  const origin = wallItemOrigin(wall, sprites.base);
  frame.ctx.drawImage(sprites.base.canvas, origin.x, origin.y + job.rise);
  return { sprite: sprites.base, x: origin.x, y: origin.y + job.rise };
}

/** The region of a drawn sprite that the art marked, moved to where the sprite was drawn (world px). */
function regionOf(item: DrawnItem, name: SpriteRectName): Rect | null {
  const region = item.sprite.rects?.[name];
  return region ? { x: item.x + region.x, y: item.y + region.y, w: region.w, h: region.h } : null;
}

/** A plain wall item (painting, poster, shelf...): only its sprite. */
function drawPlain(job: WallItemJob): void {
  drawSprite(job, { variant: job.wall.variant, state: 0 });
}

/** The window shows the sky (the sprite is the frame over it). */
function drawWindowItem(job: WallItemJob): void {
  drawWindow(job.context.services, job.frame, { wall: job.wall, alpha: 1, rise: job.rise });
}

/** The elevator doors follow the state of their elevator, with the seasonal decoration over them. */
function drawElevator(job: WallItemJob): void {
  const { context, wall, frame } = job;
  const state = context.services.sim.elevators[context.elevatorDoors.indexOf(wall)]?.state ?? 0;
  if (!drawSprite(job, { variant: wall.variant, state })) return;
  decorateElevator(frame.ctx, frame.theme, wall.cx, wall.baseY + job.rise);
}

/** The light switch is on or off with the light of its room (on in the common areas). */
function drawLightSwitch(job: WallItemJob): void {
  const lit = job.area.room ? job.area.room.lightOn : true;
  drawSprite(job, { variant: lit ? 'on' : 'off', state: 0 });
}

/** The wall clock shows the time of the frame. */
function drawClock(job: WallItemJob): void {
  const drawn = drawSprite(job, { variant: job.wall.variant, state: 0 });
  const face = drawn && regionOf(drawn, 'face');
  const { services } = job.context;
  if (face) safeDraw(() => services.art.drawClock(job.frame.ctx, face, job.frame.date));
}

/** The whiteboard shows the kanban board of the room. */
function drawWhiteboard(job: WallItemJob): void {
  const drawn = drawSprite(job, { variant: job.wall.variant, state: 0 });
  const board = drawn && regionOf(drawn, 'board');
  const { services } = job.context;
  if (board) safeDraw(() => services.art.drawBoard(job.frame.ctx, board, job.area.room?.board ?? [], job.frame.now));
}

/** The TV runs the lounge programme (football, soap opera, cartoon), or the videogame, or the idle modes in turn. */
function drawTv(job: WallItemJob): void {
  const { services } = job.context;
  const { frame, wall } = job;
  const drawn = drawSprite(job, { variant: wall.variant, state: 0 });
  const screen = drawn && regionOf(drawn, 'tv');
  const live = services.sim.social.tvScreen();
  const mode = live ? live.mode : IDLE_TV_MODES[Math.floor(frame.now / IDLE_TV_MODE_MS) % IDLE_TV_MODES.length];
  const seed = live ? live.seed : wall.seed;
  if (screen) safeDraw(() => services.art.drawScreen(frame.ctx, screen, mode, frame.now, seed));
}

/** The bathroom mirror shows whoever stands at the sink. */
function drawMirror(job: WallItemJob): void {
  const drawn = drawSprite(job, { variant: job.wall.variant, state: 0 });
  const glass = drawn && regionOf(drawn, 'glass');
  if (glass) job.context.reflection.draw(job.frame, { mirror: job.wall, glass });
}

/** How each kind of wall item is drawn; the kinds not listed are plain sprites. */
const WALL_ITEM_PAINTERS: Partial<Record<FurnitureKind, (job: WallItemJob) => void>> = {
  window: drawWindowItem,
  elevator: drawElevator,
  light_switch: drawLightSwitch,
  clock: drawClock,
  whiteboard: drawWhiteboard,
  tv: drawTv,
  mirror: drawMirror,
};

/** Draws one dynamic wall item of an area. */
export function drawWallItem(context: WallItemContext, request: { frame: FrameState; area: AreaVis; wall: WallVis; rise: number }): void {
  const painter = WALL_ITEM_PAINTERS[request.wall.kind] ?? drawPlain;
  painter({ context, ...request });
}
