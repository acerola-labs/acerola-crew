import type { ExteriorProp } from '../../../layout/types.type';
import type { Character } from '../../../sim/character.module';
import type { AreaVis, FurnVis } from '../../scene/scene.component';
import type { EntityKind } from './kind.data';

/** A car driving on the street outside. */
export interface Car {
  x: number;
  y: number;
  dir: 1 | -1;
  speed: number;
  variant: number;
}

/** Something drawn in the depth-sorted pass (the objects are pooled, so the fields are rewritten every frame). */
export interface Entity {
  kind: EntityKind;
  /** Depth: bigger is nearer, drawn later. */
  y: number;
  ref: FurnVis | Character | ExteriorProp | Car | null;
  area: AreaVis | null;
  /** Furniture and props: build-animation scale or opacity; unused by the others. */
  scale: number;
}
