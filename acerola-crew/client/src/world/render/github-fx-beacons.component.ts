// Alarm beacons of a room: one on each top corner, with a light beam sweeping the floor, a halo and short rays when facing us.
import { beaconFacing, beaconFrame } from './github-fx-motion.util';
import { beaconFrames, redGlow } from './github-fx-sprites.component';

/** Rectangles (world px) of a room: the whole room and the floor (without walls). */
export interface RoomRects {
  room: { x: number; y: number; w: number; h: number };
  floor: { x: number; y: number; w: number; h: number };
}

/** What is needed to draw the beacons of one room. */
export interface BeaconScene {
  rects: RoomRects;
  /** Time since the alarm started, in ms. */
  elapsed: number;
  /** Fade of the effect, 0..1. */
  fade: number;
  /** True with prefers-reduced-motion: lamps front-facing, lit, not turning. */
  still: boolean;
}

/** Milliseconds per beacon turn. */
const SPIN_MS = 900;
const SWEEP_SIZE = 128;
const HALO_SIZE = 48;
const RAY_COLOR = '#ff6b6b';
/** Facing level above which the beacon shows rays. */
const RAY_FACING = 0.75;
/** Facing level of the lamps when the motion is reduced. */
const STILL_FACING = 0.6;

/** Turn phase of the beacons: still lamps stay at 0. */
function turnPhase(scene: BeaconScene): number {
  return scene.still ? 0 : scene.elapsed / SPIN_MS;
}

/** How much lamp `index` faces the viewer (0..1); the right one is half a turn ahead. */
function lampFacing(scene: BeaconScene, index: number): number {
  return scene.still ? STILL_FACING : beaconFacing(turnPhase(scene) + index * 0.5);
}

/** X of the two lamps, near the left and right edges of the room. */
function lampXs(scene: BeaconScene): number[] {
  const { x, w } = scene.rects.room;
  return [x + 4, x + w - 4];
}

/** Light beams: one per lamp sweeping the floor of the room, on opposite sides. */
function paintSweep(ctx: CanvasRenderingContext2D, scene: BeaconScene): void {
  const { room, floor } = scene.rects;
  ctx.save();
  ctx.beginPath();
  ctx.rect(room.x, room.y, room.w, room.h);
  ctx.clip();
  const sweep = redGlow(SWEEP_SIZE);
  const cx = floor.x + floor.w / 2;
  const cy = floor.y + floor.h / 2;
  for (let i = 0; i < 2; i++) {
    const angle = turnPhase(scene) * Math.PI * 2 + i * Math.PI;
    ctx.globalAlpha = 0.3 * scene.fade;
    ctx.drawImage(sweep, Math.round(cx + Math.cos(angle) * floor.w * 0.3 - 64), Math.round(cy + Math.sin(angle) * floor.h * 0.3 - 64));
  }
  ctx.restore();
}

/** Halo of each lamp (it leaks a bit outside the room, like real light). */
function paintHalos(ctx: CanvasRenderingContext2D, scene: BeaconScene): void {
  const glow = redGlow(HALO_SIZE);
  lampXs(scene).forEach((x, i) => {
    ctx.globalAlpha = (0.25 + 0.75 * lampFacing(scene, i)) * scene.fade;
    ctx.drawImage(glow, Math.round(x - 24), Math.round(scene.rects.room.y + 3 - 24));
  });
}

/** Short rays leaving the dome of a lamp that faces the viewer. */
function paintRays(ctx: CanvasRenderingContext2D, lamp: { x: number; y: number; w: number }): void {
  const { x, y, w } = lamp;
  const rayY = y + 2;
  ctx.fillStyle = RAY_COLOR;
  ctx.fillRect(x - 4, rayY, 3, 1);
  ctx.fillRect(x + w + 1, rayY, 3, 1);
  ctx.fillRect(x - 2, rayY - 3, 1, 1);
  ctx.fillRect(x - 3, rayY - 4, 1, 1);
  ctx.fillRect(x + w + 1, rayY - 3, 1, 1);
  ctx.fillRect(x + w + 2, rayY - 4, 1, 1);
  ctx.fillRect(x + Math.floor(w / 2), y - 3, 1, 2);
}

/** The lamps themselves, with rays on the ones facing the viewer. */
function paintLamps(ctx: CanvasRenderingContext2D, scene: BeaconScene): void {
  const frames = beaconFrames();
  const phase = turnPhase(scene);
  lampXs(scene).forEach((lampX, i) => {
    const sprite = frames[scene.still ? 0 : beaconFrame(phase + i * 0.5)];
    const x = Math.round(lampX - sprite.width / 2);
    const y = Math.round(scene.rects.room.y + 7 - sprite.height);
    ctx.drawImage(sprite, x, y);
    if (!scene.still && lampFacing(scene, i) > RAY_FACING) paintRays(ctx, { x, y, w: sprite.width });
  });
}

/** Draws the beacons of a room in alarm: sweep, halos, then the lamps. */
export function drawBeacons(ctx: CanvasRenderingContext2D, scene: BeaconScene): void {
  if (!scene.still) paintSweep(ctx, scene);
  paintHalos(ctx, scene);
  ctx.globalAlpha = scene.fade;
  paintLamps(ctx, scene);
  ctx.globalAlpha = 1;
}
