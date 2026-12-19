// The world's view of the building: canvas size and density, camera limits and the overview framing, plus the two camera moves
// every other world module uses (fly to a point, zoom around a point).
import { TILE } from '../art/api.type';
import { overviewFrame, renderDpr } from './camera/camera.module';
import { BUILDING_H, COL_W } from './constants.data';
import { layoutExterior } from './layout/exterior.module';
import type { Camera } from './camera/camera.module';
import type { ScreenPoint } from './input/input.type';
import type { WorldState } from './state.type';

/** A rectangle in world px. */
export interface WorldRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where the camera should end up: the center of the view in world px, and the zoom. */
export interface CameraTarget {
  x: number;
  y: number;
  zoom: number;
}

/** How long the camera flights take, in ms. */
export const CAMERA_FLIGHT_MS = 420;
/** Margin, in px, kept around the building when fitting the zoom to it. */
const BUILDING_FIT_MARGIN = 16;
/** Smallest and largest zoom the building fit may pick, before the "cover the whole window" floor. */
const MIN_FIT_ZOOM = 0.25;
const MAX_FIT_ZOOM = 1;
/** Highest zoom of the overview. */
const MAX_OVERVIEW_ZOOM = 4;
/** The snapped overview zoom is only taken when it keeps at least this share of the zoom that fits. */
const OVERVIEW_SNAP_KEEP = 0.82;
/** Zoom change below which a zoom request is considered already satisfied. */
export const ZOOM_EPSILON = 1e-3;

/** Flies the camera to a target with the standard duration. */
export function flyCameraTo(camera: Camera, target: CameraTarget): void {
  camera.animateTo(target.x, target.y, target.zoom, Date.now(), CAMERA_FLIGHT_MS);
}

/** Zooms the camera to `zoom` keeping the world point under `anchor` (screen px) still, smoothly. */
export function zoomCameraAt(camera: Camera, zoom: number, anchor: ScreenPoint): void {
  camera.zoomAt(zoom, anchor.x, anchor.y, Date.now(), true);
}

/** The building, in world px. */
export function buildingRect(state: WorldState): WorldRect {
  return { x: 0, y: 0, w: state.sim.building.cols * COL_W * TILE, h: BUILDING_H * TILE };
}

/** Sets the camera's world limits (the whole map, forest included) and the smallest zoom that never shows beyond them. */
export function updateBounds(state: WorldState): void {
  const { camera } = state;
  const exterior = layoutExterior(state.sim.building.cols).bounds;
  camera.bounds = { x: exterior.x * TILE, y: exterior.y * TILE, w: exterior.w * TILE, h: exterior.h * TILE };
  const fit = camera.fitZoom(buildingRect(state), BUILDING_FIT_MARGIN);
  // Never show what is beyond the forest: the minimum zoom covers the whole window with the exterior area.
  const cover = Math.max(camera.viewW / camera.bounds.w, camera.viewH / camera.bounds.h);
  camera.minZoom = Math.max(cover, Math.min(MAX_FIT_ZOOM, Math.max(MIN_FIT_ZOOM, fit)));
  camera.clamp();
}

/** Sizes the screen canvas to the element, at the real density. */
function sizeScreenCanvas(state: WorldState, width: number, height: number): void {
  const pixelW = Math.floor(width * state.viewDpr);
  const pixelH = Math.floor(height * state.viewDpr);
  if (state.canvas.width === pixelW && state.canvas.height === pixelH) return;
  state.canvas.width = pixelW;
  state.canvas.height = pixelH;
}

/** Power saving: the scenery goes on a separate canvas only when its density is below the screen's (otherwise it draws directly). */
function sizeSceneCanvas(state: WorldState, size: { w: number; h: number; dpr: number }): void {
  if (size.dpr >= state.viewDpr) {
    state.scene = null;
    return;
  }
  const scene = (state.scene ??= document.createElement('canvas'));
  const sceneW = Math.floor(size.w * size.dpr);
  const sceneH = Math.floor(size.h * size.dpr);
  if (scene.width === sceneW && scene.height === sceneH) return;
  scene.width = sceneW;
  scene.height = sceneH;
}

/** Fits canvases, renderer target and camera to the element's size and the display density. */
export function resize(state: WorldState): void {
  const { canvas, camera } = state;
  state.viewDpr = renderDpr(window.devicePixelRatio, false);
  const dpr = renderDpr(window.devicePixelRatio, !!state.options.powerSave, camera.zoom);
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  sizeScreenCanvas(state, w, h);
  sizeSceneCanvas(state, { w, h, dpr });
  state.renderer.setTarget(state.scene ?? canvas);
  camera.setView(w, h, dpr);
  updateBounds(state);
}

/** Where the camera goes to frame the whole building (the screen margins - pills above, curb below - are not symmetric). */
export function overviewTarget(state: WorldState): CameraTarget {
  const { camera } = state;
  const frame = overviewFrame(buildingRect(state), camera.viewW, camera.viewH, camera.insets);
  const fit = Math.max(camera.minZoom, frame.zoom);
  const snapped = camera.snapZoom(fit, 'down');
  const zoom = Math.min(snapped >= fit * OVERVIEW_SNAP_KEEP ? snapped : fit, MAX_OVERVIEW_ZOOM);
  const center = camera.centerFor(frame.cx, frame.cy, zoom);
  return { x: center.x, y: center.y - frame.dy / zoom, zoom };
}

/** Frames the whole building, flying there or jumping straight to it. */
export function overview(state: WorldState, animate = true): void {
  const { camera } = state;
  camera.follow = null;
  const target = overviewTarget(state);
  if (animate) {
    flyCameraTo(camera, target);
    return;
  }
  camera.stop();
  camera.x = target.x;
  camera.y = target.y;
  camera.zoom = target.zoom;
  camera.clamp();
}

/** Height, in world px, above a head's anchor that screen markers (card, "exit" hint) point at. */
const HEAD_MARKER_OFFSET = 2;

/** Where the head of an agent is on the screen (CSS px), or null when it is hidden or outside the view. */
export function headScreenPoint(state: WorldState, id: string): ScreenPoint | null {
  const { camera } = state;
  const head = state.renderer.heads.get(id);
  if (!head || !head.visible) return null;
  const point = camera.worldToScreen(head.x, head.y - HEAD_MARKER_OFFSET);
  if (point.x < 0 || point.y < 0 || point.x > camera.viewW || point.y > camera.viewH) return null;
  return point;
}
