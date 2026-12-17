import { TILE } from '../../../art/api.type';
import type { SeasonalTheme } from '../../api.module';
import { BUILDING_H } from '../../constants.data';
import type { ExteriorLayout } from '../../layout/exterior.module';
import type { ExteriorProp } from '../../layout/types.type';
import { layerProps, type Rect } from '../furn-layer.util';
import { propSprite } from '../props/props.component';
import { createWorldCanvas } from './exterior-paint.module';

/** The static outdoor props, painted once into two canvases around the building. */
export interface PropLayers {
  /** Behind the building (north and sides). */
  back: HTMLCanvasElement;
  /** In front of the building (south facade and beyond). */
  front: HTMLCanvasElement;
  /** The props that live in the layers; the rest stay in the depth-sorted list. */
  layered: Set<ExteriorProp>;
}

/** Side (tiles) of a paving patch. */
const PAVING_TILES = 2;

/** The world rectangle a prop covers when painted. */
function propRect(prop: ExteriorProp, theme: SeasonalTheme): Rect {
  if (prop.kind === 'paving') return { x: prop.x, y: prop.y, w: PAVING_TILES * TILE, h: PAVING_TILES * TILE };
  const sprite = propSprite(prop, theme);
  return { x: prop.x - sprite.ax, y: prop.y - sprite.ay, w: sprite.canvas.width, h: sprite.canvas.height };
}

/** Paints the props of one layer, nearest last (the sort is stable, like the entity list's). */
function paintLayer(
  exterior: ExteriorLayout,
  request: { layered: Set<ExteriorProp>; front: boolean; theme: SeasonalTheme },
): HTMLCanvasElement {
  const { layered, front, theme } = request;
  const split = (BUILDING_H + 1) * TILE;
  const { canvas, ctx } = createWorldCanvas(exterior);
  const props = exterior.props.filter((prop) => layered.has(prop) && prop.y >= split === front);
  props.sort((first, second) => first.y - second.y);
  for (const prop of props) {
    const sprite = propSprite(prop, theme);
    ctx.drawImage(sprite.canvas, Math.round(prop.x - sprite.ax), Math.round(prop.y - sprite.ay));
  }
  return canvas;
}

/** Static props in two layers: before the building (north and sides) and after it (south facade and beyond). Each becomes one cropped `drawImage`. */
export function paintPropLayers(exterior: ExteriorLayout, theme: SeasonalTheme): PropLayers {
  const layered = layerProps(exterior.props, (prop) => propRect(prop, theme));
  return {
    back: paintLayer(exterior, { layered, front: false, theme }),
    front: paintLayer(exterior, { layered, front: true, theme }),
    layered,
  };
}
