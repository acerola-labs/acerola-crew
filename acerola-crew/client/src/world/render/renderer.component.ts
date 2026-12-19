// World drawing, frame by frame: outer layer -> floors -> walls and wall items -> entities sorted by depth -> light and darkness ->
// icons. The screen-space pass (sharp text) lives in overlay.component.ts. The Renderer only orchestrates: each painter in
// renderer/ owns one responsibility and the state that goes with it.
import type { ArtModule, ScreenMode } from '../../art/api.type';
import type { SeasonalTheme, WorldOptions } from '../api.module';
import type { WorldAssets } from '../assets.util';
import type { Camera } from '../camera/camera.module';
import type { ExteriorLayout, SlotShell } from '../layout/exterior.module';
import type { RoomState } from '../sim/room-state.module';
import type { Sim } from '../sim/sim.module';
import { daylightModeOf, parseHourParam } from './daylight.module';
import { RoomFxRenderer } from './github/fx/fx.component';
import { Lighting } from './lighting/lighting.component';
import { Particles } from './particles.component';
import { AreaPainter } from './renderer/area/paint.component';
import { AreaRegistry } from './renderer/area/registry.component';
import { BaseLayer } from './renderer/base-layer.component';
import { CharacterPainter } from './renderer/character-paint.component';
import { drawCobwebs } from './renderer/cobweb.module';
import { deskScreenMode } from './renderer/desk-screen.util';
import { EntityCollector } from './renderer/entity/collector.component';
import type { Car } from './renderer/entity/entity.type';
import { EntityPainter } from './renderer/entity/painter.component';
import { ExteriorPropPainter } from './renderer/exterior-props.component';
import type { FrameSelection, FrameState, ViewRect } from './renderer/frame.type';
import { FurnitureLayer } from './renderer/furniture/layer.component';
import { FurniturePainter } from './renderer/furniture/paint.component';
import type { HeadInfo } from './renderer/head-registry.module';
import { IconQueue } from './renderer/icon-queue.module';
import { drawDarkRooms, drawSeasonalRoomLights, drawSeasonalWeather } from './renderer/light-pass.module';
import { drawPingPong } from './renderer/ping-pong.module';
import { paintingRect, signIsDark, signRect } from './renderer/sign-paint.module';
import { drainEffects } from './renderer/sim-effects.module';
import { Traffic } from './renderer/traffic.module';
import type { WorldServices } from './renderer/world-services.type';
import type { AreaVis, FurnVis, WallVis } from './scene/scene.component';

export type { HeadInfo } from './renderer/head-registry.module';

/** Draws the world into a canvas, frame by frame, and answers the questions the world and the overlay ask about what it drew. */
export class Renderer {
  ctx: CanvasRenderingContext2D;
  readonly areas: Map<string, AreaVis>;
  readonly heads = new Map<string, HeadInfo>();
  /**
   * The last frame drew something moving (a character walking or running, a room building, particles, ping-pong): the loop then
   * runs at 30 fps, otherwise it drops to 10 (pacing.module.ts). Cars do not count: there is almost always one passing.
   */
  motion = false;
  /** Popcorn, confetti and rain (fixed pool). */
  readonly particles = new Particles();
  /** Forced hour (?hora=21:30 in the URL, or debugging), or null for the local hour. */
  hourOverride: number | null = parseHourParam(typeof location === 'undefined' ? '' : location.search);
  /** Clock of the hour of the day (sky, lighting, wall clock); the timelapse swaps it for the replayed instant. */
  clock: () => number = () => Date.now();
  /** Day-night cycle: light map and glows. */
  readonly lighting: Lighting;
  /** Last night factor applied (used by the overlay). */
  night = 0;
  private theme: SeasonalTheme = 'none';
  private assetsVersion = 0;
  private builtAssetsVersion = 0;
  private readonly date = new Date();
  private readonly services: WorldServices;
  private readonly registry: AreaRegistry;
  private readonly base: BaseLayer;
  private readonly traffic = new Traffic();
  private readonly icons = new IconQueue();
  /** Party and alarm of the rooms (GitHub events). */
  private readonly roomFx = new RoomFxRenderer();
  private readonly areaPainter: AreaPainter;
  private readonly furniture: FurniturePainter;
  private readonly furnitureLayer: FurnitureLayer;
  private readonly collector: EntityCollector;
  private readonly entityPainter: EntityPainter;

  constructor(
    public canvas: HTMLCanvasElement,
    private readonly art: ArtModule,
    private readonly sim: Sim,
    private readonly camera: Camera,
  ) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.lighting = new Lighting(art, sim);
    this.services = { art, sim, assets: null };
    this.registry = new AreaRegistry(this.services);
    this.areas = this.registry.areas;
    this.base = new BaseLayer(art, sim.building.cols);
    this.areaPainter = new AreaPainter(this.services, this.registry);
    this.furniture = new FurniturePainter(this.services);
    this.furnitureLayer = new FurnitureLayer(this.services, this.furniture);
    const characters = new CharacterPainter(this.services, { heads: this.heads, icons: this.icons, particles: this.particles });
    const props = new ExteriorPropPainter(this.services);
    this.collector = new EntityCollector({
      services: this.services,
      registry: this.registry,
      base: this.base,
      traffic: this.traffic,
      painter: this.furniture,
      heads: this.heads,
    });
    this.entityPainter = new EntityPainter({
      services: this.services,
      furniture: this.furniture,
      layer: this.furnitureLayer,
      characters,
      props,
      traffic: this.traffic,
      heads: this.heads,
    });
  }

  // ----------------------------------------------------------------------------- what the world and the lighting read

  /** The outdoor layout the base was painted for. */
  get exterior(): ExteriorLayout {
    return this.base.exterior;
  }

  /** The courtyard shells of the slots. */
  get shells(): SlotShell[] {
    return this.base.shells;
  }

  /** The windows of the facade at the slots. */
  get shellWindows(): WallVis[] {
    return this.base.shellWindows;
  }

  /** The cars on the street. */
  get cars(): Car[] {
    return this.traffic.cars;
  }

  /** The assets loaded with the world, if any. */
  get assets(): WorldAssets | null {
    return this.services.assets;
  }

  /** Swaps the canvas the world is drawn on (power saving: a 1x canvas off screen). */
  setTarget(canvas: HTMLCanvasElement): void {
    if (canvas === this.canvas) return;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  /** Gives the world new assets; the areas are built again on the next `sync`. */
  setAssets(assets: WorldAssets | null): void {
    this.services.assets = assets;
    this.assetsVersion++;
  }

  /** Keeps the caches and visuals consistent with the current building. */
  sync(theme: SeasonalTheme = 'none'): void {
    const cols = this.sim.building.cols;
    const themeChanged = theme !== this.theme;
    this.theme = theme;
    const rebuildAll = this.builtAssetsVersion !== this.assetsVersion || themeChanged;
    if (this.base.isStaleFor(cols) || rebuildAll) this.base.build({ cols, theme, target: this.ctx });
    this.registry.sync({ theme, rebuildAll });
    this.builtAssetsVersion = this.assetsVersion;
  }

  /** Forgets the heads of characters that already left. */
  pruneHeads(): void {
    for (const id of this.heads.keys()) if (!this.sim.person(id)) this.heads.delete(id);
  }

  /** The room that occupies a slot, if any. */
  roomInSlot(slot: number): RoomState | undefined {
    return this.registry.roomInSlot(slot);
  }

  /** The text area of the name plate of an area (world px), if any. */
  signRect(area: AreaVis): { x: number; y: number; w: number; h: number } | null {
    return signRect(this.services, area);
  }

  /** The rectangle (world px) of the painting on the wall of an area. */
  paintingRect(areaId: string): { x: number; y: number; w: number; h: number } | null {
    return paintingRect(this.services, this.areas.get(areaId));
  }

  /** Whether the text area of the name plate is dark (to pick the text colour). */
  signIsDark(area: AreaVis): boolean {
    return signIsDark(this.services, area);
  }

  /** Monitor screen of a desk: it follows the activity of whoever sits there. */
  deskScreen(furn: FurnVis, area: AreaVis): ScreenMode {
    return deskScreenMode(this.sim, furn, area);
  }

  // ----------------------------------------------------------------------------- frame

  /** Draws one frame of the world. */
  frame(now: number, deltaSeconds: number, opts: WorldOptions, selection: FrameSelection): void {
    this.motion = false;
    this.date.setTime(this.clock());
    this.traffic.update({ exterior: this.base.exterior, now, dt: deltaSeconds });
    const frame = this.beginFrame({ now, dt: deltaSeconds, selection });
    this.paintBackdrop(frame, opts);
    this.paintBuilding(frame);
    this.paintEntities(frame);
    this.paintLight(frame);
    this.icons.draw(frame.ctx, this.art);
    this.motion = frame.motion;
  }

  /** Clears the canvas, applies the camera and works out which part of the world is visible. */
  private beginFrame(request: { now: number; dt: number; selection: FrameSelection }): FrameState {
    const { ctx, canvas } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = this.base.clearColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const { scale, ox: offsetX, oy: offsetY } = this.camera.transform();
    ctx.setTransform(scale, 0, 0, scale, offsetX, offsetY);
    const left = -offsetX / scale;
    const top = -offsetY / scale;
    const view: ViewRect = { x0: left, y0: top, x1: left + canvas.width / scale, y1: top + canvas.height / scale };
    return {
      ctx,
      now: request.now,
      dt: request.dt,
      scale,
      view,
      date: this.date,
      hour: 0,
      theme: this.theme,
      motion: false,
      selection: request.selection,
    };
  }

  /** The lawn, the outdoor base, the props behind the building, and the hour of the day. */
  private paintBackdrop(frame: FrameState, opts: WorldOptions): void {
    this.base.fillBeyond(frame.ctx, frame.view);
    this.base.blitBase(frame.ctx, frame.view);
    this.base.blitPropsBehind(frame.ctx, frame.view);
    // hour of the day-night cycle (the preference or a forced hour; the wall clock follows the forced one)
    if (this.hourOverride !== null) {
      const minutes = Math.round(this.hourOverride * 60);
      this.date.setHours(Math.floor(minutes / 60) % 24, minutes % 60);
    }
    frame.hour = this.lighting.update(frame.now, daylightModeOf(opts), this.hourOverride, this.date);
  }

  /** Facade windows of the empty slots, then floors, walls and wall items of the areas, and the CI alarm tint on the floor. */
  private paintBuilding(frame: FrameState): void {
    this.areaPainter.drawFacadeWindows(frame, this.base.shellWindows);
    this.areaPainter.drawFloors(frame);
    this.areaPainter.drawWalls(frame);
    // CI alarm: red tone on the floor (under the furniture and the characters)
    this.roomFx.drawFloor(frame.ctx, this.sim, frame.now, frame.view);
  }

  /** The entities by depth, the props in front of the building, and everything that goes over them (ping-pong, webs, effects). */
  private paintEntities(frame: FrameState): void {
    const { ctx, view, now } = frame;
    const layer = this.furnitureLayer.refresh(this.areas, frame);
    this.collector.collect(frame, layer);
    this.furnitureLayer.blit(frame);
    this.icons.reset();
    this.entityPainter.paint(this.collector.list.entries, frame);
    this.base.blitPropsInFront(ctx, view);
    drawPingPong(this.sim, frame);
    // shell wait: cobwebs, then confetti, popcorn and rain (over the entities)
    drawCobwebs(this.services, { frame, heads: this.heads });
    drainEffects({ sim: this.sim, heads: this.heads, particles: this.particles, now });
    this.roomFx.emit(this.particles, this.sim, now, frame.dt, view);
    this.particles.update(frame.dt);
    this.particles.draw(ctx, view.x0, view.y0, view.x1, view.y1, now);
    if (this.particles.count > 0) frame.motion = true;
  }

  /** Light: night, rooms with the light off, glows; then the season's lights and weather and the alarm lights over the darkness. */
  private paintLight(frame: FrameState): void {
    const { ctx, view, now } = frame;
    this.night = this.lighting.night;
    this.lighting.drawAmbient(ctx, this, view, now, frame.dt);
    drawDarkRooms(frame, { areas: this.areas, night: this.night });
    this.lighting.drawGlows(ctx, this, view, now);
    drawSeasonalRoomLights(frame, this.areas);
    // weather of the season (snow, fireflies) over the darkness, only outside the building
    drawSeasonalWeather(frame, this.sim.building.cols);
    // beacon and "!" balloon of the CI alarm (they glow in the dark too)
    this.roomFx.drawLights(ctx, this.sim, this.heads, now, view);
  }
}
