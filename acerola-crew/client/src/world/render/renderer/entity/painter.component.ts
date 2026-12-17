import type { ExteriorProp } from '../../../layout/types.type';
import type { Character } from '../../../sim/character.module';
import type { Rect } from '../../furn-layer.util';
import { furnitureSprites, type FurnVis } from '../../scene/scene.component';
import type { CharacterPainter } from '../character-paint.component';
import { EntityKind } from './kind.data';
import type { Car, Entity } from './entity.type';
import type { ExteriorPropPainter } from '../exterior-props.component';
import type { FrameState } from '../frame.type';
import type { FurnitureLayer } from '../furniture/layer.component';
import type { FurniturePainter } from '../furniture/paint.component';
import { headOf, type HeadInfo } from '../head-registry.module';
import type { Traffic } from '../traffic.module';
import type { WorldServices } from '../world-services.type';

/** What draws each kind of entity. */
export interface EntityPainters {
  services: WorldServices;
  furniture: FurniturePainter;
  layer: FurnitureLayer;
  characters: CharacterPainter;
  props: ExteriorPropPainter;
  traffic: Traffic;
  heads: Map<string, HeadInfo>;
}

/** A character's feet shadow and rings reach this far (px) sideways and down from the head record, for the redraw test. */
const FEET_REACH = { sideways: 20, below: 10 } as const;

/** Draws the depth-sorted entities, and after each character or furniture front redraws the layer furniture that is in front. */
export class EntityPainter {
  private readonly hitRect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private readonly frontRect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private readonly paintByKind: Readonly<Record<EntityKind, (entity: Entity, frame: FrameState) => void>> = {
    [EntityKind.FurnBase]: (entity, frame) => this.paintFurnBase(entity, frame),
    [EntityKind.FurnAnim]: (entity, frame) => this.paintFurnAnim(entity, frame),
    [EntityKind.FurnFront]: (entity, frame) => this.paintFurnFront(entity, frame),
    [EntityKind.Char]: (entity, frame) => this.paintCharacter(entity, frame),
    [EntityKind.Prop]: (entity, frame) => this.parts.props.draw(frame, { prop: entity.ref as ExteriorProp, alpha: entity.scale }),
    [EntityKind.Car]: (entity, frame) => this.parts.traffic.draw(frame.ctx, entity.ref as Car),
  };

  constructor(private readonly parts: EntityPainters) {}

  /** Draws the entities in order. */
  paint(entities: readonly Entity[], frame: FrameState): void {
    for (const entity of entities) this.paintByKind[entity.kind](entity, frame);
  }

  private paintFurnBase(entity: Entity, frame: FrameState): void {
    this.parts.furniture.draw(
      { furn: entity.ref as FurnVis, area: entity.area!, scale: entity.scale, front: false, overlayOnly: false, hard: false },
      frame,
    );
  }

  private paintFurnAnim(entity: Entity, frame: FrameState): void {
    this.parts.furniture.draw(
      { furn: entity.ref as FurnVis, area: entity.area!, scale: 1, front: false, overlayOnly: true, hard: false },
      frame,
    );
  }

  /** The front of a furniture piece, and (at full size) the layer furniture that now stands in front of it. */
  private paintFurnFront(entity: Entity, frame: FrameState): void {
    const furn = entity.ref as FurnVis;
    this.parts.furniture.draw({ furn, area: entity.area!, scale: entity.scale, front: true, overlayOnly: false, hard: false }, frame);
    if (entity.scale !== 1) return;
    const state = this.parts.furniture.stateOf(furn, frame.now);
    const front = furnitureSprites(this.parts.services.art, furn, state)?.front;
    if (!front) return;
    const rect = this.frontRect;
    rect.x = Math.round(furn.ax - front.ax);
    rect.y = Math.round(furn.ay - front.ay);
    rect.w = front.canvas.width;
    rect.h = front.canvas.height;
    this.parts.layer.redrawInFront({ hit: rect, depth: entity.y }, frame);
  }

  /** A character, and the layer furniture that stands in front of its sprite, shadow and rings. */
  private paintCharacter(entity: Entity, frame: FrameState): void {
    const person = entity.ref as Character;
    this.parts.characters.draw(person, frame);
    // sprite plus the shadow and rings at the feet (the sprite position already includes the lane offset)
    const head = headOf(this.parts.heads, person);
    const rect = this.hitRect;
    const left = Math.min(head.bx, head.x - FEET_REACH.sideways);
    const top = Math.min(head.by, head.feetY - FEET_REACH.below);
    rect.x = left;
    rect.y = top;
    rect.w = Math.max(head.bx + head.bw, head.x + FEET_REACH.sideways) - left;
    rect.h = Math.max(head.by + head.bh, head.feetY + FEET_REACH.below) - top;
    this.parts.layer.redrawInFront({ hit: rect, depth: entity.y }, frame);
  }
}
