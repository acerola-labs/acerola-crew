import { TILE } from '../../../../art/api.type';
import type { ExteriorProp } from '../../../layout/types.type';
import { furnitureScale } from '../../anim.module';
import { furnitureSprites, type AreaVis, type FurnVis } from '../../scene/scene.component';
import { areaBuildAnim } from '../area/anim.util';
import type { AreaRegistry } from '../area/registry.component';
import type { BaseLayer } from '../base-layer.component';
import { EntityKind } from './kind.data';
import type { Entity } from './entity.type';
import { EntityList } from './list.module';
import type { FrameState } from '../frame.type';
import type { FurnLayer } from '../furniture/layer.component';
import type { FurniturePainter } from '../furniture/paint.component';
import { headOf, type HeadInfo } from '../head-registry.module';
import { MIN_VISIBLE_ALPHA, PROP_FADE, SHELL_FADE } from '../room-fade.data';
import type { Traffic } from '../traffic.module';
import { inView } from '../view.util';
import type { WorldServices } from '../world-services.type';

/** What the collector reads. */
export interface CollectorParts {
  services: WorldServices;
  registry: AreaRegistry;
  base: BaseLayer;
  traffic: Traffic;
  painter: FurniturePainter;
  heads: Map<string, HeadInfo>;
}

/** A furniture piece scaled below this is not worth drawing. */
const MIN_FURNITURE_SCALE = 0.01;
/** A character fainter than this is not drawn. */
const MIN_CHARACTER_ALPHA = 0.01;
/** The head of an off-screen character is parked this far (px) above its feet. */
const OFFSCREEN_HEAD_LIFT = 26;
/** Furniture that has animated parts, except the coffee machine (animated only while brewing). */
const ALWAYS_ANIMATED = new Set(['desk', 'arcade']);

/** The boxes (px) around an entity's anchor inside which it is on screen: left, above, width and height. */
const CHARACTER_BOX = { left: 24, above: 48, width: 48, height: 56 } as const;
const PROP_BOX = { left: 24, above: 56, width: 48, height: 60 } as const;
const CAR_BOX = { left: 24, above: 24, width: 48, height: 28 } as const;

/** The box of a given shape around an anchor point. */
function boxAround(
  anchor: { x: number; y: number },
  shape: { left: number; above: number; width: number; height: number },
): { x: number; y: number; w: number; h: number } {
  return { x: anchor.x - shape.left, y: anchor.y - shape.above, w: shape.width, h: shape.height };
}

/** Whether a furniture piece has animated parts in this state (its sprite is already in the layer). */
function hasAnimatedParts(furn: FurnVis, state: number): boolean {
  return ALWAYS_ANIMATED.has(furn.kind) || (furn.kind === 'coffee_machine' && state === 1);
}

/** Gathers what is drawn in the depth-sorted pass: furniture, people, outdoor props and cars. */
export class EntityCollector {
  readonly list = new EntityList();

  constructor(private readonly parts: CollectorParts) {}

  /** Fills and sorts the list for this frame. `layer` is the furniture layer (its areas are not collected piece by piece). */
  collect(frame: FrameState, layer: FurnLayer | null): void {
    this.list.reset();
    this.collectFurniture(frame, layer);
    this.collectPeople(frame);
    this.collectExteriorProps(frame);
    this.collectShellProps(frame);
    this.collectCars(frame);
    this.list.sort();
  }

  private collectFurniture(frame: FrameState, layer: FurnLayer | null): void {
    for (const area of this.parts.registry.areas.values()) {
      const box = area.px;
      if (!inView(frame.view, { x: box.x - TILE, y: box.y - 3 * TILE, w: box.w + 2 * TILE, h: box.h + 4 * TILE })) continue;
      const anim = areaBuildAnim(area, frame.now);
      // a room building or dismantling: the old path (each piece scales every frame)
      const inLayer = layer !== null && layer.areaSet.has(area);
      for (const furn of area.furniture) {
        const scale = anim.mode === 'none' ? 1 : furnitureScale(anim, furn.order);
        if (scale > MIN_FURNITURE_SCALE) this.collectPiece(frame, { furn, area, scale, inLayer });
      }
    }
  }

  private collectPiece(frame: FrameState, piece: { furn: FurnVis; area: AreaVis; scale: number; inLayer: boolean }): void {
    const { furn, area, scale, inLayer } = piece;
    if (!inView(frame.view, { x: furn.ax - 3 * TILE, y: furn.ay - 4 * TILE, w: 6 * TILE, h: 4 * TILE + 4 })) return;
    const state = this.parts.painter.stateOf(furn, frame.now);
    if (!inLayer) this.add(EntityKind.FurnBase, furn.ay, furn, { area, scale });
    else if (hasAnimatedParts(furn, state)) this.add(EntityKind.FurnAnim, furn.ay, furn, { area, scale: 1 });
    if (furnitureSprites(this.parts.services.art, furn, state)?.front) this.add(EntityKind.FurnFront, furn.ay + 0.5, furn, { area, scale });
  }

  private add(kind: EntityKind, y: number, ref: Entity['ref'], extra: { area: AreaVis | null; scale: number }): void {
    const entity = this.list.claim(kind, y, ref);
    entity.area = extra.area;
    entity.scale = extra.scale;
  }

  /** The agents and, in a visit, the visitor; whoever is off screen only has the head record parked. */
  private collectPeople(frame: FrameState): void {
    for (const person of this.parts.services.sim.people()) {
      const head = headOf(this.parts.heads, person);
      head.visible = false;
      if (person.inside || person.alpha <= MIN_CHARACTER_ALPHA || frame.now < person.hiddenUntil) continue;
      if (inView(frame.view, boxAround(person, CHARACTER_BOX))) {
        this.add(EntityKind.Char, person.depth(), person, { area: null, scale: 1 });
        continue;
      }
      head.x = person.x;
      head.y = person.y - OFFSCREEN_HEAD_LIFT;
      head.feetY = person.y;
    }
  }

  /** Opacity of a prop that comes with a room (a hedge in front of the garden path); null when it is not there or is too faint. */
  private propAlpha(prop: ExteriorProp, now: number): number | null {
    if (prop.whenRoom === undefined) return 1;
    const room = this.parts.registry.roomInSlot(prop.whenRoom);
    if (!room) return null;
    const fade = PROP_FADE[room.phase];
    if (!fade) return 1;
    const alpha = fade(room.progress(now));
    return alpha <= MIN_VISIBLE_ALPHA ? null : alpha;
  }

  /** Outdoor props that are not in the layers. */
  private collectExteriorProps(frame: FrameState): void {
    const { base } = this.parts;
    for (const prop of base.exterior.props) {
      if (base.layered.has(prop) || !inView(frame.view, boxAround(prop, PROP_BOX))) continue;
      const alpha = this.propAlpha(prop, frame.now);
      if (alpha !== null) this.add(EntityKind.Prop, prop.y, prop, { area: null, scale: alpha });
    }
  }

  /** The props of the empty slots: they fade out while a room builds there and back in while it is dismantled. */
  private collectShellProps(frame: FrameState): void {
    for (const shell of this.parts.base.shells) {
      const room = this.parts.registry.roomInSlot(shell.slot);
      let alpha = 1;
      if (room) {
        const fade = SHELL_FADE[room.phase];
        if (!fade) continue;
        alpha = fade(room.progress(frame.now));
        if (alpha <= MIN_VISIBLE_ALPHA) continue;
      }
      for (const prop of shell.props) {
        if (inView(frame.view, boxAround(prop, PROP_BOX))) this.add(EntityKind.Prop, prop.y, prop, { area: null, scale: alpha });
      }
    }
  }

  private collectCars(frame: FrameState): void {
    for (const car of this.parts.traffic.cars) {
      if (inView(frame.view, boxAround(car, CAR_BOX))) this.add(EntityKind.Car, car.y, car, { area: null, scale: 1 });
    }
  }
}
