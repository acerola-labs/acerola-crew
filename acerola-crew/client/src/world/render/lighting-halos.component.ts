// Night halos of the light map: lit lamps, machines, street lamps and the window light spilling on the lawn.
import { TILE, type FurnitureKind } from '../../art/api.type';
import { BUILDING_H, COL_W, CORRIDOR_H, CORRIDOR_Y } from '../constants.data';
import type { ExteriorProp } from '../layout/types.type';
import type { Rgb } from './daylight.module';
import { haloSprite } from './lighting-sprites.component';
import type { LightScene } from './lighting-types.type';
import type { AreaVis } from './scene.component';

const LAMP_WARM: Rgb = [255, 236, 196];
const STREET_WARM: Rgb = [255, 214, 150];
const SCREEN_COOL: Rgb = [196, 222, 255];
const ARCADE_GLOW: Rgb = [236, 190, 255];

/** Night level below which the halos are not painted at all. */
export const HALO_NIGHT_FROM = 0.12;
/** Night span over which the halos reach full strength. */
const HALO_RAMP = 0.5;
/** Light level an area needs to spill light outdoors. */
const SPILL_MIN_LIGHT = 0.3;
/** Below this alpha a halo is skipped. */
const MIN_ALPHA = 0.01;

type HaloColor = 'lamp' | 'street' | 'cool' | 'arcade';

/** Where and how big a halo is, relative to the thing it lights. */
interface HaloSpec {
  color: HaloColor;
  w: number;
  h: number;
  dy: number;
  scale: number;
}

const FURNITURE_HALOS: Partial<Record<FurnitureKind, HaloSpec>> = {
  floor_lamp: { color: 'lamp', w: 92, h: 66, dy: -6, scale: 1 },
  vending_machine: { color: 'cool', w: 52, h: 34, dy: 4, scale: 0.9 },
  arcade: { color: 'arcade', w: 44, h: 30, dy: 4, scale: 0.8 },
};

const PROP_HALOS: Partial<Record<ExteriorProp['kind'], HaloSpec[]>> = {
  lamp: [
    { color: 'street', w: 120, h: 84, dy: 6, scale: 1 },
    { color: 'street', w: 30, h: 24, dy: -30, scale: 0.7 },
  ],
  totem: [{ color: 'cool', w: 34, h: 22, dy: -4, scale: 0.6 }],
};

/** Everything the halo pass reads. */
export interface HaloInput {
  scene: LightScene;
  /** How much light each area radiates (by area). */
  radiance: ReadonlyMap<AreaVis, number>;
  night: number;
  columns: number;
}

/** The painting state shared by the halo helpers. */
interface HaloEnv extends HaloInput {
  map: CanvasRenderingContext2D;
  sprites: Record<HaloColor, HTMLCanvasElement>;
  /** Night strength (0..1) of the halos. */
  strength: number;
}

/** A halo sprite with the size it is drawn at. */
interface HaloShape {
  image: HTMLCanvasElement;
  w: number;
  h: number;
}

/** Draws one halo shape centered on `center`, unless it is nearly invisible. */
function stamp(map: CanvasRenderingContext2D, shape: HaloShape, center: { x: number; y: number }, alpha: number): void {
  if (alpha <= MIN_ALPHA) return;
  map.globalAlpha = Math.min(1, alpha);
  map.drawImage(shape.image, center.x - shape.w / 2, center.y - shape.h / 2, shape.w, shape.h);
}

/** Draws the halo `spec` anchored at `anchor`. */
function stampSpec(env: HaloEnv, spec: HaloSpec, anchor: { x: number; y: number }, alpha: number): void {
  stamp(env.map, { image: env.sprites[spec.color], w: spec.w, h: spec.h }, { x: anchor.x, y: anchor.y + spec.dy }, alpha * spec.scale);
}

/** Lit lamps, machines and arcades of the areas that are on. */
function paintFurnitureHalos(env: HaloEnv): void {
  for (const [area, radiance] of env.radiance) {
    // in rooms, only with the light on; in shared areas, lamps and machines are always on (night-watch light)
    const lit = area.room ? area.room.lightOn && radiance >= 0.3 : true;
    if (!lit) continue;
    const alpha = area.room ? env.strength * radiance : env.strength;
    for (const furniture of area.furniture) {
      const spec = FURNITURE_HALOS[furniture.kind];
      if (spec) stampSpec(env, spec, { x: furniture.ax, y: furniture.ay }, alpha);
    }
  }
}

/** Street lamps and totems outdoors. */
function paintPropHalos(env: HaloEnv): void {
  for (const prop of env.scene.exterior.props) {
    for (const spec of PROP_HALOS[prop.kind] ?? []) stampSpec(env, spec, prop, env.strength);
  }
}

/** Window light of one area: north windows light the lawn, southern rooms glow on the hedge and sidewalk. */
function paintAreaSpill(env: HaloEnv, area: AreaVis, radiance: number): void {
  const warm = env.sprites.street;
  const rect = area.layout.rect;
  if (rect.y === 0) {
    // north-wall windows -> lawn north of the building
    for (const item of area.wallItems)
      if (item.kind === 'window') stamp(env.map, { image: warm, w: 58, h: 30 }, { x: item.cx, y: -12 }, 0.55 * env.strength * radiance);
  } else if (area.layout.kind !== 'corridor' && rect.y + rect.h >= BUILDING_H) {
    // southern rooms: soft glow over the hedge and the sidewalk
    for (const fraction of [0.25, 0.75])
      stamp(
        env.map,
        { image: warm, w: 96, h: 30 },
        { x: (rect.x + rect.w * fraction) * TILE, y: BUILDING_H * TILE + 16 },
        0.35 * env.strength * radiance,
      );
  }
}

/** At night, window light and glass facades project onto the lawn and the sidewalk. */
function paintWindowSpill(env: HaloEnv): void {
  const warm = env.sprites.street;
  const buildingWidth = env.columns * COL_W * TILE;
  for (const [area, radiance] of env.radiance) {
    if (radiance < SPILL_MIN_LIGHT) continue;
    paintAreaSpill(env, area, radiance);
  }
  // glass facades of the corridor (entrance on the west and the east tip)
  const corridorMiddle = (CORRIDOR_Y + CORRIDOR_H / 2) * TILE;
  stamp(env.map, { image: warm, w: 56, h: 92 }, { x: -20, y: corridorMiddle }, 0.6 * env.strength);
  stamp(env.map, { image: warm, w: 56, h: 92 }, { x: buildingWidth + 20, y: corridorMiddle }, 0.45 * env.strength);
  // corridor windows that face the courtyards of the empty slots
  for (const window of env.scene.shellWindows) {
    const slot = Number(window.areaId.slice(6));
    if (env.scene.roomInSlot(slot)) continue;
    stamp(env.map, { image: warm, w: 52, h: 28 }, { x: window.cx, y: window.baseY - 2 * TILE - 14 }, 0.5 * env.strength);
  }
}

/** Paints every halo on the map (already in world coordinates) and resets the map's drawing state. */
export function paintHalos(map: CanvasRenderingContext2D, input: HaloInput): void {
  map.globalCompositeOperation = 'lighten';
  const sprites: Record<HaloColor, HTMLCanvasElement> = {
    lamp: haloSprite(LAMP_WARM, 64),
    street: haloSprite(STREET_WARM, 64),
    cool: haloSprite(SCREEN_COOL, 48),
    arcade: haloSprite(ARCADE_GLOW, 48),
  };
  const env: HaloEnv = { ...input, map, sprites, strength: Math.min(1, (input.night - HALO_NIGHT_FROM) / HALO_RAMP) };
  paintFurnitureHalos(env);
  paintPropHalos(env);
  paintWindowSpill(env);
  map.globalAlpha = 1;
  map.globalCompositeOperation = 'source-over';
  map.setTransform(1, 0, 0, 1, 0, 0);
}
