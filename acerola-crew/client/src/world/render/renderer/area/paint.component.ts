import type { BuildAnim } from '../../anim.module';
import { WALL_MARGIN, type AreaVis, type WallVis } from '../../scene/scene.component';
import { areaBuildAnim } from './anim.util';
import type { AreaRegistry } from './registry.component';
import type { FrameState } from '../frame.type';
import { drawFloor } from '../floor-paint.module';
import { MirrorReflection } from '../mirror-reflection.component';
import { drawSign } from '../sign-paint.module';
import { drawWallItem, type WallItemContext } from '../wall-items.module';
import { drawWindow } from '../window-paint.module';
import type { WorldServices } from '../world-services.type';
import { inView } from '../view.util';

/** Windows of the facade only show over slots that have no finished room. */
const FACADE_WINDOW_VIEW = { left: 24, above: 40, width: 48, height: 44 } as const;
/** Characters of the area id before the slot number (`shell:<slot>`). */
const SHELL_ID_PREFIX_LENGTH = 6;
/** How far (px) the sign slides in from above while the room builds. */
const SIGN_SLIDE = -18;
/** How far (px) the walls rise while building. */
const WALL_RISE = 10;

/** Paints the static shell of the building each frame: facade windows, floors, walls and their items, and the name plates. */
export class AreaPainter {
  private readonly items: WallItemContext;

  constructor(
    private readonly services: WorldServices,
    private readonly registry: AreaRegistry,
  ) {
    this.items = {
      services,
      reflection: new MirrorReflection(services),
      get elevatorDoors() {
        return registry.elevatorDoors;
      },
    };
  }

  /** The facade windows of the slots that have no finished room. */
  drawFacadeWindows(frame: FrameState, windows: readonly WallVis[]): void {
    for (const wall of windows) {
      const slot = Number(wall.areaId.slice(SHELL_ID_PREFIX_LENGTH));
      const room = this.registry.roomInSlot(slot);
      if (room && room.phase === 'ready') continue;
      const box = {
        x: wall.cx - FACADE_WINDOW_VIEW.left,
        y: wall.baseY - FACADE_WINDOW_VIEW.above,
        w: FACADE_WINDOW_VIEW.width,
        h: FACADE_WINDOW_VIEW.height,
      };
      if (!inView(frame.view, box)) continue;
      drawWindow(this.services, frame, { wall, alpha: 1, rise: 0 });
    }
  }

  /** The floors of the areas the view shows; marks the frame as moving while a room builds or dismantles. */
  drawFloors(frame: FrameState): void {
    for (const area of this.visibleAreas(frame)) {
      const anim = areaBuildAnim(area, frame.now);
      if (anim.mode !== 'none') frame.motion = true;
      drawFloor(frame.ctx, { area, anim });
    }
  }

  /** The walls, wall items and name plates of the areas the view shows. */
  drawWalls(frame: FrameState): void {
    for (const area of this.visibleAreas(frame)) this.drawAreaWalls(area, areaBuildAnim(area, frame.now), frame);
  }

  private visibleAreas(frame: FrameState): AreaVis[] {
    const visible: AreaVis[] = [];
    for (const area of this.registry.areas.values()) {
      const box = area.px;
      if (inView(frame.view, { x: box.x, y: box.y - WALL_MARGIN, w: box.w, h: box.h + WALL_MARGIN })) visible.push(area);
    }
    return visible;
  }

  private drawAreaWalls(area: AreaVis, anim: BuildAnim, frame: FrameState): void {
    const { ctx } = frame;
    if (anim.walls <= 0) return;
    const rise = Math.round((1 - anim.walls) * WALL_RISE);
    if (anim.walls < 1) ctx.globalAlpha = anim.walls;
    ctx.drawImage(area.walls, area.px.x, area.px.y - WALL_MARGIN + rise);
    for (const wall of area.wallItems) drawWallItem(this.items, { frame, area, wall, rise });
    ctx.globalAlpha = 1;
    if (!area.sign || anim.sign <= 0) return;
    ctx.globalAlpha = anim.sign;
    drawSign(ctx, { services: this.services, area, slide: Math.round((1 - anim.sign) * SIGN_SLIDE) });
    ctx.globalAlpha = 1;
  }
}
